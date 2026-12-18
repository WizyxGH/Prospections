"""Source d'offres Jobintree."""
import re
from typing import List, Sequence

from bs4 import BeautifulSoup

import recherche
from sources.http import _get, _mission, _text, detect_contract


def _jobintree_location(city: str) -> str:
    city = (city or "").strip()
    if not city:
        return ""
    city_locations = {
        "nice": "06000",
        "cannes": "06400",
        "antibes": "06600",
        "grasse": "06130",
        "menton": "06500",
        "cagnes-sur-mer": "06800",
        "valbonne": "06560",
        "biot": "06410",
        "mougins": "06250",
        "mandelieu-la-napoule": "06210",
        "vence": "06140",
        "toulon": "83000",
        "hyeres": "83400",
        "frejus": "83600",
        "saintes": "17100",
    }
    return city_locations.get(city.lower(), city)


def jobintree_search(
    kind: str,
    city: str,
    queries: Sequence[str],
    max_pages: int = 3,
) -> List[dict]:
    """Recherche des offres Jobintree, avec extraction des cartes SERP publiques."""
    if kind not in ("cdi", "cdd", "stage", "alternance", "freelance", "local"):
        return []

    location = _jobintree_location(city)
    if not location:
        return []

    query_list = [str(q).strip() for q in queries if str(q).strip()] if queries else [""]
    results: List[dict] = []
    seen_urls = set()

    for query in query_list[:8]:
        for page in range(1, max_pages + 1):
            params = {"k": query, "l": location}
            if page > 1:
                params["p"] = str(page)
            response = _get("https://www.jobintree.com/emploi/recherche.html", params=params)
            if not response:
                break

            soup = BeautifulSoup(response.text, "html.parser")
            cards = soup.select("article.card-offer")
            if not cards:
                cards = soup.select("article.card")
            if not cards:
                break

            added = 0
            for card in cards:
                link = card.select_one("h3.card-offer-title a[href], a[href*='/emplois/']")
                if not link:
                    continue
                href = str(link.get("href") or "").strip()
                if not href or "/emplois/" not in href or href in seen_urls:
                    continue
                if href.startswith("/"):
                    href = f"https://www.jobintree.com{href}"
                seen_urls.add(href)

                title = _text(link)
                if not title or len(title) < 4:
                    continue
                company = _text(card.select_one(".card-offer-company-name"))

                city_el = card.select_one(".card-offer-city")
                department_el = card.select_one(".card-offer-department")
                loc_city = _text(city_el)
                department = _text(department_el)
                location_label = loc_city
                if department and department not in location_label:
                    location_label = f"{location_label} ({department})" if location_label else department

                chip_text = " ".join(
                    _text(el)
                    for el in card.select(".card-offer-chip")
                    if _text(el)
                )
                remote = "full" if "télétravail" in chip_text.lower() else ""
                contract = detect_contract(title, chip_text.lower(), "cdi" if kind == "local" else kind)

                time_el = card.select_one("time[datetime]")
                published = str(time_el.get("datetime") or "").strip() or None

                mission = _mission(
                    title,
                    href,
                    "Jobintree",
                    company=company,
                    location=location_label,
                    remote=remote,
                    published=published,
                    contract=contract,
                )
                card_text = re.sub(r"\s+", " ", card.get_text(" ", strip=True)).strip()
                mission["details"] = card_text.lower()[:4000]
                mission["details_snippet"] = card_text[:4000]
                results.append(mission)
                added += 1

            if added == 0:
                break

    return results

def jobintree_local(query: str, city: str) -> List[dict]:
    """Recherche localisée utilisée par le mode rapide."""
    return jobintree_search("local", city, [query] if query else [], max_pages=3)


def jobintree(kind: str, city: str) -> List[dict]:
    """Source Jobintree pour le pipeline complet."""
    queries = list(recherche.queries("principale"))[:5]
    return jobintree_search(kind, city, queries, max_pages=2)
