import { TursoClient, type SqlValue } from "./turso";

export interface Env {
  TURSO_DATABASE_URL: string;
  TURSO_AUTH_TOKEN: string;
  ALLOWED_ORIGIN?: string;
  SITE_URL?: string;
  VAPID_PUBLIC_KEY?: string;
}

const DEFAULT_SETTINGS = {
  notifications: {
    push_enabled: false,
    min_score: 70,
    alert_frequency: "instant",
    sound_enabled: true,
  },
  profile: {
    education_level: "bac_3",
    diplomas: [],
    licenses: [],
    languages: ["Français"],
    skills: [],
    certifications: [],
    has_portfolio: false,
    excluded_keywords: [],
    experience_years: 0,
    experience_level: "mid",
    pitch: "",
  },
  alerts: [],
};

const DEFAULT_RECS = {
  disliked_companies: [] as string[],
  disliked_keywords: [] as string[],
  rejected_offers: [] as Record<string, unknown>[],
};

function corsHeaders(env: Env, req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGIN || "*").trim();
  const allowOrigin =
    allowed === "*" || origin === allowed || origin.startsWith("http://localhost:") || origin.startsWith("http://127.0.0.1:")
      ? origin || "*"
      : allowed;
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    Vary: "Origin",
  };
}

function jsonResp(data: unknown, env: Env, req: Request, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(env, req),
    },
  });
}

async function ensureAppState(db: TursoClient): Promise<void> {
  await db.execute(
    "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)"
  );
}

async function getState<T>(db: TursoClient, key: string, fallback: T): Promise<T> {
  try {
    await ensureAppState(db);
    const rows = await db.execute("SELECT value FROM app_state WHERE key = ?", [key]);
    if (rows[0]?.value && typeof rows[0].value === "string") {
      return JSON.parse(rows[0].value) as T;
    }
  } catch {
    // ignore missing state
  }
  return structuredClone(fallback);
}

async function setState(db: TursoClient, key: string, value: unknown): Promise<void> {
  await ensureAppState(db);
  await db.execute(
    "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    [key, JSON.stringify(value), new Date().toISOString()]
  );
}

