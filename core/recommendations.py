"""Module de gestion des préférences de recommandation et d'exclusion des offres.

Permet à l'utilisateur de marquer « Je ne suis pas intéressé » sur une offre
afin d'affiner l'algorithme de scoring et d'exclure les critères indésirables.
Gère la persistance dans data/recommendations.json et la synchronisation avec SQLite.
"""

from __future__ import annotations
import json
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, List, Optional

import storage

DATA_DIR = storage.DATA_DIR
REC_FILE = DATA_DIR / "recommendations.json"
SETTINGS_FILE = DATA_DIR / "user_settings.json"
PROSPECTS_DB = storage.PROSPECTS_DB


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


_REC_CACHE: Dict[str, Any] = {"mtime": -1, "data": None}


def get_recommendations() -> Dict[str, Any]:
    if storage.is_turso_enabled():
        cloud = storage.get_app_state("recommendations")
        if isinstance(cloud, dict):
            return cloud
    _ensure_files()
    try:
        mtime = REC_FILE.stat().st_mtime_ns
        if _REC_CACHE["data"] is not None and _REC_CACHE["mtime"] == mtime:
            return dict(_REC_CACHE["data"])
        with open(REC_FILE, "r", encoding="utf-8") as f:
            data = json.load(f)
        _REC_CACHE["mtime"] = mtime
        _REC_CACHE["data"] = data
        return dict(data)
    except Exception:
        return {"disliked_companies": [], "disliked_keywords": [], "disliked_categories": [], "dismissed_offers": []}


