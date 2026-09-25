"""Agrégation d'offres UI/UX (missions freelance ou CDI) depuis des sources qui répondent encore.

Marché français uniquement. On ne garde que les offres en français accessibles au profil :
full remote, autour de la ville choisie, ou avec une présence sur site très légère.
"""
import html
import json
import re
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Callable, List, Optional
from urllib.parse import quote

import requests
from bs4 import BeautifulSoup

from app import USER_AGENT, Offer

HEADERS = {"User-Agent": USER_AGENT, "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8"}
QUERIES = ["UX UI designer", "product designer"]

# Profil : ce qui rend une offre pertinente
STRONG_TITLES = ("product designer", "ux/ui", "ui/ux", "ux ui", "ui ux", "ux designer", "ui designer", "designer produit")
DESIGN_RE = re.compile(
    r"\b(?:ux|ui|product design|designer|webdesign|web design|interface|figma|design system|maquette|wireframe)",
    re.I,
)
EXCLUDED_WORDS = ("développeur", "developer", "engineer", "ingénieur", "motion", "3d", "graphiste print", "sales")

# Autres métiers du design, hors profil sauf si le titre parle aussi d'UX / UI / produit
OTHER_DESIGN_JOBS = (
    "graphic", "graphique", "graphiste", "motion", "3d", "video", "vidéo", "interior", "intérieur", "packaging",
    "industrial", "industriel", "fashion", "textile", "illustrat", "game artist", "sound", "print",
    # électronique : "designer" au sens conception de circuits
    "fpga", "rtl", "asic", "hardware", "électronique", "analog",
)
CORE_DESIGN_RE = re.compile(r"\b(?:ux|ui|product design|designer produit|interface)", re.I)

# Expérience du profil : ~3 ans. On écarte les postes qui en demandent davantage que MAX_YEARS.
MAX_YEARS = 5
TOO_SENIOR_TITLES = ("lead", "head of", "principal", "staff", "director", "directeur", "directrice", "manager", "vp ")
YEARS_RE = re.compile(
    r"(\d{1,2})\s*(?:[-–à]\s*\d{1,2}\s*)?\+?\s*(?:ans|années|an|years?|yrs)\b"
    r"(?=[^.]{0,40}(?:expérience|experience|minimum|en design|in design|as a))",
    re.I,
)

# Communes voisines prises en compte quand la ville est Nice
NICE_AREA = (
    "nice", "alpes-maritimes", "(06)", "06 -", "sophia", "antibes", "cannes", "monaco", "grasse",
    "menton", "valbonne", "biot", "cagnes", "saint-laurent-du-var", "mougins", "villeneuve-loubet",
)


def _get(url: str, **kwargs) -> Optional[requests.Response]:
    try:
        response = requests.get(url, headers=kwargs.pop("headers", HEADERS), timeout=15, **kwargs)
        response.raise_for_status()
        return response
    except requests.RequestException:
        return None


def _text(element) -> str:
    return " ".join(element.stripped_strings) if element else ""


def _mission(title, url, source, company="", location="", remote="", rate="", published=None, contract="") -> dict:
    return {
        "title": re.sub(r"\s+", " ", html.unescape(title or "")).strip(),
        "url": url,
        "source": source,
        "company": re.sub(r"\s+", " ", company or "").strip(),
        "location": re.sub(r"\s+", " ", location or "").strip(),
        "remote": remote,  # "full", "partial" ou ""
        "rate": rate,
        "published": published,
        "contract": contract,
        "applicants": None,  # nombre de candidats, quand la source le donne
        "required_years": None,  # années d'expérience demandées, si trouvées dans l'annonce
        "details": "",  # texte de l'annonce (minuscules), quand la source le fournit
    }


# Remote partiel hors région : accepté seulement si la présence sur site est très légère
LIGHT_ONSITE_RE = re.compile(
    r"\d\s*(?:jours?|j)\s*(?:de présence\s*|sur site\s*|en présentiel\s*)?(?:par|/)\s*mois"
    r"|présence ponctuelle|présentiel ponctuel|déplacements? ponctuels?|venues? ponctuelles?"
    r"|ponctuellement sur site|occasionnellement sur site"
    r"|4\s*(?:jours?|j)\s*(?:de\s*)?(?:télétravail|remote)|(?:80|90)\s*%\s*(?:de\s*)?(?:télétravail|remote)",
    re.I,
)


def _required_years(text: str) -> Optional[int]:
    """Plus petite exigence d'expérience trouvée dans l'annonce ('5+ years', 'au moins 7 ans d'expérience')."""
    years = [int(y) for y in YEARS_RE.findall(text or "") if 1 <= int(y) <= 20]
    return min(years) if years else None


# --- Sources -------------------------------------------------------------------------------

