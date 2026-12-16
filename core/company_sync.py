"""Synchronisation des employeurs détectés dans les annonces vers la base CRM (`prospects`)."""
import hashlib
import json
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

try:
    from core import geo
except ImportError:
    import geo
import storage

PROSPECTS_DB = storage.PROSPECTS_DB

_INTERMEDIARY_RE = re.compile(
    r"\b(int[ée]rim|temporaire|manpower|adecco|randstad|start\s*people|adwork|actual\s*group|"
    r"crit|synergie|proman|supplay|ras\s*int[ée]rim|partnaire|kelly|page\s*personnel|michael\s*page|"
    r"hays|fed\s|expectra|robert\s*half|adsearch|asap\.work|symbiose\s*emploi|iscod|studi|ecole|école|cfa|"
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
    raw = re.sub(r"(?:\s*[-–]\s*|\s+)(?:h\s*/\s*f(?:\s*/\s*x)?|f\s*/\s*h(?:\s*/\s*x)?|h\s*/\s*f\s*/\s*nb)\s*[-–]?\s*$", "", raw)
    cleaned = re.sub(r"\b(sas|sasu|sarl|sa|eurl|sci|group|groupe|france)\b", " ", raw)
    return re.sub(r"[^a-z0-9]", "", cleaned)


def is_intermediary_company(name: str) -> bool:
    """Retourne True pour les libellés génériques, agences d'intérim, CFA et cabinets de recrutement."""
    clean = (name or "").strip()
    if clean.lower() in _GENERIC_NAMES or len(clean) < 2:
        return True
    if re.match(r"^(?:temps\s+(?:plein|partiel)(?:\s+(?:h\s*/\s*f|f\s*/\s*h))?\s*[-–]*|tp)$", clean, re.I):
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


def _clean_insee_query(name: str) -> str:
    """Nettoie un nom d'entreprise avant requête INSEE (retire '(06)', '- 06', '- Nice', mentions légales)."""
    cleaned = re.sub(r"\s*\(\s*\d{2,5}\s*\)\s*$", "", (name or "").strip())
    cleaned = re.sub(r"\s*[-–]\s*(?:\d{2,3}|2[AB])\s*$", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\s+-\s+(?:nice|toulon|cannes|antibes|monaco|sophia[- ]antipolis|france)\s*$", "", cleaned, flags=re.I)
    cleaned = re.sub(r"\b(?:sasu?|sarl|eurl|sa|sci)\b", " ", cleaned, flags=re.I)
    return re.sub(r"\s+", " ", cleaned).strip() or (name or "").strip()


def _fetch_insee_results(query: str, dept_hint: str = "") -> Optional[list]:
    from sources.http import _http_session
    params: Dict[str, str] = {"q": query, "per_page": "5"}
    if dept_hint:
        params["departement"] = dept_hint
    sess = _http_session()
    for attempt in range(3):
        try:
            _wait_insee_slot()
            resp = sess.get(
                "https://recherche-entreprises.api.gouv.fr/search",
                params=params,
                timeout=8,
            )
            if resp.status_code == 429 or resp.status_code >= 500:
                time.sleep(1.0 * (attempt + 1))
                continue
            if not resp.ok:
                return []
            return resp.json().get("results") or []
        except Exception:
            time.sleep(0.5 * (attempt + 1))
    return None


def lookup_company_insee(name: str, dept_hint: str = "", city_hint: str = "") -> Optional[dict]:
    """Interroge l'API Annuaire des Entreprises pour enrichir un employeur (avec repli national et établissement local)."""
    candidates = [p.strip() for p in re.split(r"\s*\|\s*", name or "") if p.strip()] or [name]
    results = None
    for cand in candidates:
        query = _clean_insee_query(cand)
        res = _fetch_insee_results(query, dept_hint)
        if res is None:
            return None
        if not res and dept_hint:
            res = _fetch_insee_results(query, "")
            if res is None:
                return None
        if res:
            results = res
            break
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
    hq_addr = (siege.get("adresse") or "").strip()
    establishments: List[str] = []
    seen_est: set = set()
    local_est = None
    for est in chosen.get("matching_etablissements") or []:
        if not isinstance(est, dict):
            continue
        est_addr = (est.get("adresse") or "").strip()
        est_city = (est.get("libelle_commune") or "").strip()
        est_dept = (est.get("departement") or "").strip()
        est_lbl = est_addr or (f"{est_city} ({est_dept})" if est_city and est_dept else est_city)
        if est_lbl and est_lbl.lower() not in seen_est and est_lbl.lower() != hq_addr.lower():
            seen_est.add(est_lbl.lower())
            establishments.append(est_lbl)
        if city_hint and est_city and _same_city(city_hint, est_city) and local_est is None:
            local_est = est
        if dept_hint and est_dept == dept_hint and local_est is None:
            local_est = est
    loc_src = local_est or siege

    city = (loc_src.get("libelle_commune") or siege.get("libelle_commune") or "").strip()
    dept = (loc_src.get("departement") or siege.get("departement") or dept_hint or "").strip()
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
    lat_raw = loc_src.get("latitude") or siege.get("latitude")
    lon_raw = loc_src.get("longitude") or siege.get("longitude")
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
        "address": (loc_src.get("adresse") or siege.get("adresse") or "").strip(),
        "hq_address": hq_addr,
        "locations": json.dumps(establishments[:25], ensure_ascii=False),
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


def _geo_words(text: str) -> str:
    raw = unicodedata.normalize("NFD", text or "")
    no_marks = "".join(c for c in raw if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", no_marks.lower()).strip()


def _same_city(a: str, b: str) -> bool:
    return bool(_geo_words(a) and _geo_words(a) == _geo_words(b))


_STREET_TYPES = {
    "rue", "rues", "r", "av", "avenue", "avenues", "ave", "bd", "boulevard", "boulevards", "bld", "blvd",
    "chemin", "chemins", "che", "ch", "allee", "allees", "impasse", "impasses", "imp", "place", "places", "pl",
    "route", "routes", "rte", "quai", "quais", "corniche", "corniches", "promenade", "promenades", "prom",
    "traverse", "traverses", "montee", "montees", "descente", "descentes", "square", "squares", "voie", "voies",
    "cours", "crs", "passage", "passages", "pass", "esplanade", "parvis",
}

_BAN_TITLES = {
    "dr": "docteur", "st": "saint", "ste": "sainte", "gal": "general", "gen": "general", "gnl": "general",
    "col": "colonel", "cdt": "commandant", "cmdt": "commandant", "mal": "marechal", "mar": "marechal",
    "pr": "professeur", "prof": "professeur", "pdt": "president", "mgr": "monseigneur",
}

_BAN_ARTICLES = {"de", "du", "des", "la", "le", "les", "l", "d", "a", "au", "aux", "et", "bis", "ter", "quater"}

_STREET_EXTRACT_RE = re.compile(
    r"\b(?:\d{1,4}\s*(?:bis|ter)?\s*,?\s+)?"
    r"(?:rue|avenue|av\.?|boulevard|bd\.?|bld\.?|all[eé]e|impasse|place|route|chemin|quai|corniche|promenade|cours)\s+"
    r"(?:d['’]|de\s+la\s+|du\s+|des\s+|l['’])?[A-ZÀ-Ÿa-zà-ÿ0-9'’\-]+(?:\s+[A-ZÀ-Ÿa-zà-ÿ0-9'’\-]+){0,4}",
    re.I,
)


def _one_typo_apart(a: str, b: str) -> bool:
    """Portage de `uneFauteApres` (Maïoun) : tolère 1 faute de frappe sur les mots >= 6 lettres."""
    if len(a) < 6 or len(b) < 6 or abs(len(a) - len(b)) > 1:
        return False
    short, long = (a, b) if len(a) <= len(b) else (b, a)
    i = j = diffs = 0
    while i < len(short) and j < len(long):
        if short[i] == long[j]:
            i += 1
            j += 1
            continue
        diffs += 1
        if diffs > 1:
            return False
        if len(short) == len(long):
            i += 1
        j += 1
    return diffs + (len(long) - j) + (len(short) - i) <= 1


def _significant_street_tokens(text: str) -> List[str]:
    tokens = [_BAN_TITLES.get(w, w) for w in _geo_words(text).split()]
    return [t for t in tokens if len(t) >= 3 and not t.isdigit() and t not in _STREET_TYPES and t not in _BAN_ARTICLES]


def extract_street_address(text: str) -> str:
    """Extrait la première mention de voie plausible depuis un texte d'annonce."""
    m = _STREET_EXTRACT_RE.search(text or "")
    if not m:
        return ""
    candidate = re.sub(r"\s+", " ", m.group(0)).strip(" ,.;:-")
    # Écarter les mentions trop courtes ou génériques (« place de la », « rue du »)
    if len(_significant_street_tokens(candidate)) == 0:
        return ""
    return candidate


def geocode_ban_address(address: str, city_hint: str = "", require_street_match: bool = False) -> Optional[Tuple[float, float, str]]:
    """Géocode via la BAN avec vérification commune + correspondance de voie (inspiré de Maïoun)."""
    query = " ".join(p for p in [address.strip(), city_hint.strip()] if p).strip()
    if not query:
        return None
    try:
        resp = requests.get(
            "https://api-adresse.data.gouv.fr/search/",
            params={"q": query, "limit": "5"},
            timeout=6,
        )
        if not resp.ok:
            return None
        feats = resp.json().get("features") or []
    except Exception:
        return None

    expected_tokens = _significant_street_tokens(address)
    for feat in feats:
        props = feat.get("properties") or {}
        coords = (feat.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2:
            continue
        ban_type = (props.get("type") or "").lower()
        if require_street_match and ban_type not in ("housenumber", "street"):
            continue
        ban_city = props.get("city") or ""
        if city_hint and ban_city and not _same_city(city_hint, ban_city):
            continue
        ban_street = props.get("street") or props.get("name") or props.get("label") or ""
        if require_street_match and expected_tokens:
            ban_tokens = _significant_street_tokens(ban_street)
            matched = any(
                et == bt or _one_typo_apart(et, bt)
                for et in expected_tokens
                for bt in ban_tokens
            )
            if not matched:
                continue
        return (float(coords[1]), float(coords[0]), str(props.get("label") or ""))
    return None


def ensure_prospects_geo_columns(conn: sqlite3.Connection) -> None:
    cols = {r[1] for r in conn.execute("PRAGMA table_info(prospects)").fetchall()}
    for col in ("latitude", "longitude"):
        if col not in cols:
            conn.execute(f"ALTER TABLE prospects ADD COLUMN {col} REAL")
    if "hq_address" not in cols:
        conn.execute("ALTER TABLE prospects ADD COLUMN hq_address TEXT DEFAULT ''")
    if "locations" not in cols:
        conn.execute("ALTER TABLE prospects ADD COLUMN locations TEXT DEFAULT '[]'")
    conn.commit()


def ensure_offers_geo_columns(conn: sqlite3.Connection) -> None:
    cols = {r[1] for r in conn.execute("PRAGMA table_info(offers)").fetchall()}
    for col in ("latitude", "longitude"):
        if col not in cols:
            conn.execute(f"ALTER TABLE offers ADD COLUMN {col} REAL")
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
        if not rows:
            return 0
        updates: List[Tuple[float, float, str]] = []
        with ThreadPoolExecutor(max_workers=4) as pool:
            futs = {
                pool.submit(geocode_ban_address, address or "", city or dept or "", False): siren
                for siren, address, city, dept in rows
            }
            for fut in as_completed(futs):
                hit = fut.result()
                if hit:
                    updates.append((hit[0], hit[1], futs[fut]))
        if updates:
            conn.executemany("UPDATE prospects SET latitude = ?, longitude = ? WHERE siren = ?", updates)
            conn.commit()
        return len(updates)
    finally:
        conn.close()


def geocode_missing_offers(
    db_path: Path = PROSPECTS_DB,
    max_lookups: int = 150,
) -> int:
    """Extrait les adresses de rue dans les offres et les géocode via la BAN (système Maïoun)."""
    if not storage.db_exists(db_path):
        return 0
    conn = storage.connect(db_path)
    try:
        ensure_offers_geo_columns(conn)
        rows = conn.execute(
            """
            SELECT id, location, city, summary, details_snippet
            FROM offers
            WHERE status NOT IN ('expiré', 'rejeté')
              AND (latitude IS NULL OR longitude IS NULL)
            ORDER BY score DESC, last_seen_at DESC
            LIMIT ?
            """,
            (max_lookups * 3,),
        ).fetchall()
        candidates_geo: List[Tuple[int, str, str]] = []
        for oid, location, city, summary, snippet in rows:
            if len(candidates_geo) >= max_lookups:
                break
            street = extract_street_address(f"{location or ''} {summary or ''} {(snippet or '')[:1500]}")
            if street:
                candidates_geo.append((oid, street, city or location or ""))
        if not candidates_geo:
            return 0
        updates: List[Tuple[float, float, int]] = []
        with ThreadPoolExecutor(max_workers=4) as pool:
            futs = {
                pool.submit(geocode_ban_address, street, chint, True): oid
                for oid, street, chint in candidates_geo
            }
            for fut in as_completed(futs):
                hit = fut.result()
                if hit:
                    updates.append((hit[0], hit[1], futs[fut]))
        if updates:
            conn.executemany("UPDATE offers SET latitude = ?, longitude = ? WHERE id = ?", updates)
            conn.commit()
        return len(updates)
    finally:
        conn.close()


def sync_companies_from_offers(
    db_path: Path = PROSPECTS_DB,
    max_lookups: Optional[int] = None,
    max_workers: int = 4,
    max_seconds: Optional[float] = 240.0,
) -> int:
    """Crée les fiches CRM manquantes pour les employeurs actifs dans `offers` avec budget temps et sauvegarde incrémentale."""
    if not storage.db_exists(db_path):
        return 0
    conn = storage.connect(db_path)
    try:
        ensure_prospects_geo_columns(conn)
        geo.register_geo_functions(conn)
        candidates = _collect_missing_employers(conn)
        if max_lookups and max_lookups > 0:
            candidates = candidates[:max_lookups]
        if not candidates:
            return 0

        deadline = (time.monotonic() + max_seconds) if (max_seconds and max_seconds > 0) else None
        now = datetime.now().isoformat(timespec="seconds")
        total_inserted = 0
        chunk_size = 50

        def _safe_lookup(item: Tuple[str, str, str]) -> Optional[dict]:
            if deadline is not None and time.monotonic() >= deadline:
                return None
            comp, dept, city = item
            try:
                return lookup_company_insee(comp, dept, city)
            except Exception:
                return None

        for idx in range(0, len(candidates), chunk_size):
            if deadline is not None and time.monotonic() >= deadline:
                break
            chunk = candidates[idx : idx + chunk_size]
            discovered: List[dict] = []
            with ThreadPoolExecutor(max_workers=max(1, max_workers)) as pool:
                for rec in pool.map(_safe_lookup, chunk):
                    if rec:
                        discovered.append(rec)

            rows_to_insert = [
                (
                    rec["siren"], rec["name"], rec["score"], rec["sector"], rec["naf"],
                    rec["size"], rec["size_code"], rec["city"], rec["departement"],
                    rec["address"], rec.get("hq_address", ""), rec.get("locations", "[]"),
                    rec.get("latitude"), rec.get("longitude"), rec["created"], rec["age_years"],
                    rec["decision_makers"], rec["status"], now,
                )
                for rec in discovered
            ]
            if rows_to_insert:
                conn.executemany(
                    """
                    INSERT OR IGNORE INTO prospects (
                        siren, name, score, sector, naf, size, size_code,
                        city, departement, address, hq_address, locations, latitude, longitude, created, age_years,
                        decision_makers, status, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    rows_to_insert,
                )
                conn.commit()
                total_inserted += len(rows_to_insert)

        return total_inserted
    finally:
        conn.close()


def refresh_incomplete_prospects(
    db_path: Path = PROSPECTS_DB,
    max_lookups: int = 60,
    max_workers: int = 2,
) -> int:
    """Complète les fiches prospects incomplètes (EXT-... ou sans secteur/adresse) via l'API INSEE."""
    if not storage.db_exists(db_path):
        return 0
    conn = storage.connect(db_path)
    try:
        ensure_prospects_geo_columns(conn)
        rows = conn.execute(
            """
            SELECT siren, name, departement, city
            FROM prospects
            WHERE siren LIKE 'EXT-%'
               OR (COALESCE(TRIM(sector), '') = '' AND COALESCE(TRIM(address), '') = '')
            ORDER BY CASE WHEN siren LIKE 'EXT-%' THEN 0 ELSE 1 END, score DESC
            LIMIT ?
            """,
            (max_lookups,),
        ).fetchall()
        if not rows:
            return 0

        existing_sirens = {
            r[0] for r in conn.execute("SELECT siren FROM prospects WHERE siren NOT LIKE 'EXT-%'").fetchall()
        }
        candidates = [(r[0], r[1] or "", r[2] or "", r[3] or "") for r in rows if (r[1] or "").strip()]
        if not candidates:
            return 0

        updates: List[Tuple] = []
        updated = 0
        now = datetime.now().isoformat(timespec="seconds")
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futs = {
                pool.submit(lookup_company_insee, name, dept, city): (old_siren, name)
                for old_siren, name, dept, city in candidates
            }
            for fut in as_completed(futs):
                old_siren, _ = futs[fut]
                rec = fut.result()
                if not rec or str(rec.get("siren") or "").startswith("EXT-"):
                    continue
                new_siren = rec["siren"]
                if old_siren.startswith("EXT-") and new_siren in existing_sirens:
                    conn.execute("DELETE FROM prospects WHERE siren = ?", (old_siren,))
                    conn.execute(
                        "INSERT INTO company_profile_lookups (siren, attempted_at, status) VALUES (?, ?, 'done') "
                        "ON CONFLICT(siren) DO UPDATE SET attempted_at = excluded.attempted_at, status = 'done'",
                        (old_siren, now),
                    )
                    updated += 1
                    continue
                target_siren = new_siren
                existing_sirens.add(target_siren)
                updates.append((
                    target_siren, rec["name"], rec["score"], rec["sector"], rec["naf"],
                    rec["size"], rec["size_code"], rec["city"], rec["departement"],
                    rec["address"], rec.get("hq_address", ""), rec.get("locations", "[]"),
                    rec.get("latitude"), rec.get("longitude"),
                    rec["created"], rec["age_years"], rec["decision_makers"], now, old_siren,
                ))

        if updates:
            conn.executemany(
                """
                UPDATE prospects SET
                    siren = ?,
                    name = COALESCE(NULLIF(?, ''), name),
                    score = MAX(COALESCE(score, 0), ?),
                    sector = COALESCE(NULLIF(sector, ''), ?),
                    naf = COALESCE(NULLIF(naf, ''), ?),
                    size = COALESCE(NULLIF(size, ''), ?),
                    size_code = COALESCE(NULLIF(size_code, ''), ?),
                    city = COALESCE(NULLIF(city, ''), ?),
                    departement = COALESCE(NULLIF(departement, ''), ?),
                    address = COALESCE(NULLIF(address, ''), ?),
                    hq_address = COALESCE(NULLIF(hq_address, ''), ?),
                    locations = CASE WHEN COALESCE(locations, '[]') IN ('', '[]') THEN ? ELSE locations END,
                    latitude = COALESCE(latitude, ?),
                    longitude = COALESCE(longitude, ?),
                    created = COALESCE(NULLIF(created, ''), ?),
                    age_years = CASE WHEN COALESCE(age_years, 0) = 0 THEN ? ELSE age_years END,
                    decision_makers = CASE WHEN COALESCE(decision_makers, '—') IN ('', '—') THEN ? ELSE decision_makers END,
                    updated_at = ?
                WHERE siren = ?
                """,
                updates,
            )
            conn.commit()
        removed = _deduplicate_ext_prospects(conn)
        return len(updates) + updated + removed
    finally:
        conn.close()


_BRAND_DEDUPE_RE = re.compile(
    r"^\s*(?:carrefour|e\.?\s*leclerc|leclerc|auchan|intermarch[eé]|monoprix|franprix|lidl|aldi|"
    r"syst[eè]me\s*u|super\s*u|hyper\s*u|u\s+express|(?:magasin|sup[eé]rette)\s+utile|utile|"
    r"decathlon|leroy\s*merlin|castorama|"
    r"boulanger|darty|fnac|kiabi|sephora|galeries?\s*lafayette|weldom|brico\s*d[eé]p[oô]t|"
    r"grand\s*frais|picard|naturalia|biocoop|campanile|kyriad|accor|mcdonald|burger\s*king|"
    r"kfc|starbucks|lacoste|smcp|multari|groupe\s+j\.?\s*multari)\b",
    re.I,
)


def _load_company_group_aliases() -> dict:
    """Charge config/company_groups.json -> {token_normalisé: group_id}."""
    import json
    cfg_path = Path(__file__).resolve().parent.parent / "config" / "company_groups.json"
    out = {}
    if not cfg_path.is_file():
        return out
    try:
        data = json.loads(cfg_path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return out
    if not isinstance(data, dict):
        return out
    for gid, info in data.items():
        if not isinstance(info, dict):
            continue
        for alias in info.get("aliases") or []:
            raw = unicodedata.normalize("NFKD", str(alias or "")).encode("ascii", "ignore").decode().lower()
            tk = re.sub(r"[^a-z0-9]", "", re.sub(r"\b(?:sasu?|sarl|eurl|sa|sci|snc|gie|group|groupe|france)\b", " ", raw))
            if len(tk) >= 3 and tk not in out:
                out[tk] = str(gid)
    return out


_GROUP_ALIAS_MAP = _load_company_group_aliases()


def _brand_dedupe_key(name: str) -> str:
    raw = unicodedata.normalize("NFKD", name or "").encode("ascii", "ignore").decode().lower().strip()
    tk = re.sub(r"[^a-z0-9]", "", re.sub(r"\b(?:sasu?|sarl|eurl|sa|sci|snc|gie|group|groupe|france)\b", " ", raw))
    if tk in _GROUP_ALIAS_MAP:
        return _GROUP_ALIAS_MAP[tk]
    for alias_tk, gid in _GROUP_ALIAS_MAP.items():
        if len(alias_tk) >= 8 and alias_tk in tk:
            return gid
    m = _BRAND_DEDUPE_RE.match(raw)
    if not m:
        return ""
    key = re.sub(r"[^a-z0-9]", "", m.group(0))
    if key in ("superu", "hyperu", "systemeu", "uexpress", "magasinutile", "superetteutile", "utile"):
        return "systemeu"
    if "multari" in key:
        return "multari"
    return key


def _deduplicate_ext_prospects(conn) -> int:
    """Supprime les fiches EXT-... redondantes (suffixes - 06/- 83/- 17/(06), variantes d'enseigne ou doublons d'une fiche SIRENE)."""
    real_rows = conn.execute("SELECT siren, name, city FROM prospects WHERE siren NOT LIKE 'EXT-%'").fetchall()
    real_keys = set()
    real_brands = set()
    for r in real_rows:
        nk = normalize_company_key(_clean_insee_query(r[1] or ""))
        if nk:
            real_keys.add(nk)
        bk = _brand_dedupe_key(r[1] or "")
        if bk:
            real_brands.add(bk)

    ext_rows = conn.execute(
        "SELECT siren, name, city, status, score FROM prospects WHERE siren LIKE 'EXT-%'"
    ).fetchall()
    to_delete = []
    seen_ext: dict = {}
    for siren, name, city, status, score in ext_rows:
        cleaned = _clean_insee_query(name or "")
        nk = normalize_company_key(cleaned)
        bk = _brand_dedupe_key(cleaned)
        ck = normalize_company_key(city or "")
        if not nk:
            continue
        is_untouched = not status or status == "à contacter"
        if nk in real_keys or (is_untouched and bk and bk in real_brands):
            to_delete.append((siren,))
            continue
        key = (bk or nk, ck)
        rank = (1 if (status and status != "à contacter") else 0, 1 if cleaned == (name or "").strip() else 0, int(score or 0))
        if key in seen_ext:
            prev_siren, prev_rank = seen_ext[key]
            if rank > prev_rank:
                to_delete.append((prev_siren,))
                seen_ext[key] = (siren, rank)
            else:
                to_delete.append((siren,))
        else:
            seen_ext[key] = (siren, rank)

    if to_delete:
        conn.executemany("DELETE FROM prospects WHERE siren = ?", to_delete)
        conn.commit()
    return len(to_delete)


def backfill_prospect_locations(db_path: Path = PROSPECTS_DB) -> dict:
    """Rattrape hq_address/locations sur les prospects et nettoie les anciennes offres HelloWork/France Travail."""
    if not storage.db_exists(db_path):
        return {"prospects_updated": 0, "offers_cleaned": 0}
    conn = storage.connect(db_path)
    try:
        ensure_prospects_geo_columns(conn)
        conn.execute(
            """
            UPDATE prospects
               SET hq_address = address
             WHERE COALESCE(TRIM(hq_address), '') = ''
               AND COALESCE(TRIM(address), '') != ''
               AND siren NOT LIKE 'EXT-%'
            """
        )

        # Nettoie les anciennes localisations HelloWork polluées et récupère les enseignes manquantes
        from core.offer_enrichment import _extract_client_company_from_text
        offer_updates = []
        hw_re = re.compile(
            r"(?:^|.*\s)([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]{1,30}(?:-[A-Za-zÀ-ÖØ-öø-ÿ'’]{1,20})*)\s*[-–]\s*(\d{2,3}|2[AB])\s+(?:CDI|CDD|Int[eé]rim|Alternance|Stage|Freelance)\b",
            re.I,
        )
        loc_by_comp: Dict[str, List[str]] = {}
        seen_loc_by_comp: Dict[str, set] = {}

        for oid, comp, loc, city, src, title, snip in conn.execute(
            "SELECT id, company, location, city, source, title, details_snippet FROM offers WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté')"
        ).fetchall():
            new_loc = (loc or "").strip()
            new_comp = (comp or "").strip()
            changed = False
            if src == "HelloWork" and ("ajouter l" in new_loc.lower() or "voir l" in new_loc.lower() or len(new_loc) > 65):
                m = hw_re.search(re.sub(r"\s+", " ", new_loc))
                if m:
                    new_loc = f"{m.group(1).strip()} - {m.group(2).upper()}"
                    changed = True
            if (not new_comp or new_comp.lower() in ("entreprise non précisée", "france travail", "confidentiel", "non communiqué")) and snip:
                inferred = _extract_client_company_from_text(f"{title or ''} {snip}")
                if inferred:
                    new_comp = inferred
                    changed = True
            if changed:
                offer_updates.append((new_comp, new_loc, oid))

            ck = _brand_dedupe_key(new_comp) or normalize_company_key(new_comp)
            place = new_loc or (city or "").strip()
            if ck and len(ck) >= 3 and place and len(place) <= 80:
                bucket = loc_by_comp.setdefault(ck, [])
                seen = seen_loc_by_comp.setdefault(ck, set())
                if place.lower() not in seen and len(bucket) < 25:
                    seen.add(place.lower())
                    bucket.append(place)

        if offer_updates:
            conn.executemany("UPDATE offers SET company = ?, location = ? WHERE id = ?", offer_updates)

        p_updates = []
        for siren, name, hq, raw_locs in conn.execute(
            "SELECT siren, name, COALESCE(hq_address, ''), COALESCE(locations, '[]') FROM prospects"
        ).fetchall():
            pk = _brand_dedupe_key(name or "") or normalize_company_key(name or "")
            extra_locs = loc_by_comp.get(pk) or []
            if not extra_locs:
                continue
            try:
                cur_locs = json.loads(raw_locs) if raw_locs.strip().startswith("[") else []
            except Exception:
                cur_locs = []
            seen_p = {str(x).strip().lower() for x in cur_locs if str(x).strip()}
            if hq.strip():
                seen_p.add(hq.strip().lower())
            merged = [str(x).strip() for x in cur_locs if str(x).strip()]
            added = False
            for el in extra_locs:
                if el.lower() not in seen_p and len(merged) < 25:
                    seen_p.add(el.lower())
                    merged.append(el)
                    added = True
            if added:
                p_updates.append((json.dumps(merged, ensure_ascii=False), siren))

        if p_updates:
            conn.executemany("UPDATE prospects SET locations = ? WHERE siren = ?", p_updates)

        conn.commit()
        return {"prospects_updated": len(p_updates), "offers_cleaned": len(offer_updates)}
    finally:
        conn.close()
