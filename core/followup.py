"""Mécanique de relance, partagée par le réseau LinkedIn et les prospects à froid.

Le tableau NocoDB fait foi : c'est là que le statut est saisi. Le code ne fait que
calculer ce qui est dû aujourd'hui, choisir le bon message et programmer la prochaine
date. Les deux flux ne diffèrent que par leurs colonnes et leurs statuts, décrits dans
config/icp.yaml — pas ici.
"""
from datetime import date, timedelta
from typing import Dict, List, Optional

import requests
import sqlite3

import storage

from icp import CLOSED_STATUSES, FOLLOWUP_COLUMNS, followup_steps

STEPS_BY_SCOPE = {scope: followup_steps(scope) for scope in ("reseau", "prospects")}


def parse_date(value) -> Optional[date]:
    """Lit une date NocoDB ou ISO ; renvoie None si la valeur est vide ou illisible."""
    text = str(value or "").strip()
    if not text:
        return None
    try:
        return date.fromisoformat(text[:10])
    except ValueError:
        return None


def as_int(value) -> int:
    """Lit un nombre venu de SQLite ou de NocoDB sans planter sur une chaîne vide."""
    try:
        return int(value or 0)
    except (TypeError, ValueError):
        return 0


def due(rows: List[Dict[str, object]], scope: str, today: Optional[date] = None) -> List[Dict[str, object]]:
    """Lignes à écrire aujourd'hui, avec le message correspondant à leur statut.

    On s'arrête après la deuxième relance : au-delà, c'est du spam.
    """
    steps = STEPS_BY_SCOPE[scope]
    today = today or date.today()
    due_rows = []
    for row in rows:
        status = str(row.get("status") or "").strip()
        if status in CLOSED_STATUSES or status not in steps:
            continue
        scheduled = parse_date(row.get("next_action_at"))
        if scheduled and scheduled > today:
            continue
        step = steps[status]
        due_rows.append({
            **row,
            "status": status,
            "relances": as_int(row.get("relances")),
            "message": row.get(step["colonne"]) or row.get(steps["premier"]["colonne"]) or "",
            "overdue": bool(scheduled and (today - scheduled).days >= 1),
            "days_late": (today - scheduled).days if scheduled else 0,
            "etape": step["etape"],
            "libelle": step["libelle"],
        })
    # Les relances en retard d'abord, puis les premiers messages, par score décroissant.
    due_rows.sort(key=lambda r: (-r["relances"], not r["overdue"], -(r.get("score") or 0)))
    return due_rows


def label(row: Dict[str, object], scope: str) -> str:
    """Ce qu'on envoie maintenant, d'après le statut réel — pas d'après un compteur qui peut mentir."""
    return STEPS_BY_SCOPE[scope].get(str(row.get("status") or "").strip(), {}).get("libelle", "message")


def payloads(rows: List[Dict[str, object]], scope: str, today: Optional[date] = None) -> List[Dict[str, object]]:
    """Champs NocoDB à patcher après un envoi réel : statut suivant et date de la relance suivante."""
    steps = STEPS_BY_SCOPE[scope]
    today = today or date.today()
    out = []
    for row in rows:
        status = str(row.get("status") or "").strip()
        if status not in steps:
            continue
        relances = as_int(row.get("relances")) + 1
        days = steps[status]["jours"]
        out.append({
            "Id": row["Id"],
            "relances": relances,
            "status": f"relance {relances}",
            "next_action_at": (today + timedelta(days=days)).isoformat() if days else "",
        })
    return out


def next_steps_text(scope: str) -> str:
    """Rappel du rythme, pour ne pas avoir à le lire dans le code."""
    steps = STEPS_BY_SCOPE[scope]
    return " puis ".join(
        step["libelle"] for status, step in sorted(steps.items(), key=lambda item: item[1]["etape"])
        if step["jours"]
    )


def local_schema(db_path, table: str, key: str, columns: List[str]) -> None:
    """Crée la table locale si besoin et ajoute les colonnes manquantes.

    Inclut toujours les colonnes de pilotage des relances (`next_action_at`, `relances`) :
    sans elles, la base ne peut pas dire quand un contact doit être relancé. Elles ne font
    pas partie de `columns` : ce sont les données saisies, jamais écrites par le script.
    """
    extra = list(FOLLOWUP_COLUMNS) + [
        "status TEXT DEFAULT 'à contacter'", "notes TEXT DEFAULT ''",
    ]
    conn = storage.connect(db_path)
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute(
        f"CREATE TABLE IF NOT EXISTS {table} ({', '.join(columns)}, {', '.join(extra)}, "
        f"PRIMARY KEY ({key}))"
    )
    existing = {row[1] for row in conn.execute(f"PRAGMA table_info({table})")}
    for column in list(columns) + extra:
        name = column.split()[0]
        if name not in existing:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column}")

    # Index de performance pour les tris et filtres fréquents
    conn.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_score ON {table}(score DESC)")
    conn.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_status ON {table}(status)")
    if "city" in existing or any(c.startswith("city") for c in columns):
        conn.execute(f"CREATE INDEX IF NOT EXISTS idx_{table}_city ON {table}(city)")

    conn.commit()
    conn.close()


def nocodb_schema(url: str, token: str, table_id: str, spec: Dict[str, dict]) -> List[str]:
    """Ajoute à la table NocoDB les colonnes de pilotage manquantes. Renvoie celles ajoutées.

    Évite d'avoir à les créer à la main dans l'interface NocoDB : sans elles, aucune relance.
    """
    headers = {"xc-token": token}
    meta = requests.get(f"{url}/api/v2/meta/tables/{table_id}", headers=headers, timeout=30)
    meta.raise_for_status()
    present = {c.get("title") for c in meta.json().get("columns", []) if c.get("title")}
    missing = [name for name in spec if name not in present]
    if not missing:
        return []
    response = requests.post(
        f"{url}/api/v2/meta/tables/{table_id}/columns",
        headers=headers,
        json={"columns": [spec[name] for name in missing]},
        timeout=30,
    )
    response.raise_for_status()
    return missing


def date_column(name: str) -> dict:
    """Colonne NocoDB de pilotage des relances."""
    return {"column_name": name, "title": name, "uidt": "Date" if name == "next_action_at" else "Number"}


__all__ = [
    "CLOSED_STATUSES", "FOLLOWUP_COLUMNS", "STEPS_BY_SCOPE",
    "as_int", "date_column", "due", "label", "local_schema", "next_steps_text",
    "nocodb_schema", "parse_date", "payloads",
]