def free_work(kind: str, city: str) -> List[dict]:
    contract = "contractor" if kind == "freelance" else "permanent"
    results = []
    for query in QUERIES:
        response = _get(
            "https://www.free-work.com/api/job_postings",
            params={"searchKeywords": query, "contracts": contract, "itemsPerPage": 50},
            headers={**HEADERS, "Accept": "application/json"},
        )
        if not response:
            continue
        for item in response.json():
            job_slug = (item.get("job") or {}).get("slug", "job")
            rate = ""
            if item.get("minDailySalary"):
                rate = f"TJM {item['minDailySalary']}–{item.get('maxDailySalary') or item['minDailySalary']} €"
            elif item.get("minAnnualSalary"):
                rate = f"{item['minAnnualSalary'] // 1000}–{(item.get('maxAnnualSalary') or item['minAnnualSalary']) // 1000} k€/an"
            if item.get("durationValue"):
                period = {"month": "mois", "day": "jours", "year": "an(s)"}.get(item.get("durationPeriod"), "")
                rate = f"{rate} · {item['durationValue']} {period}".strip(" ·")
            results.append(_mission(
                item.get("title"),
                f"https://www.free-work.com/fr/tech-it/{job_slug}/job-mission/{item.get('slug')}",
                "Free-Work",
                company=(item.get("company") or {}).get("name", ""),
                location=(item.get("location") or {}).get("label", ""),
                remote=item.get("remoteMode") if item.get("remoteMode") in ("full", "partial") else "",
                rate=rate,
                published=item.get("publishedAt"),
                contract=kind,
            ))
            profile_text = BeautifulSoup(
                f"{item.get('candidateProfile') or ''} {item.get('description') or ''}", "html.parser"
            ).get_text(" ")
            results[-1]["required_years"] = _required_years(profile_text)
            results[-1]["details"] = profile_text.lower()
            if item.get("experienceLevel") == "expert" and results[-1]["required_years"] is None:
                results[-1]["required_years"] = 10
    return results


LINKEDIN_DETAILS = 15  # offres LinkedIn ouvertes une par une (LinkedIn coupe si on va trop vite)
FULL_REMOTE_WORDS = ("full remote", "100% remote", "fully remote", "télétravail complet", "100% télétravail",
                     "full télétravail", "télétravail total", "100 % télétravail")
PARTIAL_REMOTE_WORDS = ("télétravail", "hybride", "hybrid", "remote")


def _applicants(text: str) -> Optional[int]:
    """'Faites partie des 25 premiers candidats' -> 25, '44 candidats' -> 44, 'Plus de 200' -> 200."""
    number = re.search(r"(\d+)", text or "")
    return int(number.group(1)) if number else None


def linkedin(kind: str, city: str) -> List[dict]:
    # La version publique de LinkedIn ignore les filtres de contrat et de télétravail :
    # on les lit dans le détail de chaque offre.
    session = requests.Session()
    session.headers.update(HEADERS)
    suffix = " freelance" if kind == "freelance" else ""
    cards = {}
    for query in QUERIES:
        for params in ({"location": "France"}, {"location": f"{city}, France", "distance": "25"}):
            try:
                response = session.get(
                    "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search",
                    params={"keywords": query + suffix, **params}, timeout=15,
                )
            except requests.RequestException:
                continue
            for card in BeautifulSoup(response.text, "html.parser").select("div.base-card"):
                job_id = (card.get("data-entity-urn") or "").split(":")[-1]
                link = card.select_one("a.base-card__full-link")
                if job_id and link and job_id not in cards:
                    date_tag = card.select_one("time")
                    cards[job_id] = _mission(
                        _text(card.select_one(".base-search-card__title")),
                        link["href"].split("?")[0],
                        "LinkedIn",
                        company=_text(card.select_one(".base-search-card__subtitle")),
                        location=_text(card.select_one(".job-search-card__location")),
                        published=date_tag.get("datetime") if date_tag else None,
                        contract=kind,
                    )

    results = []
    candidates = [(job_id, m) for job_id, m in cards.items() if is_relevant(m)][:LINKEDIN_DETAILS]
    for job_id, mission in candidates:
        try:
            response = session.get(f"https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{job_id}", timeout=15)
        except requests.RequestException:
            continue
        finally:
            time.sleep(1)
        detail = BeautifulSoup(response.text, "html.parser")
        criteria = {
            _text(header): _text(value)
            for header, value in zip(
                detail.select(".description__job-criteria-subheader"),
                detail.select(".description__job-criteria-text"),
            )
        }
        employment = criteria.get("Type d’emploi", "").lower()
        is_freelance = employment in ("contrat", "temporaire", "freelance", "autre") or "freelance" in mission["title"].lower()
        if (kind == "freelance") != is_freelance:
            continue
        description = _text(detail.select_one(".show-more-less-html__markup")).lower()
        mission["required_years"] = _required_years(description)
        mission["details"] = description
        # Une offre localisée au niveau du pays entier est en pratique une offre en remote
        country_wide = mission["location"].lower() in ("france", "europe", "union européenne", "emea")
        if country_wide or any(word in description for word in FULL_REMOTE_WORDS):
            mission["remote"] = "full"
        elif any(word in description for word in PARTIAL_REMOTE_WORDS):
            mission["remote"] = "partial"
        mission["applicants"] = _applicants(_text(detail.select_one(".num-applicants__caption, .num-applicants__figure")))
        results.append(mission)
    return results


