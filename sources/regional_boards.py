"""Scrapers pour Talent.com, eDRH Sud, Hosco, Nice Côte d'Azur, Crit, EmploiBoulangerie et Sportyjob."""
import html
import json
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from typing import List
from urllib.parse import quote, urljoin

from bs4 import BeautifulSoup

import recherche
from sources.http import HEADERS, _get, _mission, _required_years, _text, detect_contract, fetch_many_sync, parse_html_fast


def talent_com(kind: str, city: str) -> List[dict]:
    """Agrège les offres depuis fr.talent.com."""
    if kind not in ("cdi", "cdd", "freelance", "local"):
        return []
    base_queries = list(recherche.queries("principale"))[:5]
    queries = [""] if kind == "local" else [f"{q} freelance" if kind == "freelance" else q for q in base_queries]
    results: List[dict] = []
    seen_urls = set()
    for q in queries:
        params: dict = {"l": city}
        if q:
            params["k"] = q
        for page in range(0, 3):
            if page > 0:
                params["p"] = page
            resp = _get("https://fr.talent.com/jobs", params=params)
            if not resp:
                break
            soup = BeautifulSoup(resp.text, "html.parser")
            links = soup.select("a[href*='/view?id=']")
            if not links:
                break
            added = 0
            for a in links:
                href = urljoin("https://fr.talent.com", a.get("href") or "")
                if not href or href in seen_urls:
                    continue
                card = a
                for _ in range(4):
                    if card.parent and not card.select_one("h2, h3"):
                        card = card.parent
                title = _text(card.select_one("h2, h3")) or _text(a)
                if not title or title.lower() in ("voir plus", "voir l'offre", "postuler", "quick apply") or len(title) < 4:
                    continue
                seen_urls.add(href)
                added += 1
                card_txt = _text(card)
                company = ""
                loc = ""
                for line in [ln.strip() for ln in card.get_text("\n").splitlines() if ln.strip()]:
                    if line == title:
                        continue
                    if "•" in line:
                        c_part, _, l_part = line.partition("•")
                        company = company or c_part.strip()
                        loc = l_part.strip() or loc
                        break
                    if re.search(r"(?:,\s*(?:France|Provence|Nouvelle-Aquitaine|Occitanie|Auvergne)|\b\d{5}\b|\(\d{2}\)|-sur-Mer\b|-du-Var\b|-les-Pins\b)", line, re.I):
                        loc = line
                        continue
                    if not company and len(line) < 60:
                        company = line
                if not loc:
                    m_town = re.search(
                        r"\b(Beaulieu-sur-Mer|Villefranche-sur-Mer|Saint-Laurent-du-Var|Cagnes-sur-Mer|Villeneuve-Loubet|Antibes|Juan-les-Pins|Cannes|Le Cannet|Mandelieu|Grasse|Menton|Monaco|Carros|Vence|Valbonne|Sophia Antipolis|Biot|Mougins|La Trinité|Èze|Cap-d'Ail|Roquebrune|La Seyne-sur-Mer|Hyères|La Garde|La Valette-du-Var|Ollioules|Six-Fours|Sanary|Fréjus|Saint-Raphaël|Draguignan|Royan|Rochefort|La Rochelle|Cognac)\b",
                        f"{title} {card_txt}",
                        re.I,
                    )
                    loc = m_town.group(1) if m_town else city
                low = f"{title} {card_txt}".lower()
                remote = "full" if any(k in low for k in ("full remote", "100% télétravail", "télétravail total")) else ""
                m = _mission(
                    title,
                    href,
                    "Talent.com",
                    company=company,
                    location=loc,
                    remote=remote,
                    contract=detect_contract(title, low, "cdi" if kind == "local" else kind),
                )
                m["details"] = low[:2000]
                m["details_snippet"] = card_txt[:6000]
                results.append(m)
            if added == 0:
                break
    return results


_EDRH_TERRITORY_BY_CITY = {
    "nice": "alpes-maritimes",
    "antibes": "alpes-maritimes",
    "cannes": "alpes-maritimes",
    "menton": "alpes-maritimes",
    "cagnes-sur-mer": "alpes-maritimes",
    "grasse": "alpes-maritimes",
    "valbonne": "alpes-maritimes",
    "toulon": "var",
    "hyeres": "var",
    "frejus": "var",
    "marseille": "bouches-du-rhone",
    "aix-en-provence": "bouches-du-rhone",
    "avignon": "vaucluse",
}

_EDRH_CONTRACT_MAP = {
    "CONTRACT_TYPE_CDI": "cdi",
    "CONTRACT_TYPE_CDD": "cdd",
    "CONTRACT_TYPE_APPRENTICE": "alternance",
    "CONTRACT_TYPE_INTERN": "stage",
    "CONTRACT_TYPE_SEASONAL": "cdd",
    "CONTRACT_TYPE_INTERIM": "interim",
}

_EDRH_DEGREE_MAP = {
    "DEGREE_LEVEL_CAP_BEP": "CAP / BEP",
    "DEGREE_LEVEL_BAC": "Bac",
    "DEGREE_LEVEL_BAC_2": "Bac+2 / BTS-DUT",
    "DEGREE_LEVEL_BAC_3": "Bac+3 / Licence",
    "DEGREE_LEVEL_BAC_4": "Bac+3 / Licence",
    "DEGREE_LEVEL_BAC_5": "Bac+5 / Master",
}

_EDRH_GQL_QUERY = """
query OfferList($slug: String!, $page: Int, $offerFilters: OfferFilterClause) {
  pageByFullSlug(slug: $slug) {
    blocks {
      __typename
      ... on OfferListBlock {
        offersByFilters(first: 100, filters: $offerFilters, page: $page) {
          paginatorInfo { currentPage lastPage total }
          data {
            id
            label
            full_slug
            description
            contract
            degree_level
            experience
            candidacies_count
            published_at
            filled
            url
            location { name address city zip_code lat long }
            provider {
              ... on Company { name city zip_code }
              ... on ExternalProvider { name location { name city zip_code } }
            }
            sector { name }
            skills { name }
          }
        }
      }
    }
  }
}
"""


def edrh_sud(kind: str, city: str) -> List[dict]:
    """Récupère les offres PACA depuis l'API GraphQL d'edrh.fr avec localisation exacte."""
    if kind not in ("cdi", "cdd", "stage", "alternance", "local"):
        return []
    city_key = (city or "").strip().lower()
    territory = _EDRH_TERRITORY_BY_CITY.get(city_key, "")
    if not territory and city_key not in ("", "france"):
        return []
    territories = [territory] if territory else ["alpes-maritimes", "var"]
    results: List[dict] = []
    seen_urls = set()

    from sources.http import _post_json
    for terr in territories:
        page = 1
        last_page = 1
        while page <= last_page and page <= 8:
            resp = _post_json(
                "https://api.edrh.fr/graphql",
                {
                    "query": _EDRH_GQL_QUERY,
                    "variables": {
                        "slug": "emploi/offres-demploi",
                        "page": page,
                        "offerFilters": {"territory": terr},
                    },
                },
                headers={"Origin": "https://edrh.fr", "Referer": "https://edrh.fr/"},
            )
            if not resp:
                break
            try:
                payload = resp.json()
            except ValueError:
                break
            blocks = ((payload.get("data") or {}).get("pageByFullSlug") or {}).get("blocks") or []
            ob = None
            for b in blocks:
                if isinstance(b, dict) and b.get("__typename") == "OfferListBlock":
                    ob = b.get("offersByFilters")
                    break
            if not isinstance(ob, dict):
                break
            pag = ob.get("paginatorInfo") or {}
            last_page = int(pag.get("lastPage") or 1)
            items = ob.get("data") or []
            if not items:
                break
            for item in items:
                if not isinstance(item, dict) or item.get("filled"):
                    continue
                title = (item.get("label") or "").strip()
                full_slug = (item.get("full_slug") or "").strip().lstrip("/")
                href = f"https://edrh.fr/emploi/offre/{full_slug}" if full_slug else (item.get("url") or "").strip()
                if not title or not href or href in seen_urls:
                    continue
                seen_urls.add(href)

                loc_obj = item.get("location") if isinstance(item.get("location"), dict) else {}
                prov = item.get("provider") if isinstance(item.get("provider"), dict) else {}
                loc_city = (loc_obj.get("city") or "").strip()
                zip_code = (loc_obj.get("zip_code") or "").strip()
                if not loc_city and not zip_code:
                    # Ne pas hériter aveuglément de la ville du siège/franchiseur si le lieu du poste est absent
                    loc_str = "Alpes-Maritimes" if terr == "alpes-maritimes" else ("Var" if terr == "var" else "PACA")
                else:
                    loc_str = f"{loc_city} ({zip_code})" if loc_city and zip_code else loc_city

                company = (prov.get("name") or "").strip()
                raw_desc = str(item.get("description") or "")
                desc_loc_m = re.search(r"\{['\"]libelleLieuTravail['\"][^}]+\}", raw_desc)
                if desc_loc_m:
                    comm_m = re.search(r"['\"]libelleCommuneLieuTravail['\"]\s*:\s*['\"]([^'\"]+)['\"]", desc_loc_m.group(0))
                    lieu_m = re.search(r"['\"]libelleLieuTravail['\"]\s*:\s*['\"]([^'\"]+)['\"]", desc_loc_m.group(0))
                    cp_m = re.search(r"['\"]codePostal['\"]\s*:\s*['\"](\d{5})['\"]", desc_loc_m.group(0))
                    if comm_m and comm_m.group(1).strip():
                        loc_city = comm_m.group(1).strip()
                    elif lieu_m and lieu_m.group(1).strip():
                        loc_city = lieu_m.group(1).strip().title()
                    if cp_m:
                        zip_code = cp_m.group(1).strip()
                    elif comm_m or lieu_m:
                        zip_code = ""
                    if loc_city or zip_code:
                        loc_str = f"{loc_city} ({zip_code})" if loc_city and zip_code else (loc_city or zip_code)
                clean_desc = re.sub(r"\{['\"]libelleLieuTravail['\"][^}]+\}", "", raw_desc).strip()
                clean_desc = re.sub(r"\n{3,}", "\n\n", clean_desc)
                c_raw = str(item.get("contract") or "").strip()
                default_c = _EDRH_CONTRACT_MAP.get(c_raw, "cdi" if kind == "local" else kind)
                low = f"{title} {clean_desc}".lower()
                detected_c = detect_contract(title, low[:2000], default_c)
                if kind in ("cdi", "cdd", "stage", "alternance") and detected_c != kind:
                    continue

                pub = str(item.get("published_at") or "")[:10] or None
                m = _mission(
                    title,
                    href,
                    "eDRH Sud",
                    company=company,
                    location=loc_str,
                    published=pub,
                    contract=detected_c,
                )
                if loc_obj.get("lat") is not None and loc_obj.get("long") is not None:
                    m["latitude"] = loc_obj["lat"]
                    m["longitude"] = loc_obj["long"]
                deg = _EDRH_DEGREE_MAP.get(str(item.get("degree_level") or ""), "")
                if deg:
                    m["education"] = deg
                skills = [s.get("name") for s in (item.get("skills") or []) if isinstance(s, dict) and s.get("name")]
                if skills:
                    m["skills_req"] = ", ".join(skills[:8])
                if item.get("candidacies_count") is not None:
                    m["applicants"] = item["candidacies_count"]
                m["details"] = low[:6000]
                m["details_snippet"] = clean_desc[:6000] or title
                results.append(m)
            page += 1
    return results


