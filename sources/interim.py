"""Connecteurs directs des portails intérim publics (Iziwork, Synergie)."""
import json
import re
from typing import List

from bs4 import BeautifulSoup

from sources.http import _get, _mission, _text, detect_contract

_CITY_COORDS = {
    "nice": ("43.7102", "7.2620", "06"),
    "toulon": ("43.1242", "5.9280", "83"),
    "saintes": ("45.7460", "-0.6317", "17"),
    "pons": ("45.5786", "-0.5481", "17"),
}


def iziwork_jobs(kind: str, city: str) -> List[dict]:
    """Récupère les missions Iziwork depuis les données SSR (__NEXT_DATA__) filtrées sur la zone."""
    city_key = (city or "").strip().lower()
    if city_key not in _CITY_COORDS:
        return []
    lat, lon, dept = _CITY_COORDS[city_key]
    resp = _get(f"https://jobs.iziwork.com/fr/distance/30km/ville/{city.strip()}@{lat},{lon}")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    nd = soup.select_one("script#__NEXT_DATA__")
    if not nd or not nd.string:
        return []
    try:
        data = json.loads(nd.string)
    except ValueError:
        return []
    items = ((data.get("props") or {}).get("pageProps") or {}).get("latestJobOffers") or []
    if not isinstance(items, list):
        return []

    out: List[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("title") or "").strip()
        slug = (item.get("slug") or "").strip()
        if not title or not slug:
            continue
        loc = (item.get("city") or item.get("location") or "").strip()
        low_slug = slug.lower()
        if city_key not in low_slug and f"-{dept}-" not in low_slug and city_key not in loc.lower():
            continue
        url = f"https://jobs.iziwork.com/fr/emploi/{slug}"
        raw_type = str(item.get("type") or "").upper()
        default_c = "interim" if "TEMPORARY" in raw_type else ("cdi" if kind == "local" else kind)
        detected = detect_contract(title, raw_type.lower(), default_c)
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        rate = ""
        sal = item.get("hourlyRate") or item.get("salary")
        if sal:
            rate = f"{sal} €/h"
        m = _mission(title, url, "Iziwork", company="Iziwork", location=loc or city, rate=rate, contract=detected)
        out.append(m)
    return out


def synergie_jobs(kind: str, city: str) -> List[dict]:
    """Récupère les offres récentes publiées sur synergie.fr correspondant à la ville/département."""
    city_key = (city or "").strip().lower()
    if city_key not in _CITY_COORDS:
        return []
    _, _, dept = _CITY_COORDS[city_key]
    resp = _get("https://www.synergie.fr/")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    out: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/trouver-un-emploi/'][href*='/offre-']"):
        href = (a.get("href") or "").strip()
        if not href:
            continue
        url = href if href.startswith("http") else f"https://www.synergie.fr{href}"
        if url in seen:
            continue
        low_url = url.lower()
        if city_key not in low_url and not re.search(rf"-{dept}\d{{3}}/", low_url):
            continue
        seen.add(url)
        title = _text(a)
        if not title or len(title) < 4:
            continue
        detected = detect_contract(title, "", "interim" if kind != "cdi" else "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        out.append(_mission(title, url, "Synergie", company="Synergie", location=city, contract=detected))
    return out


def interim_direct_jobs(kind: str, city: str) -> List[dict]:
    """Point d'entrée unifié pour les portails intérim directs."""
    out: List[dict] = []
    seen = set()
    for fn in (iziwork_jobs, synergie_jobs):
        for m in fn(kind, city):
            u = m.get("url")
            if u and u not in seen:
                seen.add(u)
                out.append(m)
    return out