def hellowork(kind: str, city: str) -> List[dict]:
    contract = "Freelance" if kind == "freelance" else "CDI"
    results = []
    for query in QUERIES:
        for location in ("", city):
            response = _get(
                "https://www.hellowork.com/fr-fr/emploi/recherche.html",
                params={"k": query, "c": contract, "l": location},
            )
            if not response:
                continue
            soup = BeautifulSoup(response.text, "html.parser")
            for link in soup.select("a[href*='/fr-fr/emplois/']"):
                card = link.find_parent("li") or link.find_parent("div")
                card_text = _text(card)
                remote = "full" if "télétravail complet" in card_text.lower() else (
                    "partial" if "télétravail" in card_text.lower() else "")
                parts = (link.get("title") or "").rsplit(" - ", 1)
                results.append(_mission(
                    parts[0] or _text(link),
                    "https://www.hellowork.com" + link["href"].split("?")[0],
                    "HelloWork",
                    company=parts[1] if len(parts) > 1 else "",
                    location=city if location else card_text,
                    remote=remote,
                    contract=kind,
                ))
    return results


def codeur(kind: str, city: str) -> List[dict]:
    if kind != "freelance":
        return []
    response = _get("https://www.codeur.com/projects", params={"format": "rss"})
    if not response:
        return []
    results = []
    for item in re.findall(r"<item>(.*?)</item>", response.text, re.S):
        title = re.search(r"<title>(.*?)</title>", item, re.S)
        link = re.search(r"<link>(.*?)</link>", item, re.S)
        date = re.search(r"<pubDate>(.*?)</pubDate>", item, re.S)
        budget = re.search(r"Budget : ([^<-]+)", item)
        categories = re.search(r"Catégories : ([^<]+)", item)
        if not title or not link or "confidentiel" in title.group(1).lower():
            continue
        results.append(_mission(
            html.unescape(title.group(1)),  # le flux est encodé deux fois ; la catégorie ne compte pas
            link.group(1).strip(),
            "Codeur.com",
            remote="full",
            rate=" · ".join(p.group(1).strip() for p in (budget, categories) if p),
            published=parsedate_to_datetime(date.group(1)).isoformat() if date else None,
            contract=kind,
        ))
    return results


def france_travail(kind: str, city: str) -> List[dict]:
    if kind != "cdi":
        return []
    return _france_travail("designer", kind, city)


def _france_travail(query: str, kind: str, city: str, radius: int = 30) -> List[dict]:
    # 06088 : code commune de Nice
    response = _get(
        "https://candidat.francetravail.fr/offres/recherche",
        params={"motsCles": query, "lieux": "06088", "rayon": radius, "typeContrat": "CDI", "tri": 0},
    )
    if not response:
        return []
    results = []
    for card in BeautifulSoup(response.text, "html.parser").select("li.result"):
        offer_id = card.get("data-id-offre")
        subtext = _text(card.select_one("p.subtext"))
        company, _, location = subtext.partition(" - ")
        results.append(_mission(
            _text(card.select_one("h2")).replace("(déjà vu)", ""),
            f"https://candidat.francetravail.fr/offres/recherche/detail/{offer_id}",
            "France Travail",
            company=company,
            location=location or city,
            contract=kind,
        ))
    return results


def _post_json(url: str, payload, headers: Optional[dict] = None) -> Optional[requests.Response]:
    try:
        response = requests.post(url, json=payload, headers={**HEADERS, **(headers or {})}, timeout=15)
        response.raise_for_status()
        return response
    except requests.RequestException:
        return None


def _next_data(response: requests.Response) -> dict:
    tag = BeautifulSoup(response.text, "html.parser").find("script", id="__NEXT_DATA__")
    return json.loads(tag.string) if tag and tag.string else {}


def collective(kind: str, city: str) -> List[dict]:
    if kind != "freelance":
        return []
    remote_modes = {"REMOTE": "full", "HYBRID": "partial"}
    results = []
    for query in QUERIES:
        response = _get("https://www.collective.work/jobs/fr", params={"search": query, "contractType": "Freelance"})
        if not response:
            continue
        queries = _next_data(response).get("props", {}).get("pageProps", {}).get("dehydratedState", {}).get("queries", [])
        for entry in queries:
            if entry.get("queryKey", [None])[0] != "PublicPages_SearchJobs":
                continue
            for job in (entry.get("state", {}).get("data", {}).get("results", {}).get("projects") or []):
                modes = job.get("workPreferences") or []
                remote = next((remote_modes[m] for m in ("REMOTE", "HYBRID") if m in modes), "")
                mission = _mission(
                    job.get("name"),
                    f"https://www.collective.work/jobs/fr/{job.get('slug')}",
                    "Collective",
                    company=(job.get("company") or {}).get("name", ""),
                    location=(job.get("location") or {}).get("fullNameFrench", ""),
                    remote=remote,
                    rate=f"TJM {job['budgetBrief']}" if job.get("budgetBrief") else "",
                    published=job.get("publishedAt"),
                    contract=kind,
                )
                mission["details"] = BeautifulSoup(job.get("description") or "", "html.parser").get_text(" ").lower()
                results.append(mission)
    return results


