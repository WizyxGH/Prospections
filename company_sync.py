"""Synchronisation des employeurs détectés dans les annonces vers la base CRM (`prospects`)."""
import hashlib
import re
import sqlite3
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import requests

import geo
import storage

PROSPECTS_DB = storage.PROSPECTS_DB

_INTERMEDIARY_RE = re.compile(
    r"\b(int[ée]rim|temporaire|manpower|adecco|randstad|start\s*people|adwork|actual\s*group|"
    r"crit|synergie|proman|supplay|ras\s*int[ée]rim|partnaire|kelly|page\s*personnel|michael\s*page|"
    r"hays|fed\s|expectra|robert\s*half|adsearch|symbiose\s*emploi|iscod|studi|ecole|école|cfa|"
    r"cabinet\s+de\s+recrutement|recrutement|esn|ssii)\b",
    re.I,
)

_GENERIC_NAMES = {"", "entreprise", "confidentiel", "recrutement", "non précisé", "anonyme", "n/a"}

_NAF_SECTIONS = {
    "A": "Agriculture, sylviculture et pêche",
    "B": "Industries extractives",
    "C": "Industrie manufacturière",
    "D": "Énergie & environnement",
    "E": "Eau, assainissement & déchets",
    "F": "Construction & BTP",
    "G": "Commerce & distribution",
    "H": "Transports & logistique",
    "I": "Hôtellerie & restauration",
    "J": "Information & communication",
    "K": "Activités financières & assurance",
    "L": "Immobilier",
    "M": "Conseil, ingénierie & tech",
    "N": "Services administratifs & soutien",
    "O": "Administration publique",
    "P": "Enseignement & formation",
    "Q": "Santé & action sociale",
    "R": "Arts, spectacles & loisirs",
    "S": "Autres activités de services",
    "T": "Services aux ménages",
    "U": "Organismes internationaux",
}

_SIZE_LABELS = {
    "00": "0 sal.",
    "01": "1–2 sal.",
    "02": "3–5 sal.",
    "03": "6–9 sal.",
    "11": "10–19 sal.",
    "12": "20–49 sal.",
    "21": "50–99 sal.",
    "22": "100–199 sal.",
    "31": "200–249 sal.",
    "32": "250–499 sal.",
    "41": "500–999 sal.",
    "42": "1 000–1 999 sal.",
    "51": "2 000–4 999 sal.",
    "52": "5 000–9 999 sal.",
    "53": "10 000+ sal.",
}

_DEPT_HINTS = {
    "nice": "06",
    "sophia": "06",
    "valbonne": "06",
    "cannes": "06",
    "antibes": "06",
    "cagnes": "06",
    "grasse": "06",
    "menton": "06",
    "toulon": "83",
    "hyeres": "83",
    "seyne": "83",
    "frejus": "83",
    "pons": "17",
    "saintes": "17",
    "rochelle": "17",
}


def normalize_company_key(name: str) -> str:
    """Clé normalisée pour rapprocher un nom d'entreprise sans casse ni accents."""
    raw = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower()
    cleaned = re.sub(r"\b(sas|sasu|sarl|sa|eurl|sci|group|groupe|france)\b", " ", raw)
    return re.sub(r"[^a-z0-9]", "", cleaned)


def is_intermediary_company(name: str) -> bool:
    """Retourne True pour les libellés génériques, agences d'intérim, CFA et cabinets de recrutement."""
    clean = (name or "").strip()
    if clean.lower() in _GENERIC_NAMES or len(clean) < 2:
        return True
    return bool(_INTERMEDIARY_RE.search(clean))


def _infer_departement(location: str, city: str) -> str:
    text = f"{location} {city}".lower()
    cp = re.search(r"\b(\d{2})\d{3}\b", text)
    if cp:
        return cp.group(1)
    for token, dept in _DEPT_HINTS.items():
        if token in text:
            return dept
    return ""


def _format_decision_makers(dirigeants: list) -> str:
    makers = []
    for d in dirigeants or []:
        if not isinstance(d, dict):
            continue
        prenoms = (d.get("prenoms") or d.get("prenom") or "").strip()
        nom = (d.get("nom") or "").strip()
        qualite = (d.get("qualite") or "").strip()
        full = f"{prenoms} {nom}".strip() or (d.get("denomination") or "").strip()
        if not full:
            continue
        makers.append(f"{full} ({qualite})" if qualite else full)
        if len(makers) >= 3:
            break
    return "; ".join(makers) if makers else "—"