def save_recommendations(data: Dict[str, Any]):
    if storage.is_turso_enabled():
        storage.set_app_state("recommendations", data)
        return
    _ensure_files()
    try:
        with open(REC_FILE, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
        _REC_CACHE["mtime"] = REC_FILE.stat().st_mtime_ns
        _REC_CACHE["data"] = data
    except Exception:
        _REC_CACHE["mtime"] = -1
        _REC_CACHE["data"] = None


def compute_penalty(company: str = "", title: str = "", metier: str = "", summary: str = "", data: Optional[Dict[str, Any]] = None) -> int:
    """Calcule la pénalité de score (0-100) selon les entreprises et critères exclus."""
    if data is None:
        data = get_recommendations()
    disliked_companies = data.get("disliked_companies") or ()
    disliked_categories = data.get("disliked_categories") or ()
    disliked_keywords = data.get("disliked_keywords") or ()
    if not (disliked_companies or disliked_categories or disliked_keywords):
        return 0
    penalty = 0
    clean_comp = (company or "").strip().lower()

    if clean_comp and clean_comp not in ("entreprise", "confidentiel"):
        for dc in disliked_companies:
            dc_clean = dc.strip().lower()
            if dc_clean and (dc_clean == clean_comp or dc_clean in clean_comp or clean_comp in dc_clean):
                penalty += 45
                break

    clean_cat = (metier or "").strip().lower()
    if clean_cat:
        for cat in disliked_categories:
            if cat and cat.lower() in clean_cat:
                penalty += 25
                break

    if disliked_keywords:
        text = f"{title} {summary}".lower()
        kw_penalty = 0
        for kw in disliked_keywords:
            kw_clean = kw.strip().lower()
            if kw_clean and kw_clean in text:
                kw_penalty += 15
        penalty += min(kw_penalty, 40)

    try:
        prof = get_user_settings().get("profile") or {}
        ex_comps = [str(x).strip().lower() for x in (prof.get("excluded_companies") or []) if str(x).strip()]
        if ex_comps:
            hay = f"{clean_comp} {title} {summary}".lower()
            if any(term in hay for term in ex_comps):
                penalty += 100 if prof.get("exclude_companies_completely") else 50
    except Exception:
        pass

    return penalty


def apply_recommendations_to_offer(offer: dict, data: Optional[Dict[str, Any]] = None) -> dict:
    """Ajuste dynamiquement le score d'une offre selon les exclusions et préférences utilisateur."""
    penalty = compute_penalty(
        company=offer.get("company", ""),
        title=offer.get("title", ""),
        metier=offer.get("metier", ""),
        summary=offer.get("summary", ""),
        data=data,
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


def dismiss_offer(url: str, title: str = "", company: str = "", category: str = "", keyword: str = "", block_company: bool = False, reason: str = "", reason_detail: str = "") -> bool:
    """Marque une offre comme non souhaitée sans bloquer l'employeur entier sauf si block_company=True."""
    data = get_recommendations()
    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Mémoriser l'offre rejetée
    existing_urls = {o.get("url") for o in data["dismissed_offers"]}
    if url not in existing_urls:
        entry = {
            "url": url,
            "title": title or "Offre",
            "company": company or "Entreprise",
            "category": category,
            "dismissed_at": now_iso,
        }
        if reason:
            entry["reason"] = reason
        if reason_detail:
            entry["reason_detail"] = reason_detail[:300]
        data["dismissed_offers"].append(entry)

    clean_comp = (company or "").strip()
    if block_company and clean_comp and clean_comp.lower() not in ("entreprise", "confidentiel", "recrutement"):
        if clean_comp not in data["disliked_companies"]:
            data["disliked_companies"].append(clean_comp)

    # Mot-clé indésirable spécifique
    clean_kw = (keyword or "").strip().lower()
    if clean_kw and clean_kw not in data["disliked_keywords"]:
        data["disliked_keywords"].append(clean_kw)

    save_recommendations(data)

    # Mettre à jour le statut de cette offre dans prospects.db
    if storage.db_exists(PROSPECTS_DB):
        try:
            conn = storage.connect(PROSPECTS_DB)
            if url:
                conn.execute("UPDATE offers SET status = 'rejeté', score = 0 WHERE url = ?", (url,))
            if block_company and clean_comp and clean_comp.lower() not in ("entreprise", "confidentiel", "recrutement"):
                conn.execute(
                    "UPDATE offers SET score = MAX(0, score - 45) WHERE LOWER(company) = LOWER(?) AND status != 'rejeté'",
                    (clean_comp,)
                )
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

    if storage.db_exists(PROSPECTS_DB) and url:
        try:
            conn = storage.connect(PROSPECTS_DB)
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
    if storage.db_exists(PROSPECTS_DB) and company:
        try:
            conn = storage.connect(PROSPECTS_DB)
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

    if storage.db_exists(PROSPECTS_DB):
        try:
            conn = storage.connect(PROSPECTS_DB)
            conn.execute("UPDATE offers SET status = 'nouveau' WHERE status = 'rejeté'")
            conn.commit()
            conn.close()
        except Exception:
            pass

    return True


DEFAULT_PROFILE: Dict[str, Any] = {
    "education_level": "bac_3",
    "diplomas": [],
    "licenses": [],
    "languages": ["Français"],
    "language_levels": {"Français": "Natif"},
    "skills": [],
    "certifications": [],
    "has_portfolio": False,
    "excluded_keywords": [],
    "excluded_companies": [],
    "exclude_companies_completely": False,
    "experience_years": 0,
    "experience_level": "mid",
    "pitch": "",
}


def get_user_settings() -> Dict[str, Any]:
    default_payload: Dict[str, Any] = {
        "notifications": {"push_enabled": False, "min_score": 70, "alert_frequency": "instant", "sound_enabled": True},
        "profile": dict(DEFAULT_PROFILE),
        "alerts": [],
    }
    if storage.is_turso_enabled():
        data = storage.get_app_state("user_settings")
        if isinstance(data, dict):
            data.setdefault("notifications", default_payload["notifications"])
            profile = dict(DEFAULT_PROFILE)
            profile.update(data.get("profile") or {})
            data["profile"] = profile
            if not isinstance(data.get("alerts"), list):
                data["alerts"] = []
            return data
        return default_payload
    _ensure_files()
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
    if storage.is_turso_enabled():
        return storage.set_app_state("user_settings", settings)
    _ensure_files()
    try:
        with open(SETTINGS_FILE, "w", encoding="utf-8") as f:
            json.dump(settings, f, indent=2, ensure_ascii=False)
        return True
    except Exception:
        return False


def rescore_offers_from_profile(profile: Dict[str, Any]) -> int:
    """Recalcule la pertinence des offres selon les diplômes, permis, langues et compétences du profil."""
    if not storage.db_exists(PROSPECTS_DB):
        return 0

    edu_rank = {"sans_diplome": 0, "cap_bep": 1, "bac": 2, "bac_2": 3, "bac_3": 4, "bac_5": 5}
    user_edu = edu_rank.get(str(profile.get("education_level") or "bac_3"), 4)
    diplomas = [d.strip().lower() for d in (profile.get("diplomas") or []) if str(d).strip()]
    licenses = [l.strip().lower() for l in (profile.get("licenses") or []) if str(l).strip()]
    languages = [lg.strip().lower() for lg in (profile.get("languages") or []) if str(lg).strip()]
    skills = [s.strip().lower() for s in (profile.get("skills") or []) if str(s).strip()]
    certs = [c.strip().lower() for c in (profile.get("certifications") or []) if str(c).strip()]
    excluded = [x.strip().lower() for x in (profile.get("excluded_keywords") or []) if str(x).strip()]
    excluded_companies = [x.strip().lower() for x in (profile.get("excluded_companies") or []) if str(x).strip()]
    exclude_completely = bool(profile.get("exclude_companies_completely"))
    has_portfolio = bool(profile.get("has_portfolio", True))
    has_permis_b = any("permis b" in l or "véhicul" in l or "vehicul" in l for l in licenses)
    lang_level_rank = {"a1": 1, "a2": 2, "b1": 3, "b2": 4, "c1": 5, "c2": 6, "natif": 7, "native": 7, "maternelle": 7}
    raw_lang_levels = profile.get("language_levels") or {}
    user_lang_ranks: Dict[str, int] = {}
    for lg in languages:
        base_lg = lg.split("(")[0].strip()
        lvl_str = str(raw_lang_levels.get(base_lg) or raw_lang_levels.get(base_lg.capitalize()) or "").strip().lower()
        if not lvl_str and "(" in lg:
            lvl_str = lg.split("(", 1)[1].rstrip(")").strip().lower()
        user_lang_ranks[base_lg] = lang_level_rank.get(lvl_str, 7 if "français" in base_lg or "francais" in base_lg else 4)
    speaks_english = "anglais" in user_lang_ranks or "english" in user_lang_ranks
    english_rank = user_lang_ranks.get("anglais", user_lang_ranks.get("english", 0))
    profile_domain_text = " ".join([*diplomas, *skills, *certs, str(profile.get("pitch") or "").lower()])
    has_profile_domain_info = bool(diplomas or skills)

    _SPECIALIZED_DIPLOMA_DOMAINS = (
        (r"(?:formation|dipl[oô]me|bts|dut|licence|master|bac\s*\+\s*[2-5])[^.\n]{0,60}\b(?:comptabilit[eé]|compta|gestion|finance|audit|cgo|dcg|dscg|cca)\b|\b(?:bts\s+cgo|dcg|dscg|master\s+cca)\b",
         r"comptabilit|compta|finance|audit|gestion|cgo|dcg|dscg|cca"),
        (r"(?:formation|dipl[oô]me|licence|master|bac\s*\+\s*[2-5])[^.\n]{0,60}\b(?:droit|juridique|notariat|avocat|djce|crfpa)\b|\b(?:master\s+droit|djce|crfpa|capa)\b",
         r"droit|juridique|notariat|avocat|djce|crfpa|capa"),
        (r"(?:formation|dipl[oô]me|master|doctorat)[^.\n]{0,60}\b(?:m[eé]decine|pharmacie|infirmier|soins|kin[eé]sith[eé]rapie|sage-femme|ifsi)\b|\b(?:dipl[oô]me\s+d['’][eé]tat\s+infirmier|ifsi)\b",
         r"m[eé]decin|pharma|infirmier|soins|kin[eé]|sage-femme|ifsi|sant[eé]"),
        (r"(?:formation|dipl[oô]me|master|bac\s*\+\s*5)[^.\n]{0,60}\b(?:architecture|dplg|hmonp)\b|\b(?:architecte\s+(?:dplg|hmonp)|dipl[oô]me\s+d['’]architecte)\b",
         r"architect|dplg|hmonp"),
        (r"(?:formation|dipl[oô]me|bts|dut|licence|master|ing[eé]nieur)[^.\n]{0,60}\b(?:g[eé]nie\s+civil|b[aâ]timent|travaux\s+publics|g[eé]om[eè]tre|cvc|g[eé]nie\s+climatique)\b",
         r"g[eé]nie\s+civil|b[aâ]timent|btp|travaux\s+publics|g[eé]om[eè]tre|cvc"),
        (r"(?:formation|dipl[oô]me|bts|dut|licence|master|bac\s*\+\s*[2-5])[^.\n]{0,60}\b(?:ressources\s+humaines|paie|\brh\b)\b",
         r"ressources\s+humaines|paie|\brh\b"),
        (r"(?:formation|dipl[oô]me|bts|dut|licence|master|ing[eé]nieur)[^.\n]{0,60}\b(?:informatique|g[eé]nie\s+logiciel|cybers[eé]curit[eé]|data\s+science)\b",
         r"informatique|logiciel|d[eé]velopp|cybers[eé]curit|data|ing[eé]nieur|miage|epitech|42"),
    )

    recs = get_recommendations()
    disliked_companies = {c.lower() for c in recs.get("disliked_companies", []) if c}

    updated = 0
    try:
        conn = storage.connect(PROSPECTS_DB)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("ALTER TABLE offers ADD COLUMN base_score INTEGER")
        except Exception:
            pass
        conn.execute("UPDATE offers SET base_score = score WHERE base_score IS NULL")

        rows = conn.execute(
            "SELECT url, title, company, contract, summary, education, certifications, experience_req, skills_req, details_snippet, base_score, status FROM offers WHERE status != 'rejeté'"
        ).fetchall()
        for row in rows:
            base = row["base_score"] if row["base_score"] is not None else 50
            title = (row["title"] or "").lower()
            summary = (row["summary"] or "").lower()
            text = " ".join([
                title,
                summary,
                (row["education"] or "").lower(),
                (row["certifications"] or "").lower(),
                (row["experience_req"] or "").lower(),
                (row["skills_req"] or "").lower(),
                (row["details_snippet"] or "").lower(),
            ])
            comp = (row["company"] or "").lower()

            delta = 0
            # Compétences, diplômes, certifications
            all_keywords = skills + diplomas + certs
            if all_keywords:
                matched = sum(1 for kw in all_keywords if kw in text)
                delta += min(matched * 4, 16)

            # Exclusions
            if excluded and any(ex in text for ex in excluded):
                delta -= 35

            # Permis de conduire (spécifique ou générique)
            req_licenses = []
            for pat, lbl in (
                (r"\bpermis\s*(?:ce|ec)\b|super\s*poids\s*lourd", "permis ce"),
                (r"\bpermis\s*c1?\b|\bpermis\s*(?:pl|poids\s*lourds?)\b", "permis c"),
                (r"\bpermis\s*de\b", "permis de"),
                (r"\bpermis\s*d1?\b", "permis d"),
                (r"\bpermis\s*(?:be|eb)\b", "permis be"),
                (r"\bpermis\s*a[12]?\b|\bpermis\s*moto\b", "permis a"),
                (r"\bpermis\s*b\b", "permis b"),
            ):
                if re.search(pat, text):
                    req_licenses.append(lbl)
            if req_licenses:
                has_required = any(
                    any(req in l for l in licenses)
                    or (req == "permis b" and has_permis_b)
                    for req in req_licenses
                )
                delta += 5 if has_required else -25
            elif re.search(r"permis\s*(?:de\s+conduire\s*)?(?:obligatoire|exig[eé]|requis)|v[eé]hicul[eé]|v[eé]hicule\s+(?:de\s+(?:fonction|service|soci[eé]t[eé])|fourni)|\bitin[eé]rant(?:e|s)?\b", text):
                delta += 5 if has_permis_b else -25

            # Langues & niveaux (Anglais, Espagnol, Italien, Allemand)
            if re.search(r"anglais|english|fluent|bilingue|toeic|toefl", text):
                req_en_rank = 3
                if re.search(r"bilingue|c2|natif|native", text):
                    req_en_rank = 6
                elif re.search(r"courant|fluent|c1|professionnel|ma[îi]trise|toeic\s*(?:8\d\d|9\d\d)|toefl", text):
                    req_en_rank = 5
                elif re.search(r"\bb2\b|interm[eé]diaire\s+avanc[eé]|bon\s+niveau", text):
                    req_en_rank = 4
                elif re.search(r"\b(?:a1|a2)\b|notions|scolaire|d[eé]butant", text):
                    req_en_rank = 2
                if not speaks_english:
                    delta -= 20
                elif english_rank >= req_en_rank:
                    delta += 8 if req_en_rank >= 5 else 6
                elif english_rank + 1 == req_en_rank:
                    delta -= 6
                else:
                    delta -= 16

            for lg_name, lg_pat in (
                ("espagnol", r"\bespagnol\b|\bspanish\b"),
                ("italien", r"\bitalien\b|\bitalian\b"),
                ("allemand", r"\ballemand\b|\bgerman\b"),
            ):
                if re.search(lg_pat, text):
                    u_rank = user_lang_ranks.get(lg_name, 0)
                    req_lg_rank = 5 if re.search(rf"{lg_pat}[^.\n]{{0,35}}(?:courant|bilingue|c1|c2|fluent)", text) else 3
                    if u_rank >= req_lg_rank:
                        delta += 6
                    elif u_rank == 0 and re.search(rf"{lg_pat}[^.\n]{{0,35}}(?:exig[eé]|obligatoire|requis|imp[eé]ratif)", text):
                        delta -= 15

            # Niveau d'études (gère les fourchettes ex: "Bac+2 à Bac+5" -> niveau min requis = Bac+2)
            req_edu = 0
            if re.search(r"bac\s*\+\s*2|bts|dut|deug", text):
                req_edu = 3
            elif re.search(r"bac\s*\+\s*[34]|licence|bachelor", text):
                req_edu = 4
            elif re.search(r"bac\s*\+\s*5|master|ing[eé]nieur", text):
                req_edu = 5
            if req_edu == 5:
                delta += 5 if user_edu >= 5 else -15
            elif req_edu == 4:
                delta += 4 if user_edu >= 4 else -12
            elif req_edu == 3:
                delta += 3 if user_edu >= 3 else -10

            # Domaine de formation spécialisé (évite de valoriser un Bac+3 Design sur un Bac+3 Compta)
            if has_profile_domain_info:
                for req_dom_re, user_dom_re in _SPECIALIZED_DIPLOMA_DOMAINS:
                    if re.search(req_dom_re, text):
                        if re.search(user_dom_re, profile_domain_text):
                            delta += 6
                        else:
                            delta -= 25
                        break

            # Certifications réglementaires / obligatoires
            req_certs = []
            for pat, cert_key in (
                (r"\bccand\b", "ccand"),
                (r"\bacaced\b", "acaced"),
                (r"\bcaces\b", "caces"),
                (r"\bcqp\s*asa\b", "cqp asa"),
                (r"\bbnssa\b", "bnssa"),
                (r"\bfimo\b|\bfco\b", "fimo"),
                (r"\bhabilitation\s+[eé]lectrique\b", "habilitation"),
                (r"carte\s+professionnelle\s+(?:vtc|s[eé]curit[eé]|cnaps|agent\s+immobilier)", "carte professionnelle"),
                (r"agr[eé]ment\s+minist[eé]riel", "agrément ministériel"),
            ):
                if re.search(pat, text):
                    req_certs.append(cert_key)
            if not req_certs:
                m_cert = re.search(r"\bcertificat(?:ion)?\s+([a-z0-9àâäéèêëïîôöùûüç-]{2,30})\s+(?:obligatoire|exig[eé]e?|requise?)", text)
                if m_cert:
                    req_certs.append(m_cert.group(1).strip())
            if req_certs:
                has_req_cert = any(
                    any(rc in c for c in certs) or rc in profile_domain_text
                    for rc in req_certs
                )
                delta += 5 if has_req_cert else -30

            # Portfolio / Book
            if has_portfolio and re.search(r"portfolio|book", text):
                delta += 5

            if comp in disliked_companies:
                delta -= 45

            if excluded_companies and any(ex in comp or ex in text for ex in excluded_companies):
                delta -= 100 if exclude_completely else 50

            from sources.http import contract_stability_delta
            delta += contract_stability_delta(row["contract"] if "contract" in row.keys() else "", text)

            new_score = max(0, min(100, int(base) + delta))
            conn.execute("UPDATE offers SET score = ? WHERE url = ?", (new_score, row["url"]))
            updated += 1

        conn.commit()
    except Exception:
        return updated
    finally:
        try:
            conn.close()
        except Exception:
            pass
    return updated