WTTJ_APP_ID = "CSEKHVMS53"
WTTJ_PUBLIC_KEY = "4bd8f6215d0cc52b26430765769e65a0"


def _wttj_hits(filters: str, query: str = "") -> List[dict]:
    """Recherche dans l'index Algolia public de Welcome to the Jungle (clés lues sur leur site)."""
    app_id, api_key = WTTJ_APP_ID, WTTJ_PUBLIC_KEY
    env = _get("https://www.welcometothejungle.com/api/env")
    if env and "{" in env.text:
        try:
            values = json.loads(env.text[env.text.index("{"):env.text.rindex("}") + 1])
            app_id = values.get("PUBLIC_ALGOLIA_APPLICATION_ID", app_id)
            api_key = values.get("PUBLIC_ALGOLIA_API_KEY_CLIENT", api_key)
        except ValueError:
            pass
    response = _post_json(
        f"https://{app_id}-dsn.algolia.net/1/indexes/*/queries",
        {"requests": [{
            "indexName": "wttj_jobs_production_fr_published_at_desc",
            "params": f"hitsPerPage=100&page=0&query={quote(query)}&filters={quote(filters)}",
        }]},
        headers={
            "x-algolia-application-id": app_id,
            "x-algolia-api-key": api_key,
            "Referer": "https://www.welcometothejungle.com/",
            "Origin": "https://www.welcometothejungle.com",
        },
    )
    return response.json().get("results", [{}])[0].get("hits", []) if response else []


def _wttj_mission(hit: dict, kind: str) -> dict:
    organization = hit.get("organization") or {}
    rate = ""
    if hit.get("salary_minimum"):
        low, high = hit["salary_minimum"], hit.get("salary_maximum") or hit["salary_minimum"]
        amount = lambda a, b: f"{a}–{b}" if a != b else f"{a}"
        if hit.get("salary_period") == "yearly" or low >= 10000:
            rate = f"{amount(round(low / 1000), round(high / 1000))} k€/an"
        else:
            period = {"monthly": "/mois", "daily": "/jour", "hourly": "/h"}.get(hit.get("salary_period"), "")
            rate = f"{amount(round(low), round(high))} €{period}"
    return _mission(
        hit.get("name"),
        f"https://www.welcometothejungle.com/fr/companies/{organization.get('slug')}/jobs/{hit.get('slug')}",
        "Welcome to the Jungle",
        company=organization.get("name", ""),
        location=", ".join(o.get("city") or "" for o in hit.get("offices") or []),
        remote={"fulltime": "full", "partial": "partial"}.get(hit.get("remote"), ""),
        rate=rate,
        published=hit.get("published_at"),
        contract=kind,
    )


def welcome_to_the_jungle(kind: str, city: str) -> List[dict]:
    contract = "freelance" if kind == "freelance" else "full_time"
    filters = (
        "offices.country_code:FR AND new_profession.sub_category_reference:user-experience-ux-and-design-xYjM3"
        f" AND contract_type:{contract}"
    )
    return [_wttj_mission(hit, kind) for hit in _wttj_hits(filters)]


APEC_FULL_REMOTE = 20767


def apec(kind: str, city: str) -> List[dict]:
    if kind != "cdi":
        return []
    results = []
    for query in ("ux designer", "product designer", "ui designer"):
        for remote_filter in ([], [APEC_FULL_REMOTE]):
            response = _post_json("https://www.apec.fr/cms/webservices/rechercheOffre", {
                "lieux": [], "fonctions": [], "statutPoste": [], "typesContrat": [], "typesConvention": [],
                "niveauxExperience": [], "idsEtablissement": [], "secteursActivite": [],
                "typesTeletravail": remote_filter, "idNomZonesDeplacement": [], "positionNumbersExcluded": [],
                "typeClient": "CADRE", "sorts": [{"type": "SCORE", "direction": "DESCENDING"}],
                "pagination": {"range": 50, "startIndex": 0}, "activeFiltre": True,
                "pointGeolocDeReference": {"distance": 0}, "motsCles": query,
            })
            if not response:
                continue
            for offer in response.json().get("resultats", []):
                results.append(_mission(
                    offer.get("intitule"),
                    f"https://www.apec.fr/candidat/recherche-emploi.html/emploi/detail-offre/{offer.get('numeroOffre')}",
                    "APEC",
                    company=offer.get("nomCommercial", ""),
                    location=offer.get("lieuTexte", ""),
                    remote="full" if remote_filter else "",
                    rate=offer.get("salaireTexte", ""),
                    published=offer.get("datePublication"),
                    contract=kind,
                ))
    return results


