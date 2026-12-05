"""Enrichissement gratuit des prospects CRM via OpenStreetMap (Overpass API).

Récupère en une seule requête Overpass sur la zone Nice / 06 les commerces et
entreprises disposant d'un site web, email, téléphone ou compte Instagram, puis
complète les fiches `prospects` manquantes sans écraser les données existantes.
"""
from __future__ import annotations

import argparse
import math
import re
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import requests

import storage
from storage import PROSPECTS_DB

OVERPASS_ENDPOINTS = (
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass-api.de/api/interpreter",
)

# Bbox Nice / Saint-Laurent-du-Var / Cagnes / Villefranche / Beaulieu
NICE_METRO_BBOX = (43.62, 7.12, 43.76, 7.35)

_LEGAL_NOISE = {
    "sas", "sasu", "sarl", "sa", "eurl", "sci", "snc", "scop", "selarl",
    "group", "groupe", "holding", "france", "nice", "azur", "et", "de", "du",
    "des", "la", "le", "les", "l", "d", "the", "restaurant", "hotel",
    "boulangerie", "patisserie", "salon", "magasin", "boutique", "atelier",
}


def _norm_tokens(raw: str) -> List[str]:
    clean = re.sub(r"\([^)]*\)|\[[^\]]*\]", " ", raw or "")
    ascii_txt = unicodedata.normalize("NFKD", clean).encode("ascii", "ignore").decode("ascii").lower()
    return [w for w in re.findall(r"[a-z0-9]+", ascii_txt) if w and w not in _LEGAL_NOISE]


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(min(1.0, math.sqrt(a)))


def _clean_url(raw: str) -> str:
    u = (raw or "").strip()
    if not u:
        return ""
    if not u.startswith(("http://", "https://")):
        u = f"https://{u}"
    low = u.lower()
    if any(bad in low for bad in ("facebook.com", "instagram.com", "tiktok.com", "linktr.ee")):
        return ""
    return u[:260]


