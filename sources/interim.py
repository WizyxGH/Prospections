"""Connecteurs directs des portails intérim publics (Iziwork, Synergie, Manpower, Expectra, Actual)."""
import json
import re
from typing import List
from urllib.parse import quote_plus, urljoin

from bs4 import BeautifulSoup

from core.cities import CITY_DATA
from sources.http import _get, _mission, _set_offer_text, _text, detect_contract


def _interim_city_data(city: str) -> tuple[str, str, str] | None:
    profile = CITY_DATA.get((city or "").strip().lower())
    if not profile:
        return None
    coordinates = profile.get("interim_coordinates")
    commune_code = profile.get("france_travail_code")
    if not coordinates or not commune_code:
        return None
    return coordinates[0], coordinates[1], commune_code[:2]


def iziwork_jobs(kind: str, city: str) -> List[dict]:
    """Récupère les missions Iziwork depuis les données SSR (__NEXT_DATA__) filtrées sur la zone."""
    city_key = (city or "").strip().lower()
    city_data = _interim_city_data(city_key)
    if not city_data:
        return []
    lat, lon, dept = city_data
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
    city_data = _interim_city_data(city_key)
    if not city_data:
        return []
    _, _, dept = city_data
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


def manpower_jobs(kind: str, city: str) -> List[dict]:
    """Récupère les offres publiques depuis manpower.fr/offre-emploi/{ville}."""
    city_slug = re.sub(r"[^a-z0-9]+", "-", (city or "").strip().lower()).strip("-")
    if not city_slug or kind not in ("cdi", "cdd", "interim", "local"):
        return []
    out: List[dict] = []
    seen = set()
    for page in range(1, 5):
        url_page = f"https://www.manpower.fr/offre-emploi/{city_slug}" + (f"?page={page}" if page > 1 else "")
        resp = _get(url_page)
        if not resp:
            break
        soup = BeautifulSoup(resp.text, "html.parser")
        added = 0
        for a in soup.select("a[href*='/offers/details/']"):
            href = urljoin("https://www.manpower.fr", (a.get("href") or "").split("?")[0])
            title = _text(a)
            if not href or not title or len(title) < 4 or title.lower().startswith("voir ") or href in seen:
                continue
            seen.add(href)
            added += 1
            card = a.find_parent(["article", "li", "div"])
            for _ in range(3):
                if card and card.parent and len(_text(card)) < len(title) + 30:
                    card = card.parent
            card_txt = _text(card) if card else title
            low = card_txt.lower()
            pub = None
            m_pub = re.search(r"publi[eé]\s+le\s+(\d{2})/(\d{2})/(\d{4})", low)
            if m_pub:
                pub = f"{m_pub.group(3)}-{m_pub.group(2)}-{m_pub.group(1)}"
            rate = ""
            m_rate = re.search(r"(\d[\d\s.,]{1,8}(?:\s*[àa-]\s*\d[\d\s.,]{1,8})?\s*€(?:\s*/\s*(?:an|mois|jour|heure|h))?)", card_txt, re.I)
            if m_rate:
                rate = re.sub(r"\s+", " ", m_rate.group(1)).strip()
            loc = city
            m_loc = re.search(r"\b(\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ' -]{2,35})\b", card_txt)
            if m_loc:
                loc = re.sub(r"\s+D[eè]s\s+que(?:\s+possible)?$", "", m_loc.group(1).strip(), flags=re.I).strip()
            detected = detect_contract(title, low[:1000], "interim" if kind != "cdi" else "cdi")
            if kind in ("cdi", "cdd", "interim") and detected != kind:
                continue
            m = _mission(title, href, "Manpower", company="Manpower", location=loc, rate=rate, published=pub, contract=detected)
            _set_offer_text(m, low, card_txt, snippet_max_chars=2000)
            out.append(m)
        if added == 0:
            break
    return out


def expectra_jobs(kind: str, city: str) -> List[dict]:
    """Récupère les offres cadres & techniciens depuis expectra.fr/offres-emploi/{ville}/."""
    city_slug = re.sub(r"[^a-z0-9]+", "-", (city or "").strip().lower()).strip("-")
    if not city_slug or kind not in ("cdi", "cdd", "interim", "local"):
        return []
    resp = _get(f"https://www.expectra.fr/offres-emploi/{city_slug}/")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    out: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/offre/']"):
        href = (a.get("href") or "").strip()
        title = _text(a)
        if not href or not title or len(title) < 4 or title.lower().startswith("voir ") or href in seen:
            continue
        seen.add(href)
        card = a.find_parent(["article", "li", "div"])
        for _ in range(3):
            if card and card.parent and len(_text(card)) < len(title) + 40:
                card = card.parent
        card_txt = _text(card) if card else title
        low = card_txt.lower()
        loc = city
        m_loc = re.search(r"\b([A-ZÀ-Ÿ][A-Za-zÀ-ÿ' -]{2,30}\s*\(\d{2}\))", card_txt)
        if m_loc:
            loc = m_loc.group(1).strip()
        rate = ""
        m_rate = re.search(r"(\d[\d\s.,]{1,8}(?:\s*[-–à]\s*\d[\d\s.,]{1,8})?\s*€(?:\s*/\s*(?:an|mois|jour|heure|h))?)", card_txt, re.I)
        if m_rate:
            rate = re.sub(r"\s+", " ", m_rate.group(1)).strip()
        detected = detect_contract(title, low[:1000], "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "interim") and detected != kind:
            continue
        m = _mission(title, href, "Expectra", company="Expectra", location=loc, rate=rate, contract=detected)
        _set_offer_text(m, low, card_txt, snippet_max_chars=2000)
        out.append(m)
    return out


def actual_jobs(kind: str, city: str) -> List[dict]:
    """Récupère les offres publiques depuis actualgroup.com/offres-emploi."""
    city_key = (city or "").strip().lower()
    if not city_key or kind not in ("cdi", "cdd", "interim", "alternance", "local"):
        return []
    resp = _get(f"https://www.actualgroup.com/offres-emploi?q={quote_plus(city.strip())}")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    out: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/offres-emploi/']"):
        href_raw = (a.get("href") or "").strip()
        if not re.search(r"-\d+$", href_raw):
            continue
        href = urljoin("https://www.actualgroup.com", href_raw)
        txt = _text(a)
        if not txt or len(txt) < 8 or href in seen:
            continue
        low = txt.lower()
        if not re.search(rf"\b{re.escape(city_key)}\b", f"{low} {href_raw.lower()}"):
            continue
        seen.add(href)
        title = re.sub(r"^Actual\s+Talent\s+[^,]+,\s*[^\s]+\s+", "", txt).strip() or txt
        detected = detect_contract(title, low, "interim" if kind != "cdi" else "cdi")
        if kind in ("cdi", "cdd", "interim", "alternance") and detected != kind:
            continue
        m = _mission(title[:140], href, "Actual", company="Actual", location=city, contract=detected)
        _set_offer_text(m, low, txt, snippet_max_chars=2000)
        out.append(m)
    return out


def interim_direct_jobs(kind: str, city: str) -> List[dict]:
    """Point d'entrée unifié pour les portails intérim directs."""
    out: List[dict] = []
    seen = set()
    for fn in (iziwork_jobs, synergie_jobs, manpower_jobs, expectra_jobs, actual_jobs):
        for m in fn(kind, city):
            u = m.get("url")
            if u and u not in seen:
                seen.add(u)
                out.append(m)
    return out