def meteojob(kind: str, city: str) -> List[dict]:
    results = []
    for query in ("ux designer", "product designer"):
        response = _get("https://www.meteojob.com/jobs", params={"what": query})
        if not response:
            continue
        tag = BeautifulSoup(response.text, "html.parser").find("script", id="candidate-front-state")
        try:
            offers = json.loads(tag.string)["app:search:offers"]["content"]
        except (AttributeError, KeyError, TypeError, ValueError):
            continue
        for offer in offers:
            contracts = offer.get("contractTypes") or []
            is_freelance = any(c.startswith("INDEP") for c in contracts)
            if (kind == "freelance") != is_freelance:
                continue
            salary = offer.get("salary") or {}
            results.append(_mission(
                offer.get("title"),
                "https://www.meteojob.com" + ((offer.get("url") or {}).get("jobOffer") or ""),
                "Meteojob",
                company=(offer.get("company") or {}).get("name", ""),
                location=", ".join(l.get("name", "") for l in offer.get("locations") or []),
                rate=salary.get("displaySalary") or "",
                published=offer.get("publicationDate"),
                contract=kind,
            ))
    return results


def lehibou(kind: str, city: str) -> List[dict]:
    if kind != "freelance":
        return []
    remote_modes = {"full": "full", "1d": "partial", "2d": "partial", "other": "partial"}
    results = []
    for title in ("UX", "UI", "designer"):
        response = _post_json(
            "https://api.lehibou.com/api/search/mission/list?limit=50&page=1",
            {"titles": [title]},
            headers={"Origin": "https://www.lehibou.com"},
        )
        if not response:
            continue
        for mission in response.json().get("missions", []):
            duration = f"{mission.get('duration')} {mission.get('durationUnit') or ''}".strip() if mission.get("duration") else ""
            rate = " · ".join(p for p in (f"TJM {mission['tjm']} €" if mission.get("tjm") else "", duration) if p)
            results.append(_mission(
                mission.get("title"),
                f"https://www.lehibou.com/annonce/{mission.get('id')}",
                "LeHibou",
                location=(mission.get("city") or {}).get("title", ""),
                remote=remote_modes.get(mission.get("remoteWork"), ""),
                rate=rate,
                published=mission.get("createdAt"),
                contract=kind,
            ))
    return results


def works_404(kind: str, city: str) -> List[dict]:
    if kind != "freelance":
        return []
    results = []
    for page in (1, 2):
        response = _get(f"https://www.404works.com/fr/projects/page:{page}")
        if not response:
            continue
        for card in BeautifulSoup(response.text, "html.parser").select("div.row.bloc"):
            link = card.select_one("h5 a")
            if not link:
                continue
            categories = _text(card.select_one("p.grey"))
            where = _text(card.select_one("li.pin"))
            remote = "full" if any(w in where.lower() for w in ("télétravail", "distance", "remote")) else ""
            results.append(_mission(
                _text(link),
                "https://www.404works.com" + link["href"],
                "404works",
                location=where,
                remote=remote,
                rate=" · ".join(p for p in (_text(card.select_one("li.cash")), categories) if p),
                contract=kind,
            ))
    return results


# Marché français uniquement : moins de concurrence que les plateformes de remote international
SOURCES: List[Callable[[str, str], List[dict]]] = [
    free_work, collective, welcome_to_the_jungle, lehibou, works_404, codeur, meteojob, apec,
    hellowork, france_travail, linkedin,
]

FRENCH_WORDS = re.compile(
    r"\b(?:le|la|les|des|du|une|et|vous|nous|pour|avec|sur|dans|notre|votre|mission|poste|expérience|équipe|h/f|f/h)\b",
    re.I,
)
ENGLISH_WORDS = re.compile(
    r"\b(?:the|and|you|our|with|for|your|we|team|role|experience|looking|join|about|will|m/f/d|at|remote)\b|\$",
    re.I,
)

# Projets clients (Codeur, 404works) : pas d'intitulé "UX/UI", mais des besoins de design
GIG_SOURCES = ("Codeur.com", "404works")
GIG_DESIGN_RE = re.compile(
    r"\b(?:maquette|ergonomi|parcours utilisateur|expérience utilisateur|refonte graphique|design d.(?:application|interface|appli)"
    r"|landing page|prototype)",
    re.I,
)
GIG_EXCLUDED_RE = re.compile(r"\b(?:développement|développeur|dev|intégration|next\.js|wordpress|flyer|logo|print)\b", re.I)


FOREIGN_LOCATIONS = (
    "royaume-uni", "united kingdom", "londres", "london", "allemagne", "germany", "espagne", "spain",
    "belgique", "belgium", "suisse", "switzerland", "luxembourg", "pays-bas", "netherlands", "irlande",
    "ireland", "italie", "italy", "portugal", "pologne", "poland", "usa", "united states", "canada",
)
INTERMEDIARIES = (
    "consulting", "partner", "recrut", "recruit", "talent", "hays", "page", "randstad", "adecco", "manpower",
    "expectra", "groupe", "group", "portage", "esn", "services", "conseil",
)


