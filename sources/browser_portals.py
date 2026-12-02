"""Scraper Playwright optionnel pour les portails JS ou protégés (Sephora, Carrefour, Corsica Ferries)."""
from typing import List
from urllib.parse import urljoin

from bs4 import BeautifulSoup

from sources.http import _mission, detect_contract


def browser_portals(kind: str, city: str) -> List[dict]:
    """Collecte les portails carrières nécessitant un navigateur headless si Playwright est installé."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        return []

    city_l = (city or "").strip().lower()
    if not city_l:
        return []

    results: List[dict] = []
    seen = set()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            context = browser.new_context(
                locale="fr-FR",
                user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
            )
            page = context.new_page()
            page.set_default_timeout(15000)

            # 1. Sephora (jobs.sephora.com - rendu client)
            try:
                page.goto(f"https://jobs.sephora.com/search/?q=&locationsearch={city}", wait_until="networkidle")
                soup = BeautifulSoup(page.content(), "html.parser")
                for a in soup.select("a.jobTitle-link, a[href*='/job/']"):
                    href = urljoin("https://jobs.sephora.com", a.get("href") or "")
                    title = " ".join(a.stripped_strings)
                    if not title or not href or href in seen:
                        continue
                    seen.add(href)
                    tr = a.find_parent("tr") or a.find_parent("li") or a.parent
                    loc_el = tr.select_one(".jobLocation") if tr else None
                    loc = " ".join(loc_el.stripped_strings) if loc_el else city
                    m = _mission(
                        title,
                        href,
                        "Sephora",
                        company="Sephora",
                        location=loc or city,
                        contract=detect_contract(title, "", "cdi" if kind == "local" else kind),
                    )
                    results.append(m)
            except Exception:
                pass

            # 2. Corsica Ferries (Nice / Toulon uniquement)
            if city_l in ("nice", "toulon"):
                try:
                    page.goto("https://www.corsica-ferries.fr/la-compagnie/recrutement.html", wait_until="domcontentloaded")
                    soup = BeautifulSoup(page.content(), "html.parser")
                    for a in soup.select("a[href*='emploi'], a[href*='offre'], a[href*='recrut']"):
                        href = urljoin("https://www.corsica-ferries.fr", a.get("href") or "")
                        title = " ".join(a.stripped_strings)
                        if not title or len(title) < 6 or not href or href in seen:
                            continue
                        seen.add(href)
                        m = _mission(
                            title,
                            href,
                            "Corsica Ferries",
                            company="Corsica Ferries",
                            location=city,
                            contract=detect_contract(title, "", "cdd" if "saison" in title.lower() else "cdi"),
                        )
                        results.append(m)
                except Exception:
                    pass

            browser.close()
    except Exception:
        return results
    return results