def hosco(kind: str, city: str) -> List[dict]:
    """Récupère les offres hôtellerie-restauration-tourisme depuis hosco.com/fr."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    results: List[dict] = []
    seen_urls = set()
    resp = _get("https://www.hosco.com/fr/emplois", params={"location": city})
    if not resp:
        return results
    soup = BeautifulSoup(resp.text, "html.parser")
    for a in soup.select("a[href*='/fr/emplois/']"):
        href_raw = (a.get("href") or "").split("?")[0]
        parts = href_raw.strip("/").split("/")
        if len(parts) < 4 or parts[2] in ("a", "chez", "location", "page"):
            continue
        href = urljoin("https://www.hosco.com", href_raw)
        if href in seen_urls:
            continue
        title = _text(a)
        if not title or len(title) < 4 or title.lower().startswith("emplois "):
            continue
        seen_urls.add(href)
        card = a.find_parent("article") or a.find_parent("li") or (a.parent.parent if a.parent and a.parent.parent else a.parent)
        lines = [ln.strip() for ln in (card.get_text("\n") if card else "").splitlines() if ln.strip()]
        if len(lines) > 25:
            lines = [title]
        company = lines[0] if lines and lines[0] != title and "il y a" not in lines[0].lower() else ""
        loc = next((ln for ln in lines if "," in ln or "france" in ln.lower() or city.lower() in ln.lower()), "")
        full_txt = " · ".join(lines) or title
        low = full_txt.lower()
        m = _mission(
            title,
            href,
            "Hosco",
            company=company,
            location=loc,
            contract=detect_contract(title, low, "cdi" if kind == "local" else kind),
        )
        m["details"] = low[:2000]
        m["details_snippet"] = full_txt[:6000]
        results.append(m)
    return results


_NICE_COLLECTIVITE_MAP = {
    "METROPOLE NICE COTE D'AZUR": "Métropole Nice Côte d'Azur",
    "VILLE DE NICE": "Ville de Nice",
    "NICE CCAS": "CCAS de Nice",
}


def _clean_nice_metropole_desc(container) -> List[str]:
    """Extrait les paragraphes et puces d'une fiche Nice Côte d'Azur sans couper les balises inline."""
    if not container:
        return []
    blocks: List[str] = []
    seen = set()
    for el in container.find_all(["h1", "h2", "h3", "h4", "h5", "h6", "p", "li"]):
        # Évite de dupliquer un <p> imbriqué dans un <li> déjà ou bientôt traité
        if el.name == "p" and el.find_parent("li"):
            continue
        txt = re.sub(r"\s+", " ", el.get_text(" ", strip=True)).strip()
        txt = re.sub(r"\s+([,.;:!?])", r"\1", txt)
        if not txt or txt in seen:
            continue
        seen.add(txt)
        blocks.append(f"• {txt}" if el.name == "li" else txt)
    if blocks:
        return blocks
    fallback = re.sub(r"\s+", " ", container.get_text(" ", strip=True)).strip()
    return [fallback] if fallback else []


def _enrich_nice_metropole_offer(m: dict) -> dict:
    """Récupère la fiche détail complète d'une offre Nice Côte d'Azur."""
    resp = _get(m["url"])
    if not resp:
        return m
    resp.encoding = "utf-8"
    soup = BeautifulSoup(resp.text, "html.parser")

    # 1. Métadonnées structurées (<dl> dans .job-detail-reference)
    meta: dict = {}
    dl = soup.select_one(".job-detail-reference dl")
    if dl:
        for dt, dd in zip(dl.find_all("dt"), dl.find_all("dd")):
            k = dt.get_text(" ", strip=True).lower().rstrip(" :")
            v = re.sub(r"\s+", " ", dd.get_text(" ", strip=True)).strip()
            if k and v and v != "-" and k not in meta:
                meta[k] = v

    if meta.get("collectivité"):
        raw_comp = meta["collectivité"].strip()
        m["company"] = _NICE_COLLECTIVITE_MAP.get(
            raw_comp.upper(),
            raw_comp.title() if raw_comp.isupper() else raw_comp,
        )

    localisation = meta.get("localisation", "")
    lieu = meta.get("lieu de travail", "")
    if lieu:
        lieu = re.sub(r"^Direction\s+[^-–]+[-–]\s*", "", lieu, flags=re.IGNORECASE).strip()
        if "nice" not in lieu.lower() and localisation.lower().startswith("nice"):
            lieu = f"{lieu}, Nice"
        m["location"] = lieu
    elif localisation and localisation.lower() != "provence-alpes-côte d'azur":
        m["location"] = localisation

    # 2. Corps de l'annonce (.job-detail-desc) sans bruit header/bouton
    desc_el = soup.select_one(".job-detail-desc")
    if not desc_el:
        main_el = soup.select_one("main") or soup.body
        if main_el:
            for tag in main_el.select(
                "script, style, nav, button, .job-detail-header, .job-detail-reference, .job-detail-commentaire, .job-detail-action"
            ):
                tag.decompose()
            desc_el = main_el
    desc_lines = _clean_nice_metropole_desc(desc_el)
    desc_text = "\n".join(desc_lines)

    # 3. Détection fiable du contrat (vacataire / contractuel prioritaire sur catégorie A/B/C)
    contrat_meta = meta.get("contrat", "")
    title_l = m["title"].lower()
    contrat_l = contrat_meta.lower()
    low_desc = desc_text.lower()
    if re.search(r"\b(?:vacataire|cdd|saisonnier|saison)\b", f"{title_l} {contrat_l}"):
        m["contract"] = "cdd"
    elif re.search(r"\b(?:titulaire|laur[eé]at|fonctionnaire)\b", f"{title_l} {contrat_l}"):
        m["contract"] = "fonctionnaire"
    elif "contractuel" in f"{title_l} {contrat_l}":
        m["contract"] = "cdd"
    else:
        default_c = (
            "cdd"
            if re.search(r"\b(?:vacataire|saison|cdd|contractuel)\b", low_desc[:2000])
            else ("fonctionnaire" if re.search(r"\btitulaire|fonctionnaire|cat[eé]gorie\s+[abc]\b", low_desc[:2000]) or meta.get("catégorie") else "cdi")
        )
        m["contract"] = detect_contract(m["title"], f"{contrat_meta} {low_desc[:2000]}", default_c)

    # 4. Formatage propre du snippet (métadonnées condensées + description lisible)
    meta_order = [
        ("référence", "Référence"),
        ("contrat", "Contrat"),
        ("direction", "Direction"),
        ("localisation", "Localisation"),
        ("lieu de travail", "Lieu de travail"),
        ("filière", "Filière"),
        ("domaine", "Domaine"),
        ("catégorie", "Catégorie"),
        ("cadre d'emploi", "Cadre d'emploi"),
        ("date limite", "Date limite"),
    ]
    meta_parts = [f"{label} : {meta[key]}" for key, label in meta_order if meta.get(key)]
    sections = []
    if meta_parts:
        sections.append(" | ".join(meta_parts))
    if desc_text:
        sections.append(desc_text)
    full_text = "\n\n".join(sections).strip() or m["title"]

    m["details"] = full_text.lower()[:6000]
    m["details_snippet"] = full_text[:6000]
    m["required_years"] = _required_years(full_text)
    return m


def nice_metropole(kind: str, city: str) -> List[dict]:
    """Récupère les offres publiques de la Ville & Métropole Nice Côte d'Azur (avec fiches complètes)."""
    if (city or "").strip().lower() != "nice" or kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://recrutement.nicecotedazur.org/front-jobs.html?direct")
    if not resp:
        return []
    resp.encoding = "utf-8"
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen_urls = set()

    rows = soup.select("table tbody tr")
    if rows:
        for tr in rows:
            a = tr.select_one("a[href*='front-jobs-detail.html']")
            if not a:
                continue
            href = urljoin("https://recrutement.nicecotedazur.org/", a.get("href") or "")
            title = _text(a)
            if not href or not title or len(title) < 4 or href in seen_urls:
                continue
            seen_urls.add(href)
            tds = tr.find_all("td")
            pub = _text(tds[0]) if len(tds) > 0 else ""
            published = pub if re.fullmatch(r"\d{4}-\d{2}-\d{2}", pub) else None
            contrat_td = _text(tds[3]) if len(tds) > 3 else ""
            low = f"{title} {contrat_td}".lower()
            m = _mission(
                title,
                href,
                "Nice Côte d'Azur",
                company="Ville / Métropole Nice Côte d'Azur",
                location="Nice",
                published=published,
                contract=detect_contract(
                    title,
                    low,
                    "cdd" if re.search(r"\b(?:vacataire|saison|cdd|contractuel)\b", low) else "cdi",
                ),
            )
            m["details"] = low
            m["details_snippet"] = title
            results.append(m)
    else:
        for a in soup.select("a[href*='front-jobs-detail.html']"):
            href = urljoin("https://recrutement.nicecotedazur.org/", a.get("href") or "")
            title = _text(a)
            if not href or not title or len(title) < 4 or href in seen_urls:
                continue
            seen_urls.add(href)
            low = title.lower()
            m = _mission(
                title,
                href,
                "Nice Côte d'Azur",
                company="Ville / Métropole Nice Côte d'Azur",
                location="Nice",
                contract=detect_contract(title, low, "cdd" if "vacataire" in low or "saison" in low else "cdi"),
            )
            m["details"] = low
            m["details_snippet"] = title
            results.append(m)

    if results:
        with ThreadPoolExecutor(max_workers=10) as pool:
            results = list(pool.map(_enrich_nice_metropole_offer, results))
    return results