def is_abroad(mission: dict) -> bool:
    return any(place in mission["location"].lower() for place in FOREIGN_LOCATIONS)


def is_intermediary(mission: dict) -> bool:
    """Cabinet de recrutement, ESN ou société de portage (d'après le nom de l'entreprise)."""
    return any(word in mission["company"].lower() for word in INTERMEDIARIES)


def is_french(mission: dict) -> bool:
    """Annonce rédigée en français ? (texte de l'annonce si disponible, sinon titre)."""
    text = mission["details"][:3000] or mission["title"]
    french, english = len(FRENCH_WORDS.findall(text)), len(ENGLISH_WORDS.findall(text))
    if not mission["details"]:
        return english == 0 or french > 0  # titre seul : on écarte seulement les titres clairement anglais
    return french >= english


# --- Filtrage et score --------------------------------------------------------------------

def is_local(mission: dict, city: str) -> bool:
    location = mission["location"].lower()
    area = NICE_AREA if city.lower() == "nice" else (city.lower(),)
    return any(term in location for term in area)


def is_relevant(mission: dict) -> bool:
    title = mission["title"].lower()
    if mission["source"] in GIG_SOURCES:
        # Projet client : besoin de design explicite, sans développement ni print
        if GIG_EXCLUDED_RE.search(title) or not (GIG_DESIGN_RE.search(title) or CORE_DESIGN_RE.search(title)):
            return False
    elif not DESIGN_RE.search(title):
        return False
    if any(word in title for word in EXCLUDED_WORDS) and "designer" not in title:
        return False
    if any(word in title for word in OTHER_DESIGN_JOBS) and not CORE_DESIGN_RE.search(title):
        return False
    if any(word in f" {title} " for word in TOO_SENIOR_TITLES):
        return False
    if mission.get("required_years") and mission["required_years"] > MAX_YEARS:
        return False
    return True


def is_light_onsite(mission: dict) -> bool:
    return mission["remote"] == "partial" and bool(LIGHT_ONSITE_RE.search(mission["details"]))


def is_reachable(mission: dict, city: str) -> bool:
    """Le profil peut-il être retenu ? Mission locale, full remote ouvert à la France,
    ou remote partiel avec une présence très légère (quelques jours par mois)."""
    if is_local(mission, city):
        return True
    if mission["remote"] == "full":
        return True
    return is_light_onsite(mission)


def _age_days(published: Optional[str]) -> Optional[float]:
    if not published:
        return None
    try:
        date = datetime.fromisoformat(str(published).replace("Z", "+00:00"))
    except ValueError:
        return None
    if date.tzinfo is None:
        date = date.replace(tzinfo=timezone.utc)
    return (datetime.now(timezone.utc) - date) / timedelta(days=1)


def score_mission(mission: dict, city: str) -> int:
    """Score sur 100 : poste (30) + lieu/remote (30) + concurrence (15) + fraîcheur (15) + bonus (15)."""
    title = mission["title"].lower()

    # Correspondance avec le profil (30)
    if any(word in title for word in STRONG_TITLES):
        score = 30
    elif "designer" in title:
        score = 20
    else:
        score = 10
    if "senior" in title or "sénior" in title:
        score -= 10  # accessible avec 3-5 ans selon les boîtes, mais moins probable
    if any(word in title for word in ("confirmé", "confirmée", "intermédiaire")):
        score += 5

    # Lieu / télétravail (30)
    local = is_local(mission, city)
    if mission["remote"] == "full":
        score += 30 if local else 25
    elif local:
        score += 25
    elif is_light_onsite(mission):
        score += 10

    # Concurrence (15) : les offres peu vues d'abord
    applicants = mission["applicants"]
    if applicants is None:
        score += 5
    elif applicants <= 25:
        score += 15
    elif applicants <= 50:
        score += 8

    # Fraîcheur (15)
    age = _age_days(mission["published"])
    if age is None:
        score += 3
    elif age <= 3:
        score += 15
    elif age <= 7:
        score += 10
    elif age <= 30:
        score += 5

    # Bonus (15)
    if mission["rate"]:
        score += 5
    if mission["contract"] == "freelance" and ("freelance" in title or "mission" in title or mission["source"] != "LinkedIn"):
        score += 5
    if not is_intermediary(mission):
        score += 5  # client direct : offre moins relayée qu'une annonce de cabinet / ESN
    return max(0, min(score, 100))


def describe(mission: dict, city: str) -> str:
    where = "Full remote" if mission["remote"] == "full" else mission["location"] or "Lieu non précisé"
    if mission["remote"] == "partial":
        where = f"{mission['location']} · " + ("présence très ponctuelle" if is_light_onsite(mission) else "remote partiel")
    parts = [mission["company"], where, mission["rate"]]
    if mission["required_years"]:
        parts.append(f"{mission['required_years']} ans d'exp. demandés")
    if mission["applicants"] is not None:
        parts.append("≤ 25 candidats" if mission["applicants"] <= 25 else f"{mission['applicants']} candidats")
    if mission["published"]:
        parts.append(f"publiée le {mission['published'][:10]}")
    return " · ".join(p for p in parts if p)


