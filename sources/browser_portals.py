"""Scraper Playwright optionnel pour les portails JS ou protégés (Sephora, Carrefour, Corsica Ferries)."""
import re
from typing import List
from urllib.parse import quote, urljoin

from bs4 import BeautifulSoup

from sources.http import _mission, detect_contract


def browser_portals(kind: str, city: str) -> List[dict]:
    """Collecte les portails carrières nécessitant un navigateur headless si Playwright est installé."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        try:
            from patchright.sync_api import sync_playwright
        except ImportError:
            return []

    city_l = (city or "").strip().lower()
    if not city_l:
        return []

    results: List[dict] = []
    seen = set()
    try:
        with sync_playwright() as p:
            browser = None
            for ch in (None, "chrome", "msedge"):
                try:
                    browser = p.chromium.launch(headless=True) if ch is None else p.chromium.launch(headless=True, channel=ch)
                    break
                except Exception:
                    continue
            if browser is None:
                return []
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

            # 3. Aldi (aldi.fr/carriere/recherche-offres.html - rendu JS)
            try:
                aldi_url = (
                    f"https://www.aldi.fr/carriere/recherche-offres.html?query={quote(city)}"
                    if city_l not in ("france", "toute la france")
                    else "https://www.aldi.fr/carriere/recherche-offres.html"
                )
                page.goto(aldi_url, wait_until="domcontentloaded")
                page.wait_for_timeout(1500)
                soup = BeautifulSoup(page.content(), "html.parser")
                for a in soup.select("a[href*='/carriere/detail/']"):
                    href = urljoin("https://www.aldi.fr", (a.get("href") or "").strip())
                    title = " ".join(a.stripped_strings)
                    if not title or len(title) < 4 or not href or href in seen:
                        continue
                    seen.add(href)
                    m_loc = re.search(r"\b(\d{5}\s+[A-Za-zÀ-ÿ'’\-]+(?:\s+[A-Za-zÀ-ÿ'’\-]+){0,3})", title)
                    loc = m_loc.group(1).strip() if m_loc else city
                    m = _mission(
                        title,
                        href,
                        "Aldi",
                        company="Aldi",
                        location=loc,
                        contract=detect_contract(title, "", "cdi" if kind == "local" else kind),
                    )
                    results.append(m)
            except Exception:
                pass

            # 4. Jobijoba (jobijoba.com/fr/emploi/<city> - rendu JS)
            if city_l not in ("france", "toute la france"):
                try:
                    import json as _json
                    page.goto(f"https://www.jobijoba.com/fr/emploi/{quote(city)}", wait_until="domcontentloaded")
                    page.wait_for_timeout(1800)
                    soup = BeautifulSoup(page.content(), "html.parser")
                    for card in soup.select("div.offer[data-id]"):
                        raw_id = str(card.get("data-id") or "").strip()
                        oid = raw_id[3:] if raw_id.startswith("ad_") else raw_id
                        if not oid:
                            continue
                        href = f"https://www.jobijoba.com/fr/annonce/fr/{oid}"
                        if href in seen:
                            continue
                        title_el = card.select_one("h3.offer-header-title, .offer-header-title")
                        title = " ".join(title_el.stripped_strings) if title_el else ""
                        company = ""
                        prod_raw = card.select_one(".offer-link[data-product]")
                        if prod_raw:
                            try:
                                prod = (_json.loads(prod_raw.get("data-product") or "{}").get("ecommerce") or {}).get("click", {}).get("products", [{}])[0]
                                title = title or str(prod.get("name") or "").strip()
                                company = str(prod.get("brand") or "").strip()
                            except Exception:
                                pass
                        if not title:
                            continue
                        seen.add(href)
                        loc = city
                        contract_txt = ""
                        for feat in card.select(".offer-features .feature"):
                            txt = " ".join(feat.stripped_strings)
                            if feat.select_one(".icon-map-marker") and txt:
                                loc = txt
                            elif feat.select_one(".icon-register") and txt:
                                contract_txt = txt
                            elif feat.select_one(".icon-apartment") and txt and not company:
                                company = txt
                        m = _mission(
                            title,
                            href,
                            "Jobijoba",
                            company=company or "Entreprise non précisée",
                            location=loc or city,
                            contract=detect_contract(title, contract_txt.lower(), "cdi" if kind == "local" else kind),
                        )
                        results.append(m)
                except Exception:
                    pass

            browser.close()
    except Exception:
        return results
    return results
