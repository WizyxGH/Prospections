"""Agrégation d'offres UI/UX (missions freelance ou CDI) depuis des sources qui répondent encore.

On ne garde que les offres accessibles au profil : en full remote, ou autour de la ville choisie.
Les missions en remote partiel ailleurs sont gardées avec un score plus bas.
"""
import html
import re
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from typing import Callable, List, Optional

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
REMOTE_REGIONS = ("anywhere", "worldwide", "europe", "emea", "france", "cet", "cest")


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
        "company": (company or "").strip(),
        "location": (location or "").strip(),
        "remote": remote,  # "full", "partial" ou ""
        "rate": rate,
        "published": published,
        "contract": contract,
        "applicants": None,  # nombre de candidats, quand la source le donne
        "required_years": None,  # années d'expérience demandées, si trouvées dans l'annonce
    }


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
            f"{title.group(1)} ({categories.group(1).strip() if categories else ''})",
            link.group(1).strip(),
            "Codeur.com",
            remote="full",
            rate=budget.group(1).strip() if budget else "",
            published=parsedate_to_datetime(date.group(1)).isoformat() if date else None,
            contract=kind,
        ))
    return results


def we_work_remotely(kind: str, city: str) -> List[dict]:
    response = _get("https://weworkremotely.com/categories/remote-design-jobs.rss")
    if not response:
        return []
    results = []
    for item in re.findall(r"<item>(.*?)</item>", response.text, re.S):
        title = re.search(r"<title>(.*?)</title>", item, re.S)
        link = re.search(r"<link>(.*?)</link>", item, re.S)
        region = re.search(r"<region>(.*?)</region>", item, re.S)
        job_type = re.search(r"<type>(.*?)</type>", item, re.S)
        date = re.search(r"<pubDate>(.*?)</pubDate>", item, re.S)
        is_contract = job_type and "contract" in job_type.group(1).lower()
        if not title or not link or (kind == "freelance") != bool(is_contract):
            continue
        company, _, position = html.unescape(title.group(1)).partition(": ")
        results.append(_mission(
            position or company,
            link.group(1).strip(),
            "We Work Remotely",
            company=company if position else "",
            location=region.group(1) if region else "",
            remote="full",
            published=parsedate_to_datetime(date.group(1)).isoformat() if date else None,
            contract=kind,
        ))
    return results


def remotive(kind: str, city: str) -> List[dict]:
    response = _get("https://remotive.com/api/remote-jobs", params={"category": "design"})
    if not response:
        return []
    wanted = ("contract", "freelance") if kind == "freelance" else ("full_time",)
    return [
        _mission(
            job["title"], job["url"], "Remotive",
            company=job.get("company_name", ""),
            location=job.get("candidate_required_location", ""),
            remote="full",
            rate=job.get("salary", ""),
            published=job.get("publication_date"),
            contract=kind,
        )
        for job in response.json().get("jobs", [])
        if job.get("job_type") in wanted
    ]


def france_travail(kind: str, city: str) -> List[dict]:
    if kind != "cdi":
        return []
    response = _get(
        "https://candidat.francetravail.fr/offres/recherche",
        params={"motsCles": "designer", "lieux": "06088", "rayon": 30, "typeContrat": "CDI", "tri": 0},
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


SOURCES: List[Callable[[str, str], List[dict]]] = [
    free_work, linkedin, hellowork, codeur, we_work_remotely, remotive, france_travail,
]


# --- Filtrage et score --------------------------------------------------------------------

def is_local(mission: dict, city: str) -> bool:
    location = mission["location"].lower()
    area = NICE_AREA if city.lower() == "nice" else (city.lower(),)
    return any(term in location for term in area)


def is_relevant(mission: dict) -> bool:
    title = mission["title"].lower()
    if not DESIGN_RE.search(title):
        return False
    if any(word in title for word in EXCLUDED_WORDS) and "designer" not in title:
        return False
    if any(word in f" {title} " for word in TOO_SENIOR_TITLES):
        return False
    if mission.get("required_years") and mission["required_years"] > MAX_YEARS:
        return False
    return True


def is_reachable(mission: dict, city: str) -> bool:
    """Le profil peut-il être retenu ? Remote accessible depuis la France, ou mission locale."""
    if is_local(mission, city):
        return True
    if mission["remote"] == "full":
        location = mission["location"].lower()
        # Offres internationales : seulement si ouvertes à l'Europe / au monde entier
        if mission["source"] in ("We Work Remotely", "Remotive"):
            return any(region in location for region in REMOTE_REGIONS)
        return True
    return mission["remote"] == "partial"


def score_mission(mission: dict, city: str) -> int:
    title = mission["title"].lower()
    score = 0
    if any(word in title for word in STRONG_TITLES):
        score += 5
    elif "designer" in title:
        score += 3
    if "senior" in title or "sénior" in title:
        score -= 2  # accessible avec 3-5 ans selon les boîtes, mais moins probable
    if any(word in title for word in ("confirmé", "confirmée", "mid", "intermédiaire")):
        score += 1
    if is_local(mission, city):
        score += 4
    if mission["remote"] == "full":
        score += 4
    elif mission["remote"] == "partial":
        score += 1
    if mission["rate"]:
        score += 1
    if mission["applicants"] is not None:
        if mission["applicants"] <= 25:
            score += 3  # peu de concurrence : offre peu vue
        elif mission["applicants"] <= 50:
            score += 1
    if "freelance" in title or "mission" in title:
        score += 1
    if mission["published"]:
        try:
            published = datetime.fromisoformat(mission["published"].replace("Z", "+00:00"))
            if published.tzinfo is None:
                published = published.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) - published <= timedelta(days=7):
                score += 2
        except ValueError:
            pass
    return score


def describe(mission: dict, city: str) -> str:
    where = "Full remote" if mission["remote"] == "full" else mission["location"] or "Lieu non précisé"
    if mission["remote"] == "partial":
        where = f"{mission['location']} · remote partiel"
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
        key = (mission["title"].lower(), mission["company"].lower())
        if key not in unique:
            unique[key] = mission

    now = datetime.now().isoformat(timespec="seconds")
    offers = [
        Offer(
            title=m["title"],
            url=m["url"],
            source=m["source"],
            summary=describe(m, city),
            offer_type=kind,
            city=city,
            score=score_mission(m, city),
            searched_at=now,
        )
        for m in unique.values()
    ]
    return sorted(offers, key=lambda o: o.score, reverse=True)[:limit]
