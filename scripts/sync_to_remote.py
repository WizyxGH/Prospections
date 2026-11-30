"""Synchronise les bases SQLite et réglages locaux vers le backend Render.

Usage :
    python scripts/sync_to_remote.py --token <SYNC_TOKEN>
    python scripts/sync_to_remote.py --url https://prospections.onrender.com --token <SYNC_TOKEN>
"""
import argparse
import io
import json
import os
import sys
import tarfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR))

import storage  # noqa: E402


def _load_env_token() -> str:
    env_file = ROOT_DIR / ".env"
    if not env_file.is_file():
        return ""
    for line in env_file.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        if k.strip() == "SYNC_TOKEN":
            return v.strip().strip('"').strip("'")
    return ""


def build_archive() -> tuple[bytes, list[str]]:
    candidates: list[tuple[str, Path]] = [
        ("prospects.db", storage.PROSPECTS_DB),
        ("network.db", storage.NETWORK_DB),
        ("data/company_domains.json", storage.DATA_DIR / "company_domains.json"),
        ("data/last_auto_scrape.json", storage.DATA_DIR / "last_auto_scrape.json"),
        ("data/recommendations.json", storage.DATA_DIR / "recommendations.json"),
        ("data/scraping_quota.json", storage.DATA_DIR / "scraping_quota.json"),
        ("data/user_settings.json", storage.DATA_DIR / "user_settings.json"),
    ]
    buf = io.BytesIO()
    included: list[str] = []
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for arcname, path in candidates:
            if path.is_file():
                tar.add(path, arcname=arcname)
                included.append(arcname)
    return buf.getvalue(), included


def main() -> int:
    parser = argparse.ArgumentParser(description="Synchronise les données locales vers Render")
    parser.add_argument("--url", default=os.getenv("REMOTE_API_URL", "https://prospections.onrender.com"))
    parser.add_argument("--token", default=os.getenv("SYNC_TOKEN") or _load_env_token())
    args = parser.parse_args()

    if not args.token:
        print("Erreur : renseigne --token <SYNC_TOKEN> ou SYNC_TOKEN dans .env", file=sys.stderr)
        return 1

    payload, included = build_archive()
    if not included:
        print("Aucun fichier local à synchroniser.", file=sys.stderr)
        return 1

    size_mb = len(payload) / (1024 * 1024)
    print(f"Archive prête ({size_mb:.2f} Mo) : {', '.join(included)}")
    endpoint = args.url.rstrip("/") + "/api/admin/sync"
    req = urllib.request.Request(
        endpoint,
        data=payload,
        method="POST",
        headers={
            "Authorization": f"Bearer {args.token}",
            "Content-Type": "application/gzip",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            result = json.loads(resp.read().decode("utf-8"))
            print("Synchro réussie :", json.dumps(result, ensure_ascii=False))
            return 0
    except urllib.error.HTTPError as exc:
        body = exc.read().decode("utf-8", errors="ignore")
        print(f"Erreur HTTP {exc.code} : {body}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"Échec de la synchro : {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