def search_missions(kind: str, city: str = "Nice", limit: int = 10) -> List[Offer]:
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        batches = pool.map(lambda source: source(kind, city), SOURCES)
        missions = [mission for batch in batches for mission in batch]

    unique = {}
    for mission in missions:
        if not mission["title"] or not is_relevant(mission) or not is_reachable(mission, city):
            continue
        if is_abroad(mission) or not is_french(mission):
            continue
        # Même mission publiée sur plusieurs sites : "KatchMe Consulting" et "Katchme" -> "katchm"
        key = (re.sub(r"\W+", "", mission["title"].lower())[:40], re.sub(r"\W+", "", mission["company"].lower())[:6])
        if key not in unique:
            unique[key] = mission

    scored = [(m, score_mission(m, city), describe(m, city)) for m in unique.values()]
    return to_offers(scored, kind, city, limit)


# Mots ignorés pour reconnaître une même entreprise derrière ses filiales et agences
COMPANY_NOISE = {
    "sas", "sasu", "sarl", "sa", "eurl", "group", "groupe", "holding", "france", "europe", "azur", "paris",
    "nice", "sophia", "lyon", "sud", "est", "ouest", "nord", "cote", "d", "de", "la", "le", "les", "l", "the",
}


def company_group(company: str) -> str:
    """'EXALT AZUR', 'eXalt', '@eXalt Azur' -> 'exalt' ; '' si l'entreprise est inconnue."""
    words = [w for w in re.findall(r"[a-z0-9]+", normalize_text(company)) if w not in COMPANY_NOISE]
    return words[0] if words else ""


def normalize_text(text: str) -> str:
    return unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()


def to_offers(scored: List[tuple], kind: str, city: str, limit: int) -> List[Offer]:
    """(mission, score, résumé) -> offres triées, une seule par entreprise (filiales et agences regroupées)."""
    best, others = {}, {}
    for mission, score, summary in sorted(scored, key=lambda item: item[1], reverse=True):
        group = company_group(mission["company"]) or f"__{id(mission)}"  # entreprise inconnue : pas de regroupement
        if group in best:
            others[group] += 1
        else:
            best[group], others[group] = (mission, score, summary), 0

    now = datetime.now().isoformat(timespec="seconds")
    offers = []
    for group, (mission, score, summary) in best.items():
        if others[group]:
            plural = "s" if others[group] > 1 else ""
            summary += f" · + {others[group]} autre{plural} offre{plural} chez {mission['company']}"
        offers.append(Offer(
            title=mission["title"], url=mission["url"], source=mission["source"], summary=summary,
            offer_type=kind, city=city, score=score, searched_at=now,
        ))
    return offers[:limit]


# --- Postes locaux hors design (CDI autour de la ville, sur site accepté) -------------------

LOCAL_FAMILIES = {
    "influence": {
        "label": "Influence / social media",
        "queries": ["influence", "social media", "community manager", "communication digitale"],
        "title_re": re.compile(
            r"influence|influenceu|social media|réseaux sociaux|community manag|content creator"
            r"|créat(?:eur|rice) de contenu|ugc|communication digitale|relations presse",
            re.I,
        ),
        "points": 30,
    },
    "vente": {
        "label": "Vente",
        "queries": ["vendeur", "conseiller de vente"],
        "title_re": re.compile(
            r"vendeu(?:r|se)|conseill(?:er|ère)s?\.?(?:ère)?\s+(?:de\s+)?ventes?|vente en boutique|sales associate|hôte(?:sse)? de vente",
            re.I,
        ),
        "points": 25,
    },
}
LOCAL_CONTRACT_EXCLUDED_RE = re.compile(
    r"alternan|apprenti|stagiaire|\bstage\b|intérim|interim|bénévol|\bcdd\b|saisonnier", re.I
)
LOCAL_SENIOR_EXCLUDED_RE = re.compile(
    r"responsable|directeur|directrice|\bchef\b|adjoint|manager(?! de communauté)", re.I
)


def local_family(title: str) -> Optional[str]:
    if LOCAL_CONTRACT_EXCLUDED_RE.search(title):
        return None
    # "Community manager" et "social media manager" ne sont pas des postes d'encadrement
    without_role_names = re.sub(r"community manag\w*|social media manag\w*", "", title, flags=re.I)
    if LOCAL_SENIOR_EXCLUDED_RE.search(without_role_names):
        return None
    return next((name for name, family in LOCAL_FAMILIES.items() if family["title_re"].search(title)), None)


