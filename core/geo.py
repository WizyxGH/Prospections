"""Filtrage géographique par centres de communes avec SQLite R*Tree et BAN."""
import json
import logging
import math
import re
import sqlite3
import unicodedata
from typing import List, Optional, Tuple
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from concurrent.futures import ThreadPoolExecutor, as_completed

EARTH_RADIUS_KM = 6371.0088
BAN_SEARCH_URL = "https://api-adresse.data.gouv.fr/search/"
BAN_USER_AGENT = "ProspectionsGeo/1.0"
LOGGER = logging.getLogger(__name__)

_LOCATION_ALIASES = {
    "06": "nice",
    "alpes maritimes": "nice",
    "paca": "nice",
    "83": "toulon",
    "var": "toulon",
    "sophia": "valbonne",
    "sophia antipolis": "valbonne",
}


class GeoCodingError(RuntimeError):
    """Erreur explicite lors de la résolution d'une ville par la BAN."""


def _normalize_city(value: object) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    text = "".join(char for char in text if not unicodedata.combining(char))
    normalized = re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()
    return _LOCATION_ALIASES.get(normalized, normalized)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    """Distance orthodromique en kilomètres entre deux coordonnées."""
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    delta_phi = math.radians(lat2 - lat1)
    delta_lambda = math.radians(lon2 - lon1)
    haversine = (
        math.sin(delta_phi / 2) ** 2
        + math.cos(phi1) * math.cos(phi2) * math.sin(delta_lambda / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.atan2(
        math.sqrt(haversine), math.sqrt(max(0.0, 1.0 - haversine))
    )


def _geocode_city(city_key: str) -> Optional[Tuple[float, float]]:
    """Retourne (latitude, longitude) du centre de la commune via la BAN."""
    query = urlencode({"q": city_key, "type": "municipality", "limit": 1})
    request = Request(
        f"{BAN_SEARCH_URL}?{query}",
        headers={"User-Agent": BAN_USER_AGENT},
    )
    try:
        with urlopen(request, timeout=3) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except HTTPError as exc:
        raise GeoCodingError(f"La BAN a répondu HTTP {exc.code} pour « {city_key} ».") from exc
    except URLError as exc:
        raise GeoCodingError(f"Impossible de joindre la BAN pour « {city_key} » : {exc.reason}.") from exc
    except json.JSONDecodeError as exc:
        raise GeoCodingError(f"Réponse BAN invalide pour « {city_key} ».") from exc

    features = payload.get("features", [])
    if not features:
        return None

    coordinates = features[0].get("geometry", {}).get("coordinates", [])
    if len(coordinates) != 2:
        raise GeoCodingError(f"Coordonnées BAN invalides pour « {city_key} ».")
    longitude, latitude = map(float, coordinates)
    if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
        raise GeoCodingError(f"Coordonnées hors limites pour « {city_key} ».")
    return latitude, longitude


def register_geo_functions(conn: sqlite3.Connection) -> None:
    conn.create_function("geo_normalize", 1, _normalize_city, deterministic=True)


def _ensure_geo_tables(conn: sqlite3.Connection, table: str) -> None:
    if table not in {"prospects", "network"}:
        raise ValueError(f"Table géographique non prise en charge : {table}")

    is_local_sqlite = isinstance(conn, sqlite3.Connection)
    if is_local_sqlite:
        register_geo_functions(conn)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS geo_city_cache (
            id INTEGER PRIMARY KEY,
            city_key TEXT NOT NULL UNIQUE,
            latitude REAL,
            longitude REAL
        )
        """
    )
    if is_local_sqlite:
        conn.execute(
            """
            CREATE VIRTUAL TABLE IF NOT EXISTS geo_city_rtree
            USING rtree(id, min_lon, max_lon, min_lat, max_lat)
            """
        )
        conn.execute(
            f"CREATE INDEX IF NOT EXISTS idx_{table}_geo_city "
            f"ON {table}(geo_normalize(city))"
        )


def _cache_city(
    conn: sqlite3.Connection,
    city_key: str,
    coordinates: Optional[Tuple[float, float]],
) -> None:
    latitude, longitude = coordinates if coordinates is not None else (None, None)
    conn.execute(
        """
        INSERT INTO geo_city_cache (city_key, latitude, longitude)
        VALUES (?, ?, ?)
        ON CONFLICT(city_key) DO UPDATE SET
            latitude = excluded.latitude,
            longitude = excluded.longitude
        """,
        (city_key, latitude, longitude),
    )
    row = conn.execute(
        "SELECT id FROM geo_city_cache WHERE city_key = ?",
        (city_key,),
    ).fetchone()
    cache_id = row[0]
    if isinstance(conn, sqlite3.Connection):
        if coordinates is None:
            conn.execute("DELETE FROM geo_city_rtree WHERE id = ?", (cache_id,))
        else:
            conn.execute(
                """
                INSERT OR REPLACE INTO geo_city_rtree
                    (id, min_lon, max_lon, min_lat, max_lat)
                VALUES (?, ?, ?, ?, ?)
                """,
                (cache_id, longitude, longitude, latitude, latitude),
            )
    if coordinates is None:
        LOGGER.warning("Aucune coordonnée de commune trouvée par la BAN pour %r.", city_key)


def _get_city_coordinates(
    conn: sqlite3.Connection,
    city_key: str,
) -> Optional[Tuple[float, float]]:
    row = conn.execute(
        "SELECT latitude, longitude FROM geo_city_cache WHERE city_key = ?",
        (city_key,),
    ).fetchone()
    if row is not None:
        if row[0] is None or row[1] is None:
            return None
        return float(row[0]), float(row[1])

    coordinates = _geocode_city(city_key)
    _cache_city(conn, city_key, coordinates)
    return coordinates


def _cache_table_cities(conn: sqlite3.Connection, table: str) -> None:
    if isinstance(conn, sqlite3.Connection):
        rows = conn.execute(
            f"""
            SELECT DISTINCT geo_normalize(city)
            FROM {table}
            WHERE city IS NOT NULL AND TRIM(city) <> ''
              AND geo_normalize(city) NOT IN (
                  SELECT city_key FROM geo_city_cache
              )
            """
        ).fetchall()
        missing_keys = [row[0] for row in rows if row[0]]
    else:
        cached = {
            row[0]
            for row in conn.execute("SELECT city_key FROM geo_city_cache").fetchall()
            if row[0]
        }
        raw_cities = conn.execute(
            f"SELECT DISTINCT city FROM {table} WHERE city IS NOT NULL AND TRIM(city) <> ''"
        ).fetchall()
        missing_keys = sorted({
            _normalize_city(row[0])
            for row in raw_cities
            if _normalize_city(row[0]) and _normalize_city(row[0]) not in cached
        })
    if not missing_keys:
        return
    if len(missing_keys) == 1:
        try:
            _get_city_coordinates(conn, missing_keys[0])
        except GeoCodingError:
            pass
        return

    def _safe_geocode(ck: str):
        try:
            return ck, _geocode_city(ck)
        except GeoCodingError:
            return ck, None

    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(_safe_geocode, ck) for ck in missing_keys[:60]]
        for fut in as_completed(futs):
            ck, coords = fut.result()
            if coords is not None:
                _cache_city(conn, ck, coords)


def _bounding_box(
    latitude: float,
    longitude: float,
    radius_km: float,
) -> Tuple[float, float, float, float]:
    angular_radius = radius_km / EARTH_RADIUS_KM
    latitude_delta = math.degrees(angular_radius)
    min_latitude = max(-90.0, latitude - latitude_delta)
    max_latitude = min(90.0, latitude + latitude_delta)

    if min_latitude <= -90.0 or max_latitude >= 90.0:
        longitude_delta = 180.0
    else:
        ratio = min(
            1.0,
            math.sin(angular_radius) / math.cos(math.radians(latitude)),
        )
        longitude_delta = math.degrees(math.asin(ratio))

    return (
        min_latitude,
        max_latitude,
        max(-180.0, longitude - longitude_delta),
        min(180.0, longitude + longitude_delta),
    )


def _rtree_bounds_sql(
    min_latitude: float,
    max_latitude: float,
    min_longitude: float,
    max_longitude: float,
) -> Tuple[str, List[float]]:
    clauses = ["r.min_lat <= ?", "r.max_lat >= ?"]
    params = [max_latitude, min_latitude]

    if min_longitude <= -180.0 and max_longitude >= 180.0:
        return " AND ".join(clauses), params
    if min_longitude <= -180.0:
        clauses.append("(r.max_lon >= ? OR r.min_lon <= ?)")
        params.extend([min_longitude + 360.0, max_longitude])
    elif max_longitude >= 180.0:
        clauses.append("(r.min_lon <= ? OR r.max_lon >= ?)")
        params.extend([max_longitude - 360.0, min_longitude])
    else:
        clauses.extend(["r.min_lon <= ?", "r.max_lon >= ?"])
        params.extend([max_longitude, min_longitude])

    return " AND ".join(clauses), params


def build_geo_condition(
    loc: str,
    radius: str,
    is_prospect: bool = True,
    *,
    conn: sqlite3.Connection,
) -> Tuple[str, List[object]]:
    """Construit un filtre par centres de communes, avec paramètres SQLite."""
    location_key = _normalize_city(loc)
    if not location_key or radius == "all":
        return "", []
    if radius not in {"exact", "10", "25", "50", "100"}:
        raise ValueError(f"Rayon géographique non pris en charge : {radius}")

    table = "prospects" if is_prospect else "network"
    _ensure_geo_tables(conn, table)

    center = _get_city_coordinates(conn, location_key)
    if center is None:
        raise ValueError(f"Ville introuvable dans la BAN : {loc!r}")

    _cache_table_cities(conn, table)
    conn.commit()

    latitude, longitude = center
    radius_km = 0.0 if radius == "exact" else float(radius)
    min_lat, max_lat, min_lon, max_lon = _bounding_box(
        latitude, longitude, radius_km
    )
    if isinstance(conn, sqlite3.Connection):
        bounds_sql, bounds_params = _rtree_bounds_sql(
            min_lat, max_lat, min_lon, max_lon
        )
        candidates = conn.execute(
            f"""
            SELECT c.city_key, c.latitude, c.longitude
            FROM geo_city_cache AS c
            JOIN geo_city_rtree AS r ON r.id = c.id
            WHERE {bounds_sql}
            """,
            bounds_params,
        ).fetchall()
        city_keys = [
            row[0]
            for row in candidates
            if _haversine_km(latitude, longitude, row[1], row[2]) <= radius_km
        ]
        if not city_keys:
            return "0", []

        placeholders = ", ".join("?" for _ in city_keys)
        return f"geo_normalize(city) IN ({placeholders})", city_keys

    candidates = conn.execute(
        """
        SELECT city_key, latitude, longitude
        FROM geo_city_cache
        WHERE latitude IS NOT NULL AND longitude IS NOT NULL
          AND latitude >= ? AND latitude <= ?
        """,
        (min_lat, max_lat),
    ).fetchall()
    matched_keys = {
        row[0]
        for row in candidates
        if _haversine_km(latitude, longitude, float(row[1]), float(row[2])) <= radius_km
    }
    if not matched_keys:
        return "0", []
    raw_cities = conn.execute(
        f"SELECT DISTINCT city FROM {table} WHERE city IS NOT NULL AND TRIM(city) <> ''"
    ).fetchall()
    matching_raw = [row[0] for row in raw_cities if _normalize_city(row[0]) in matched_keys]
    if not matching_raw:
        return "0", []
    placeholders = ", ".join("?" for _ in matching_raw)
    return f"city IN ({placeholders})", matching_raw


def detect_hub(loc_clean: str) -> str:
    """Détecte le pôle géographique correspondant à la saisie utilisateur."""
    clean = (loc_clean or "").strip().lower()
    if any(k in clean for k in ("nice", "06000", "06100", "06200", "06300")):
        return "nice"
    if any(k in clean for k in ("toulon", "83000", "83100", "83200", "hyeres", "hyères", "la seyne")):
        return "toulon"
    if any(k in clean for k in ("sophia", "valbonne", "biot", "antibes", "vallauris")):
        return "sophia"
    if any(k in clean for k in ("cannes", "mandelieu", "cannet")):
        return "cannes"
    if any(k in clean for k in ("pons", "17800", "saintes", "jonzac")):
        return "pons"
    if "83" in clean or "var" in clean:
        return "toulon"
    if "06" in clean or "paca" in clean:
        return "nice"
    return ""


_CERTAIN_ADDR_CACHE: dict[tuple[str, str], Optional[dict]] = {}
_CERTAIN_ADDR_LOCK = None


def _get_addr_lock():
    global _CERTAIN_ADDR_LOCK
    if _CERTAIN_ADDR_LOCK is None:
        import threading
        _CERTAIN_ADDR_LOCK = threading.Lock()
    return _CERTAIN_ADDR_LOCK


_STREET_TYPE_RE = re.compile(
    r"\b(?:rue|avenue|av\.?|boulevard|bd\.?|place|impasse|all[eé]e|chemin|cours|promenade|quai|route|voie|passage|square)\b",
    re.I,
)
_GENERIC_COMPANY_RE = re.compile(
    r"^(?:entreprise|confidentiel|anonyme|non\s*pr[eé]cis[eé]|client\s*final|recrutement|drh|rh|—|-)$",
    re.I,
)


def has_street_address(location: str) -> bool:
    """Retourne True si la localisation contient déjà une adresse de rue exploitable."""
    loc = (location or "").strip()
    return bool(loc and _STREET_TYPE_RE.search(loc))


_INVERTED_FR_NUM_RE = re.compile(
    r"^(Rue|Avenue|Av\.?|Boulevard|Bd\.?|Place|Impasse|All[eé]e|Chemin|Cours|Promenade|Quai|Route|Voie|Passage|Square)"
    r"\s+([^,0-9][^,]*?)\s+(\d{1,4}(?:\s?(?:bis|ter|quater|[a-z]))?)(?=\s*(?:,|$))",
    re.I,
)


def normalize_french_address(address: str) -> str:
    """Replace un numéro de rue placé en fin de voie (« Avenue Félix Faure 8 » -> « 8 Avenue Félix Faure »)."""
    addr = re.sub(r"\s+", " ", (address or "").strip())
    if not addr:
        return ""
    m = _INVERTED_FR_NUM_RE.match(addr)
    if not m:
        return addr
    num_part = m.group(3).strip()
    if re.fullmatch(r"(?:19|20)\d{2}", num_part):
        return addr
    return f"{num_part} {m.group(1)} {m.group(2).strip()}{addr[m.end():]}"


def _parse_city_dept(location: str) -> Tuple[str, str]:
    loc = re.sub(r"\s+", " ", (location or "").strip())
    if not loc:
        return "", ""
    dept = ""
    m_cp = re.search(r"\b(\d{5})\b", loc)
    if m_cp:
        dept = m_cp.group(1)[:2]
    else:
        m_dept = re.search(r"(?:^|\s|-)(\d{2})(?:\s|$)", loc)
        if m_dept:
            dept = m_dept.group(1)
    cleaned = re.sub(r"\b\d{5}\b|\b\d{2}\b", " ", loc)
    cleaned = re.sub(r"[-/,()]+", " ", cleaned)
    city = re.sub(r"\s+", " ", cleaned).strip()
    if city.lower() in ("france", "teletravail", "télétravail", "remote", "paca", "emploi local"):
        return "", dept
    return city, dept


def _insee_single_city_address(company: str, city: str, dept: str) -> Optional[dict]:
    from core.company_sync import _clean_insee_query, _fetch_insee_results, _same_city, normalize_company_key

    query = _clean_insee_query(company)
    if not query:
        return None
    results = _fetch_insee_results(query, dept) or ([] if not dept else _fetch_insee_results(query, ""))
    if not results:
        return None
    target_key = normalize_company_key(company)
    chosen = None
    for item in results:
        cand_name = item.get("nom_complet") or item.get("nom_raison_sociale") or ""
        cand_key = normalize_company_key(cand_name)
        if target_key and (target_key in cand_key or cand_key in target_key):
            chosen = item
            break
    if not chosen:
        return None

    candidates: dict[str, dict] = {}
    all_ests = list(chosen.get("matching_etablissements") or [])
    if isinstance(chosen.get("siege"), dict):
        all_ests.append(chosen["siege"])
    for est in all_ests:
        if not isinstance(est, dict):
            continue
        if (est.get("etat_administratif") or "A").upper() != "A":
            continue
        est_city = (est.get("libelle_commune") or "").strip()
        if not est_city or not _same_city(city, est_city):
            continue
        addr = re.sub(r"\s+", " ", (est.get("adresse") or "").strip())
        if not addr or not has_street_address(addr):
            continue
        try:
            lat = float(est["latitude"]) if est.get("latitude") not in (None, "") else None
            lon = float(est["longitude"]) if est.get("longitude") not in (None, "") else None
        except (TypeError, ValueError):
            lat, lon = None, None
        candidates.setdefault(addr.lower(), {"address": addr, "latitude": lat, "longitude": lon, "source": "insee"})
    if len(candidates) == 1:
        return next(iter(candidates.values()))
    return None


_VENUE_PREFIX_RE = re.compile(
    r"^(?:h[oô]tel(?:\s*[-–]\s*restaurant)?|restaurant|boutique|magasin|clinique|centre|r[eé]sidence|camping)\s+",
    re.I,
)


def _query_nominatim(query: str) -> list:
    params = urlencode({
        "q": query,
        "format": "jsonv2",
        "addressdetails": 1,
        "limit": 5,
    })
    req = Request(
        f"https://nominatim.openstreetmap.org/search?{params}",
        headers={"User-Agent": BAN_USER_AGENT},
    )
    try:
        with urlopen(req, timeout=8) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
    except (HTTPError, URLError, TimeoutError, ValueError, OSError):
        return []
    return payload if isinstance(payload, list) else []


def _osm_single_city_address(company: str, city: str) -> Optional[dict]:
    from core.company_sync import _same_city, normalize_company_key

    stripped = _VENUE_PREFIX_RE.sub("", company).strip()
    target_keys = [k for k in (normalize_company_key(company), normalize_company_key(stripped)) if k]
    if not target_keys:
        return None
    payload = _query_nominatim(f"{company}, {city}, France")
    if not payload and stripped and stripped.lower() != company.lower():
        payload = _query_nominatim(f"{stripped}, {city}, France")
    if not payload:
        return None

    candidates: dict[str, dict] = {}
    for item in payload:
        if not isinstance(item, dict):
            continue
        cat = item.get("category") or ""
        if cat in ("highway", "boundary", "place"):
            continue
        addr_obj = item.get("address") or {}
        osm_city = addr_obj.get("city") or addr_obj.get("town") or addr_obj.get("village") or addr_obj.get("municipality") or ""
        if not osm_city or not _same_city(city, osm_city):
            continue
        road = (addr_obj.get("road") or "").strip()
        if not road:
            continue
        item_name = item.get("name") or (item.get("display_name") or "").split(",")[0]
        item_key = normalize_company_key(item_name)
        if not item_key or not any(tk in item_key or item_key in tk for tk in target_keys):
            continue
        num = (addr_obj.get("house_number") or "").strip()
        pc = (addr_obj.get("postcode") or "").strip()
        street = f"{num} {road}".strip() if num else road
        formatted = f"{street}, {pc} {osm_city}".strip(", ")
        try:
            lat = float(item["lat"])
            lon = float(item["lon"])
        except (KeyError, TypeError, ValueError):
            lat, lon = None, None
        prio = (1 if num else 0, 1 if cat in ("tourism", "amenity", "shop") else 0)
        prev = candidates.get(street.lower())
        if prev is None or prio > prev["_prio"]:
            candidates[street.lower()] = {
                "address": formatted,
                "latitude": lat,
                "longitude": lon,
                "source": "osm",
                "_prio": prio,
            }
    vals = list(candidates.values())
    if not vals:
        return None
    if len(vals) > 1:
        # Si tous les points OSM sont dans un rayon de 200 m (ex. même immeuble sur 2 rues d'angle), on garde le meilleur.
        pts = [(v["latitude"], v["longitude"]) for v in vals if v["latitude"] is not None and v["longitude"] is not None]
        if len(pts) != len(vals):
            return None
        lat0, lon0 = pts[0]
        if any(_haversine_km(lat0, lon0, la, lo) > 0.2 for la, lo in pts[1:]):
            return None
    best = max(vals, key=lambda v: v["_prio"])
    best.pop("_prio", None)
    return best


def deduce_certain_address(company: str, location: str, *, dept_hint: str = "") -> Optional[dict]:
    """Déduit l'adresse et les coordonnées GPS d'une entreprise uniquement s'il existe un établissement unique dans la ville."""
    comp = re.sub(r"\s+", " ", (company or "").strip())
    if not comp or _GENERIC_COMPANY_RE.match(comp):
        return None
    try:
        from core.company_sync import is_intermediary_company
        if is_intermediary_company(comp):
            return None
    except Exception:
        pass
    city, parsed_dept = _parse_city_dept(location)
    dept = dept_hint or parsed_dept
    if not city:
        return None
    cache_key = (comp.lower(), _normalize_city(city))
    lock = _get_addr_lock()
    with lock:
        if cache_key in _CERTAIN_ADDR_CACHE:
            return _CERTAIN_ADDR_CACHE[cache_key]

    result = _insee_single_city_address(comp, city, dept) or _osm_single_city_address(comp, city)
    with lock:
        _CERTAIN_ADDR_CACHE[cache_key] = result
    return result
