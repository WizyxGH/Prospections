"""Shared paths and dual SQLite (local) / Turso (cloud) connection helper."""
import base64
import json
import os
import re
import shutil
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

import requests

BASE_DIR = Path(__file__).resolve().parent.parent
_configured_data_dir = os.getenv("PROSPECTIONS_DATA_DIR")
DATA_DIR = Path(_configured_data_dir).expanduser() if _configured_data_dir else BASE_DIR / "data"

PROSPECTS_DB = Path(os.getenv(
    "PROSPECTS_DB_PATH",
    DATA_DIR / "prospects.db" if _configured_data_dir else BASE_DIR / "prospects.db",
))
NETWORK_DB = Path(os.getenv(
    "NETWORK_DB_PATH",
    DATA_DIR / "network.db" if _configured_data_dir else BASE_DIR / "network.db",
))


def _copy_if_missing(source: Path, target: Path) -> None:
    if source.is_file() and not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)


if _configured_data_dir:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    _copy_if_missing(BASE_DIR / "prospects.db", PROSPECTS_DB)
    _copy_if_missing(BASE_DIR / "network.db", NETWORK_DB)
    for filename in (
        "company_domains.json",
        "last_auto_scrape.json",
        "recommendations.json",
        "scraping_quota.json",
        "user_settings.json",
    ):
        _copy_if_missing(BASE_DIR / "data" / filename, DATA_DIR / filename)


_TURSO_THREAD_LOCAL = threading.local()


