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


def compute_penalty(company: str = "", title: str = "", metier: str = "", summary: str = "") -> int:
    """Calcule la pénalité de score (0-100) selon les entreprises et critères exclus."""
    data = get_recommendations()
    penalty = 0
    clean_comp = (company or "").strip().lower()

    if clean_comp and clean_comp not in ("entreprise", "confidentiel"):
        for dc in data.get("disliked_companies", []):
            dc_clean = dc.strip().lower()
            if dc_clean and (dc_clean == clean_comp or dc_clean in clean_comp or clean_comp in dc_clean):
                penalty += 45
                break

    clean_cat = (metier or "").strip().lower()
    if clean_cat:
        for cat in data.get("disliked_categories", []):
            if cat and cat.lower() in clean_cat:
                penalty += 25
                break

    text = f"{title} {summary}".lower()
    kw_penalty = 0
    for kw in data.get("disliked_keywords", []):
        kw_clean = kw.strip().lower()
        if kw_clean and kw_clean in text:
            kw_penalty += 15
    penalty += min(kw_penalty, 40)

    return penalty


def apply_recommendations_to_offer(offer: dict) -> dict:
    """Ajuste dynamiquement le score d'une offre selon les exclusions et préférences utilisateur."""
    penalty = compute_penalty(
        company=offer.get("company", ""),
        title=offer.get("title", ""),
        metier=offer.get("metier", ""),
        summary=offer.get("summary", "")
    )
    if penalty > 0:
        base_score = offer.get("score", 0)
        offer["score"] = max(0, min(100, base_score - penalty))
        offer["score_penalty"] = penalty
    return offer


def apply_recommendations_to_prospect(prospect: dict) -> dict:
    """Ajuste le score d'un prospect si l'entreprise a été marquée comme non souhaitée."""
    data = get_recommendations()
    clean_name = (prospect.get("name", "") or "").strip().lower()
    penalty = 0
    for dc in data.get("disliked_companies", []):
        dc_clean = dc.strip().lower()
        if dc_clean and (dc_clean == clean_name or dc_clean in clean_name or clean_name in dc_clean):
            penalty += 35
            break
    if penalty > 0:
        base_score = prospect.get("score", 0)
        prospect["score"] = max(0, min(100, base_score - penalty))
        prospect["score_penalty"] = penalty
    return prospect


def dismiss_offer(url: str, title: str = "", company: str = "", category: str = "", keyword: str = "") -> bool:
    """Marque une offre comme non souhaitée, écarte l'offre et pénalise les profils similaires."""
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

    # Mettre à jour le statut et pénaliser les scores dans prospects.db
    if PROSPECTS_DB.exists():
        try:
            conn = sqlite3.connect(PROSPECTS_DB)
            if url:
                conn.execute("UPDATE offers SET status = 'rejeté', score = 0 WHERE url = ?", (url,))
            if clean_comp and clean_comp.lower() not in ("entreprise", "confidentiel", "recrutement"):
                # Pénaliser les autres offres de la même entreprise (-45 points)
                conn.execute(
                    "UPDATE offers SET score = MAX(0, score - 45) WHERE LOWER(company) = LOWER(?) AND status != 'rejeté'",
                    (clean_comp,)
                )
                # Pénaliser également l'entreprise correspondante dans le CRM (-35 points)
                conn.execute(
                    "UPDATE prospects SET score = MAX(0, score - 35) WHERE LOWER(name) LIKE ? OR LOWER(name) = LOWER(?)",
                    (f"%{clean_comp}%", clean_comp)
                )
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
            conn.execute("UPDATE offers SET status = 'nouveau', score = 65 WHERE url = ?", (url,))
            conn.commit()
            conn.close()
        except Exception:
            pass

    return True


def unblock_company(company: str) -> bool:
    data = get_recommendations()
    data["disliked_companies"] = [c for c in data.get("disliked_companies", []) if c.lower() != company.lower()]
    save_recommendations(data)

    # Restaurer le score de base pour l'entreprise
    if PROSPECTS_DB.exists() and company:
        try:
            conn = sqlite3.connect(PROSPECTS_DB)
            conn.execute(
                "UPDATE offers SET score = MIN(100, score + 45) WHERE LOWER(company) = LOWER(?) AND status != 'rejeté'",
                (company.strip(),)
            )
            conn.execute(
                "UPDATE prospects SET score = MIN(100, score + 35) WHERE LOWER(name) LIKE ? OR LOWER(name) = LOWER(?)",
                (f"%{company.strip()}%", company.strip())
            )
            conn.commit()
            conn.close()
        except Exception:
            pass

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