def crit_job(kind: str, city: str) -> List[dict]:
    """Récupère les offres locales & intérim/CDI depuis crit-job.com (paginé)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    results: List[dict] = []
    seen_urls = set()
    for page in range(1, 6):
        params = {"localisation": city, "localisationRayon": 25}
        if page > 1:
            params["page"] = page
        resp = _get("https://www.crit-job.com/offres/", params=params)
        if not resp:
            break
        resp.encoding = "utf-8"
        soup = BeautifulSoup(resp.text, "html.parser")
        added = 0
        for a in soup.select("a[href*='/offres/']"):
            href_raw = a.get("href") or ""
            if href_raw.rstrip("/").endswith("/offres") or "?" in href_raw:
                continue
            href = urljoin("https://www.crit-job.com", href_raw)
            if href in seen_urls:
                continue
            card_txt = _text(a)
            if not card_txt or len(card_txt) < 6:
                continue
            seen_urls.add(href)
            added += 1
            title = _text(a.select_one("h2, h3, .title")) or card_txt.split("Contrat")[0].strip()
            low = card_txt.lower()
            loc_m = re.search(r"([A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ\s'\-]{1,35}\(\d{5}\))", card_txt)
            sal_m = re.search(r"(\d[\d\s.,]{1,8}\s*€(?:\s*(?:à|-|–)\s*\d[\d\s.,]{1,8}\s*€)?)", card_txt)
            rate = ""
            if sal_m:
                rate = sal_m.group(1).strip() + (" / h" if "salaire / heure" in low else "")
            m = _mission(
                title[:120],
                href,
                "Crit Intérim",
                company="CRIT",
                location=loc_m.group(1).strip() if loc_m else city,
                rate=rate,
                contract=detect_contract(title, low, "interim"),
            )
            m["details"] = low[:2000]
            m["details_snippet"] = card_txt[:6000]
            results.append(m)
        if added == 0:
            break
    return results


def aeroport_nice(kind: str, city: str) -> List[dict]:
    """Récupère les offres d'Aéroports de la Côte d'Azur (Nice, Cannes, Golfe de Saint-Tropez)."""
    if kind not in ("cdi", "cdd", "stage", "alternance", "local"):
        return []
    city_key = (city or "").strip().lower()
    if city_key not in ("nice", "antibes", "cannes", "cagnes-sur-mer", "france"):
        return []
    resp = _get("https://aca-career.talent-soft.com/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen_urls = set()
    for a in soup.select("a[href*='/offre-de-emploi/emploi-']"):
        href = urljoin("https://aca-career.talent-soft.com", a.get("href") or "")
        title = _text(a)
        title = re.sub(r"\b(H\s*/\s*F)\s*\(\s*H\s*/\s*F\s*\)|\bH/F\s+H/F\b", r"H/F", title, flags=re.I).strip()
        if not href or not title or len(title) < 4 or href in seen_urls:
            continue
        seen_urls.add(href)
        card = a.parent
        for _ in range(3):
            if card and card.parent and len(_text(card)) < len(title) + 15:
                card = card.parent
        card_txt = _text(card) if card else title
        loc = "Nice Aéroport"
        check_txt = f"{title} {card_txt}"
        if not re.search(r"\b(?:cannes|mandelieu|saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            d_resp = _get(href)
            if d_resp:
                check_txt = f"{check_txt} {_text(BeautifulSoup(d_resp.text, 'html.parser'))[:3000]}"
        if re.search(r"\b(?:cannes|mandelieu)\b", check_txt, re.I):
            loc = "Cannes-Mandelieu"
        elif re.search(r"\b(?:saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            loc = "Saint-Tropez"
        low = f"{title} {card_txt}".lower()
        detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "stage", "alternance") and detected_c != kind:
            continue
        m = _mission(
            title[:140],
            href,
            "Aéroports Côte d'Azur",
            company="Aéroports de la Côte d'Azur",
            location=loc,
            contract=detected_c,
        )
        m["details"] = low[:2000]
        m["details_snippet"] = card_txt[:6000]
        results.append(m)
    return results


_ARMONIA_DEPT_BY_CITY = {
    "nice": "06",
    "antibes": "06",
    "cannes": "06",
    "menton": "06",
    "toulon": "83",
    "paris": "75",
    "lyon": "69",
    "marseille": "13",
    "bordeaux": "33",
    "toulouse": "31",
    "lille": "59",
    "nantes": "44",
}


def armonia_evenementiel(kind: str, city: str) -> List[dict]:
    """Récupère les offres accueil & événementiel du groupe Armonia (Mahola, Charlestown)."""
    if kind not in ("cdi", "cdd", "interim", "local"):
        return []
    city_key = (city or "").strip().lower()
    target_dept = _ARMONIA_DEPT_BY_CITY.get(city_key, "")
    results: List[dict] = []
    seen_urls = set()

    for page in range(1, 4):
        resp = _get(
            "https://recrutement.armonia.team/wp-json/wp/v2/job",
            params={"per_page": 100, "page": page},
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
        )
        if not resp:
            break
        try:
            items = resp.json()
        except ValueError:
            break
        if not isinstance(items, list) or not items:
            break
        for item in items:
            if not isinstance(item, dict):
                continue
            href = str(item.get("link") or "").strip()
            if not href or href in seen_urls:
                continue
            meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            item_city = str(meta.get("job_location_city") or "").strip()
            dept = str(meta.get("job_location_department_code") or "").strip()
            postal = str(meta.get("job_location_post_code") or "").strip()
            if city_key and city_key != "france":
                if target_dept and dept and dept != target_dept:
                    continue
                if not target_dept and city_key not in item_city.lower():
                    continue
            seen_urls.add(href)

            title = str(meta.get("job_title") or "").strip() or _text(
                BeautifulSoup(str((item.get("title") or {}).get("rendered") or ""), "html.parser")
            )
            if not title:
                continue
            brand = str(meta.get("job_custom_armonia_brand") or meta.get("job_recruiter") or "Armonia").strip()
            company = f"{brand} (Armonia)" if brand.lower() != "armonia" else "Armonia"
            ctype = str(meta.get("job_custom_armonia_job-type") or meta.get("job_contract_type") or "").strip()

            parts = []
            for k in ("job_offer_mission", "job_offer_profile", "job_offer_company"):
                raw_html = str(meta.get(k) or "").strip()
                if raw_html:
                    parts.append(_text(BeautifulSoup(raw_html, "html.parser")))
            desc_txt = "\n\n".join(p for p in parts if p).strip()
            low = f"{title} {ctype} {desc_txt}".lower()
            detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "interim") and detected_c != kind:
                continue

            sal_disp = str(meta.get("job_salary_display") or "").strip()
            sal_base = str(meta.get("job_salary_base") or "").strip()
            rate = f"{sal_disp}/{sal_base}".strip("/") if sal_disp else ""
            loc = f"{postal} {item_city}".strip() or city

            m = _mission(
                title[:140],
                href,
                f"Armonia ({brand})",
                company=company,
                location=loc,
                rate=rate,
                published=str(item.get("date") or "")[:10],
                contract=detected_c,
            )
            m["details"] = low[:2000]
            if desc_txt:
                m["details_snippet"] = desc_txt[:6000]
            try:
                lat = meta.get("job_location_latitude")
                lng = meta.get("job_location_longitude")
                if lat and lng:
                    m["latitude"] = float(lat)
                    m["longitude"] = float(lng)
            except (TypeError, ValueError):
                pass
            results.append(m)
        if len(items) < 100:
            break
    return results


def _boulangerie_loc_matches_city(loc_text: str, city: str) -> bool:
    c = (city or "").strip().lower()
    if not c or c in ("france", "toute la france", "all"):
        return True
    low = (loc_text or "").strip().lower()
    if not low:
        return False
    if re.search(rf"\b{re.escape(c)}\b", low):
        return True
    if "nice" in c:
        return bool(re.search(r"\b(?:06\d{0,3}|alpes[- ]maritimes|cannes|antibes|grasse|menton|cagnes|monaco|sophia|vallauris|vence|carros|beausoleil|saint[- ]laurent[- ]du[- ]var)\b", low))
    if "toulon" in c:
        return bool(re.search(r"\b(?:83\d{0,3}|var|hy[eè]res|fr[eé]jus|draguignan|la\s+seyne)\b", low))
    if "saintes" in c:
        return bool(re.search(r"\b(?:17\d{0,3}|charente[- ]maritime|rochefort|royan|la\s+rochelle|cognac)\b", low))
    return False


def _decode_js_str(raw_quoted: str) -> str:
    """Décode une chaîne JS entre guillemets doubles sans évaluer de code."""
    try:
        return str(json.loads(raw_quoted))
    except Exception:
        return raw_quoted.strip('"').replace('\\n', '\n').replace('\\"', '"')


def _parse_emploiboulangerie_ssr(html_txt: str, kind: str, city: str) -> List[dict]:
    """Extrait les annonces depuis le payload SSR TanStack de emploiboulangerie.fr/annonces."""
    idx = html_txt.find("listings:")
    if idx < 0:
        return []
    chunk = html_txt[idx:]
    results: List[dict] = []
    seen_urls = set()
    # Chaque objet annonce contient slug:"...",title:"...",...,location:"...",...,description:"..."
    for m in re.finditer(
        r'slug:("(?:[^"\\]|\\.)+"),title:("(?:[^"\\]|\\.)+").{0,500}?location:("(?:[^"\\]|\\.)+")',
        chunk,
        re.S,
    ):
        slug = _decode_js_str(m.group(1)).strip()
        title = _decode_js_str(m.group(2)).strip()
        loc = _decode_js_str(m.group(3)).strip()
        if not slug or not title or not loc or loc.lower() == "france":
            continue
        if city and not _boulangerie_loc_matches_city(loc, city):
            continue
        href = f"https://emploiboulangerie.fr/annonces/{slug}"
        if href in seen_urls:
            continue
        seen_urls.add(href)
        tail = chunk[m.end():m.end() + 2500]
        desc_m = re.search(r'description:("(?:[^"\\]|\\.)*")', tail)
        desc = _decode_js_str(desc_m.group(1)).strip() if desc_m else ""
        comp_m = re.search(r'company(?:Name)?:("(?:[^"\\]|\\.)*")', tail)
        company = _decode_js_str(comp_m.group(1)).strip() if comp_m else ""
        low = f"{title} {desc}".lower()
        detected = detect_contract(title, low, "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(
            title,
            href,
            "EmploiBoulangerie",
            company=company,
            location=loc,
            contract=detected,
        )
        item["details"] = low[:2000]
        item["details_snippet"] = (desc or f"{title} · {loc}")[:6000]
        results.append(item)
    return results


def emploi_boulangerie(kind: str, city: str) -> List[dict]:
    """Récupère les offres boulangerie & pâtisserie depuis emploiboulangerie.fr."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    results: List[dict] = []
    seen_urls = set()
    target_url = f"https://emploiboulangerie.fr/annonces?q={quote(city)}" if city else "https://emploiboulangerie.fr/annonces"
    annonces_resp = _get(target_url)
    if annonces_resp:
        annonces_resp.encoding = "utf-8"
        for item in _parse_emploiboulangerie_ssr(annonces_resp.text, kind, city):
            if item["url"] not in seen_urls:
                seen_urls.add(item["url"])
                results.append(item)
    if not results and city:
        fallback_resp = _get("https://emploiboulangerie.fr/annonces")
        if fallback_resp:
            fallback_resp.encoding = "utf-8"
            for item in _parse_emploiboulangerie_ssr(fallback_resp.text, kind, city):
                if item["url"] not in seen_urls:
                    seen_urls.add(item["url"])
                    results.append(item)
    if results:
        return results
    resp = _get("https://www.emploiboulangerie.fr/")
    if not resp:
        return []
    resp.encoding = "utf-8"
    soup = BeautifulSoup(resp.text, "html.parser")
    for a in soup.select("a[href*='/annonces/']"):
        href = urljoin("https://www.emploiboulangerie.fr", a.get("href") or "")
        txt = _text(a)
        if not href or not txt or len(txt) < 8 or href in seen_urls:
            continue
        seen_urls.add(href)
        parts = [p.strip() for p in txt.split("·") if p.strip()]
        title = parts[0] if parts else txt
        loc = parts[1] if len(parts) > 1 else ""
        if not loc or loc.lower() == "france":
            d_resp = _get(href)
            if d_resp:
                d_resp.encoding = "utf-8"
                d_txt = _text(BeautifulSoup(d_resp.text, "html.parser"))
                m_loc = re.search(r"Lieu\s*:\s*([^·\n|]{2,60})", d_txt, re.I)
                if m_loc:
                    loc = m_loc.group(1).strip()
        if city and not _boulangerie_loc_matches_city(loc, city):
            continue
        title_loc_m = re.search(r"[—–]\s*([A-Za-zÀ-ÿ'’\-\s]{2,40})$", title or "")
        if city and title_loc_m:
            title_loc = title_loc_m.group(1).strip()
            if title_loc.lower() not in ("cdi", "cdd", "h/f", "f/h") and not _boulangerie_loc_matches_city(title_loc, city):
                continue
        if not loc or loc.lower() == "france":
            continue
        low = txt.lower()
        m = _mission(
            title,
            href,
            "EmploiBoulangerie",
            company="",
            location=loc,
            contract=detect_contract(title, low, "cdi"),
        )
        m["details"] = low
        m["details_snippet"] = txt
        results.append(m)
    return results


_FR_SPORT_LOC_RE = re.compile(
    r"\b(?:france|nice|monaco|cannes|antibes|toulon|paris|lyon|marseille|bordeaux|toulouse|nantes|sophia|remote)\b",
    re.I,
)


def sportyjob(kind: str, city: str) -> List[dict]:
    """Récupère les offres sport (coaching, clubs, équipementiers) en France / Monaco / Remote."""
    if kind not in ("cdi", "cdd", "freelance", "local"):
        return []
    results: List[dict] = []
    seen_urls = set()
    for page in range(1, 4):
        url = "https://sportyjob.com/sport-jobs/" if page == 1 else f"https://sportyjob.com/sport-jobs/page/{page}/"
        resp = _get(url)
        if not resp:
            break
        resp.encoding = "utf-8"
        soup = BeautifulSoup(resp.text, "html.parser")
        cards = soup.select(".job_listing")
        if not cards:
            break
        for card in cards:
            a = card.select_one("a[href]")
            if not a:
                continue
            href = urljoin("https://sportyjob.com", a.get("href") or "")
            if not href or href in seen_urls:
                continue
            card_txt = _text(card)
            if not _FR_SPORT_LOC_RE.search(card_txt):
                continue
            seen_urls.add(href)
            title = _text(card.select_one("h3, h2, .job_listing-title")) or _text(a)
            company = _text(card.select_one(".job_listing-company strong, .company"))
            loc = _text(card.select_one(".job_listing-location, .location")) or "France"
            low = card_txt.lower()
            remote = "full" if "remote" in low or "télétravail" in low else ""
            m = _mission(
                title[:120],
                href,
                "Sportyjob",
                company=company,
                location=loc,
                remote=remote,
                contract=detect_contract(title, low, "cdi" if kind == "local" else kind),
            )
            m["details"] = low[:2000]
            m["details_snippet"] = card_txt[:6000]
            results.append(m)
    return results


def profilculture(kind: str, city: str) -> List[dict]:
    """Récupère les offres culture, patrimoine, spectacle et communication depuis profilculture.com."""
    if kind not in ("cdi", "cdd", "freelance", "local"):
        return []
    results: List[dict] = []
    seen_urls = set()
    urls = [
        "https://www.profilculture.com/annonce/Emplois-culture-communication-1",
        "https://www.profilculture.com/annonce/Emplois-culture-communication-1?page=2",
        "https://www.profilculture.com/annonce/Emplois-Spectacle-Vivant",
        "https://www.profilculture.com/annonce/Emplois-Evenementiel",
        "https://www.profilculture.com/annonce/Emplois-Audiovisuel",
        "https://www.profilculture.com/annonce/search?search=photographe",
    ]
    for url in urls:
        resp = _get(url)
        if not resp:
            continue
        resp.encoding = "utf-8"
        soup = BeautifulSoup(resp.text, "html.parser")
        cards = soup.select("a.link_offre[href]")
        if not cards:
            continue
        for a in cards:
            href = urljoin("https://www.profilculture.com", a.get("href") or "")
            if not href or not href.endswith(".html") or href in seen_urls:
                continue
            seen_urls.add(href)
            title = _text(a.select_one("h6, h5, h4")) or _text(a)
            if not title:
                continue
            smalls = [_text(el) for el in a.select(".entity small") if _text(el)]
            company = smalls[0] if len(smalls) >= 1 else ""
            loc = smalls[1] if len(smalls) >= 2 else "France"
            about_txt = _text(a.select_one(".about"))
            low = f"{title} {company} {loc} {about_txt}".lower()
            remote = "full" if "télétravail" in low or "remote" in low else ""
            m = _mission(
                title[:120],
                href,
                "ProfilCulture",
                company=company,
                location=loc,
                remote=remote,
                contract=detect_contract(title, about_txt.lower(), "cdi" if kind == "local" else kind),
            )
            m["details"] = low[:2000]
            m["details_snippet"] = f"{title} — {company} — {loc} — {about_txt}"[:6000]
            results.append(m)
    return results


