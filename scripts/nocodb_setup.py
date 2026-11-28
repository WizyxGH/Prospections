"""Crée la table de suivi des prospects dans NocoDB, puis y importe les prospects déjà trouvés.

Pré-requis dans .env :
    NOCODB_TOKEN=...       (Team & Settings -> API Tokens)
    NOCODB_BASE_ID=p...    (identifiant de la base, visible dans l'URL : .../#/w.../p.../...)

Usage :
    python nocodb_setup.py
"""
import os
import sqlite3
from pathlib import Path
from typing import Optional

import requests
from dotenv import load_dotenv, set_key

load_dotenv()

NOCODB_URL = os.getenv("NOCODB_URL", "https://app.nocodb.com").rstrip("/")
TOKEN = os.getenv("NOCODB_TOKEN")
BASE_ID = os.getenv("NOCODB_BASE_ID")
ENV_FILE = Path(".env")

STATUSES = [
    "à contacter", "email envoyé", "relance 1", "relance 2", "a répondu",
    "rendez-vous", "proposition envoyée", "client", "pas intéressé",
]
URL_FIELDS = {"website", "linkedin", "linkedin_url"}
PHONE_FIELDS = {"phones"}
CHECKBOX_FIELDS = {"https", "mobile_ready"}
DATE_FIELDS = {"created", "connected_on", "last_interaction", "next_action_at"}
DATETIME_FIELDS = {"updated_at"}
NUMBERS = {"score", "age_years", "copyright_year", "relances", "messages", "comments", "reactions"}
LONG_TEXT = {"address", "decision_makers", "icebreaker", "email_1", "relance_1", "relance_2", "linkedin_message", "notes", "why", "referral_message", "referral_ask"}


def column(name: str) -> dict:
    if name == "status":
        return {
            "column_name": name, "title": name, "uidt": "SingleSelect",
            "colOptions": {"options": [{"title": status} for status in STATUSES]},
        }
    if name in URL_FIELDS:
        uidt = "URL"
    elif name in PHONE_FIELDS:
        uidt = "PhoneNumber"
    elif name in CHECKBOX_FIELDS:
        uidt = "Checkbox"
    elif name in DATE_FIELDS:
        uidt = "Date"
    elif name in DATETIME_FIELDS:
        uidt = "DateTime"
    elif name in NUMBERS:
        uidt = "Number"
    elif name in LONG_TEXT:
        uidt = "LongText"
    else:
        uidt = "SingleLineText"
    return {"column_name": name, "title": name, "uidt": uidt}


def main():
    if not TOKEN or not BASE_ID:
        raise SystemExit("Ajoute NOCODB_TOKEN et NOCODB_BASE_ID dans .env, puis relance.")

    # Import tardif : prospect.py lit NOCODB_TABLE_ID au chargement
    import prospect

    headers = {"xc-token": TOKEN}
    table_id = os.getenv("NOCODB_TABLE_ID")
    if not table_id:
        # Table déjà créée à la main (import CSV) : on la réutilise
        response = requests.get(f"{NOCODB_URL}/api/v2/meta/bases/{BASE_ID}/tables", headers=headers, timeout=30)
        if response.ok:
            for table in response.json().get("list", []):
                meta = requests.get(f"{NOCODB_URL}/api/v2/meta/tables/{table['id']}", headers=headers, timeout=30)
                titles = {c.get("title") for c in meta.json().get("columns", [])} if meta.ok else set()
                if "siren" in titles:
                    table_id = table["id"]
                    set_key(str(ENV_FILE), "NOCODB_TABLE_ID", table_id)
                    print(f"Table existante « {table.get('title')} » trouvée ({table_id}), identifiant enregistré dans .env")
                    break
    if not table_id:
        columns = [column(name) for name in ["name", "siren", "status", "notes"] + [
            c for c in prospect.COLUMNS if c not in ("name", "siren")
        ]]
        response = requests.post(
            f"{NOCODB_URL}/api/v2/meta/bases/{BASE_ID}/tables",
            headers=headers,
            json={"table_name": "prospects", "title": "Prospects", "columns": columns},
            timeout=30,
        )
        if not response.ok:
            raise SystemExit(
                f"Création de la table impossible ({response.status_code}) : {response.text[:300]}\n"
                "Crée la table en important prospects_nocodb.csv dans NocoDB, puis relance ce script."
            )
        table_id = response.json()["id"]
        set_key(str(ENV_FILE), "NOCODB_TABLE_ID", table_id)
        print(f"Table « Prospects » créée ({table_id}), identifiant enregistré dans .env")

    prospect.NOCODB_TOKEN, prospect.NOCODB_TABLE_ID = TOKEN, table_id
    if not prospect.DB_PATH.exists():
        print("Aucun prospect local : lance d'abord python prospect.py --departements 06 --max 50")
        return
    conn = sqlite3.connect(prospect.DB_PATH)
    conn.row_factory = sqlite3.Row
    rows = [dict(row) for row in conn.execute("SELECT * FROM prospects ORDER BY score DESC")]
    conn.close()
    existing = [{c: row.get(c) for c in prospect.COLUMNS} for row in rows]
    print(f"{prospect.sync_nocodb(existing)} prospects importés dans NocoDB")

    # Tableau « Réseau » : indépendant, pour ne pas mélanger prospects froids et contacts LinkedIn.
    import network

    network.NOCODB_TOKEN = TOKEN
    network.NOCODB_NETWORK_TABLE_ID = create_network_table() or os.getenv("NOCODB_NETWORK_TABLE_ID")
    if not network.NOCODB_NETWORK_TABLE_ID:
        print("Table « Réseau » : importer reseau.csv dans NocoDB (Import → CSV) puis relancer ce script.")
        return
    if not network.DB_PATH.exists():
        print("Aucun contact local : lance d'abord python network.py --archive linkedin_export")
        return
    conn = sqlite3.connect(network.DB_PATH)
    conn.row_factory = sqlite3.Row
    contacts = [dict(row) for row in conn.execute("SELECT * FROM network ORDER BY score DESC")]
    conn.close()
    print(f"{network.sync_nocodb(contacts)} contacts du réseau importés dans NocoDB")


def create_network_table() -> Optional[str]:
    """Crée la table « Réseau » (ou repère une table existante ayant la colonne linkedin_url)."""
    import network

    headers = {"xc-token": TOKEN}
    if not BASE_ID:
        return None
    response = requests.get(f"{NOCODB_URL}/api/v2/meta/bases/{BASE_ID}/tables", headers=headers, timeout=30)
    if response.ok:
        for table in response.json().get("list", []):
            meta = requests.get(f"{NOCODB_URL}/api/v2/meta/tables/{table['id']}", headers=headers, timeout=30)
            titles = {c.get("title") for c in meta.json().get("columns", [])} if meta.ok else set()
            if "linkedin_url" in titles:
                set_key(str(ENV_FILE), "NOCODB_NETWORK_TABLE_ID", table["id"])
                print(f"Table « Réseau » déjà présente ({table['id']}), identifiant enregistré dans .env")
                return table["id"]
    return network.create_nocodb_table()


if __name__ == "__main__":
    main()