def _turso_session() -> requests.Session:
    sess = getattr(_TURSO_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        _TURSO_THREAD_LOCAL.session = sess
    return sess


def is_turso_enabled() -> bool:
    return bool(os.getenv("TURSO_DATABASE_URL", "").strip() and os.getenv("TURSO_AUTH_TOKEN", "").strip())


def db_exists(db_path: Path) -> bool:
    return is_turso_enabled() or db_path.exists()


def _normalize_turso_url(raw_url: str) -> str:
    url = raw_url.strip().rstrip("/")
    if url.startswith("libsql://"):
        url = "https://" + url[len("libsql://"):]
    return url + "/v2/pipeline"


def _encode_arg(value: Any) -> dict:
    if value is None:
        return {"type": "null"}
    if isinstance(value, bool):
        return {"type": "integer", "value": "1" if value else "0"}
    if isinstance(value, int):
        return {"type": "integer", "value": str(value)}
    if isinstance(value, float):
        return {"type": "float", "value": value}
    if isinstance(value, (bytes, bytearray)):
        return {"type": "blob", "base64": base64.b64encode(bytes(value)).decode("ascii")}
    return {"type": "text", "value": str(value)}


def _decode_cell(cell: dict) -> Any:
    ctype = cell.get("type")
    if ctype == "null":
        return None
    if ctype == "integer":
        return int(cell["value"])
    if ctype == "float":
        return float(cell["value"])
    if ctype == "blob":
        return base64.b64decode(cell.get("base64", ""))
    return cell.get("value")


class TursoRow:
    """Ligne compatible sqlite3.Row (accès par index, nom de colonne et dict(row))."""

    def __init__(self, columns: list[str], values: list[Any]):
        self._columns = columns
        self._values = values
        self._map = {col: val for col, val in zip(columns, values)}

    def __getitem__(self, key):
        if isinstance(key, int):
            return self._values[key]
        if isinstance(key, slice):
            return tuple(self._values[key])
        return self._map[key]

    def __iter__(self):
        return iter(self._values)

    def __len__(self):
        return len(self._values)

    def keys(self) -> list[str]:
        return list(self._columns)

    def get(self, key: str, default: Any = None) -> Any:
        return self._map.get(key, default)


class TursoCursor:
    """Curseur DB-API compatible sqlite3.Cursor sur l'API HTTP Hrana v2 de Turso."""

    def __init__(self, conn: "TursoConnection"):
        self._conn = conn
        self._rows: list[Any] = []
        self._idx = 0
        self.rowcount: int = -1
        self.lastrowid: Optional[int] = None
        self.description: Optional[tuple] = None

    def execute(self, sql: str, params: Any = ()) -> "TursoCursor":
        stripped = sql.strip().upper()
        if stripped.startswith("PRAGMA ") and "TABLE_INFO" not in stripped:
            self._rows = []
            self._idx = 0
            self.rowcount = -1
            self.description = None
            return self

        res = self._conn._execute_raw(sql, list(params) if params else [])
        cols = [c.get("name", f"col_{i}") for i, c in enumerate(res.get("cols") or [])]
        raw_rows = res.get("rows") or []
        use_row = self._conn.row_factory is sqlite3.Row
        self._rows = [
            TursoRow(cols, [_decode_cell(cell) for cell in r]) if use_row else tuple(_decode_cell(cell) for cell in r)
            for r in raw_rows
        ]
        self._idx = 0
        self.rowcount = int(res.get("affected_row_count") or 0)
        rid = res.get("last_insert_rowid")
        self.lastrowid = int(rid) if rid is not None else None
        self.description = tuple((c, None, None, None, None, None, None) for c in cols) if cols else None
        return self

    def executemany(self, sql: str, seq_of_params) -> "TursoCursor":
        batch = [{"sql": sql, "args": [_encode_arg(p) for p in params]} for params in seq_of_params]
        for i in range(0, len(batch), 50):
            self._conn._execute_batch(batch[i:i + 50])
        return self

    def fetchone(self) -> Any:
        if self._idx >= len(self._rows):
            return None
        row = self._rows[self._idx]
        self._idx += 1
        return row

    def fetchall(self) -> list[Any]:
        if self._idx >= len(self._rows):
            return []
        rest = self._rows[self._idx:]
        self._idx = len(self._rows)
        return rest

    def fetchmany(self, size: int = 1) -> list[Any]:
        end = min(self._idx + size, len(self._rows))
        chunk = self._rows[self._idx:end]
        self._idx = end
        return chunk

    def __iter__(self):
        return iter(self.fetchall())


class TursoConnection:
    """Connexion DB-API compatible sqlite3.Connection sur Turso Hrana v2."""

    def __init__(self, db_url: str, auth_token: str, timeout: float = 20.0):
        self._endpoint = _normalize_turso_url(db_url)
        self._headers = {
            "Authorization": f"Bearer {auth_token.strip()}",
            "Content-Type": "application/json",
        }
        self._timeout = timeout
        self.row_factory: Any = None

    def _post_pipeline(self, requests_list: list[dict]) -> list[dict]:
        resp = _turso_session().post(
            self._endpoint,
            headers=self._headers,
            json={"requests": [*requests_list, {"type": "close"}]},
            timeout=self._timeout,
        )
        if not resp.ok:
            raise sqlite3.OperationalError(f"Turso HTTP {resp.status_code}: {resp.text[:300]}")
        data = resp.json()
        results = data.get("results") or []
        for item in results:
            if item.get("type") == "error":
                msg = (item.get("error") or {}).get("message") or "Erreur Turso"
                raise sqlite3.OperationalError(msg)
        return results

    def _execute_raw(self, sql: str, params: list[Any]) -> dict:
        stmt = {"sql": sql, "args": [_encode_arg(p) for p in params]}
        results = self._post_pipeline([{"type": "execute", "stmt": stmt}])
        return (results[0].get("response") or {}).get("result") or {}

    def _execute_batch(self, stmts: list[dict]) -> None:
        chunk_size = 250
        for i in range(0, len(stmts), chunk_size):
            reqs = [{"type": "execute", "stmt": s} for s in stmts[i:i + chunk_size]]
            self._post_pipeline(reqs)

    def cursor(self) -> TursoCursor:
        return TursoCursor(self)

    def execute(self, sql: str, params: Any = ()) -> TursoCursor:
        return self.cursor().execute(sql, params)

    def executemany(self, sql: str, seq_of_params) -> TursoCursor:
        return self.cursor().executemany(sql, seq_of_params)

    def executescript(self, script: str) -> None:
        stmts = [
            {"sql": s.strip(), "args": []}
            for s in re.split(r";\s*(?:\n|$)", script)
            if s.strip() and not s.strip().upper().startswith("PRAGMA ")
        ]
        if stmts:
            self._execute_batch(stmts)

    def create_function(self, *args, **kwargs) -> None:
        pass

    def commit(self) -> None:
        pass

    def rollback(self) -> None:
        pass

    def close(self) -> None:
        pass

    def __enter__(self) -> "TursoConnection":
        return self

    def __exit__(self, exc_type, exc_val, exc_tb) -> None:
        self.close()


def connect(db_path: Path | str, timeout: float = 15.0) -> Any:
    """Ouvre la base locale SQLite, ou Turso si TURSO_DATABASE_URL + TURSO_AUTH_TOKEN sont définis."""
    if is_turso_enabled():
        raw_url = os.getenv("TURSO_DATABASE_URL", "").strip()
        if str(db_path).endswith("network.db"):
            raw_url = os.getenv("TURSO_NETWORK_DATABASE_URL", "").strip() or raw_url
        return TursoConnection(raw_url, os.environ["TURSO_AUTH_TOKEN"], timeout=max(timeout, 20.0))
    conn = sqlite3.connect(db_path, timeout=timeout, check_same_thread=False)
    try:
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA synchronous=NORMAL")
        conn.execute("PRAGMA temp_store=MEMORY")
        conn.execute("PRAGMA cache_size=-32000")
    except Exception:
        pass
    try:
        import geo
        geo.register_geo_functions(conn)
    except Exception:
        pass
    return conn


def get_app_state(key: str, default: Any = None) -> Any:
    """Lit un état applicatif (settings, alertes, push) depuis Turso si actif."""
    if not is_turso_enabled():
        return default
    conn = connect(PROSPECTS_DB)
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)"
        )
        row = conn.execute("SELECT value FROM app_state WHERE key = ?", (key,)).fetchone()
        if row and row[0]:
            return json.loads(row[0])
    except Exception:
        pass
    finally:
        conn.close()
    return default


def set_app_state(key: str, value: Any) -> bool:
    """Écrit un état applicatif dans Turso si actif."""
    if not is_turso_enabled():
        return False
    conn = connect(PROSPECTS_DB)
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)"
        )
        now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
        conn.execute(
            "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            (key, json.dumps(value, ensure_ascii=False), now_iso),
        )
        conn.commit()
        return True
    except Exception:
        return False
    finally:
        conn.close()