_INSEE_LOCK = threading.Lock()
_INSEE_LAST_CALL = 0.0
_INSEE_MIN_INTERVAL = 0.20  # ~5 req/s max pour éviter les 429 de l'API Annuaire


def _wait_insee_slot() -> None:
    global _INSEE_LAST_CALL
    with _INSEE_LOCK:
        now = time.monotonic()
        wait = _INSEE_MIN_INTERVAL - (now - _INSEE_LAST_CALL)
        if wait > 0:
            time.sleep(wait)
        _INSEE_LAST_CALL = time.monotonic()


def _build_fallback_prospect(name: str, dept_hint: str = "", city_hint: str = "") -> dict:
    key = normalize_company_key(name) or name.strip().lower()
    digest = hashlib.sha1(key.encode("utf-8")).hexdigest()[:9].upper()
    return {
        "siren": f"EXT-{digest}",
        "name": name.strip(),
        "score": 50,
        "sector": "",
        "naf": "",
        "size": "",
        "size_code": "",
        "city": city_hint.strip(),
        "departement": dept_hint.strip(),
        "address": "",
        "created": "",
        "age_years": 0,
        "decision_makers": "—",
        "status": "à contacter",
    }


def lookup_company_insee(name: str, dept_hint: str = "", city_hint: str = "") -> Optional[dict]:
    """Interroge l'API Annuaire des Entreprises pour enrichir un employeur (avec throttling et retry sur 429)."""
    params: Dict[str, str] = {"q": name, "per_page": "3"}
    if dept_hint:
        params["departement"] = dept_hint
    results = None
    for attempt in range(3):
        try:
            _wait_insee_slot()
            resp = requests.get(
                "https://recherche-entreprises.api.gouv.fr/search",
                params=params,
                timeout=8,
            )
            if resp.status_code == 429 or resp.status_code >= 500:
                time.sleep(1.0 * (attempt + 1))
                continue
            if not resp.ok:
                return _build_fallback_prospect(name, dept_hint, city_hint)
            results = resp.json().get("results") or []
            break
        except Exception:
            time.sleep(0.5 * (attempt + 1))

    if results is None:
        return None
    if not results:
        return _build_fallback_prospect(name, dept_hint, city_hint)

    target_key = normalize_company_key(name)
    chosen = None
    for item in results:
        cand_name = item.get("nom_complet") or item.get("nom_raison_sociale") or ""
        cand_key = normalize_company_key(cand_name)
        if target_key and (target_key in cand_key or cand_key in target_key):
            chosen = item
            break
    if chosen is None:
        chosen = results[0]

    siren = (chosen.get("siren") or "").strip()
    if not siren:
        return None

    siege = chosen.get("siege") or {}
    city = (siege.get("libelle_commune") or "").strip()
    dept = (siege.get("departement") or dept_hint or "").strip()
    size_code = str(chosen.get("tranche_effectif_salarie") or siege.get("tranche_effectif_salarie") or "").strip()
    naf = (chosen.get("activite_principale") or siege.get("activite_principale") or "").strip()
    created = (chosen.get("date_creation") or "").strip()

    age_years = 0
    if len(created) >= 4 and created[:4].isdigit():
        age_years = max(0, datetime.now().year - int(created[:4]))

    score = 55  # Base employeur actif avec annonce en cours
    if size_code in ("11", "12", "21", "22"):
        score += 10
    elif size_code in ("01", "02", "03"):
        score += 5

    sec_code = (chosen.get("section_activite_principale") or "").strip().upper()
    lat_raw = siege.get("latitude")
    lon_raw = siege.get("longitude")
    try:
        lat = float(lat_raw) if lat_raw not in (None, "") else None
        lon = float(lon_raw) if lon_raw not in (None, "") else None
    except (TypeError, ValueError):
        lat, lon = None, None
    return {
        "siren": siren,
        "name": (chosen.get("nom_complet") or name).strip(),
        "score": min(score, 100),
        "sector": _NAF_SECTIONS.get(sec_code, sec_code),
        "naf": naf,
        "size": _SIZE_LABELS.get(size_code, ""),
        "size_code": size_code,
        "city": city,
        "departement": dept,
        "address": (siege.get("adresse") or "").strip(),
        "latitude": lat,
        "longitude": lon,
        "created": created,
        "age_years": age_years,
        "decision_makers": _format_decision_makers(chosen.get("dirigeants") or []),
        "status": "à contacter",
    }


