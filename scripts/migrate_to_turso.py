"""Migre les bases SQLite locales (prospects.db, network.db) vers Turso via HTTP Hrana v2.

Usage :
    python scripts/migrate_to_turso.py --url libsql://... --token <TURSO_AUTH_TOKEN>
"""
import argparse
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

import storage  # noqa: E402


def _load_env_var(name: str) -> str:
    env_file = ROOT_DIR / ".env"
    if not env_file.is_file():
        return ""
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() == name:
            return v.strip().strip('"').strip("'")
    return ""


def _should_skip_table(name: str, sql: str) -> bool:
    low = name.lower()
    if low.startswith("sqlite_"):
        return True
    if low.startswith("offers_fts") or low.startswith("geo_city_rtree"):
        return True
    if "using rtree" in (sql or "").lower() or "using fts5" in (sql or "").lower():
        return True
    return False


def migrate_db(local_path: Path, turso: storage.TursoConnection) -> None:
    if not local_path.is_file():
        print(f"Fichier absent, ignoré : {local_path}")
        return
    src = sqlite3.connect(local_path)
    src.row_factory = sqlite3.Row
    try:
        tables = src.execute(
            "SELECT name, sql FROM sqlite_master WHERE type='table' AND sql IS NOT NULL"
        ).fetchall()
        for t in tables:
            tname, tsql = t["name"], t["sql"]
            if _should_skip_table(tname, tsql):
                continue
            ddl = tsql.replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1)
            turso.execute(ddl)
            rows = src.execute(f'SELECT * FROM "{tname}"').fetchall()
            if not rows:
                print(f"[{local_path.name}] {tname} : 0 ligne")
                continue
            cols = rows[0].keys()
            col_list = ", ".join(f'"{c}"' for c in cols)
            placeholders = ", ".join("?" for _ in cols)
            insert_sql = f'INSERT OR IGNORE INTO "{tname}" ({col_list}) VALUES ({placeholders})'
            batch = [tuple(r[c] for c in cols) for r in rows]
            chunk_size = 200
            for i in range(0, len(batch), chunk_size):
                turso.executemany(insert_sql, batch[i:i + chunk_size])
                print(f"[{local_path.name}] {tname} : {min(i + chunk_size, len(batch))}/{len(batch)}", flush=True)

        indexes = src.execute(
            "SELECT name, sql FROM sqlite_master WHERE type='index' AND sql IS NOT NULL"
        ).fetchall()
        for idx in indexes:
            isql = idx["sql"]
            if "geo_normalize" in isql or "offers_fts" in isql:
                continue
            ddl = isql.replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS ", 1)
            ddl = ddl.replace("CREATE UNIQUE INDEX ", "CREATE UNIQUE INDEX IF NOT EXISTS ", 1)
            try:
                turso.execute(ddl)
            except Exception:
                pass
    finally:
        src.close()


def main() -> int:
    parser = argparse.ArgumentParser(description="Migre prospects.db et network.db vers Turso")
    parser.add_argument(
        "--url",
        default=os.getenv("TURSO_DATABASE_URL") or _load_env_var("TURSO_DATABASE_URL") or "libsql://prospections-wizyx.aws-eu-west-1.turso.io",
    )
    parser.add_argument(
        "--token",
        default=os.getenv("TURSO_AUTH_TOKEN") or _load_env_var("TURSO_AUTH_TOKEN"),
    )
    args = parser.parse_args()
    if not args.token:
        print("Erreur : renseigne --token <TURSO_AUTH_TOKEN> ou TURSO_AUTH_TOKEN dans .env", file=sys.stderr)
        return 1

    turso = storage.TursoConnection(args.url, args.token, timeout=30.0)
    migrate_db(storage.PROSPECTS_DB, turso)
    migrate_db(storage.NETWORK_DB, turso)

    # Migrer aussi les réglages, alertes, recommandations et abonnements push vers app_state
    turso.execute(
        "CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)"
    )
    now_iso = datetime.now(timezone.utc).isoformat(timespec="seconds")
    state_files = {
        "user_settings": storage.DATA_DIR / "user_settings.json",
        "recommendations": storage.DATA_DIR / "recommendations.json",
        "sources_health": storage.DATA_DIR / "sources_health.json",
        "push_subscriptions": storage.DATA_DIR / "web_push_subscriptions.json",
    }
    for key, fpath in state_files.items():
        if not fpath.is_file():
            continue
        try:
            data = json.loads(fpath.read_text(encoding="utf-8"))
        except Exception:
            continue
        turso.execute(
            "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) "
            "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
            (key, json.dumps(data, ensure_ascii=False), now_iso),
        )
        print(f"[app_state] {key} migré")

    print("Migration Turso terminée.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
