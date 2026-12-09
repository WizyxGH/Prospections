"""Scraper LinkedIn Jobs (API publique jobs-guest) avec pagination étendue et throttling."""
import re
import threading
import time
from typing import Callable, List, Optional, Sequence

from bs4 import BeautifulSoup

from offer_enrichment import extract_requirements
from sources.http import HEADERS, _http_session, _mission, _required_years, _text, detect_contract

LINKEDIN_SEARCH_URL = "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search"
LINKEDIN_DETAIL_URL = "https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{job_id}"

FULL_REMOTE_WORDS = (
    "full remote",
    "100% remote",
    "fully remote",
    "télétravail complet",
    "100% télétravail",
    "full télétravail",
    "télétravail total",
    "100 % télétravail",
)
PARTIAL_REMOTE_WORDS = ("télétravail", "hybride", "hybrid", "remote")

_LINKEDIN_LOCK = threading.Lock()
_LAST_REQUEST_AT = 0.0
_MIN_INTERVAL_S = 0.65


def _linkedin_get(url: str, params: Optional[dict] = None, max_retries: int = 2):
    """Requête GET cadencée vers LinkedIn pour éviter les rafales 429 entre threads."""
    global _LAST_REQUEST_AT
    for attempt in range(max_retries + 1):
        with _LINKEDIN_LOCK:
            wait = _MIN_INTERVAL_S - (time.monotonic() - _LAST_REQUEST_AT)
            if wait > 0:
                time.sleep(wait)
            try:
                resp = _http_session().get(url, params=params, headers=HEADERS, timeout=15)
            except Exception:
                _LAST_REQUEST_AT = time.monotonic()
                return None
            _LAST_REQUEST_AT = time.monotonic()
        if resp.status_code == 429:
            if attempt < max_retries:
                time.sleep(2.0 * (attempt + 1))
                continue
            return None
        if not resp.ok:
            return None
        return resp
    return None


def _applicants(text: str) -> Optional[int]:
    """'Faites partie des 25 premiers candidats' -> 25, '44 candidats' -> 44, 'Plus de 200' -> 200."""
    number = re.search(r"(\d+)", text or "")
    return int(number.group(1)) if number else None


def _extract_job_id(card, href: str) -> str:
    urn = card.get("data-entity-urn") or ""
    if ":" in urn:
        jid = urn.split(":")[-1].strip()
        if jid.isdigit():
            return jid
    m = re.search(r"-(\d{6,})(?:[/?]|$)", href or "")
    return m.group(1) if m else ""


def _enrich_linkedin_detail(mission: dict, job_id: str, default_contract: str = "cdi") -> Optional[str]:
    """Récupère la fiche détail LinkedIn (description complète, contrat, remote, prérequis)."""
    if not job_id:
        return None
    resp = _linkedin_get(LINKEDIN_DETAIL_URL.format(job_id=job_id))
    if not resp:
        return None
    detail = BeautifulSoup(resp.text, "html.parser")
    criteria = {
        _text(header): _text(value)
        for header, value in zip(
            detail.select(".description__job-criteria-subheader"),
            detail.select(".description__job-criteria-text"),
        )
    }
    employment = criteria.get("Type d’emploi") or criteria.get("Type d'emploi") or criteria.get("Employment type") or ""
    seniority = criteria.get("Niveau hiérarchique") or criteria.get("Seniority level") or ""
    if seniority and not mission.get("experience_req"):
        sen_low = seniority.lower()
        if any(k in sen_low for k in ("premier", "entry", "stagiaire", "internship")):
            mission["experience_req"] = "Junior / Débutant accepté"
        elif "associate" in sen_low or "premier niveau" in sen_low:
            mission["experience_req"] = "1–2 ans"
        elif "confirmé" in sen_low or "mid-senior" in sen_low:
            mission["experience_req"] = "3–5 ans"
        elif "directeur" in sen_low or "director" in sen_low or "executive" in sen_low:
            mission["experience_req"] = "5+ ans"
    desc_el = detail.select_one(".show-more-less-html__markup")
    raw_desc = "\n".join(desc_el.stripped_strings) if desc_el else ""
    description = raw_desc.lower()
    if raw_desc:
        mission["details"] = description[:6000]
        mission["details_snippet"] = raw_desc[:6000]
        mission["required_years"] = _required_years(description)
        reqs = extract_requirements({"title": mission["title"], "details": raw_desc[:6000]})
        for field in ("education", "certifications", "experience_req", "skills_req", "rate"):
            if reqs.get(field) and not mission.get(field):
                mission[field] = reqs[field]
    mission["contract"] = detect_contract(
        mission["title"],
        f"{employment} {description[:2500]}",
        default_contract,
    )
    country_wide = (mission.get("location") or "").lower() in ("france", "europe", "union européenne", "emea")
    if country_wide or any(word in description for word in FULL_REMOTE_WORDS):
        mission["remote"] = "full"
    elif any(word in description for word in PARTIAL_REMOTE_WORDS):
        mission["remote"] = "partial"
    applicants = _applicants(_text(detail.select_one(".num-applicants__caption, .num-applicants__figure")))
    if applicants is not None:
        mission["applicants"] = applicants
    return employment.lower()