def _local_hellowork(query: str, city: str) -> List[dict]:
    response = _get("https://www.hellowork.com/fr-fr/emploi/recherche.html", params={"k": query, "l": city, "c": "CDI"})
    if not response:
        return []
    results = []
    for link in BeautifulSoup(response.text, "html.parser").select("a[href*='/fr-fr/emplois/']"):
        parts = (link.get("title") or "").rsplit(" - ", 1)
        results.append(_mission(
            parts[0] or _text(link), "https://www.hellowork.com" + link["href"].split("?")[0], "HelloWork",
            company=parts[1] if len(parts) > 1 else "", location=city, contract="cdi",
        ))
    return results


def _meteojob_salary(salary: dict) -> str:
    """{'from': 1900, 'to': 2100, 'period': 'MONTH'} -> '1900–2100 €/mois' (displaySalary n'est qu'un code)."""
    low, high = salary.get("from"), salary.get("to")
    if not low and not high:
        return ""
    if (low or high) >= 10000:  # montant annuel
        low, high = low and round(low / 1000), high and round(high / 1000)
        return (f"{low}–{high}" if low and high and low != high else f"{low or high}") + " k€/an"
    period = {"MONTH": "/mois", "YEAR": "/an", "DAY": "/jour", "HOUR": "/h"}.get(str(salary.get("period")).upper(), "")
    amount = f"{low}–{high}" if low and high and low != high else f"{low or high}"
    return f"{amount} €{period}"


def _local_meteojob(query: str, city: str) -> List[dict]:
    response = _get("https://www.meteojob.com/jobs", params={"what": query, "where": f"{city} (06)" if city.lower() == "nice" else city})
    if not response:
        return []
    tag = BeautifulSoup(response.text, "html.parser").find("script", id="candidate-front-state")
    try:
        offers = json.loads(tag.string)["app:search:offers"]["content"]
    except (AttributeError, KeyError, TypeError, ValueError):
        return []
    return [
        _mission(
            offer.get("title"), "https://www.meteojob.com" + ((offer.get("url") or {}).get("jobOffer") or ""), "Meteojob",
            company=(offer.get("company") or {}).get("name", ""),
            location=", ".join(l.get("name", "") for l in offer.get("locations") or []),
            rate=_meteojob_salary(offer.get("salary") or {}),
            published=offer.get("publicationDate"), contract="cdi",
        )
        for offer in offers if "CDI" in (offer.get("contractTypes") or [])
    ]


def _local_wttj(query: str, city: str) -> List[dict]:
    hits = _wttj_hits(f"offices.country_code:FR AND contract_type:full_time AND offices.city:{city}", query)
    return [_wttj_mission(hit, "cdi") for hit in hits]


def _local_linkedin(query: str, city: str) -> List[dict]:
    # Cartes de résultats seulement (pas de détail) : LinkedIn limite vite les requêtes
    response = _get(
        "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search",
        params={"keywords": query, "location": f"{city}, France", "distance": "25", "f_JT": "F"},
    )
    if not response:
        return []
    results = []
    for card in BeautifulSoup(response.text, "html.parser").select("div.base-card"):
        link = card.select_one("a.base-card__full-link")
        if link:
            date_tag = card.select_one("time")
            results.append(_mission(
                _text(card.select_one(".base-search-card__title")), link["href"].split("?")[0], "LinkedIn",
                company=_text(card.select_one(".base-search-card__subtitle")),
                location=_text(card.select_one(".job-search-card__location")),
                published=date_tag.get("datetime") if date_tag else None, contract="cdi",
            ))
    return results


LOCAL_SOURCES = [
    lambda q, city: _france_travail(q, "cdi", city, radius=20),
    _local_hellowork, _local_meteojob, _local_wttj, _local_linkedin,
]


def search_local_jobs(city: str = "Nice", limit: int = 10) -> List[Offer]:
    """CDI locaux en vente et en influence / social media, sur site accepté, autour de la ville."""
    tasks = [
        (source, query)
        for family in LOCAL_FAMILIES.values() for query in family["queries"]
        for source in LOCAL_SOURCES
    ]
    with ThreadPoolExecutor(max_workers=12) as pool:
        batches = pool.map(lambda task: task[0](task[1], city), tasks)
        jobs = [job for batch in batches for job in batch]

    unique = {}
    for job in jobs:
        family = local_family(job["title"])
        if not family or not is_local(job, city) or is_abroad(job):
            continue
        key = (re.sub(r"\W+", "", job["title"].lower())[:40], re.sub(r"\W+", "", job["company"].lower())[:6])
        if key not in unique:
            job["family"] = family
            unique[key] = job

    scored = []
    for job in unique.values():
        score = LOCAL_FAMILIES[job["family"]]["points"] + 30  # poste + lieu (toujours local)
        age = _age_days(job["published"])
        score += 3 if age is None else 15 if age <= 3 else 10 if age <= 7 else 5 if age <= 30 else 0
        score += 5  # concurrence inconnue
        if job["rate"]:
            score += 5
        if not is_intermediary(job):
            score += 5
        summary = f"{LOCAL_FAMILIES[job['family']]['label']} · " + describe(job, city)
        scored.append((job, min(score, 100), summary))
    return to_offers(scored, "local", city, limit)