def _slugify_city(city: str) -> str:
    raw = unicodedata.normalize("NFKD", city or "").encode("ascii", "ignore").decode().lower().strip()
    return re.sub(r"[^a-z0-9]+", "-", raw).strip("-")


def elan_hugodecrypte(kind: str, city: str) -> List[dict]:
    """Récupère les offres d'Élan par HugoDécrypte (jobs.hugodecrypte.com) autour de la ville."""
    if kind not in ("cdi", "cdd", "freelance", "local"):
        return []
    city_slug = _slugify_city(city)
    if not city_slug:
        return []
    results: List[dict] = []
    seen_urls = set()
    contract_re = re.compile(r"^(?:cdi|cdd|alternance|stage|freelance|int[eé]rim|vie|apprentissage)$", re.I)
    meta_re = re.compile(r"^(?:bac\b|[><=]\s*\d+\s*ans?|temps\s+(?:plein|partiel)|.*t[eé]l[eé]travail)", re.I)

    for page in range(1, 6):
        url = f"https://jobs.hugodecrypte.com/offres/ville-{city_slug}"
        if page > 1:
            url += f"?page={page}"
        resp = _get(url)
        if not resp:
            break
        resp.encoding = "utf-8"
        soup = BeautifulSoup(resp.text, "html.parser")
        cards = [
            a for a in soup.select("a[href*='/entreprises/']")
            if "/offres/" in (a.get("href") or "")
        ]
        if not cards:
            break
        added = 0
        for a in cards:
            href = urljoin("https://jobs.hugodecrypte.com", a.get("href") or "").split("?")[0]
            if not href or href in seen_urls:
                continue
            seen_urls.add(href)
            added += 1

            title = _text(a.select_one("h2"))
            if not title:
                aria = (a.get("aria-label") or "").strip()
                title = re.sub(r"^Voir l'offre\s*:\s*", "", aria, flags=re.I).strip()
            if not title:
                continue

            comp_el = a.select_one("p.text-xs.font-medium") or a.select_one("p")
            company = _text(comp_el)
            badges = [_text(p) for p in a.select("span p") if _text(p)]
            if not badges:
                badges = [_text(sp) for sp in a.select("span") if _text(sp)]

            contract_txt = ""
            loc = ""
            edu = ""
            exp = ""
            remote = ""
            for b in badges:
                bl = b.lower()
                if not contract_txt and contract_re.match(b.strip()):
                    contract_txt = b.strip()
                elif "télétravail" in bl:
                    if "pas de télétravail" in bl:
                        remote = ""
                    elif "complet" in bl or "100%" in bl or "total" in bl:
                        remote = "full"
                    else:
                        remote = "partial"
                elif bl.startswith("bac"):
                    edu = b.strip()
                elif re.match(r"^[><=]\s*\d+\s*ans?$", bl):
                    exp = b.strip()
                elif not loc and not meta_re.match(b.strip()):
                    loc = b.strip()

            full_txt = " · ".join([p for p in [company, title, *badges] if p])
            low = full_txt.lower()
            detected_c = detect_contract(title, f"{contract_txt} {low}", "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "freelance") and detected_c != kind:
                continue

            m = _mission(
                title[:140],
                href,
                "Élan (HugoDécrypte)",
                company=company,
                location=loc or city,
                remote=remote,
                contract=detected_c,
            )
            m["details"] = low[:2000]
            m["details_snippet"] = full_txt[:6000]
            if edu:
                m["education"] = edu
            if exp:
                m["experience_req"] = exp
            results.append(m)
        if added == 0:
            break
    return results


def aeroport_nice(kind: str, city: str) -> List[dict]:
    """Récupère les offres d'Aéroports de la Côte d'Azur (Nice, Cannes, Golfe de Saint-Tropez)."""
    if kind not in ("cdi", "cdd", "stage", "alternance", "local"):
        return []
    city_key = (city or "").strip().lower()
    if city_key not in ("nice", "antibes", "cannes", "cagnes-sur-mer", "france"):
        return []
    resp = _get("https://aca-career.talent-soft.com/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen_urls = set()
    for a in soup.select("a[href*='/offre-de-emploi/emploi-']"):
        href = urljoin("https://aca-career.talent-soft.com", a.get("href") or "")
        title = _text(a)
        title = re.sub(r"\b(H\s*/\s*F)\s*\(\s*H\s*/\s*F\s*\)|\bH/F\s+H/F\b", r"H/F", title, flags=re.I).strip()
        if not href or not title or len(title) < 4 or href in seen_urls:
            continue
        seen_urls.add(href)
        card = a.parent
        for _ in range(3):
            if card and card.parent and len(_text(card)) < len(title) + 15:
                card = card.parent
        card_txt = _text(card) if card else title
        loc = "Nice Aéroport"
        check_txt = f"{title} {card_txt}"
        if not re.search(r"\b(?:cannes|mandelieu|saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            d_resp = _get(href)
            if d_resp:
                check_txt = f"{check_txt} {_text(BeautifulSoup(d_resp.text, 'html.parser'))[:3000]}"
        if re.search(r"\b(?:cannes|mandelieu)\b", check_txt, re.I):
            loc = "Cannes-Mandelieu"
        elif re.search(r"\b(?:saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            loc = "Saint-Tropez"
        low = f"{title} {card_txt}".lower()
        detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "stage", "alternance") and detected_c != kind:
            continue
        m = _mission(
            title[:140],
            href,
            "Aéroports Côte d'Azur",
            company="Aéroports de la Côte d'Azur",
            location=loc,
            contract=detected_c,
        )
        m["details"] = low[:2000]
        m["details_snippet"] = card_txt[:6000]
        results.append(m)
    return results


_ARMONIA_DEPT_BY_CITY = {
    "nice": "06",
    "antibes": "06",
    "cannes": "06",
    "menton": "06",
    "toulon": "83",
    "paris": "75",
    "lyon": "69",
    "marseille": "13",
    "bordeaux": "33",
    "toulouse": "31",
    "lille": "59",
    "nantes": "44",
}


def armonia_evenementiel(kind: str, city: str) -> List[dict]:
    """Récupère les offres accueil & événementiel du groupe Armonia (Mahola, Charlestown)."""
    if kind not in ("cdi", "cdd", "interim", "local"):
        return []
    city_key = (city or "").strip().lower()
    target_dept = _ARMONIA_DEPT_BY_CITY.get(city_key, "")
    results: List[dict] = []
    seen_urls = set()

    for page in range(1, 4):
        resp = _get(
            "https://recrutement.armonia.team/wp-json/wp/v2/job",
            params={"per_page": 100, "page": page},
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
        )
        if not resp:
            break
        try:
            items = resp.json()
        except ValueError:
            break
        if not isinstance(items, list) or not items:
            break
        for item in items:
            if not isinstance(item, dict):
                continue
            href = str(item.get("link") or "").strip()
            if not href or href in seen_urls:
                continue
            meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            item_city = str(meta.get("job_location_city") or "").strip()
            dept = str(meta.get("job_location_department_code") or "").strip()
            postal = str(meta.get("job_location_post_code") or "").strip()
            if city_key and city_key != "france":
                if target_dept and dept and dept != target_dept:
                    continue
                if not target_dept and city_key not in item_city.lower():
                    continue
            seen_urls.add(href)

            title = str(meta.get("job_title") or "").strip() or _text(
                BeautifulSoup(str((item.get("title") or {}).get("rendered") or ""), "html.parser")
            )
            if not title:
                continue
            brand = str(meta.get("job_custom_armonia_brand") or meta.get("job_recruiter") or "Armonia").strip()
            company = f"{brand} (Armonia)" if brand.lower() != "armonia" else "Armonia"
            ctype = str(meta.get("job_custom_armonia_job-type") or meta.get("job_contract_type") or "").strip()

            parts = []
            for k in ("job_offer_mission", "job_offer_profile", "job_offer_company"):
                raw_html = str(meta.get(k) or "").strip()
                if raw_html:
                    parts.append(_text(BeautifulSoup(raw_html, "html.parser")))
            desc_txt = "\n\n".join(p for p in parts if p).strip()
            low = f"{title} {ctype} {desc_txt}".lower()
            detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "interim") and detected_c != kind:
                continue

            sal_disp = str(meta.get("job_salary_display") or "").strip()
            sal_base = str(meta.get("job_salary_base") or "").strip()
            rate = f"{sal_disp}/{sal_base}".strip("/") if sal_disp else ""
            loc = f"{postal} {item_city}".strip() or city

            m = _mission(
                title[:140],
                href,
                f"Armonia ({brand})",
                company=company,
                location=loc,
                rate=rate,
                published=str(item.get("date") or "")[:10],
                contract=detected_c,
            )
            m["details"] = low[:2000]
            if desc_txt:
                m["details_snippet"] = desc_txt[:6000]
            try:
                lat = meta.get("job_location_latitude")
                lng = meta.get("job_location_longitude")
                if lat and lng:
                    m["latitude"] = float(lat)
                    m["longitude"] = float(lng)
            except (TypeError, ValueError):
                pass
            results.append(m)
        if len(items) < 100:
            break
    return results


def aeroport_nice(kind: str, city: str) -> List[dict]:
    """Récupère les offres d'Aéroports de la Côte d'Azur (Nice, Cannes, Golfe de Saint-Tropez)."""
    if kind not in ("cdi", "cdd", "stage", "alternance", "local"):
        return []
    city_key = (city or "").strip().lower()
    if city_key not in ("nice", "antibes", "cannes", "cagnes-sur-mer", "france"):
        return []
    resp = _get("https://aca-career.talent-soft.com/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen_urls = set()
    for a in soup.select("a[href*='/offre-de-emploi/emploi-']"):
        href = urljoin("https://aca-career.talent-soft.com", a.get("href") or "")
        title = _text(a)
        title = re.sub(r"\b(H\s*/\s*F)\s*\(\s*H\s*/\s*F\s*\)|\bH/F\s+H/F\b", r"H/F", title, flags=re.I).strip()
        if not href or not title or len(title) < 4 or href in seen_urls:
            continue
        seen_urls.add(href)
        card = a.parent
        for _ in range(3):
            if card and card.parent and len(_text(card)) < len(title) + 15:
                card = card.parent
        card_txt = _text(card) if card else title
        loc = "Nice Aéroport"
        check_txt = f"{title} {card_txt}"
        if not re.search(r"\b(?:cannes|mandelieu|saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            d_resp = _get(href)
            if d_resp:
                check_txt = f"{check_txt} {_text(BeautifulSoup(d_resp.text, 'html.parser'))[:3000]}"
        if re.search(r"\b(?:cannes|mandelieu)\b", check_txt, re.I):
            loc = "Cannes-Mandelieu"
        elif re.search(r"\b(?:saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            loc = "Saint-Tropez"
        low = f"{title} {card_txt}".lower()
        detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "stage", "alternance") and detected_c != kind:
            continue
        m = _mission(
            title[:140],
            href,
            "Aéroports Côte d'Azur",
            company="Aéroports de la Côte d'Azur",
            location=loc,
            contract=detected_c,
        )
        m["details"] = low[:2000]
        m["details_snippet"] = card_txt[:6000]
        results.append(m)
    return results


_ARMONIA_DEPT_BY_CITY = {
    "nice": "06",
    "antibes": "06",
    "cannes": "06",
    "menton": "06",
    "toulon": "83",
    "paris": "75",
    "lyon": "69",
    "marseille": "13",
    "bordeaux": "33",
    "toulouse": "31",
    "lille": "59",
    "nantes": "44",
}


def armonia_evenementiel(kind: str, city: str) -> List[dict]:
    """Récupère les offres accueil & événementiel du groupe Armonia (Mahola, Charlestown)."""
    if kind not in ("cdi", "cdd", "interim", "local"):
        return []
    city_key = (city or "").strip().lower()
    target_dept = _ARMONIA_DEPT_BY_CITY.get(city_key, "")
    results: List[dict] = []
    seen_urls = set()

    for page in range(1, 4):
        resp = _get(
            "https://recrutement.armonia.team/wp-json/wp/v2/job",
            params={"per_page": 100, "page": page},
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
        )
        if not resp:
            break
        try:
            items = resp.json()
        except ValueError:
            break
        if not isinstance(items, list) or not items:
            break
        for item in items:
            if not isinstance(item, dict):
                continue
            href = str(item.get("link") or "").strip()
            if not href or href in seen_urls:
                continue
            meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            item_city = str(meta.get("job_location_city") or "").strip()
            dept = str(meta.get("job_location_department_code") or "").strip()
            postal = str(meta.get("job_location_post_code") or "").strip()
            if city_key and city_key != "france":
                if target_dept and dept and dept != target_dept:
                    continue
                if not target_dept and city_key not in item_city.lower():
                    continue
            seen_urls.add(href)

            title = str(meta.get("job_title") or "").strip() or _text(
                BeautifulSoup(str((item.get("title") or {}).get("rendered") or ""), "html.parser")
            )
            if not title:
                continue
            brand = str(meta.get("job_custom_armonia_brand") or meta.get("job_recruiter") or "Armonia").strip()
            company = f"{brand} (Armonia)" if brand.lower() != "armonia" else "Armonia"
            ctype = str(meta.get("job_custom_armonia_job-type") or meta.get("job_contract_type") or "").strip()

            parts = []
            for k in ("job_offer_mission", "job_offer_profile", "job_offer_company"):
                raw_html = str(meta.get(k) or "").strip()
                if raw_html:
                    parts.append(_text(BeautifulSoup(raw_html, "html.parser")))
            desc_txt = "\n\n".join(p for p in parts if p).strip()
            low = f"{title} {ctype} {desc_txt}".lower()
            detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "interim") and detected_c != kind:
                continue

            sal_disp = str(meta.get("job_salary_display") or "").strip()
            sal_base = str(meta.get("job_salary_base") or "").strip()
            rate = f"{sal_disp}/{sal_base}".strip("/") if sal_disp else ""
            loc = f"{postal} {item_city}".strip() or city

            m = _mission(
                title[:140],
                href,
                f"Armonia ({brand})",
                company=company,
                location=loc,
                rate=rate,
                published=str(item.get("date") or "")[:10],
                contract=detected_c,
            )
            m["details"] = low[:2000]
            if desc_txt:
                m["details_snippet"] = desc_txt[:6000]
            try:
                lat = meta.get("job_location_latitude")
                lng = meta.get("job_location_longitude")
                if lat and lng:
                    m["latitude"] = float(lat)
                    m["longitude"] = float(lng)
            except (TypeError, ValueError):
                pass
            results.append(m)
        if len(items) < 100:
            break
    return results


_EXTRACADABRA_POSTAL_CODES = {
    "nice": "06000,06100,06200,06300",
    "toulon": "83000,83100,83200",
    "paris": ",".join(f"750{i:02d}" for i in range(1, 21)),
    "lyon": ",".join(f"6900{i}" for i in range(1, 10)),
    "marseille": ",".join(f"130{i:02d}" for i in range(1, 11)),
    "bordeaux": "33000,33100,33200,33300",
    "toulouse": "31000,31100,31200,31300,31400,31500",
    "lille": "59000,59800",
    "nantes": "44000,44100,44200,44300",
}


def extracadabra(kind: str, city: str) -> List[dict]:
    """Récupère les offres HCR / retail / événementiel depuis l'API publique Extracadabra."""
    if kind not in ("cdi", "cdd", "interim", "local"):
        return []
    city_key = (city or "").strip().lower()
    postal_filter = _EXTRACADABRA_POSTAL_CODES.get(city_key, "")
    results: List[dict] = []
    seen_urls = set()
    unit_map = {"HOUR": "/h", "MONTH": "/mois", "YEAR": "/an", "DAY": "/jour"}

    for page in range(1, 6):
        params: dict = {"page": page}
        if postal_filter:
            params["filter[postal_code]"] = postal_filter
        resp = _get(
            "https://apiv4.extracadabra.com/api/job-offers",
            params=params,
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
        )
        if not resp:
            break
        try:
            payload = resp.json()
        except ValueError:
            break
        offers = payload.get("offers") or []
        if not offers:
            break
        for item in offers:
            if not isinstance(item, dict) or item.get("is_expired"):
                continue
            slug = str(item.get("slug") or "").strip()
            if not slug:
                continue
            href = f"https://www.extracadabra.com/trouver-un-job/emploi/offre/{slug}"
            if href in seen_urls:
                continue
            seen_urls.add(href)

            qual = item.get("qualification") if isinstance(item.get("qualification"), dict) else {}
            cat = item.get("category") if isinstance(item.get("category"), dict) else {}
            qual_name = str(qual.get("name") or "").strip()
            cat_name = str(cat.get("name") or "").strip()
            title = f"{qual_name} - {cat_name}" if qual_name and cat_name else (qual_name or cat_name)
            if not title:
                continue

            etab = item.get("etab") if isinstance(item.get("etab"), dict) else {}
            company = re.sub(r"^[\s\-–]+|[\s\-–]+$", "", str(etab.get("name") or "")).strip()
            item_city = str(item.get("city") or "").strip()
            postal = str(item.get("postal_code") or "").strip()
            loc = f"{postal} {item_city}".strip() or city
            if city_key and city_key != "france" and not postal_filter and city_key not in loc.lower():
                continue

            raw_desc = str(item.get("enriched_description") or etab.get("presentation") or "")
            raw_desc = raw_desc.split("Avec Extracadabra, trouver un job")[0]
            desc_txt = _text(BeautifulSoup(raw_desc.replace("<br>", "\n"), "html.parser")) if raw_desc else ""

            sal = item.get("salary") if isinstance(item.get("salary"), dict) else {}
            amount = sal.get("amount")
            unit_lbl = unit_map.get(str(sal.get("period_unit") or "").upper(), "")
            rate = f"{amount} € {unit_lbl}".strip() if amount else ""

            ctype = str(item.get("contract_type") or "").strip().lower()
            detected_c = detect_contract(title, f"{ctype} {desc_txt[:500]}", "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "interim") and detected_c != kind:
                continue

            m = _mission(
                title[:140],
                href,
                "Extracadabra",
                company=company,
                location=loc,
                rate=rate,
                published=str(item.get("publication_date") or "")[:10],
                contract=detected_c,
            )
            m["details"] = f"{title} {company} {desc_txt}".lower()[:2000]
            if desc_txt:
                m["details_snippet"] = desc_txt[:6000]
            coords = item.get("location")
            if isinstance(coords, list) and len(coords) == 2:
                try:
                    m["latitude"] = float(coords[0])
                    m["longitude"] = float(coords[1])
                except (TypeError, ValueError):
                    pass
            results.append(m)
        if not payload.get("has_next_page"):
            break
    return results


def bluewater_yachting(kind: str, city: str) -> List[dict]:
    """Récupère les offres d'équipage yachting depuis Bluewater Yachting (bureau d'Antibes)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    city_key = (city or "").strip().lower()
    if city_key not in ("nice", "antibes", "cannes", "monaco", "villefranche-sur-mer", "menton", "france"):
        return []
    results: List[dict] = []
    seen_urls = set()
    for start_pos in range(0, 50, 10):
        params = {"action": "search", "start_pos": start_pos} if start_pos > 0 else None
        resp = _get("https://www.bluewateryachting.com/crew-placement/yacht-crew/jobs", params=params)
        if not resp:
            break
        soup = BeautifulSoup(resp.text, "html.parser")
        links = soup.select("a[href*='/yacht-crew-job/']")
        if not links:
            break
        added = 0
        for a in links:
            href = urljoin("https://www.bluewateryachting.com", a.get("href") or "")
            title = _text(a)
            if not href or not title or title.lower() in ("apply", "view") or len(title) < 4 or href in seen_urls:
                continue
            seen_urls.add(href)
            added += 1
            low = title.lower()
            m = _mission(
                title[:140],
                href,
                "Bluewater Yachting",
                company="Bluewater Yachting (Antibes)",
                location="Antibes / Méditerranée",
                contract=detect_contract(title, low, "cdi" if kind == "local" else kind),
            )
            m["details"] = f"{title} yacht crew antibes mediterranee".lower()
            m["details_snippet"] = title
            results.append(m)
        if added == 0:
            break
    return results


def aeroport_nice(kind: str, city: str) -> List[dict]:
    """Récupère les offres d'Aéroports de la Côte d'Azur (Nice, Cannes, Golfe de Saint-Tropez)."""
    if kind not in ("cdi", "cdd", "stage", "alternance", "local"):
        return []
    city_key = (city or "").strip().lower()
    if city_key not in ("nice", "antibes", "cannes", "cagnes-sur-mer", "france"):
        return []
    resp = _get("https://aca-career.talent-soft.com/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen_urls = set()
    for a in soup.select("a[href*='/offre-de-emploi/emploi-']"):
        href = urljoin("https://aca-career.talent-soft.com", a.get("href") or "")
        title = _text(a)
        title = re.sub(r"\b(H\s*/\s*F)\s*\(\s*H\s*/\s*F\s*\)|\bH/F\s+H/F\b", r"H/F", title, flags=re.I).strip()
        if not href or not title or len(title) < 4 or href in seen_urls:
            continue
        seen_urls.add(href)
        card = a.parent
        for _ in range(3):
            if card and card.parent and len(_text(card)) < len(title) + 15:
                card = card.parent
        card_txt = _text(card) if card else title
        loc = "Nice Aéroport"
        check_txt = f"{title} {card_txt}"
        if not re.search(r"\b(?:cannes|mandelieu|saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            d_resp = _get(href)
            if d_resp:
                check_txt = f"{check_txt} {_text(BeautifulSoup(d_resp.text, 'html.parser'))[:3000]}"
        if re.search(r"\b(?:cannes|mandelieu)\b", check_txt, re.I):
            loc = "Cannes-Mandelieu"
        elif re.search(r"\b(?:saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            loc = "Saint-Tropez"
        low = f"{title} {card_txt}".lower()
        detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "stage", "alternance") and detected_c != kind:
            continue
        m = _mission(
            title[:140],
            href,
            "Aéroports Côte d'Azur",
            company="Aéroports de la Côte d'Azur",
            location=loc,
            contract=detected_c,
        )
        m["details"] = low[:2000]
        m["details_snippet"] = card_txt[:6000]
        results.append(m)
    return results


_ARMONIA_DEPT_BY_CITY = {
    "nice": "06",
    "antibes": "06",
    "cannes": "06",
    "menton": "06",
    "toulon": "83",
    "paris": "75",
    "lyon": "69",
    "marseille": "13",
    "bordeaux": "33",
    "toulouse": "31",
    "lille": "59",
    "nantes": "44",
}


def armonia_evenementiel(kind: str, city: str) -> List[dict]:
    """Récupère les offres accueil & événementiel du groupe Armonia (Mahola, Charlestown)."""
    if kind not in ("cdi", "cdd", "interim", "local"):
        return []
    city_key = (city or "").strip().lower()
    target_dept = _ARMONIA_DEPT_BY_CITY.get(city_key, "")
    results: List[dict] = []
    seen_urls = set()

    for page in range(1, 4):
        resp = _get(
            "https://recrutement.armonia.team/wp-json/wp/v2/job",
            params={"per_page": 100, "page": page},
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
        )
        if not resp:
            break
        try:
            items = resp.json()
        except ValueError:
            break
        if not isinstance(items, list) or not items:
            break
        for item in items:
            if not isinstance(item, dict):
                continue
            href = str(item.get("link") or "").strip()
            if not href or href in seen_urls:
                continue
            meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            item_city = str(meta.get("job_location_city") or "").strip()
            dept = str(meta.get("job_location_department_code") or "").strip()
            postal = str(meta.get("job_location_post_code") or "").strip()
            if city_key and city_key != "france":
                if target_dept and dept and dept != target_dept:
                    continue
                if not target_dept and city_key not in item_city.lower():
                    continue
            seen_urls.add(href)

            title = str(meta.get("job_title") or "").strip() or _text(
                BeautifulSoup(str((item.get("title") or {}).get("rendered") or ""), "html.parser")
            )
            if not title:
                continue
            brand = str(meta.get("job_custom_armonia_brand") or meta.get("job_recruiter") or "Armonia").strip()
            company = f"{brand} (Armonia)" if brand.lower() != "armonia" else "Armonia"
            ctype = str(meta.get("job_custom_armonia_job-type") or meta.get("job_contract_type") or "").strip()

            parts = []
            for k in ("job_offer_mission", "job_offer_profile", "job_offer_company"):
                raw_html = str(meta.get(k) or "").strip()
                if raw_html:
                    parts.append(_text(BeautifulSoup(raw_html, "html.parser")))
            desc_txt = "\n\n".join(p for p in parts if p).strip()
            low = f"{title} {ctype} {desc_txt}".lower()
            detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "interim") and detected_c != kind:
                continue

            sal_disp = str(meta.get("job_salary_display") or "").strip()
            sal_base = str(meta.get("job_salary_base") or "").strip()
            rate = f"{sal_disp}/{sal_base}".strip("/") if sal_disp else ""
            loc = f"{postal} {item_city}".strip() or city

            m = _mission(
                title[:140],
                href,
                f"Armonia ({brand})",
                company=company,
                location=loc,
                rate=rate,
                published=str(item.get("date") or "")[:10],
                contract=detected_c,
            )
            m["details"] = low[:2000]
            if desc_txt:
                m["details_snippet"] = desc_txt[:6000]
            try:
                lat = meta.get("job_location_latitude")
                lng = meta.get("job_location_longitude")
                if lat and lng:
                    m["latitude"] = float(lat)
                    m["longitude"] = float(lng)
            except (TypeError, ValueError):
                pass
            results.append(m)
        if len(items) < 100:
            break
    return results


def aeroport_nice(kind: str, city: str) -> List[dict]:
    """Récupère les offres d'Aéroports de la Côte d'Azur (Nice, Cannes, Golfe de Saint-Tropez)."""
    if kind not in ("cdi", "cdd", "stage", "alternance", "local"):
        return []
    city_key = (city or "").strip().lower()
    if city_key not in ("nice", "antibes", "cannes", "cagnes-sur-mer", "france"):
        return []
    resp = _get("https://aca-career.talent-soft.com/offre-de-emploi/liste-toutes-offres.aspx?all=1&mode=list")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen_urls = set()
    for a in soup.select("a[href*='/offre-de-emploi/emploi-']"):
        href = urljoin("https://aca-career.talent-soft.com", a.get("href") or "")
        title = _text(a)
        title = re.sub(r"\b(H\s*/\s*F)\s*\(\s*H\s*/\s*F\s*\)|\bH/F\s+H/F\b", r"H/F", title, flags=re.I).strip()
        if not href or not title or len(title) < 4 or href in seen_urls:
            continue
        seen_urls.add(href)
        card = a.parent
        for _ in range(3):
            if card and card.parent and len(_text(card)) < len(title) + 15:
                card = card.parent
        card_txt = _text(card) if card else title
        loc = "Nice Aéroport"
        check_txt = f"{title} {card_txt}"
        if not re.search(r"\b(?:cannes|mandelieu|saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            d_resp = _get(href)
            if d_resp:
                check_txt = f"{check_txt} {_text(BeautifulSoup(d_resp.text, 'html.parser'))[:3000]}"
        if re.search(r"\b(?:cannes|mandelieu)\b", check_txt, re.I):
            loc = "Cannes-Mandelieu"
        elif re.search(r"\b(?:saint[- ]tropez|la\s+m[oô]le)\b", check_txt, re.I):
            loc = "Saint-Tropez"
        low = f"{title} {card_txt}".lower()
        detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "stage", "alternance") and detected_c != kind:
            continue
        m = _mission(
            title[:140],
            href,
            "Aéroports Côte d'Azur",
            company="Aéroports de la Côte d'Azur",
            location=loc,
            contract=detected_c,
        )
        m["details"] = low[:2000]
        m["details_snippet"] = card_txt[:6000]
        results.append(m)
    return results


_ARMONIA_DEPT_BY_CITY = {
    "nice": "06",
    "antibes": "06",
    "cannes": "06",
    "menton": "06",
    "toulon": "83",
    "paris": "75",
    "lyon": "69",
    "marseille": "13",
    "bordeaux": "33",
    "toulouse": "31",
    "lille": "59",
    "nantes": "44",
}


def armonia_evenementiel(kind: str, city: str) -> List[dict]:
    """Récupère les offres accueil & événementiel du groupe Armonia (Mahola, Charlestown)."""
    if kind not in ("cdi", "cdd", "interim", "local"):
        return []
    city_key = (city or "").strip().lower()
    target_dept = _ARMONIA_DEPT_BY_CITY.get(city_key, "")
    results: List[dict] = []
    seen_urls = set()

    for page in range(1, 4):
        resp = _get(
            "https://recrutement.armonia.team/wp-json/wp/v2/job",
            params={"per_page": 100, "page": page},
            headers={"User-Agent": "Mozilla/5.0", "Accept": "application/json"},
        )
        if not resp:
            break
        try:
            items = resp.json()
        except ValueError:
            break
        if not isinstance(items, list) or not items:
            break
        for item in items:
            if not isinstance(item, dict):
                continue
            href = str(item.get("link") or "").strip()
            if not href or href in seen_urls:
                continue
            meta = item.get("meta") if isinstance(item.get("meta"), dict) else {}
            item_city = str(meta.get("job_location_city") or "").strip()
            dept = str(meta.get("job_location_department_code") or "").strip()
            postal = str(meta.get("job_location_post_code") or "").strip()
            if city_key and city_key != "france":
                if target_dept and dept and dept != target_dept:
                    continue
                if not target_dept and city_key not in item_city.lower():
                    continue
            seen_urls.add(href)

            title = str(meta.get("job_title") or "").strip() or _text(
                BeautifulSoup(str((item.get("title") or {}).get("rendered") or ""), "html.parser")
            )
            if not title:
                continue
            brand = str(meta.get("job_custom_armonia_brand") or meta.get("job_recruiter") or "Armonia").strip()
            company = f"{brand} (Armonia)" if brand.lower() != "armonia" else "Armonia"
            ctype = str(meta.get("job_custom_armonia_job-type") or meta.get("job_contract_type") or "").strip()

            parts = []
            for k in ("job_offer_mission", "job_offer_profile", "job_offer_company"):
                raw_html = str(meta.get(k) or "").strip()
                if raw_html:
                    parts.append(_text(BeautifulSoup(raw_html, "html.parser")))
            desc_txt = "\n\n".join(p for p in parts if p).strip()
            low = f"{title} {ctype} {desc_txt}".lower()
            detected_c = detect_contract(title, low, "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "interim") and detected_c != kind:
                continue

            sal_disp = str(meta.get("job_salary_display") or "").strip()
            sal_base = str(meta.get("job_salary_base") or "").strip()
            rate = f"{sal_disp}/{sal_base}".strip("/") if sal_disp else ""
            loc = f"{postal} {item_city}".strip() or city

            m = _mission(
                title[:140],
                href,
                f"Armonia ({brand})",
                company=company,
                location=loc,
                rate=rate,
                published=str(item.get("date") or "")[:10],
                contract=detected_c,
            )
            m["details"] = low[:2000]
            if desc_txt:
                m["details_snippet"] = desc_txt[:6000]
            try:
                lat = meta.get("job_location_latitude")
                lng = meta.get("job_location_longitude")
                if lat and lng:
                    m["latitude"] = float(lat)
                    m["longitude"] = float(lng)
            except (TypeError, ValueError):
                pass
            results.append(m)
        if len(items) < 100:
            break
    return results




def _scrape_mall_recrutement(base_url: str, source_label: str, default_city: str, kind: str) -> List[dict]:
    """Scraper partagé pour les portails recrutement de centres commerciaux (Nice Étoile, Cap 3000)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get(f"{base_url.rstrip('/')}/recrutement")
    if not resp:
        return []
    resp.encoding = "utf-8"
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/recrutement/']"):
        href = urljoin(base_url, a.get("href") or "")
        raw_txt = _text(a)
        if not href or href.rstrip("/").endswith("/recrutement") or not raw_txt or href in seen:
            continue
        seen.add(href)
        cleaned = re.sub(r"^\d{1,2}\s+[a-zàâäéèêëïîôöùûüç]+\s+\d{4}\s*[-–]\s*", "", raw_txt, flags=re.I).strip()
        detected_c = detect_contract(cleaned, raw_txt.lower(), "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd") and detected_c != kind:
            continue
        title = re.sub(r"^(?:CDI|CDD|Alternance|Stage|Int[ée]rim)\s+", "", cleaned, flags=re.I).strip() or cleaned
        slug = href.rstrip("/").split("/")[-1]
        brand = re.split(r"[_-]", slug, maxsplit=1)[0].strip().title() if ("_" in slug or "-" in slug) else source_label
        m = _mission(
            title[:140],
            href,
            source_label,
            company=brand or source_label,
            location=default_city,
            contract=detected_c,
        )
        m["details"] = raw_txt.lower()
        m["details_snippet"] = f"{source_label} · {raw_txt}"
        results.append(m)
    return results


def nice_etoile(kind: str, city: str) -> List[dict]:
    """Offres des enseignes du centre commercial Nice Étoile."""
    if (city or "").strip().lower() != "nice":
        return []
    return _scrape_mall_recrutement("https://www.nicetoile.com", "Nice Étoile", "Nice", kind)


def cap3000(kind: str, city: str) -> List[dict]:
    """Offres des enseignes du centre commercial Cap 3000 (Saint-Laurent-du-Var)."""
    if (city or "").strip().lower() != "nice":
        return []
    return _scrape_mall_recrutement("https://www.cap3000.com", "Cap 3000", "Saint-Laurent-du-Var", kind)


def avenue_83(kind: str, city: str) -> List[dict]:
    """Offres des enseignes du centre commercial L'Avenue 83 (La Valette-du-Var / Toulon)."""
    if (city or "").strip().lower() != "toulon":
        return []
    return _scrape_mall_recrutement("https://www.lavenue-83.com", "L'Avenue 83", "La Valette-du-Var", kind)


def centre_mayol(kind: str, city: str) -> List[dict]:
    """Offres des enseignes du centre commercial Centre Mayol (Toulon)."""
    if (city or "").strip().lower() != "toulon" or kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://centremayol.com/nous-rejoindre")
    if not resp:
        return []
    resp.encoding = "utf-8"
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen: set = set()
    for a in soup.select("a[href*='/nous-rejoindre/'], a[href*='/recrutement/'], a[href*='/emploi/']"):
        href = urljoin("https://centremayol.com", a.get("href") or "")
        raw_txt = _text(a)
        if not href or href.rstrip("/").endswith(("/nous-rejoindre", "/recrutement", "/emploi")) or not raw_txt or href in seen:
            continue
        seen.add(href)
        detected_c = detect_contract(raw_txt, raw_txt.lower(), "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd") and detected_c != kind:
            continue
        title = re.sub(r"^(?:CDI|CDD|Alternance|Stage|Int[ée]rim)\s+", "", raw_txt, flags=re.I).strip() or raw_txt
        m = _mission(
            title[:140],
            href,
            "Centre Mayol",
            company="Centre Mayol",
            location="Toulon",
            contract=detected_c,
        )
        m["details"] = raw_txt.lower()
        m["details_snippet"] = f"Centre Mayol · {raw_txt}"
        results.append(m)
    return results


def plany_jobs(kind: str, city: str) -> List[dict]:
    """Récupère les offres hôtellerie, restauration & événementiel depuis plany.jobs."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    city_key = (city or "").strip().lower()
    _plany_city_res = {
        "nice": re.compile(r"\b(?:nice|cannes|antibes|cagnes|saint[- ]laurent|villeneuve|valbonne|sophia|grasse|menton|monaco|06\d{3})\b", re.I),
        "toulon": re.compile(r"\b(?:toulon|hy[eè]res|la\s+seyne|la\s+garde|la\s+valette|six[- ]fours|fr[eé]jus|83\d{3})\b", re.I),
        "saintes": re.compile(r"\b(?:saintes|pons|royan|rochefort|la\s+rochelle|cognac|17\d{3})\b", re.I),
        "pons": re.compile(r"\b(?:pons|saintes|cognac|jonzac|17\d{3})\b", re.I),
    }
    loc_re = _plany_city_res.get(city_key)
    detail_urls: List[str] = []
    seen_u: set = set()
    for page in (1, 2):
        url = "https://www.plany.jobs/offres-emploi" if page == 1 else f"https://www.plany.jobs/offres-emploi?page={page}"
        resp = _get(url)
        if not resp or not resp.ok:
            break
        resp.encoding = "utf-8"
        soup = BeautifulSoup(resp.text, "html.parser")
        for a in soup.select("a[href*='/offres-emploi/']"):
            raw_href = (a.get("href") or "").strip()
            slug_part = raw_href.split("/offres-emploi/")[-1]
            if not slug_part or not slug_part[0].isdigit():
                continue
            href = urljoin("https://www.plany.jobs", raw_href)
            if href in seen_u:
                continue
            card = a.find_parent("article") or a.find_parent("div")
            card_txt = _text(card) if card else _text(a)
            if city_key and city_key != "france":
                hay = f"{href} {card_txt}".lower()
                if loc_re:
                    if not loc_re.search(hay):
                        continue
                elif city_key not in hay:
                    continue
            seen_u.add(href)
            detail_urls.append(href)
    if not detail_urls:
        return []

    results: List[dict] = []
    from concurrent.futures import ThreadPoolExecutor

    def _fetch_detail(u: str):
        dr = _get(u)
        if not dr or not dr.ok:
            return None
        dr.encoding = "utf-8"
        dsoup = BeautifulSoup(dr.text, "html.parser")
        for sc in dsoup.find_all("script", attrs={"type": "application/ld+json"}):
            try:
                raw_json = json.loads(sc.string or "")
            except Exception:
                continue
            objs = raw_json if isinstance(raw_json, list) else [raw_json]
            for obj in objs:
                if not isinstance(obj, dict) or obj.get("@type") != "JobPosting":
                    continue
                title = str(obj.get("title") or "").strip()
                if not title:
                    continue
                org = obj.get("hiringOrganization")
                comp = str(org.get("name") or "").strip() if isinstance(org, dict) else ""
                jloc = obj.get("jobLocation")
                if isinstance(jloc, list):
                    jloc = jloc[0] if jloc else {}
                addr = jloc.get("address") if isinstance(jloc, dict) else {}
                loc_parts = []
                if isinstance(addr, dict):
                    for k in ("streetAddress", "postalCode", "addressLocality"):
                        v = str(addr.get(k) or "").strip()
                        if v:
                            loc_parts.append(v)
                loc = ", ".join(loc_parts) or city
                if city_key and city_key != "france":
                    if loc_re:
                        if not loc_re.search(loc):
                            return None
                    elif city_key not in loc.lower():
                        return None
                desc_html = str(obj.get("description") or "")
                desc = _text(BeautifulSoup(desc_html, "html.parser")) if desc_html else ""
                emp = str(obj.get("employmentType") or "")
                detected = detect_contract(title, f"{emp} {desc}".lower(), "cdi" if kind == "local" else kind)
                if kind in ("cdi", "cdd") and detected != kind:
                    continue
                m = _mission(
                    title,
                    u,
                    "Plany.jobs",
                    company=comp,
                    location=loc,
                    published=str(obj.get("datePosted") or "")[:10] or None,
                    contract=detected,
                )
                logo_el = dsoup.select_one("img[src*='api.plany.jobs/agencies/']")
                if logo_el and logo_el.get("src"):
                    m["logo_url"] = str(logo_el.get("src") or "").strip()
                m["details"] = f"{title} {loc} {desc}".lower()[:2000]
                if desc:
                    m["details_snippet"] = desc[:6000]
                return m
        return None

    with ThreadPoolExecutor(max_workers=8) as pool:
        for item in pool.map(_fetch_detail, detail_urls[:40]):
            if item:
                results.append(item)
    return results


_CULTURA_CITY_HINTS = {
    "nice": ("nice", "saint-laurent", "st-laurent", "cagnes", "antibes", "villeneuve", "carros", "mandelieu", "cannes", "grasse", "menton", "monaco"),
    "toulon": ("toulon", "la garde", "la valette", "la seyne", "ollioules", "hyeres", "hyères", "six-fours", "aubagne", "marseille"),
    "saintes": ("saintes", "pons", "cognac", "royan", "la rochelle", "puilboreau", "perigny", "périgny", "angouleme", "angoulême", "champniers"),
    "pons": ("pons", "saintes", "cognac", "royan", "angouleme", "angoulême"),
}


def cultura(kind: str, city: str) -> List[dict]:
    """Offres officielles Cultura (API publique Workday)."""
    from sources.http import _post_json
    base = "https://cultura.myworkdayjobs.com"
    api = f"{base}/wday/cxs/cultura/Cultura/jobs"
    city_l = (city or "").strip().lower()
    city_terms = _CULTURA_CITY_HINTS.get(city_l, (city_l,) if city_l else ())
    all_postings: List[dict] = []
    seen_paths = set()
    for offset in range(0, 300, 20):
        resp = _post_json(api, {"appliedFacets": {}, "limit": 20, "offset": offset, "searchText": ""})
        if not resp:
            break
        try:
            data = resp.json()
        except ValueError:
            break
        postings = data.get("jobPostings") or []
        if not postings:
            break
        for p in postings:
            ep = p.get("externalPath") or ""
            if ep and ep not in seen_paths:
                seen_paths.add(ep)
                all_postings.append(p)
        if len(postings) < 20 or len(all_postings) >= int(data.get("total") or 0):
            break

    results: List[dict] = []
    for p in all_postings:
        title = (p.get("title") or "").strip()
        ep = (p.get("externalPath") or "").strip()
        loc = (p.get("locationsText") or "").strip()
        if not title or not ep:
            continue
        loc_l = loc.lower()
        if city_terms and not any(term in loc_l for term in city_terms):
            continue
        url = f"{base}/Cultura{ep}"
        published = ""
        posted_on = (p.get("postedOn") or "").lower()
        if "today" in posted_on:
            published = datetime.now().strftime("%Y-%m-%d")
        elif "yesterday" in posted_on:
            published = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
        elif (dm := re.search(r"(\d+)\s+day", posted_on)):
            published = (datetime.now() - timedelta(days=int(dm.group(1)))).strftime("%Y-%m-%d")

        desc_text = ""
        detail_resp = _get(f"{base}/wday/cxs/cultura/Cultura{ep}")
        if detail_resp:
            try:
                info = detail_resp.json().get("jobPostingInfo") or {}
                url = info.get("externalUrl") or url
                if info.get("startDate"):
                    published = str(info["startDate"])[:10]
                raw_html = info.get("jobDescription") or ""
                if raw_html:
                    desc_text = BeautifulSoup(raw_html, "html.parser").get_text("\n", strip=True)
            except ValueError:
                pass

        combined = f"{title}\n{desc_text}".lower()
        detected = detect_contract(title, combined, "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(
            title,
            url,
            "Cultura",
            company="Cultura",
            location=loc or city,
            published=published or None,
            contract=detected,
        )
        m["details"] = combined[:4000]
        if desc_text:
            m["details_snippet"] = desc_text[:6000]
        results.append(m)
    return results


_MAJOR_SMARTRECRUITERS_BRANDS = (
    ("GroupementMousquetaires", "Intermarché / Mousquetaires"),
    ("GroupementMousquetaires3", "Groupement Mousquetaires"),
    ("Boulanger", "Boulanger"),
    ("GaleriesLafayette", "Galeries Lafayette"),
    ("Conforama", "Conforama"),
    ("Kiabi", "Kiabi"),
    ("Accor", "Accor"),
    ("Courir", "Courir"),
    ("Sodexo", "Sodexo"),
)

_BRAND_SUBCITIES = {
    "nice": ("Nice", "Saint-Laurent-du-Var", "Cagnes-sur-Mer", "Antibes", "Cannes", "Carros"),
    "toulon": ("Toulon", "La Garde", "La Seyne-sur-Mer", "La Valette-du-Var", "Hyères", "Ollioules"),
    "saintes": ("Saintes", "Pons", "Cognac", "Royan", "La Rochelle"),
    "pons": ("Pons", "Saintes", "Cognac", "Royan"),
}


def major_brand_portals(kind: str, city: str) -> List[dict]:
    """Offres des portails carrières SmartRecruiters de grandes enseignes (Intermarché, Boulanger, Accor, Kiabi, Conforama, Courir, Sodexo, Galeries Lafayette)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    city_l = (city or "").strip().lower()
    subcities = _BRAND_SUBCITIES.get(city_l, (city,) if city else ())
    if not subcities:
        return []

    def _fetch_brand_city(task: tuple) -> List[dict]:
        slug, brand_name, sub_city = task
        resp = _get(
            f"https://api.smartrecruiters.com/v1/companies/{slug}/postings",
            params={"country": "fr", "city": sub_city, "limit": 100},
        )
        if not resp:
            return []
        try:
            items = (resp.json() or {}).get("content") or []
        except ValueError:
            return []
        found: List[dict] = []
        for item in items:
            if not isinstance(item, dict):
                continue
            title = (item.get("name") or "").strip()
            jid = (item.get("id") or "").strip()
            if not title or not jid:
                continue
            loc_obj = item.get("location") or {}
            loc_city = (loc_obj.get("city") or sub_city or "").strip()
            loc_addr = (loc_obj.get("address") or "").strip()
            loc_str = f"{loc_addr}, {loc_city}".strip(", ") if loc_addr and loc_city.lower() not in loc_addr.lower() else (loc_addr or loc_city)
            remote = "full" if loc_obj.get("remote") else ""
            emp = ((item.get("typeOfEmployment") or {}).get("label") or "").strip()
            published = (item.get("releasedDate") or "")[:10]
            url = f"https://jobs.smartrecruiters.com/{slug}/{jid}"

            desc_text = ""
            d_resp = _get(f"https://api.smartrecruiters.com/v1/companies/{slug}/postings/{jid}")
            if d_resp:
                try:
                    sections = ((d_resp.json() or {}).get("jobAd") or {}).get("sections") or {}
                    parts = []
                    for key in ("companyDescription", "jobDescription", "qualifications", "additionalInformation"):
                        html_txt = ((sections.get(key) or {}).get("text") or "").strip()
                        if html_txt:
                            parts.append(BeautifulSoup(html_txt, "html.parser").get_text("\n", strip=True))
                    desc_text = "\n\n".join(p for p in parts if p).strip()
                except ValueError:
                    pass

            combined = f"{title} {emp} {desc_text}".lower()
            detected = detect_contract(title, f"{emp} {combined[:2000]}", "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd") and detected != kind:
                continue
            m = _mission(
                title,
                url,
                brand_name,
                company=brand_name,
                location=loc_str or sub_city,
                remote=remote,
                published=published or None,
                contract=detected,
            )
            m["details"] = combined[:4000]
            if desc_text:
                m["details_snippet"] = desc_text[:6000]
            found.append(m)
        return found

    tasks = [
        (slug, brand_name, sub_city)
        for slug, brand_name in _MAJOR_SMARTRECRUITERS_BRANDS
        for sub_city in subcities
    ]
    with ThreadPoolExecutor(max_workers=10) as pool:
        batches = list(pool.map(_fetch_brand_city, tasks))

    results: List[dict] = []
    seen_urls = set()
    for batch in batches:
        for m in batch:
            if m["url"] not in seen_urls:
                seen_urls.add(m["url"])
                results.append(m)
    return results


_ALADOM_CITY_SLUGS = {
    "nice": "nice-06",
    "toulon": "toulon-83",
    "saintes": "saintes-17",
    "pons": "saintes-17",
}


def aladom_jobs(kind: str, city: str) -> List[dict]:
    """Collecte Aladom (aide à domicile, garde d'enfants, ménage, soutien scolaire)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    slug = _ALADOM_CITY_SLUGS.get((city or "").strip().lower())
    if not slug:
        return []
    results: List[dict] = []
    seen: set = set()
    for page in (1, 2, 3):
        url = f"https://www.aladom.fr/emploi/{slug}/" if page == 1 else f"https://www.aladom.fr/emploi/{slug}/?page={page}"
        resp = _get(url)
        if not resp:
            break
        soup = BeautifulSoup(resp.text, "html.parser")
        links = soup.find_all("a", href=re.compile(r"/emploi/.*-[a-z0-9]{4,}\.html$"))
        if not links:
            break
        for a in links:
            href = (a.get("href") or "").strip()
            if not href:
                continue
            full_url = f"https://www.aladom.fr{href}" if href.startswith("/") else href
            if full_url in seen:
                continue
            seen.add(full_url)
            card = a.find_parent("article") or a.find_parent("li") or a.find_parent("div", class_=True)
            parts = list((card or a).stripped_strings)
            title = " ".join(a.get_text(" ", strip=True).split())
            if not title or len(title) < 4:
                continue
            company = ""
            loc = city
            rate = ""
            contract_hint = ""
            published = None
            from datetime import datetime, timedelta
            for p in parts:
                pl = p.lower()
                if p == title or pl == "voir l'offre":
                    continue
                if pl == "aujourd'hui":
                    published = datetime.now().strftime("%Y-%m-%d")
                    continue
                if pl == "hier":
                    published = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
                    continue
                m_ago = re.match(r"il y a\s+(\d+)\s+jours?", pl)
                if m_ago:
                    published = (datetime.now() - timedelta(days=int(m_ago.group(1)))).strftime("%Y-%m-%d")
                    continue
                if "€" in p and not rate:
                    rate = " ".join(p.split())[:40]
                elif re.search(r"\(\d{5}\)", p) or pl.startswith((city or "").lower()):
                    loc = " ".join(p.split())
                elif pl in ("cdi", "cdd", "intérim", "interim", "stage", "alternance", "freelance", "temps partiel", "temps plein"):
                    contract_hint = f"{contract_hint} {p}".strip()
                elif not company and len(p) <= 60 and not re.match(r"^\d+\s*(?:mois|jours?|h)", pl):
                    company = p
            snippet = " · ".join(parts[:8])
            contract = detect_contract(title, f"{contract_hint} {snippet}", "cdi")
            m = _mission(title, full_url, "Aladom", company=company, location=loc, contract=contract, rate=rate, published=published)
            m["details"] = f"{title} {company} {snippet}".lower()[:4000]
            m["details_snippet"] = snippet[:1500]
            results.append(m)
    return results


_FASHIONJOBS_DEPT_URLS = {
    "nice": "https://fr.fashionjobs.com/departement/Alpes-Maritimes,89.html",
    "toulon": "https://fr.fashionjobs.com/departement/Var,91.html",
    "saintes": "https://fr.fashionjobs.com/departement/Charente-Maritime,84.html",
    "pons": "https://fr.fashionjobs.com/departement/Charente-Maritime,84.html",
}


def fashionjobs_jobs(kind: str, city: str) -> List[dict]:
    """Collecte FashionJobs (vente boutique, prêt-à-porter, beauté, luxe) par département."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    city_l = (city or "").strip().lower()
    dept_url = _FASHIONJOBS_DEPT_URLS.get(city_l)
    if not dept_url:
        return []
    resp = _get(dept_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    results: List[dict] = []
    seen: set = set()
    known_towns = (
        "nice", "cannes", "antibes", "cagnes-sur-mer", "saint-laurent-du-var", "menton", "grasse", "vallauris",
        "toulon", "hyères", "la seyne-sur-mer", "fréjus", "saint-tropez", "draguignan", "la garde",
        "saintes", "la rochelle", "royan", "rochefort", "cognac", "pons",
    )
    for a in soup.find_all("a", href=re.compile(r"fashionjobs\.com/emploi/.*,\d+\.html$")):
        href = (a.get("href") or "").strip()
        if not href or href in seen:
            continue
        seen.add(href)
        p = a
        for _ in range(4):
            if p.parent:
                p = p.parent
            if len(list(p.stripped_strings)) >= 3:
                break
        parts = list(p.stripped_strings)
        title = " ".join(a.get_text(" ", strip=True).split())
        if not title or len(title) < 4:
            continue
        company = parts[1].strip() if len(parts) > 1 and parts[1].strip() != title else ""
        desc = " ".join(parts[2:]).strip() if len(parts) > 2 else ""
        loc = city
        title_l = title.lower()
        for tname in known_towns:
            if re.search(rf"\b{re.escape(tname)}\b", title_l):
                loc = tname.title()
                break
        contract = detect_contract(title, desc[:1500], "cdi")
        m = _mission(title, href, "FashionJobs", company=company, location=loc, contract=contract)
        m["details"] = f"{title} {company} {desc}".lower()[:4000]
        if desc:
            m["details_snippet"] = desc[:2000]
        results.append(m)
    return results


_PLANETANIM_CITY_RE = {
    "nice": re.compile(r"(?:-\s*06\b|\b06\d{3}\b|alpes-maritimes|\bnice\b|\bcannes\b|\bantibes\b|\bmenton\b|\bgrasse\b|\bcagnes)", re.I),
    "toulon": re.compile(r"(?:-\s*83\b|\b83\d{3}\b|\bvar\b|\btoulon\b|\bhy[eè]res\b|\bfr[eé]jus\b|\bdraguignan\b|\bla\s+seyne\b)", re.I),
    "saintes": re.compile(r"(?:-\s*17\b|\b17\d{3}\b|charente-maritime|\bsaintes\b|\bpons\b|\bla\s+rochelle\b|\broyan\b|\brochefort\b)", re.I),
    "pons": re.compile(r"(?:-\s*17\b|\b17\d{3}\b|charente-maritime|\bsaintes\b|\bpons\b|\bla\s+rochelle\b|\broyan\b|\brochefort\b)", re.I),
}


def planetanim_jobs(kind: str, city: str) -> List[dict]:
    """Collecte PlanetAnim (animation, séjours, périscolaire, BAFA, loisirs)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    city_l = (city or "").strip().lower()
    loc_re = _PLANETANIM_CITY_RE.get(city_l)
    if not loc_re:
        return []
    results: List[dict] = []
    seen: set = set()
    for page in (1, 2, 3, 4):
        url = "https://planetanim.fr/offres-emploi" if page == 1 else f"https://planetanim.fr/offres-emploi?page={page}"
        resp = _get(url)
        if not resp:
            break
        soup = BeautifulSoup(resp.text, "html.parser")
        cards_found = 0
        for a in soup.find_all("a", href=True):
            href = (a.get("href") or "").strip()
            if "/offres-emploi/" not in href or "/secteur-" in href or href.rstrip("/") == "https://planetanim.fr/offres-emploi":
                continue
            full_url = f"https://planetanim.fr{href}" if href.startswith("/") else href
            if full_url in seen:
                continue
            card = a.find_parent("article") or a.find_parent("div", class_=True)
            if not card:
                continue
            parts = list(card.stripped_strings)
            if len(parts) < 4:
                continue
            cards_found += 1
            full_txt = " ".join(parts)
            if not loc_re.search(full_txt):
                continue
            seen.add(full_url)
            title = ""
            company = ""
            loc = city
            for idx, p in enumerate(parts):
                if p.startswith("Réf.") or p.startswith("Créée le"):
                    continue
                if p.startswith("Employeur"):
                    company = p.split(":", 1)[-1].strip() or (parts[idx + 1].strip() if idx + 1 < len(parts) else "")
                elif p.startswith("Lieu d'"):
                    raw_loc = parts[idx + 1].strip() if idx + 1 < len(parts) else ""
                    if raw_loc:
                        loc = re.sub(r"\s*-\s*\d{2}\s*-\s*$", "", raw_loc).strip().title() or city
                elif not title and len(p) >= 4:
                    title = p
            if not title:
                title = " ".join(a.get_text(" ", strip=True).split())
            if not title or len(title) < 4:
                continue
            contract = detect_contract(title, full_txt[:1500], "cdd")
            m = _mission(title, full_url, "PlanetAnim", company=company, location=loc, contract=contract)
            m["details"] = full_txt.lower()[:4000]
            m["details_snippet"] = full_txt[:1500]
            results.append(m)
        if cards_found == 0:
            break
    return results


def lhotellerie_restauration(kind: str, city: str) -> List[dict]:
    """Récupère les offres Hôtellerie, Restauration & Boulangerie depuis lhotellerie-restauration.fr."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    c_low = (city or "").strip().lower()
    if "saintes" in c_low:
        region_slug, target_dept = "nouvelle-aquitaine", "17"
    elif "toulon" in c_low:
        region_slug, target_dept = "provence-alpes-cote-d-azur", "83"
    else:
        region_slug, target_dept = "provence-alpes-cote-d-azur", "06"

    list_urls = [
        f"https://www.lhotellerie-restauration.fr/emploi/{region_slug}" + (f"?page={p}" if p > 1 else "")
        for p in range(1, 9)
    ]
    pages = fetch_many_sync(list_urls, concurrency=8, timeout=15.0, headers=HEADERS)
    candidates: dict[str, tuple[str, str]] = {}
    card_loc_re = re.compile(rf"\b{target_dept}\s*[-–]\s*([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’\-\s]{{1,35}}?)(?=\s+[A-ZÀ-ÖØ-Þ]|$)")
    for lu in list_urls:
        item = pages.get(lu)
        if not item:
            continue
        st, _fu, body = item
        if st < 200 or st >= 400 or not body:
            continue
        dom = parse_html_fast(body)
        anchors = dom.css("a") if hasattr(dom, "css") else dom.select("a")
        for a in anchors:
            href = (a.attributes.get("href") if hasattr(a, "attributes") else a.get("href")) or ""
            if not re.match(r"^/emploi/[0-9a-f]{8}/", href):
                continue
            txt = _text(a)
            m_dept = card_loc_re.search(txt)
            if not m_dept:
                continue
            full_u = urljoin("https://www.lhotellerie-restauration.fr", href)
            if full_u not in candidates:
                candidates[full_u] = (m_dept.group(1).strip(), txt)

    if not candidates:
        return []

    details_map = fetch_many_sync(list(candidates.keys()), concurrency=16, timeout=15.0, headers=HEADERS)
    results: List[dict] = []
    for full_u, (card_city, card_txt) in candidates.items():
        d_item = details_map.get(full_u)
        title = ""
        company = ""
        loc = f"{target_dept} {card_city}".strip()
        desc = card_txt
        published = ""
        rate = ""
        contract_hint = card_txt

        if d_item and 200 <= d_item[0] < 400 and d_item[2]:
            ddom = parse_html_fast(d_item[2])
            scripts = ddom.css("script[type='application/ld+json']") if hasattr(ddom, "css") else ddom.select("script[type='application/ld+json']")
            for sc in scripts:
                raw_s = sc.text() if hasattr(sc, "text") and not hasattr(sc, "stripped_strings") else (sc.string or sc.get_text() or "")
                if "JobPosting" not in raw_s:
                    continue
                try:
                    ld = json.loads(raw_s, strict=False)
                except Exception:
                    continue
                if isinstance(ld, dict) and ld.get("@type") == "JobPosting":
                    title = html.unescape(str(ld.get("title") or "")).strip()
                    org = ld.get("hiringOrganization")
                    if isinstance(org, dict):
                        company = html.unescape(str(org.get("name") or "")).strip()
                    jloc = ld.get("jobLocation")
                    if isinstance(jloc, dict):
                        addr = jloc.get("address") or {}
                        if isinstance(addr, dict):
                            cp = str(addr.get("postalCode") or "").strip()
                            town = str(addr.get("addressLocality") or "").strip()
                            if town.lower() in ("not specified", "non spécifié", ""):
                                town = card_city
                            if cp and town:
                                loc = f"{cp} {town}".strip()
                    raw_desc = html.unescape(str(ld.get("description") or ""))
                    if raw_desc:
                        desc = re.sub(r"<[^>]+>", " ", raw_desc)
                        desc = re.sub(r"\s+", " ", desc).strip()
                    dp = html.unescape(str(ld.get("datePosted") or ""))[:10]
                    if re.match(r"^\d{4}-\d{2}-\d{2}$", dp):
                        published = dp
                    emp = ld.get("employmentType")
                    if emp:
                        contract_hint = f"{title} {emp} {desc[:400]}"
                    bs = ld.get("baseSalary")
                    if isinstance(bs, dict):
                        val = bs.get("value") or {}
                        if isinstance(val, dict) and (val.get("minValue") or val.get("value")):
                            lo = val.get("minValue") or val.get("value")
                            hi = val.get("maxValue")
                            rate = f"{lo}-{hi} €" if hi and hi != lo else f"{lo} €"
                    break

        if not title:
            title = re.sub(rf"\b{target_dept}\s*[-–].*$", "", card_txt).strip()
        if not title:
            continue
        detected_c = detect_contract(title, contract_hint, "cdi")
        if kind in ("cdi", "cdd") and detected_c != kind:
            continue
        m = _mission(
            title,
            full_u,
            "L'Hôtellerie Restauration",
            company=company,
            location=loc,
            rate=rate,
            published=published,
            contract=detected_c,
        )
        m["details"] = f"{title} {loc} {desc}".lower()[:3000]
        m["details_snippet"] = desc[:6000]
        results.append(m)
    return results