def linkedin_local(
    query: str,
    city: str,
    max_start: Optional[int] = None,
    detail_limit: int = 300,
) -> List[dict]:
    """Collecte les offres locales LinkedIn autour de `city` avec pagination étendue (jusqu'au plafond public 1000)."""
    results: List[dict] = []
    job_ids: List[tuple[str, dict]] = []
    seen_urls = set()
    limit_start = max_start if max_start is not None else (1000 if not query else 250)
    for start in range(0, limit_start, 25):
        params = {
            "keywords": query,
            "location": f"{city}, France",
            "distance": "25",
            "sortBy": "DD",
            "start": start,
        }
        response = _linkedin_get(LINKEDIN_SEARCH_URL, params=params)
        if not response:
            break
        cards = BeautifulSoup(response.text, "html.parser").select("div.base-card")
        if not cards:
            break
        added = 0
        for card in cards:
            link = card.select_one("a.base-card__full-link")
            if not link or not link.get("href"):
                continue
            href = link["href"].split("?")[0]
            if href in seen_urls:
                continue
            seen_urls.add(href)
            added += 1
            title = _text(card.select_one(".base-search-card__title"))
            date_tag = card.select_one("time")
            mission = _mission(
                title,
                href,
                "LinkedIn",
                company=_text(card.select_one(".base-search-card__subtitle")),
                location=_text(card.select_one(".job-search-card__location")),
                published=date_tag.get("datetime") if date_tag else None,
                contract=detect_contract(title, "", "cdi"),
            )
            img_el = card.select_one("img.artdeco-entity-image, img")
            if img_el:
                l_src = (img_el.get("data-delayed-url") or img_el.get("src") or "").strip()
                if l_src.startswith("http") and "ghost" not in l_src.lower():
                    mission["logo_url"] = l_src
            results.append(mission)
            jid = _extract_job_id(card, href)
            if jid:
                job_ids.append((jid, mission))
        if added == 0 or len(cards) < 20:
            break

    # Enrichit les offres les plus récentes (en parallèle)
    eff_detail_limit = detail_limit if not query else min(detail_limit, 40)
    if eff_detail_limit > 0 and job_ids:
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(lambda pair: _enrich_linkedin_detail(pair[1], pair[0], default_contract="cdi"), job_ids[:eff_detail_limit]))
    return results


def linkedin_search(
    kind: str,
    city: str,
    queries: Sequence[str],
    detail_limit: int = 20,
    is_relevant_fn: Optional[Callable[[dict], bool]] = None,
) -> List[dict]:
    """Recherche ciblée sur LinkedIn Jobs (CDI / Freelance) avec lecture des fiches détail."""
    suffix = " freelance" if kind == "freelance" else ""
    cards: dict[str, dict] = {}
    for query in queries:
        for params in ({"location": "France"}, {"location": f"{city}, France", "distance": "25"}):
            response = _linkedin_get(
                LINKEDIN_SEARCH_URL,
                params={"keywords": query + suffix, "sortBy": "DD", **params},
            )
            if not response:
                continue
            for card in BeautifulSoup(response.text, "html.parser").select("div.base-card"):
                link = card.select_one("a.base-card__full-link")
                if not link or not link.get("href"):
                    continue
                href = link["href"].split("?")[0]
                job_id = _extract_job_id(card, href)
                if job_id and job_id not in cards:
                    date_tag = card.select_one("time")
                    cards[job_id] = _mission(
                        _text(card.select_one(".base-search-card__title")),
                        href,
                        "LinkedIn",
                        company=_text(card.select_one(".base-search-card__subtitle")),
                        location=_text(card.select_one(".job-search-card__location")),
                        published=date_tag.get("datetime") if date_tag else None,
                        contract=kind,
                    )

    results: List[dict] = []
    candidates = [
        (job_id, m)
        for job_id, m in cards.items()
        if is_relevant_fn is None or is_relevant_fn(m)
    ][:detail_limit]
    for job_id, mission in candidates:
        employment = _enrich_linkedin_detail(mission, job_id, default_contract=kind)
        if employment is None:
            continue
        is_freelance = employment in ("contrat", "temporaire", "freelance", "autre") or "freelance" in mission["title"].lower()
        if (kind == "freelance") != is_freelance:
            continue
        results.append(mission)
    return results