def _clean_instagram(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    m = re.search(r"instagram\.com/([a-zA-Z0-9._]+)", s, re.I)
    if m:
        return m.group(1).strip("/")
    handle = s.lstrip("@").strip()
    return handle if re.fullmatch(r"[a-zA-Z0-9._]{2,40}", handle) else ""


def fetch_osm_pois(bbox: Tuple[float, float, float, float] = NICE_METRO_BBOX, timeout: int = 30) -> List[dict]:
    """Télécharge les POIs nommés avec coordonnées et contact (website/email/phone/instagram) via Overpass."""
    s, w, n, e = bbox
    query = (
        f"[out:json][timeout:{timeout}];\n"
        "(\n"
        f'  nw["name"]["website"]({s},{w},{n},{e});\n'
        f'  nw["name"]["contact:website"]({s},{w},{n},{e});\n'
        f'  nw["name"]["email"]({s},{w},{n},{e});\n'
        f'  nw["name"]["contact:email"]({s},{w},{n},{e});\n'
        f'  nw["name"]["phone"]({s},{w},{n},{e});\n'
        f'  nw["name"]["contact:phone"]({s},{w},{n},{e});\n'
        f'  nw["name"]["contact:instagram"]({s},{w},{n},{e});\n'
        ");\n"
        "out center tags;"
    )
    for ep in OVERPASS_ENDPOINTS:
        try:
            resp = requests.post(
                ep,
                data={"data": query},
                headers={"User-Agent": "ProspectionsCRM/1.0"},
                timeout=timeout + 10,
            )
            if not resp.ok:
                continue
            elems = (resp.json() or {}).get("elements") or []
            pois: List[dict] = []
            for el in elems:
                tags = el.get("tags") or {}
                name = str(tags.get("name") or "").strip()
                if not name:
                    continue
                lat = el.get("lat") if el.get("lat") is not None else (el.get("center") or {}).get("lat")
                lon = el.get("lon") if el.get("lon") is not None else (el.get("center") or {}).get("lon")
                website = _clean_url(tags.get("website") or tags.get("contact:website") or "")
                email = str(tags.get("email") or tags.get("contact:email") or "").strip().lower()
                if email and "@" not in email:
                    email = ""
                phone = str(tags.get("phone") or tags.get("contact:phone") or "").strip()
                instagram = _clean_instagram(tags.get("contact:instagram") or tags.get("instagram") or "")
                if not (website or email or phone or instagram):
                    continue
                pois.append({
                    "name": name,
                    "brand": str(tags.get("brand") or "").strip(),
                    "tokens": _norm_tokens(name),
                    "lat": float(lat) if lat is not None else None,
                    "lon": float(lon) if lon is not None else None,
                    "website": website,
                    "email": email,
                    "phone": phone,
                    "instagram": instagram,
                })
            return pois
        except Exception:
            continue
    return []


def match_prospect_to_osm(prospect: dict, pois_by_first_token: Dict[str, List[dict]]) -> Optional[dict]:
    """Associe prudemment un prospect à un POI OSM (correspondance exacte ou proximité <= 250m)."""
    p_tokens = _norm_tokens(prospect.get("name") or "")
    if not p_tokens:
        return None
    p_key = "".join(p_tokens)
    if len(p_key) < 4:
        return None

    candidates = pois_by_first_token.get(p_tokens[0], [])
    if not candidates:
        return None

    p_lat = prospect.get("latitude")
    p_lon = prospect.get("longitude")
    has_p_gps = isinstance(p_lat, (int, float)) and isinstance(p_lon, (int, float))

    best_poi: Optional[dict] = None
    best_score = 0
    for poi in candidates:
        o_tokens = poi["tokens"]
        if not o_tokens:
            continue
        o_key = "".join(o_tokens)
        dist_km: Optional[float] = None
        if has_p_gps and poi["lat"] is not None and poi["lon"] is not None:
            dist_km = _haversine_km(float(p_lat), float(p_lon), poi["lat"], poi["lon"])

        if p_key == o_key:
            score = 100 if (dist_km is None or dist_km <= 2.0) else 0
        elif dist_km is not None and dist_km <= 0.25 and (
            (len(p_tokens) >= 2 and len(o_tokens) >= 2 and p_tokens[:2] == o_tokens[:2])
            or (len(p_tokens[0]) >= 6 and p_tokens[0] == o_tokens[0] and dist_km <= 0.12)
        ):
            score = 80
        else:
            score = 0

        if score > best_score:
            best_score = score
            best_poi = poi

    return best_poi if best_score >= 80 else None


def enrich_prospects_from_osm(
    db_path: Path = PROSPECTS_DB,
    cooldown_hours: int = 24,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Enrichit website / emails / phones des prospects du 06 depuis Overpass (cooldown 24h)."""
    if not storage.db_exists(db_path):
        return {"enriched": 0, "pois": 0, "skipped": "no_db"}

    now = datetime.now(timezone.utc)
    if not dry_run and cooldown_hours > 0:
        last_iso = storage.get_app_state("osm_enrichment_last_run", "")
        if isinstance(last_iso, str) and last_iso:
            try:
                last_dt = datetime.fromisoformat(last_iso)
                if last_dt.tzinfo is None:
                    last_dt = last_dt.replace(tzinfo=timezone.utc)
                if now - last_dt < timedelta(hours=cooldown_hours):
                    return {"enriched": 0, "pois": 0, "skipped": "cooldown"}
            except ValueError:
                pass

    pois = fetch_osm_pois()
    if not pois:
        return {"enriched": 0, "pois": 0, "skipped": "overpass_empty"}

    pois_by_tok: Dict[str, List[dict]] = {}
    for poi in pois:
        if poi["tokens"]:
            pois_by_tok.setdefault(poi["tokens"][0], []).append(poi)

    conn = storage.connect(db_path)
    try:
        rows = conn.execute(
            """
            SELECT siren, name, website, emails, phones, latitude, longitude
            FROM prospects
            WHERE departement = '06'
              AND (
                COALESCE(TRIM(website), '') = ''
                OR COALESCE(TRIM(emails), '') = ''
                OR COALESCE(TRIM(phones), '') = ''
              )
            """
        ).fetchall()

        updates: List[Tuple[str, str, str, str, str]] = []
        ig_handles: List[str] = []
        stats = {"website": 0, "emails": 0, "phones": 0, "instagram": 0}
        now_local = datetime.now().isoformat(timespec="seconds")

        for r in rows:
            p = {
                "siren": r[0],
                "name": r[1] or "",
                "website": (r[2] or "").strip(),
                "emails": (r[3] or "").strip(),
                "phones": (r[4] or "").strip(),
                "latitude": r[5],
                "longitude": r[6],
            }
            poi = match_prospect_to_osm(p, pois_by_tok)
            if not poi:
                continue
            new_web = poi["website"] if not p["website"] and poi["website"] else ""
            new_email = poi["email"] if not p["emails"] and poi["email"] else ""
            new_phone = poi["phone"] if not p["phones"] and poi["phone"] else ""
            if poi["instagram"]:
                ig_handles.append(poi["instagram"])
                stats["instagram"] += 1
            if new_web or new_email or new_phone:
                if new_web:
                    stats["website"] += 1
                if new_email:
                    stats["emails"] += 1
                if new_phone:
                    stats["phones"] += 1
                updates.append((new_web, new_email, new_phone, now_local, p["siren"]))

        if not dry_run:
            if updates:
                conn.executemany(
                    """
                    UPDATE prospects SET
                        website = CASE WHEN ? != '' AND COALESCE(TRIM(website), '') = '' THEN ? ELSE website END,
                        emails = CASE WHEN ? != '' AND COALESCE(TRIM(emails), '') = '' THEN ? ELSE emails END,
                        phones = CASE WHEN ? != '' AND COALESCE(TRIM(phones), '') = '' THEN ? ELSE phones END,
                        updated_at = ?
                    WHERE siren = ?
                    """,
                    [(w, w, em, em, ph, ph, ts, sr) for w, em, ph, ts, sr in updates],
                )
                conn.commit()
            storage.set_app_state("osm_enrichment_last_run", now.isoformat(timespec="seconds"))

        return {
            "pois": len(pois),
            "checked": len(rows),
            "enriched": len(updates),
            "details": stats,
            "instagram_handles": sorted(set(ig_handles))[:30],
        }
    finally:
        conn.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Enrichissement CRM 06 via OpenStreetMap Overpass")
    parser.add_argument("--dry-run", action="store_true", help="Teste sans modifier la base")
    parser.add_argument("--force", action="store_true", help="Ignore le cooldown 24h")
    args = parser.parse_args()
    res = enrich_prospects_from_osm(cooldown_hours=0 if args.force else 24, dry_run=args.dry_run)
    print(res)