async function readJsonBody(req: Request): Promise<Record<string, unknown>> {
  try {
    return (await req.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(env, req) });
    }

    if (!env.TURSO_DATABASE_URL || !env.TURSO_AUTH_TOKEN) {
      return jsonResp({ error: "TURSO_DATABASE_URL / TURSO_AUTH_TOKEN manquants" }, env, req, 503);
    }

    const db = new TursoClient(env.TURSO_DATABASE_URL, env.TURSO_AUTH_TOKEN);
    const url = new URL(req.url);
    const path = url.pathname;

    try {
      if (req.method === "GET") {
        if (path === "/api/config") {
          let hasProspects = false;
          let hasNetwork = false;
          try {
            const p = await db.execute("SELECT 1 FROM prospects LIMIT 1");
            hasProspects = p.length > 0;
          } catch {
            // table may not exist yet
          }
          try {
            const n = await db.execute("SELECT 1 FROM network LIMIT 1");
            hasNetwork = n.length > 0;
          } catch {
            // table may not exist yet
          }
          return jsonResp(
            {
              city: "Nice",
              metiers: [],
              types: ["freelance", "cdi", "cdd", "local"],
              has_prospects: hasProspects,
              has_network: hasNetwork,
            },
            env,
            req
          );
        }

        if (path === "/api/offers") {
          const limit = Math.min(Math.max(Number(url.searchParams.get("limit") || 1000), 1), 5000);
          let offers: Record<string, SqlValue>[] = [];
          const counts: Record<string, number> = {
            nouveau: 0,
            sauvegardé: 0,
            postulé: 0,
            archivé: 0,
            expiré: 0,
          };
          try {
            const cntRows = await db.execute("SELECT COALESCE(status, 'nouveau') AS st, COUNT(*) AS cnt FROM offers GROUP BY st");
            for (const r of cntRows) {
              const st = String(r.st || "nouveau");
              if (st in counts) counts[st] = Number(r.cnt || 0);
            }
            offers = await db.execute(
              "SELECT * FROM offers WHERE COALESCE(status, 'nouveau') != 'rejeté' ORDER BY score DESC, last_seen_at DESC LIMIT ?",
              [limit]
            );
            try {
              const pRows = await db.execute(
                "SELECT siren, name, status, website, score, sector, size, decision_makers FROM prospects"
              );
              const byNorm = new Map<string, Record<string, SqlValue>>();
              for (const p of pRows) {
                const key = String(p.name || "").trim().toLowerCase();
                if (key && !byNorm.has(key)) byNorm.set(key, p);
              }
              for (const o of offers) {
                const compKey = String(o.company || "").trim().toLowerCase();
                const matched = compKey ? byNorm.get(compKey) : undefined;
                if (matched) {
                  (o as Record<string, unknown>).prospect_match = matched;
                }
              }
            } catch {
              // ignore if prospects table missing
            }
          } catch {
            offers = [];
          }
          return jsonResp({ offers, total: offers.length, counts }, env, req);
        }

        if (path === "/api/offers/detail") {
          const offerUrl = (url.searchParams.get("url") || "").trim();
          if (!offerUrl) return jsonResp({ error: "url requise" }, env, req, 400);
          const rows = await db.execute("SELECT * FROM offers WHERE url = ? LIMIT 1", [offerUrl]);
          if (!rows[0]) return jsonResp({ error: "Offre introuvable" }, env, req, 404);
          return jsonResp({ offer: rows[0], expired: rows[0].status === "expiré" }, env, req);
        }

        if (path === "/api/prospects") {
          const q = (url.searchParams.get("q") || "").trim().toLowerCase();
          const loc = (url.searchParams.get("loc") || "").trim().toLowerCase();
          const status = (url.searchParams.get("status") || "").trim();
          const minScore = Number(url.searchParams.get("min_score") || 0);
          const hasEmail = url.searchParams.get("has_email") === "1";

          const clauses: string[] = ["1=1"];
          const params: SqlValue[] = [];
          if (status) {
            clauses.push("status = ?");
            params.push(status);
          }
          if (minScore > 0) {
            clauses.push("score >= ?");
            params.push(minScore);
          }
          if (hasEmail) {
            clauses.push("emails IS NOT NULL AND TRIM(emails) != ''");
          }
          if (loc) {
            clauses.push("(LOWER(COALESCE(city, '')) LIKE ? OR LOWER(COALESCE(address, '')) LIKE ?)");
            params.push(`%${loc}%`, `%${loc}%`);
          }
          if (q) {
            clauses.push("(LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(sector, '')) LIKE ? OR LOWER(COALESCE(decision_makers, '')) LIKE ?)");
            params.push(`%${q}%`, `%${q}%`, `%${q}%`);
          }
          let prospects: Record<string, SqlValue>[] = [];
          try {
            prospects = await db.execute(
              `SELECT * FROM prospects WHERE ${clauses.join(" AND ")} ORDER BY score DESC LIMIT 500`,
              params
            );
          } catch {
            prospects = [];
          }
          return jsonResp({ prospects }, env, req);
        }

        if (path === "/api/network") {
          const q = (url.searchParams.get("q") || "").trim().toLowerCase();
          const loc = (url.searchParams.get("loc") || "").trim().toLowerCase();
          const status = (url.searchParams.get("status") || "").trim();

          const clauses: string[] = ["1=1"];
          const params: SqlValue[] = [];
          if (status) {
            clauses.push("status = ?");
            params.push(status);
          }
          if (loc) {
            clauses.push("LOWER(COALESCE(city, '')) LIKE ?");
            params.push(`%${loc}%`);
          }
          if (q) {
            clauses.push("(LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(company, '')) LIKE ? OR LOWER(COALESCE(title, '')) LIKE ?)");
            params.push(`%${q}%`, `%${q}%`, `%${q}%`);
          }
          let network: Record<string, SqlValue>[] = [];
          try {
            network = await db.execute(
              `SELECT * FROM network WHERE ${clauses.join(" AND ")} ORDER BY score DESC LIMIT 500`,
              params
            );
          } catch {
            network = [];
          }
          return jsonResp({ network }, env, req);
        }

        if (path === "/api/recommendations") {
          return jsonResp(await getState(db, "recommendations", DEFAULT_RECS), env, req);
        }

        if (path === "/api/settings") {
          return jsonResp(await getState(db, "user_settings", DEFAULT_SETTINGS), env, req);
        }

        if (path === "/api/sources/health") {
          return jsonResp({ sources: await getState(db, "sources_health", {}) }, env, req);
        }

        if (path === "/api/push/public-key") {
          if (!env.VAPID_PUBLIC_KEY) {
            return jsonResp({ error: "Clé push non configurée sur le Worker." }, env, req, 503);
          }
          return jsonResp({ publicKey: env.VAPID_PUBLIC_KEY }, env, req);
        }

        if (path === "/api/company-logo") {
          return new Response(null, { status: 404, headers: corsHeaders(env, req) });
        }
      }

      if (req.method === "POST") {
        const body = await readJsonBody(req);

        if (path === "/api/offers/update") {
          const offerUrl = String(body.url || "");
          if (!offerUrl) return jsonResp({ error: "url requise" }, env, req, 400);
          const sets: string[] = [];
          const params: SqlValue[] = [];
          if (typeof body.status === "string") {
            sets.push("status = ?");
            params.push(body.status);
          }
          if (typeof body.notes === "string") {
            sets.push("notes = ?");
            params.push(body.notes);
          }
          if (sets.length) {
            params.push(offerUrl);
            await db.execute(`UPDATE offers SET ${sets.join(", ")} WHERE url = ?`, params);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/offers/dismiss") {
          const offerUrl = String(body.url || "");
          if (!offerUrl) return jsonResp({ error: "url requise" }, env, req, 400);
          await db.execute("UPDATE offers SET status = 'rejeté' WHERE url = ?", [offerUrl]);
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          const company = String(body.company || "").trim();
          const keyword = String(body.keyword || "").trim();
          if (company && !recs.disliked_companies.includes(company)) {
            recs.disliked_companies.push(company);
          }
          if (keyword && !recs.disliked_keywords.includes(keyword)) {
            recs.disliked_keywords.push(keyword);
          }
          recs.rejected_offers.unshift({
            url: offerUrl,
            title: String(body.title || ""),
            company,
            category: String(body.category || ""),
            rejected_at: new Date().toISOString(),
          });
          recs.rejected_offers = recs.rejected_offers.slice(0, 200);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/unblock-company") {
          const company = String(body.company || "").trim();
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          recs.disliked_companies = recs.disliked_companies.filter((c) => c !== company);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/unblock-keyword") {
          const kw = String(body.keyword || "").trim();
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          recs.disliked_keywords = recs.disliked_keywords.filter((k) => k !== kw);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/restore") {
          const offerUrl = String(body.url || "").trim();
          if (offerUrl) {
            await db.execute("UPDATE offers SET status = 'nouveau' WHERE url = ?", [offerUrl]);
          }
          const recs = await getState(db, "recommendations", DEFAULT_RECS);
          recs.rejected_offers = recs.rejected_offers.filter((o) => o.url !== offerUrl);
          await setState(db, "recommendations", recs);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/recommendations/reset") {
          await setState(db, "recommendations", DEFAULT_RECS);
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/settings/notifications" || path === "/api/settings/profile" || path === "/api/settings/alerts") {
          const settings = await getState(db, "user_settings", DEFAULT_SETTINGS);
          if (path === "/api/settings/notifications") {
            settings.notifications = { ...settings.notifications, ...(body.notifications as object || body) };
          } else if (path === "/api/settings/profile") {
            settings.profile = { ...settings.profile, ...(body.profile as object || body) };
          } else {
            settings.alerts = Array.isArray(body.alerts) ? (body.alerts as never[]) : settings.alerts;
          }
          await setState(db, "user_settings", settings);
          return jsonResp({ ok: true, settings }, env, req);
        }

        if (path === "/api/prospects/update") {
          const siren = String(body.siren || "");
          if (!siren) return jsonResp({ error: "siren requis" }, env, req, 400);
          const sets: string[] = [];
          const params: SqlValue[] = [];
          for (const k of ["status", "notes", "next_action_at", "relances"] as const) {
            if (body[k] !== undefined) {
              sets.push(`${k} = ?`);
              params.push(body[k] as SqlValue);
            }
          }
          if (sets.length) {
            params.push(siren);
            await db.execute(`UPDATE prospects SET ${sets.join(", ")} WHERE siren = ?`, params);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/prospects/sent") {
          const siren = String(body.siren || "");
          if (!siren) return jsonResp({ error: "siren requis" }, env, req, 400);
          await db.execute(
            "UPDATE prospects SET status = 'contacté', relances = COALESCE(relances, 0) + 1 WHERE siren = ?",
            [siren]
          );
          const rows = await db.execute("SELECT * FROM prospects WHERE siren = ? LIMIT 1", [siren]);
          return jsonResp(rows[0] || { ok: true }, env, req);
        }

        if (path === "/api/network/update") {
          const linkedinUrl = String(body.linkedin_url || "");
          if (!linkedinUrl) return jsonResp({ error: "linkedin_url requis" }, env, req, 400);
          const sets: string[] = [];
          const params: SqlValue[] = [];
          for (const k of ["status", "notes"] as const) {
            if (body[k] !== undefined) {
              sets.push(`${k} = ?`);
              params.push(body[k] as SqlValue);
            }
          }
          if (sets.length) {
            params.push(linkedinUrl);
            await db.execute(`UPDATE network SET ${sets.join(", ")} WHERE linkedin_url = ?`, params);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/push/subscribe") {
          const subs = await getState<Record<string, unknown>[]>(db, "push_subscriptions", []);
          const endpoint = String(body.endpoint || "");
          if (endpoint && !subs.some((s) => s.endpoint === endpoint)) {
            subs.push(body);
            await setState(db, "push_subscriptions", subs);
          }
          return jsonResp({ ok: true }, env, req);
        }

        if (path === "/api/push/unsubscribe") {
          const subs = await getState<Record<string, unknown>[]>(db, "push_subscriptions", []);
          const endpoint = String(body.endpoint || "");
          await setState(db, "push_subscriptions", subs.filter((s) => s.endpoint !== endpoint));
          return jsonResp({ ok: true }, env, req);
        }
      }

      return jsonResp({ error: "Route introuvable" }, env, req, 404);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Erreur interne";
      return jsonResp({ error: msg }, env, req, 500);
    }
  },
};
