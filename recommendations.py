"""Module de gestion des préférences de recommandation et d'exclusion des offres.

Permet à l'utilisateur de marquer « Je ne suis pas intéressé » sur une offre
afin d'affiner l'algorithme de scoring et d'exclure les critères indésirables.
Gère la persistance dans data/recommendations.json et la synchronisation avec SQLite.
"""

from __future__ import annotations
import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, List

DATA_DIR = Path(__file__).resolve().parent / "data"
REC_FILE = DATA_DIR / "recommendations.json"
SETTINGS_FILE = DATA_DIR / "user_settings.json"
PROSPECTS_DB = Path(__file__).resolve().parent / "prospects.db"


def _ensure_files():
    if not DATA_DIR.exists():
        DATA_DIR.mkdir(parents=True, exist_ok=True)
    if not REC_FILE.exists():
        initial = {
            "disliked_companies": [],
            "disliked_keywords": [],
            "disliked_categories": [],
            "dismissed_offers": []
        }
        with open(REC_FILE, "w", encoding="utf-8") as f:
            json.dump(initial, f, indent=2, ensure_ascii=False)
    if not SETTINGS_FILE.exists():
        initial_settings = {
            "notifications": {
                "push_enabled": False,
                "min_score": 70,
                "alert_frequency": "instant",
                "sound_enabled": True
            }
        }
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(initial_settings, f, indent=2, ensure_ascii=False)


def get_recommendations() -> Dict[str, Any]:
    _ensure_files()
    try:
        with open(REC_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"disliked_companies": [], "disliked_keywords": [], "disliked_categories": [], "dismissed_offers": []}


def save_recommendations(data: Dict[str, Any]):
    _ensure_files()
    try:
        with open(REC_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
    except Exception:
        pass


def dismiss_offer(url: str, title: str = "", company: str = "", category: str = "", keyword: str = "") -> bool:
    """Marque une offre comme non souhaitée et enrichit les critères de recommandation."""
    data = get_recommendations()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Mémoriser l'offre rejetée
    existing_urls = {o.get("url") for o in data["dismissed_offers"]}
    if url not in existing_urls:
        data["dismissed_offers"].append({
            "url": url,
            "title": title or "Offre",
            "company": company or "Entreprise",
            "category": category,
            "dismissed_at": now_iso
        })

    # Si une entreprise spécifique est rejetée, l'ajouter aux entreprises exclues si pertinent
    clean_comp = (company or "").strip()
    if clean_comp and clean_comp.lower() not in ("entreprise", "confidentiel", "recrutement"):
        if clean_comp not in data["disliked_companies"]:
            data["disliked_companies"].append(clean_comp)

    # Mot-clé indésirable spécifique
    clean_kw = (keyword or "").strip().lower()
    if clean_kw and clean_kw not in data["disliked_keywords"]:
        data["disliked_keywords"].append(clean_kw)

    save_recommendations(data)

    # Mettre à jour le statut dans prospects.db
    if PROSPECTS_DB.exists() and url:
        try:
            conn = sqlite3.connect(PROSPECTS_DB)
            conn.execute("UPDATE offers SET status = 'rejeté' WHERE url = ?", (url,))
            conn.commit()
            conn.close()
        except Exception:
            pass

    return True


def restore_offer(url: str) -> bool:
    """Restaure une offre rejetée dans le flux principal."""
    data = get_recommendations()
    data["dismissed_offers"] = [o for o in data.get("dismissed_offers", []) if o.get("url") != url]
    save_recommendations(data)

    if PROSPECTS_DB.exists() and url:
        try:
            conn = sqlite3.connect(PROSPECTS_DB)
            conn.execute("UPDATE offers SET status = 'nouveau' WHERE url = ?", (url,))
            conn.commit()
            conn.close()
        except Exception:
            pass

    return True


def unblock_company(company: str) -> bool:
    data = get_recommendations()
    data["disliked_companies"] = [c for c in data.get("disliked_companies", []) if c.lower() != company.lower()]
    save_recommendations(data)
    return True


def unblock_keyword(keyword: str) -> bool:
    data = get_recommendations()
    data["disliked_keywords"] = [k for k in data.get("disliked_keywords", []) if k.lower() != keyword.lower()]
    save_recommendations(data)
    return True


def reset_recommendations() -> bool:
    """Remet à zéro tous les critères d'exclusion et restaure les offres rejetées."""
    data = {
        "disliked_companies": [],
        "disliked_keywords": [],
        "disliked_categories": [],
        "dismissed_offers": []
    }
    save_recommendations(data)

    if PROSPECTS_DB.exists():
        try:
            conn = sqlite3.connect(PROSPECTS_DB)
            conn.execute("UPDATE offers SET status = 'nouveau' WHERE status = 'rejeté'")
            conn.commit()
            conn.close()
        except Exception:
            pass

    return True


def get_user_settings() -> Dict[str, Any]:
    _ensure_files()
    try:
        with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {"notifications": {"push_enabled": False, "min_score": 70, "alert_frequency": "instant", "sound_enabled": True}}


def save_user_settings(settings: Dict[str, Any]) -> bool:
    _ensure_files()
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(settings, f, indent=2, ensure_ascii=False)
        return True
    except Exception:
        return False