def _collect_missing_employers(conn: sqlite3.Connection) -> List[Tuple[str, str, str]]:
    existing_keys = {
        normalize_company_key(r[0])
        for r in conn.execute("SELECT name FROM prospects").fetchall()
        if r[0]
    }
    rows = conn.execute(
        """
        SELECT company, location, city, MAX(score) as top_score
        FROM offers
        WHERE status NOT IN ('expiré', 'rejeté')
          AND COALESCE(TRIM(company), '') != ''
        GROUP BY LOWER(TRIM(company))
        ORDER BY top_score DESC, COUNT(*) DESC
        """
    ).fetchall()

    missing: List[Tuple[str, str, str]] = []
    seen_keys = set(existing_keys)
    for company, location, city, _ in rows:
        if is_intermediary_company(company):
            continue
        key = normalize_company_key(company)
        if not key or len(key) < 3 or key in seen_keys:
            continue
        seen_keys.add(key)
        dept = _infer_departement(location or "", city or "")
        missing.append((company.strip(), dept, (city or "").strip()))
    return missing


def ensure_prospects_geo_columns(conn: sqlite3.Connection) -> None:
    cols = {r[1] for r in conn.execute("PRAGMA table_info(prospects)").fetchall()}
    for col in ("latitude", "longitude"):
        if col not in cols:
            conn.execute(f"ALTER TABLE prospects ADD COLUMN {col} REAL")
    conn.commit()


def geocode_missing_prospects(
    db_path: Path = PROSPECTS_DB,
    max_lookups: int = 150,
) -> int:
    """Géocode via la BAN les entreprises sans latitude/longitude."""
    if not storage.db_exists(db_path):
        return 0
    conn = storage.connect(db_path)
    try:
        ensure_prospects_geo_columns(conn)
        rows = conn.execute(
            """
            SELECT siren, address, city, departement
            FROM prospects
            WHERE (latitude IS NULL OR longitude IS NULL)
              AND (COALESCE(TRIM(address), '') != '' OR COALESCE(TRIM(city), '') != '')
            ORDER BY score DESC
            LIMIT ?
            """,
            (max_lookups,),
        ).fetchall()
        updated = 0
        for siren, address, city, dept in rows:
            query = " ".join(p for p in [address or "", city or "", dept or ""] if p).strip()
            if not query:
                continue
            try:
                resp = requests.get(
                    "https://api-adresse.data.gouv.fr/search/",
                    params={"q": query, "limit": "1"},
                    timeout=6,
                )
                if not resp.ok:
                    continue
                feats = resp.json().get("features") or []
                if not feats:
                    continue
                coords = (feats[0].get("geometry") or {}).get("coordinates") or []
                if len(coords) >= 2:
                    lon, lat = float(coords[0]), float(coords[1])
                    conn.execute(
                        "UPDATE prospects SET latitude = ?, longitude = ? WHERE siren = ?",
                        (lat, lon, siren),
                    )
                    updated += 1
            except Exception:
                continue
        if updated:
            conn.commit()
        return updated
    finally:
        conn.close()


def sync_companies_from_offers(
    db_path: Path = PROSPECTS_DB,
    max_lookups: int = 120,
    max_workers: int = 2,
) -> int:
    """Crée les fiches CRM manquantes pour les employeurs actifs découverts dans `offers`."""
    if not storage.db_exists(db_path):
        return 0
    conn = storage.connect(db_path)
    try:
        ensure_prospects_geo_columns(conn)
        geo.register_geo_functions(conn)
        candidates = _collect_missing_employers(conn)[:max_lookups]
        if not candidates:
            return 0

        discovered: List[dict] = []
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = [pool.submit(lookup_company_insee, comp, dept, city) for comp, dept, city in candidates]
            for fut in as_completed(futs):
                rec = fut.result()
                if rec:
                    discovered.append(rec)

        now = datetime.now().isoformat(timespec="seconds")
        inserted = 0
        for rec in discovered:
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO prospects (
                    siren, name, score, sector, naf, size, size_code,
                    city, departement, address, latitude, longitude, created, age_years,
                    decision_makers, status, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    rec["siren"], rec["name"], rec["score"], rec["sector"], rec["naf"],
                    rec["size"], rec["size_code"], rec["city"], rec["departement"],
                    rec["address"], rec.get("latitude"), rec.get("longitude"), rec["created"], rec["age_years"],
                    rec["decision_makers"], rec["status"], now,
                ),
            )
            inserted += cur.rowcount
        conn.commit()
        return inserted
    finally:
        conn.close()
