"""Import des offres récentes depuis le sitemap public d'Offres-Travail.com."""
import re
import threading
import time
import xml.etree.ElementTree as ET
from datetime import datetime
from typing import List
from urllib.parse import urlparse

from sources.http import _get, _mission, detect_contract

_SITEMAP_URL = "https://offres-travail.com/sitemap-offres-recentes.xml"
_CACHE_TTL_SECONDS = 900
_cache_lock = threading.Lock()
_cache_fetched_at = 0.0
_cache_offers: List[dict] = []


def _read_recent_offers() -> List[dict]:
    global _cache_fetched_at, _cache_offers
    with _cache_lock:
        now = time.monotonic()
        if _cache_fetched_at and now - _cache_fetched_at < _CACHE_TTL_SECONDS:
            return list(_cache_offers)

        response = _get(_SITEMAP_URL)
        offers = []
        if response is None:
            print("Offres-Travail.com : sitemap inaccessible (requête refusée ou indisponible).")
        else:
            try:
                root = ET.fromstring(response.content)
            except ET.ParseError:
                print("Offres-Travail.com : sitemap reçu mais XML illisible.")
                root = None

            if root is not None:
                ns = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}
                seen = set()
                for entry in root.findall("sm:url", ns):
                    loc_el = entry.find("sm:loc", ns)
                    if loc_el is None or not loc_el.text:
                        continue
                    url = loc_el.text.strip()
                    parts = [part for part in urlparse(url).path.strip("/").split("/") if part]
                    if len(parts) < 4 or parts[0] != "emploi" or not parts[-1].isdigit():
                        continue
                    slug, city = parts[1], parts[-2]
                    if url in seen:
                        continue
                    seen.add(url)

                    title = re.sub(r"[-_]+", " ", slug)
                    title = re.sub(r"\s+", " ", title).strip()
                    title = " ".join(word.capitalize() for word in title.split())
                    city_label = re.sub(r"[-_]+", " ", city).title()
                    lastmod_el = entry.find("sm:lastmod", ns)
                    published = ""
                    if lastmod_el is not None and lastmod_el.text:
                        try:
                            published = datetime.fromisoformat(
                                lastmod_el.text.strip().replace("Z", "+00:00")
                            ).date().isoformat()
                        except ValueError:
                            published = lastmod_el.text.strip()[:10]

                    offers.append({
                        "title": title,
                        "url": url,
                        "company": "",
                        "location": city_label,
                        "published": published or None,
                        "contract": detect_contract(title, "", "cdi"),
                    })

        _cache_offers = offers
        _cache_fetched_at = now
        return list(_cache_offers)


def offres_travail(kind: str, city: str) -> List[dict]:
    """Récupère les annonces récentes du sitemap public."""
    if kind not in ("cdi", "cdd", "freelance", "local") or not (city or "").strip():
        return []

    results = []
    for offer in _read_recent_offers():
        contract = detect_contract(
            offer["title"],
            "",
            "cdi" if kind == "local" else kind,
        )
        if kind != "local" and contract != kind:
            continue
        results.append(_mission(
            offer["title"],
            offer["url"],
            "Offres-Travail.com",
            location=offer["location"],
            published=offer["published"],
            contract=contract,
        ))
    return results
