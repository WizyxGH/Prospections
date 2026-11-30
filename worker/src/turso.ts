export type SqlValue = string | number | null;

interface HranaCell {
  type: "null" | "integer" | "float" | "text" | "blob";
  value?: string | number;
  base64?: string;
}

interface HranaResult {
  cols?: { name?: string }[];
  rows?: HranaCell[][];
  affected_row_count?: number;
}

function encodeArg(val: SqlValue): Record<string, unknown> {
  if (val === null || val === undefined) return { type: "null" };
  if (typeof val === "number") {
    return Number.isInteger(val)
      ? { type: "integer", value: String(val) }
      : { type: "float", value: val };
  }
  return { type: "text", value: String(val) };
}

function decodeCell(cell: HranaCell): SqlValue {
  if (cell.type === "null") return null;
  if (cell.type === "integer") return Number(cell.value ?? 0);
  if (cell.type === "float") return Number(cell.value ?? 0);
  return cell.value ?? null;
}

export class TursoClient {
  private readonly endpoint: string;
  private readonly token: string;

  constructor(url: string, token: string) {
    const clean = url.trim().replace(/\/+$/, "");
    this.endpoint = (clean.startsWith("libsql://") ? `https://${clean.slice(8)}` : clean) + "/v2/pipeline";
    this.token = token.trim();
  }

  async execute(sql: string, params: SqlValue[] = []): Promise<Record<string, SqlValue>[]> {
    const resp = await fetch(this.endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        requests: [
          { type: "execute", stmt: { sql, args: params.map(encodeArg) } },
          { type: "close" },
        ],
      }),
    });
    if (!resp.ok) {
      const txt = await resp.text();
      throw new Error(`Turso HTTP ${resp.status}: ${txt.slice(0, 200)}`);
    }
    const data = (await resp.json()) as {
      results?: { type: string; error?: { message?: string }; response?: { result?: HranaResult } }[];
    };
    const first = data.results?.[0];
    if (!first) return [];
    if (first.type === "error") {
      throw new Error(first.error?.message || "Erreur SQL Turso");
    }
    const res = first.response?.result;
    if (!res) return [];
    const cols = (res.cols || []).map((c, i) => c.name || `col_${i}`);
    return (res.rows || []).map((row) => {
      const obj: Record<string, SqlValue> = {};
      cols.forEach((col, i) => {
        obj[col] = decodeCell(row[i]);
      });
      return obj;
    });
  }
}