DEFAULT_PROFILE: Dict[str, Any] = {
    "target_roles": ["Product Designer", "UI/UX Designer", "Copywriter", "Social Media Manager"],
    "skills": ["Figma", "Design System", "UX Research", "Prototyping", "Copywriting"],
    "excluded_keywords": [],
    "experience_years": 4,
    "experience_level": "mid",
    "preferred_cities": ["Nice", "Pons", "Remote"],
    "preferred_contracts": ["freelance", "cdi"],
    "preferred_modes": ["remote", "hybrid", "onsite"],
    "target_tjm": 450,
    "target_salary": 42000,
    "pitch": "",
}


def get_user_settings() -> Dict[str, Any]:
    _ensure_files()
    default_payload: Dict[str, Any] = {
        "notifications": {"push_enabled": False, "min_score": 70, "alert_frequency": "instant", "sound_enabled": True},
        "profile": dict(DEFAULT_PROFILE),
        "alerts": [],
    }
    try:
        with open(SETTINGS_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            return default_payload
        data.setdefault("notifications", default_payload["notifications"])
        profile = dict(DEFAULT_PROFILE)
        profile.update(data.get("profile") or {})
        data["profile"] = profile
        if not isinstance(data.get("alerts"), list):
            data["alerts"] = []
        return data
    except Exception:
        return default_payload


def save_user_settings(settings: Dict[str, Any]) -> bool:
    _ensure_files()
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(settings, f, indent=2, ensure_ascii=False)
        return True
    except Exception:
        return False


def rescore_offers_from_profile(profile: Dict[str, Any]) -> int:
    """Recalcule la pertinence des offres en base selon le profil utilisateur sans dérive."""
    if not PROSPECTS_DB.exists():
        return 0

    roles = [r.strip().lower() for r in (profile.get("target_roles") or []) if str(r).strip()]
    skills = [s.strip().lower() for s in (profile.get("skills") or []) if str(s).strip()]
    excluded = [x.strip().lower() for x in (profile.get("excluded_keywords") or []) if str(x).strip()]
    cities = [c.strip().lower() for c in (profile.get("preferred_cities") or []) if str(c).strip()]
    contracts = [c.strip().lower() for c in (profile.get("preferred_contracts") or []) if str(c).strip()]
    modes = [m.strip().lower() for m in (profile.get("preferred_modes") or []) if str(m).strip()]

    recs = get_recommendations()
    disliked_companies = {c.lower() for c in recs.get("disliked_companies", []) if c}

    updated = 0
    try:
        conn = sqlite3.connect(PROSPECTS_DB)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("ALTER TABLE offers ADD COLUMN base_score INTEGER")
        except Exception:
            pass
        conn.execute("UPDATE offers SET base_score = score WHERE base_score IS NULL")

        rows = conn.execute(
            "SELECT url, title, company, location, remote, contract, offer_type, summary, base_score, status FROM offers WHERE status != 'rejeté'"
        ).fetchall()
        for row in rows:
            base = row["base_score"] if row["base_score"] is not None else 50
            title = (row["title"] or "").lower()
            summary = (row["summary"] or "").lower()
            text = f"{title} {summary}"
            loc = (row["location"] or "").lower()
            comp = (row["company"] or "").lower()
            contract = (row["contract"] or row["offer_type"] or "").lower()
            remote = (row["remote"] or "").lower()

            delta = 0
            if roles:
                if any(r in title for r in roles):
                    delta += 14
                elif any(r in summary for r in roles):
                    delta += 6
            if skills:
                matched_skills = sum(1 for s in skills if s in text)
                delta += min(matched_skills * 4, 16)
            if excluded and any(ex in text for ex in excluded):
                delta -= 35
            if cities:
                wants_remote = "remote" in cities or "télétravail" in cities
                if any(c in loc or c in title for c in cities if c not in ("remote", "télétravail")):
                    delta += 8
                elif wants_remote and ("full" in remote or "remote" in text or "télétravail" in text):
                    delta += 8
            if contracts:
                if any(ct in contract or ct in title for ct in contracts):
                    delta += 6
                else:
                    delta -= 8
            if modes:
                is_rem = "full" in remote or "full remote" in text or "100% remote" in text
                is_hyb = "partial" in remote or "hybride" in text
                offer_mode = "remote" if is_rem else "hybrid" if is_hyb else "onsite"
                if offer_mode in modes:
                    delta += 4
                else:
                    delta -= 8
            if comp in disliked_companies:
                delta -= 45

            new_score = max(0, min(100, int(base) + delta))
            conn.execute("UPDATE offers SET score = ? WHERE url = ?", (new_score, row["url"]))
            updated += 1

        conn.commit()
        conn.close()
    except Exception:
        return updated
    return updated
