"""Agrégation d'offres UI/UX (missions freelance ou CDI) depuis des sources qui répondent encore.

Marché français uniquement. On ne garde que les offres en français accessibles au profil :
full remote, autour de la ville choisie, ou avec une présence sur site très légère.
"""
import html
import json
import os
import re
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, wait as _futures_wait
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from functools import lru_cache
from pathlib import Path
from typing import Callable, List, Optional
from urllib.parse import quote, unquote

import requests
from bs4 import BeautifulSoup

try:
    from curl_cffi import requests as cffi_requests
except ImportError:
    cffi_requests = None

from app import USER_AGENT, Offer
import recherche
from scraper_guard import source_health_guard
import storage
from sources.aggregators import aggregator_jobs, jooble_jobs
from sources.browser_portals import browser_portals
from sources.career_sites import career_sites_jobs
from sources.interim import interim_direct_jobs
from sources.jobspy_source import jobspy_local
from sources.regional_boards import (
    aeroport_nice,
    aladom_jobs,
    armonia_evenementiel,
    bluewater_yachting,
    crit_job,
    edrh_sud,
    elan_hugodecrypte,
    emploi_boulangerie,
    extracadabra,
    fashionjobs_jobs,
    hosco,
    lhotellerie_restauration,
    plany_jobs,
    nice_metropole,
    nice_etoile,
    cap3000,
    avenue_83,
    centre_mayol,
    cultura,
    major_brand_portals,
    profilculture,
    sportyjob,
    talent_com,
)
from sources.http import (
    ALTERNANCE_RE,
    CDD_RE,
    FREELANCE_RE,
    HEADERS,
    INTERIM_RE,
    STAGE_RE,
    YEARS_RE,
    _get,
    _http_session,
    _mission,
    _post_json,
    _required_years,
    _text,
    detect_contract,
    extract_rate_from_text,
    fetch_many_sync,
    normalize_rate,
    parse_html_fast,
)
from sources.france_travail import _FT_CITY_CODES, _france_travail, france_travail
from sources.wttj import (
    WTTJ_APP_ID,
    WTTJ_CONTRACT_MAP,
    WTTJ_EDU_MAP,
    WTTJ_PUBLIC_KEY,
    _local_wttj,
    _wttj_hits,
    _wttj_mission,
    welcome_to_the_jungle,
)

# Mots-clés envoyés aux sites : ceux des métiers de config/recherche.yaml (recherche « principale »)
QUERIES = recherche.queries("principale")

# Projets clients (Codeur, 404works) : un besoin d'interface explicite dans le titre
CORE_DESIGN_RE = re.compile(r"\b(?:ux|ui|product design|designer produit|interface)", re.I)


# Remote partiel hors région : accepté seulement si la présence sur site est très légère
LIGHT_ONSITE_RE = re.compile(
    r"\d\s*(?:jours?|j)\s*(?:de présence\s*|sur site\s*|en présentiel\s*)?(?:par|/)\s*mois"
    r"|présence ponctuelle|présentiel ponctuel|déplacements? ponctuels?|venues? ponctuelles?"
    r"|ponctuellement sur site|occasionnellement sur site"
    r"|4\s*(?:jours?|j)\s*(?:de\s*)?(?:télétravail|remote)|(?:80|90)\s*%\s*(?:de\s*)?(?:télétravail|remote)",
    re.I,
)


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
    from sources.linkedin import linkedin_search
    return linkedin_search(kind, city, QUERIES, detail_limit=LINKEDIN_DETAILS, is_relevant_fn=is_relevant)


def _clean_hellowork_loc(raw_loc: str, card_text: str = "") -> str:
    """Nettoie la localisation HelloWork et évite de stocker le texte complet de la carte."""
    loc = re.sub(r"\s+", " ", (raw_loc or "")).strip()
    if loc and not re.search(r"ajouter\s+l['’]offre|voir\s+l['’]offre|suivi\s+de\s+candidature", loc, re.I) and len(loc) <= 65:
        return loc
    src = re.sub(r"\s+", " ", f"{loc} {card_text}").strip()
    m = re.search(
        r"(?:^|.*\s)([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ'’\-]{1,30}(?:-[A-Za-zÀ-ÖØ-öø-ÿ'’]{1,20})*)\s*[-–]\s*(\d{2,3}|2[AB])\s+(?:CDI|CDD|Int[eé]rim|Alternance|Stage|Freelance)\b",
        src,
        re.I,
    )
    if m:
        return f"{m.group(1).strip()} - {m.group(2).upper()}"
    return ""


def _hw_attr(el, name: str) -> str:
    if el is None:
        return ""
    if hasattr(el, "attributes"):
        return str(el.attributes.get(name) or "")
    return str(el.get(name) or "")


def _hw_find_card(link):
    if hasattr(link, "css"):
        cur = link.parent
        while cur is not None:
            if getattr(cur, "tag", None) in ("li", "article", "div"):
                return cur
            cur = cur.parent
        return link.parent
    return link.find_parent("li") or link.find_parent("article") or link.find_parent("div") or link.parent


def _hellowork_card_to_mission(link, kind: str, city: str, seen_urls: Optional[set] = None) -> Optional[dict]:
    """Construit une mission normalisée à partir d'une carte HelloWork (selectolax ou BS4)."""
    href_raw = _hw_attr(link, "href")
    if not href_raw:
        return None
    href = "https://www.hellowork.com" + href_raw.split("?")[0]
    if seen_urls is not None:
        if href in seen_urls:
            return None
        seen_urls.add(href)
    parts = _hw_attr(link, "title").rsplit(" - ", 1)
    card = _hw_find_card(link)
    card_text = _text(card) if card else ""
    card_text = re.sub(r"ajouter\s+l['’]offre.*?aux\s+favoris\s*", "", card_text, flags=re.I)
    card_text = re.sub(r"\bvoir\s+l['’]offre\b", "", card_text, flags=re.I).strip()
    is_sel = hasattr(card, "css_first")
    loc_el = card.css_first("[data-cy='localisationCard']") if (card and is_sel) else (card.select_one("[data-cy='localisationCard']") if card else None)
    card_loc = _clean_hellowork_loc(_text(loc_el), card_text)
    salary_m = re.search(
        r"\b(\d{1,3}(?:[\s.\u202f]\d{3})+(?:,\d+)?|\d{2,6}(?:,\d+)?)(?:\s*[-–à]\s*\d{1,3}(?:[\s.\u202f]\d{3})*(?:,\d+)?)?\s*€(?:\s*/\s*(?:an|mois|h|heure|j|jour))?",
        card_text,
        re.I,
    )
    low = card_text.lower()
    pub_date = ""
    if "aujourd" in low or re.search(r"il y a \d+\s*(?:heure|minute)", low):
        pub_date = datetime.now().strftime("%Y-%m-%d")
    elif (dm := re.search(r"il y a (\d+)\s*jour", low)):
        pub_date = (datetime.now() - timedelta(days=int(dm.group(1)))).strftime("%Y-%m-%d")
    remote = "full" if "télétravail complet" in low or "full remote" in low else (
        "partial" if "télétravail" in low or "hybride" in low else ""
    )
    raw_comp = parts[1].strip() if len(parts) > 1 else ""
    if raw_comp.lower() in (city.lower(), "hellowork", "confidentiel", "non communiqué"):
        raw_comp = ""
    title_str = parts[0] or _text(link)
    default_c = "freelance" if kind == "freelance" else ("cdd" if kind == "cdd" else "cdi")
    m = _mission(
        title_str,
        href,
        "HelloWork",
        company=raw_comp,
        location=card_loc,
        rate=salary_m.group(0).strip() if salary_m else "",
        remote=remote,
        published=pub_date,
        contract=detect_contract(title_str, low, default_c),
    )
    m["details"] = low[:1500]
    logo_sel = "img[src*='/img/entreprises/'], img[data-src*='/img/entreprises/']"
    logo_el = card.css_first(logo_sel) if (card and is_sel) else (card.select_one(logo_sel) if card else None)
    if logo_el:
        l_src = (_hw_attr(logo_el, "src") or _hw_attr(logo_el, "data-src")).strip()
        if l_src.startswith("http"):
            m["logo_url"] = l_src
    return m


def _fetch_hellowork_paginated(base_params: dict, kind: str, city: str, seen_urls: set, max_pages: int = 500, deadline: Optional[float] = None) -> List[dict]:
    """Récupère les pages HelloWork par salves parallèles (asyncio + httpx + selectolax)."""
    results: List[dict] = []
    page = 1
    batch_size = 8
    empty_batches = 0
    while page <= max_pages:
        if deadline and time.monotonic() >= deadline:
            break
        batch_pages = list(range(page, min(page + batch_size, max_pages + 1)))
        urls = []
        for p in batch_pages:
            qs = "&".join(f"{k}={quote(str(v))}" for k, v in {**base_params, "p": p}.items())
            urls.append(f"https://www.hellowork.com/fr-fr/emploi/recherche.html?{qs}")
        fetched = fetch_many_sync(urls, concurrency=batch_size, timeout=12.0, headers=HEADERS)
        stop = False
        batch_added = 0
        for u in urls:
            item = fetched.get(u)
            if not item:
                stop = True
                break
            st, _fu, body = item
            if st < 200 or st >= 400 or not body:
                stop = True
                break
            dom = parse_html_fast(body)
            links = dom.css("a[href*='/fr-fr/emplois/']") if hasattr(dom, "css") else dom.select("a[href*='/fr-fr/emplois/']")
            if not links:
                stop = True
                break
            for link in links:
                m = _hellowork_card_to_mission(link, kind, city, seen_urls)
                if m:
                    results.append(m)
                    batch_added += 1
            if len(links) < 15:
                stop = True
                break
        if batch_added == 0:
            empty_batches += 1
            if empty_batches >= 2:
                break
        else:
            empty_batches = 0
        if stop:
            break
        page += batch_size
    return results


def hellowork(kind: str, city: str) -> List[dict]:
    contract = "Freelance" if kind == "freelance" else ("CDD" if kind == "cdd" else "CDI")
    results = []
    seen_urls = set()
    seen_lock = threading.Lock()
    locations = (city,) if kind == "local" else ("", city)
    deadline = time.monotonic() + 75.0
    pairs = [(q, loc) for q in QUERIES for loc in locations]

    def _run_pair(q: str, loc: str) -> List[dict]:
        local_seen: set = set()
        batch = _fetch_hellowork_paginated({"k": q, "c": contract, "l": loc}, kind, city, local_seen, deadline=deadline)
        out: List[dict] = []
        with seen_lock:
            for m in batch:
                u = m.get("url")
                if u and u not in seen_urls:
                    seen_urls.add(u)
                    out.append(m)
        return out

    pool = ThreadPoolExecutor(max_workers=6)
    futs = [pool.submit(_run_pair, q, loc) for q, loc in pairs]
    try:
        done, _ = _futures_wait(futs, timeout=max(5.0, deadline - time.monotonic()))
        for f in done:
            try:
                results.extend(f.result() or [])
            except Exception:
                pass
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return results


def _browser_get(url: str, **kwargs):
    """Requête avec l'empreinte TLS d'un vrai Chrome : Indeed renvoie 403 (Cloudflare) à `requests`.

    curl_cffi est facultatif : sans lui, les sources qui en ont besoin sont simplement ignorées.
    """
    try:
        from curl_cffi import requests as browser_requests
    except ImportError:
        return None
    try:
        response = browser_requests.get(url, impersonate="chrome", timeout=20, **kwargs)
        if response.status_code != 200:
            return None
        from sources.http import ensure_response_encoding
        return ensure_response_encoding(response)
    except Exception:  # curl_cffi lève ses propres exceptions réseau
        return None


INDEED_URL = "https://fr.indeed.com"
INDEED_CONTRACTS = {"freelance": "subcontract", "cdi": "permanent", "cdd": "temporary"}  # filtres « jt() » d'Indeed France
INDEED_REMOTE_FILTER = "attr(DSQF7)"  # filtre « Télétravail »
INDEED_CARDS_RE = re.compile(
    r'window\.mosaic\.providerData\["mosaic-provider-jobcards"\]\s*=\s*(\{.*?\});\s*window', re.S
)


def _indeed_jobs(
    query: str,
    location: str,
    contract: Optional[str] = None,
    remote: bool = False,
    max_pages: Optional[int] = None,
) -> List[dict]:
    """Cartes de résultats Indeed paginées, lues dans le JSON que la page embarque."""
    filters = (f"jt({contract})" if contract else "") + (INDEED_REMOTE_FILTER if remote else "")
    all_results: List[dict] = []
    seen_keys = set()
    page = 0
    while max_pages is None or page < max_pages:
        params = {"q": query, "l": location, **({"sc": f"0kf:{filters};"} if filters else {})}
        if page > 0:
            params["start"] = str(page * 10)
        response = _browser_get(f"{INDEED_URL}/jobs", params=params)
        match = INDEED_CARDS_RE.search(response.text) if response else None
        if not match:
            break
        try:
            batch = json.loads(match.group(1))["metaData"]["mosaicProviderJobCardsModel"]["results"]
        except (KeyError, TypeError, ValueError):
            break
        if not batch:
            break
        added = 0
        for job in batch:
            jk = job.get("jobkey")
            if jk and jk in seen_keys:
                continue
            if jk:
                seen_keys.add(jk)
            all_results.append(job)
            added += 1
        if added == 0 or len(batch) < 10:
            break
        page += 1
    return all_results


def _indeed_mission(job: dict, kind: str) -> dict:
    remote_type = ((job.get("remoteWorkModel") or {}).get("type") or "").upper()
    published = None
    if job.get("pubDate"):
        published = datetime.fromtimestamp(job["pubDate"] / 1000, tz=timezone.utc).isoformat()
    tax_labels = []
    for attr in job.get("taxonomyAttributes") or []:
        if isinstance(attr, dict):
            for sub in attr.get("attributes") or []:
                if isinstance(sub, dict) and sub.get("label"):
                    tax_labels.append(str(sub["label"]).strip())

    req_labels = []
    req_model = job.get("jobCardRequirementsModel") or {}
    if isinstance(req_model, dict):
        for rlist_key in ("jobOnlyRequirements", "jobTagRequirements", "screenerQuestionRequirements"):
            for req in req_model.get(rlist_key) or []:
                if isinstance(req, dict) and req.get("label"):
                    lbl = str(req["label"]).replace("\xa0", " ").strip()
                    if lbl:
                        req_labels.append(lbl)
        for req_txt in req_model.get("requirements") or []:
            if isinstance(req_txt, str) and req_txt.strip():
                req_labels.append(req_txt.replace("\xa0", " ").strip())

    benefits = [str(b).strip() for b in (job.get("benefits") or []) if isinstance(b, str) and b.strip()]
    if job.get("urgentlyHiring"):
        benefits.append("Recrutement urgent")
    insights = job.get("hiringInsightsModel") or {}
    if isinstance(insights, dict):
        if insights.get("hiringMultipleCandidatesModel"):
            benefits.append("Plusieurs postes à pourvoir")
        if insights.get("responsiveEmployerModel"):
            benefits.append("Employeur réactif")
    if job.get("companyRating"):
        reviews = job.get("companyReviewCount")
        rating_lbl = f"Note entreprise : {job['companyRating']}/5" + (f" ({reviews} avis)" if reviews else "")
        benefits.append(rating_lbl)

    job_types_lbl = [str(t).strip() for t in (job.get("jobTypes") or []) if isinstance(t, str) and t.strip()]
    extra_parts = list(dict.fromkeys([*job_types_lbl, *req_labels, *tax_labels, *benefits]))
    extra_str = " · ".join(extra_parts)
    snippet = BeautifulSoup(job.get("snippet") or "", "html.parser").get_text(" ").strip()
    combined = f"{snippet}\n{extra_str}".strip() if (snippet and extra_str) else (snippet or extra_str)

    rate_txt = ((job.get("salarySnippet") or {}).get("text") or "").replace("\xa0", " ").replace("\u202f", " ").strip()
    if not rate_txt and isinstance(job.get("extractedSalary"), dict):
        es = job["extractedSalary"]
        smin, smax, stype = es.get("min"), es.get("max"), (es.get("type") or "").upper()
        unit = "/an" if stype == "YEARLY" else "/mois" if stype == "MONTHLY" else "/h" if stype == "HOURLY" else ""
        if smin and smax and smin != smax:
            rate_txt = f"{int(smin)}–{int(smax)} €{unit}"
        elif smin or smax:
            rate_txt = f"{int(smin or smax)} €{unit}"

    loc_txt = (job.get("formattedLocation") or "").strip()
    if not loc_txt:
        loc_txt = " ".join(p for p in [str(job.get("jobLocationPostal") or "").strip(), str(job.get("jobLocationCity") or "").strip()] if p)

    detected = detect_contract(job.get("displayTitle") or job.get("title") or "", combined, kind)
    mission = _mission(
        job.get("displayTitle") or job.get("title"),
        f"{INDEED_URL}/viewjob?jk={job.get('jobkey')}",
        "Indeed",
        company=job.get("company") or "",
        location=loc_txt,
        remote="full" if remote_type == "REMOTE_ALWAYS" else "partial" if remote_type else "",
        rate=rate_txt,
        published=published,
        contract=detected,
    )
    mission["details"] = combined.lower()
    branding = job.get("companyBrandingAttributes") or {}
    logo_url = (branding.get("logoUrl") if isinstance(branding, dict) else "") or job.get("companyLogoUrl") or ""
    if isinstance(logo_url, str) and logo_url.startswith("http"):
        mission["logo_url"] = logo_url.strip()
    mission["required_years"] = _required_years(combined)
    mission["job_types"] = [t.lower() for t in job.get("jobTypes") or []]
    if combined:
        reqs = extract_requirements({"title": mission["title"], "details": combined})
        mission["education"] = reqs.get("education", "")
        mission["certifications"] = reqs.get("certifications", "")
        mission["experience_req"] = reqs.get("experience_req", "")
        mission["skills_req"] = reqs.get("skills_req", "")
        mission["details_snippet"] = combined[:6000]
    return mission


def indeed(kind: str, city: str) -> List[dict]:
    contract = INDEED_CONTRACTS.get(kind)
    results = []
    for query in QUERIES:
        # Autour de la ville, puis toute la France en télétravail
        for location, remote in ((city, False), ("France", True)):
            results.extend(_indeed_mission(job, kind) for job in _indeed_jobs(query, location, contract, remote))
    return results


GLASSDOOR_URL = "https://www.glassdoor.fr"
GLASSDOOR_FREELANCE_RE = re.compile(r"freelance|indépendant|independant|portage|\bmission\b", re.I)
GLASSDOOR_NOT_CDI_RE = re.compile(r"freelance|indépendant|alternance|apprenti|\bstage\b|stagiaire|\bcdd\b|intérim", re.I)
_GLASSDOOR_LOCATION_FALLBACKS = {
    "nice": {"cityName": "Nice", "locationType": "C", "locationId": 2475994},
    "paris": {"cityName": "Paris", "locationType": "C", "locationId": 2881970},
    "lyon": {"cityName": "Lyon", "locationType": "C", "locationId": 2472959},
    "marseille": {"cityName": "Marseille", "locationType": "C", "locationId": 2475890},
    "toulouse": {"cityName": "Toulouse", "locationType": "C", "locationId": 2476402},
    "bordeaux": {"cityName": "Bordeaux", "locationType": "C", "locationId": 2471516},
    "nantes": {"cityName": "Nantes", "locationType": "C", "locationId": 2475948},
    "lille": {"cityName": "Lille", "locationType": "C", "locationId": 2472844},
    "toulon": {"cityName": "Toulon", "locationType": "C", "locationId": 2476395},
    "france": {"countryName": "France", "locationType": "N", "locationId": 86},
}


@lru_cache(maxsize=32)
def _glassdoor_location(term: str) -> Optional[dict]:
    """Identifiant Glassdoor d'une ville ou d'un pays, via leur autocomplétion avec repli local."""
    response = _get(
        f"{GLASSDOOR_URL}/autocomplete/location",
        params={"term": term, "maxLocationsToReturn": 1, "locationTypeFilters": "CITY,COUNTRY", "caller": "jobs"},
    )
    try:
        if response:
            return response.json()[0]
    except (IndexError, ValueError):
        pass
    return _GLASSDOOR_LOCATION_FALLBACKS.get(normalize_text(term).strip())


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", normalize_text(text)).strip("-")


def _glassdoor_age(text: str) -> Optional[str]:
    """'24h' -> aujourd'hui, '8j' -> il y a 8 jours, '30j+' -> il y a 30 jours."""
    match = re.match(r"(\d+)\s*([hj])", (text or "").strip().lower())
    if not match:
        return None
    days = 0 if match.group(2) == "h" else int(match.group(1))
    return (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()


def _extract_glassdoor_meta(html_text: str) -> dict:
    """Extrait les attributs structurés (contrat, diplôme, mode, compétences, période) du JSON SERP Glassdoor."""
    meta = {}
    for m in re.finditer(r'(?:\\"|")listingId(?:\\"|")\s*:\s*(\d+)', html_text):
        lid = m.group(1)
        if lid in meta:
            continue
        chunk = html_text[max(0, m.start() - 4000):m.end() + 400]
        clean = chunk.replace('\\"', '"')
        attrs = []
        seen_attr = set()
        for am in re.finditer(r'"key"\s*:\s*"[A-Z0-9]+"\s*,\s*"value"\s*:\s*"([^"]+)"', clean):
            val = am.group(1).strip()
            if val and val.lower() not in seen_attr:
                seen_attr.add(val.lower())
                attrs.append(val)
        period_m = re.search(r'"payPeriod"\s*:\s*"(MONTHLY|YEARLY|HOURLY)"', clean)
        age_m = re.search(r'"ageInDays"\s*:\s*(\d+)', clean)
        desc_m = re.search(r'"(?:jobDescription|descriptionSnippet)"\s*:\s*"((?:\\.|[^"\\]){40,})"', clean)
        desc_text = ""
        if desc_m:
            try:
                raw_desc = json.loads(f'"{desc_m.group(1)}"')
                desc_text = re.sub(r"\s+", " ", BeautifulSoup(raw_desc, "html.parser").get_text(" ")).strip()
            except Exception:
                desc_text = ""
        meta[lid] = {
            "attrs": attrs,
            "pay_period": period_m.group(1) if period_m else "",
            "age_days": int(age_m.group(1)) if age_m else None,
            "description": desc_text,
        }
    return meta


def _glassdoor_jobs(query: str, location_term: str, remote: bool = False, max_pages: int = 3) -> List[dict]:
    location = _glassdoor_location(location_term)
    if not location:
        return []
    place = _slug(location.get("cityName") or location.get("countryName") or location_term)
    keywords = _slug(query)
    code = ("IC" if location.get("locationType") == "C" else "IN") + str(location["locationId"])
    base_url = (
        f"{GLASSDOOR_URL}/Emploi/{place}-{keywords}-emplois-SRCH_IL.0,{len(place)}_{code}"
        f"_KO{len(place) + 1},{len(place) + 1 + len(keywords)}"
    )
    jobs = []
    seen_ids = set()
    for page in range(1, max_pages + 1):
        url = f"{base_url}.htm" if page == 1 else f"{base_url}_IP{page}.htm"
        response = _get(url, params={"remoteWorkType": 1} if remote else None)
        if not response or "security | glassdoor" in (response.text or "")[:3000].lower():
            try:
                from curl_cffi import requests as cffi_req
                cresp = cffi_req.get(url, params={"remoteWorkType": 1} if remote else None, impersonate="chrome", timeout=15)
                if cresp and cresp.ok and "security | glassdoor" not in (cresp.text or "")[:3000].lower():
                    response = cresp
            except Exception:
                pass
        if not response or "security | glassdoor" in (response.text or "")[:3000].lower():
            break
        meta_by_id = _extract_glassdoor_meta(response.text)
        added = 0
        for card in BeautifulSoup(response.text, "html.parser").select("li[data-jobid]"):
            title = card.select_one("a[data-test=job-title]")
            if not title:
                continue
            job_id = str(card.get("data-jobid") or "").strip()
            if not job_id:
                href = title.get("href", "")
                jm = re.search(r"jl=(\d+)", href)
                if jm:
                    job_id = jm.group(1)
            if job_id and job_id in seen_ids:
                continue
            if job_id:
                seen_ids.add(job_id)
            added += 1
            m_info = meta_by_id.get(job_id, {})
            pick = lambda selector: _text(card.select_one(selector))
            jobs.append({
                "title": _text(title),
                "url": title.get("href", ""),
                "company": pick("[class*=EmployerProfile_compactEmployerName]"),
                "location": pick("[data-test=emp-location]"),
                "salary": pick("[data-test=detailSalary]"),
                "age": pick("[data-test=job-age]"),
                "text": _text(card),
                "attrs": m_info.get("attrs", []),
                "pay_period": m_info.get("pay_period", ""),
                "age_days": m_info.get("age_days"),
                "description": m_info.get("description", ""),
            })
        if added == 0:
            break
    return jobs


def _glassdoor_mission(job: dict, kind: str) -> dict:
    attrs = job.get("attrs") or []
    attrs_str = " · ".join(attrs)
    base_desc = (job.get("description") or "").strip()
    card_text = (job.get("text") or "").strip()
    main_text = base_desc if len(base_desc) >= len(card_text) else f"{card_text}\n{base_desc}".strip() if base_desc else card_text
    combined_text = f"{main_text} {attrs_str}".strip()
    lower_combined = combined_text.lower()

    if job["location"].lower() in ("télétravail", "teletravail", "remote") or "télétravail" in lower_combined or "full remote" in lower_combined:
        remote = "full"
    elif "hybride" in lower_combined:
        remote = "partial"
    else:
        remote = ""

    salary = re.sub(r"\s*\(.*?\)", "", job["salary"]).strip()
    pay_period = job.get("pay_period", "")
    if salary and pay_period == "MONTHLY" and "mois" not in salary.lower():
        salary = f"{salary} / mois"
    elif salary and pay_period == "YEARLY" and "an" not in salary.lower():
        salary = f"{salary} / an"

    published = _glassdoor_age(job["age"])
    if not published and job.get("age_days") is not None:
        published = (datetime.now(timezone.utc) - timedelta(days=int(job["age_days"]))).isoformat()

    detected = detect_contract(job["title"], combined_text, kind)
    mission = _mission(
        job["title"], job["url"], "Glassdoor", company=job["company"], location=job["location"],
        remote=remote, rate=salary, published=published, contract=detected,
    )
    mission["details"] = combined_text.lower()
    mission["required_years"] = _required_years(combined_text)
    reqs = extract_requirements({"title": job["title"], "details": combined_text})
    mission["education"] = reqs.get("education", "")
    mission["certifications"] = reqs.get("certifications", "")
    mission["experience_req"] = reqs.get("experience_req", "")
    skill_attrs = [a for a in attrs if a.lower() not in ("en présentiel", "hybride", "télétravail", "cdd", "cdi", "stage", "alternance", "intérim", "temps plein", "temps partiel") and not a.lower().startswith("niveau ")]
    mission["skills_req"] = reqs.get("skills_req") or ", ".join(skill_attrs[:8])
    if main_text or attrs_str:
        snippet_core = main_text[:5500]
        mission["details_snippet"] = f"{snippet_core} | Attributs : {attrs_str}"[:6000] if attrs_str else snippet_core[:6000]
    return mission


def glassdoor(kind: str, city: str) -> List[dict]:
    # Glassdoor n'a pas de filtre de contrat fiable : on le déduit du texte et des attributs JSON
    contract_ok = (lambda text: GLASSDOOR_FREELANCE_RE.search(text)) if kind == "freelance" \
        else (lambda text: not GLASSDOOR_NOT_CDI_RE.search(text))
    results = []
    for query in QUERIES:
        for location, remote in ((city, False), ("France", True)):
            for job in _glassdoor_jobs(query, location, remote):
                full_text = f"{job['text']} {' '.join(job.get('attrs', []))}"
                if contract_ok(full_text):
                    results.append(_glassdoor_mission(job, kind))
    return results


LI_POST_CLIENT_RE = re.compile(
    r"(?:je recherche|nous recherchons|on recherche|nous cherchons|on cherche|je cherche|"
    r"à la recherche d['’]|a la recherche d['’]|besoin d['’]|mission freelance|"
    r"renfort|pour renforcer|qui connaît|recommandation|tjm|démarrage|we are hiring|recherché|"
    r"on recrute|nous recrutons|je recrute|recrutons|\brecrute\b|"
    r"(?:cherche|recherche)\s+(?:un|une|des)?\s*(?:crack|pépite|profil|créat|expert|talent|designer|tueur|monstre|dev))",
    re.I,
)
LI_POST_SELF_PROMO_RE = re.compile(
    r"(?:je suis disponible|disponible dès|disponible immédiatement|"
    r"à la recherche d['’]une nouvelle mission|en recherche de mission|"
    r"mon portfolio|je vous accompagne|je propose mes services)",
    re.I,
)
LI_POST_RATE_RE = re.compile(r"\b(\d{3,4})\s*€\s*(?:/\s*(?:j|jour)|par\s*jour)", re.I)


def _decode_li_post_date(url: str) -> Optional[datetime]:
    """Extrait la date exacte de publication depuis l'ID Snowflake LinkedIn (activity-<id>)."""
    m = re.search(r"(?:activity|ugcPost)-(\d{15,20})", url)
    if not m:
        return None
    try:
        return datetime.fromtimestamp((int(m.group(1)) >> 22) / 1000)
    except Exception:
        return None


def linkedin_posts(kind: str, city: str) -> List[dict]:
    """Signaux forts issus des posts publics LinkedIn (freelance, CDI, stage, alternance, marché caché)."""
    if cffi_requests is None:
        return []

    if kind == "freelance":
        queries = [
            'site:linkedin.com/posts "je recherche" "product designer" freelance',
            'site:linkedin.com/posts "je recherche" "ux/ui" freelance',
            'site:linkedin.com/posts "nous recherchons" "ux designer" freelance',
            'site:linkedin.com/posts "besoin" "ui/ux" freelance',
            'site:linkedin.com/posts "mission freelance" "product designer"',
            'site:linkedin.com/posts "freelance" "design system" figma',
            'site:linkedin.com/posts "refonte" "ux" freelance',
            'site:linkedin.com/posts "renfort" "ux" freelance',
            'site:linkedin.com/posts "freelance" "webdesigner" mission',
            'site:linkedin.com/posts "freelance" "social media" mission',
            'site:linkedin.com/posts "freelance" "ui/ux" "remote"',
            'site:linkedin.com/posts "je recherche" "influence" freelance',
            'site:linkedin.com/posts "nous recherchons" "marketing d\'influence" freelance',
            'site:linkedin.com/posts "besoin" "créateur de contenu" freelance',
            'site:linkedin.com/posts "je recherche" "social media manager" freelance',
            'site:linkedin.com/posts "mission freelance" "talent manager" influence',
            'site:linkedin.com/posts "freelance" "community manager" mission',
            'site:linkedin.com/posts "freelance" "créateur UGC" mission',
            'site:linkedin.com/posts "renfort" "social media" freelance',
            'site:linkedin.com/posts "creative strategist" freelance',
            'site:linkedin.com/posts "cherche" "crack" "ux"',
            'site:linkedin.com/posts "recherche" "crack" "product design"',
            'site:linkedin.com/posts "cherche" "pépite" "ui/ux"',
        ]
    else:
        queries = [
            'site:linkedin.com/posts "on recrute" "product designer"',
            'site:linkedin.com/posts "nous recrutons" "ux/ui" OR "ui/ux"',
            'site:linkedin.com/posts "je recrute" "designer" cdi',
            'site:linkedin.com/posts "on recrute" "social media" OR "community manager"',
            'site:linkedin.com/posts "nous recrutons" "copywriter" OR "rédacteur"',
            'site:linkedin.com/posts "on recrute" "graphiste" OR "motion designer"',
        ]
    if city and city.lower() != "france":
        queries.extend([
            f'site:linkedin.com/posts "on recrute" "{city}"',
            f'site:linkedin.com/posts "nous recrutons" "{city}"',
            f'site:linkedin.com/posts "je recherche" "{city}"',
            f'site:linkedin.com/posts freelance designer "{city}"',
        ])

    def _parse_ddg_href(raw_href: str) -> str:
        href = raw_href or ""
        if "uddg=" in href:
            try:
                href = unquote(href.split("uddg=")[1].split("&")[0])
            except Exception:
                pass
        return href.split("?")[0]

    def _fetch(q: str):
        items = []
        time.sleep(0.35)
        try:
            r = cffi_requests.get("https://html.duckduckgo.com/html/", params={"q": q, "df": "m"}, impersonate="chrome124", timeout=12)
            if r.status_code == 200:
                soup = BeautifulSoup(r.text, "html.parser")
                for res_el in soup.select(".result"):
                    a = res_el.select_one("a.result__a")
                    snip = res_el.select_one(".result__snippet")
                    if not a:
                        continue
                    clean_href = _parse_ddg_href(a.get("href", ""))
                    if ("linkedin.com/posts/" not in clean_href and "linkedin.com/feed/update/" not in clean_href) or "es.linkedin.com" in clean_href:
                        continue
                    items.append((clean_href, a.get_text(" ", strip=True), snip.get_text(" ", strip=True) if snip else ""))
        except Exception:
            pass
        if not items:
            try:
                r = cffi_requests.get("https://fr.search.yahoo.com/search", params={"p": q}, impersonate="chrome124", timeout=10)
                if r.status_code == 200:
                    soup = BeautifulSoup(r.text, "html.parser")
                    for al in soup.select("div.algo, li .algo-sr"):
                        a = al.select_one("h3 a, a")
                        snip = al.select_one(".compText, p")
                        if not a:
                            continue
                        href = a.get("href", "")
                        if "/RU=" in href:
                            try:
                                href = unquote(href.split("/RU=")[1].split("/RK=")[0])
                            except Exception:
                                pass
                        clean_href = href.split("?")[0]
                        if ("linkedin.com/posts/" not in clean_href and "linkedin.com/feed/update/" not in clean_href) or "es.linkedin.com" in clean_href:
                            continue
                        items.append((clean_href, a.get_text(" ", strip=True), snip.get_text(" ", strip=True) if snip else ""))
            except Exception:
                pass
        return items

    with ThreadPoolExecutor(max_workers=2) as pool:
        batches = list(pool.map(_fetch, queries))

    seen = set()
    now = datetime.now()
    metiers = {m.nom: m for m in recherche.METIERS}
    results = []

    for batch in batches:
        for url, raw_title, desc in batch:
            if url in seen:
                continue
            seen.add(url)

            dt = _decode_li_post_date(url)
            if dt:
                age = (now - dt).days
                if age > 45 or age < -1:
                    continue
                published_str = dt.strftime("%Y-%m-%d")
            else:
                published_str = None

            full_text = f"{raw_title} {desc}".strip()
            # Garder uniquement les posts exprimant un besoin client/recruteur, filtrer l'auto-promo de freelances
            if not LI_POST_CLIENT_RE.search(full_text):
                continue
            if LI_POST_SELF_PROMO_RE.search(full_text) and "je recherche" not in full_text.lower() and "nous recherchons" not in full_text.lower():
                continue

            # Extraire l'auteur depuis l'URL (/posts/prenom-nom_...)
            author = "Post LinkedIn"
            m_auth = re.search(r"/posts/([a-zA-Z0-9À-ÿ\-]+?)_", url)
            if m_auth:
                slug = unquote(m_auth.group(1))
                parts = [p for p in slug.split("-") if not p.isdigit() and len(p) > 1]
                if parts:
                    author = " ".join(parts[:3]).title()

            # Titre lisible
            clean_snip = re.sub(r"^(?:fr|www)\.linkedin\.com\s*·\s*posts\s*·\s*\S+\s*", "", raw_title).strip()
            display_title = f"⚡ Post LinkedIn : {clean_snip or desc[:80]}"
            if len(display_title) > 110:
                display_title = display_title[:107] + "..."

            low = full_text.lower()
            remote = "full" if any(k in low for k in ("full remote", "télétravail", "remote", "à distance")) else ""
            rate_m = LI_POST_RATE_RE.search(full_text)
            rate = f"{rate_m.group(1)} €/j" if rate_m else ""

            loc = "Remote / France"
            for candidate_city in ("Nice", "Sophia", "Aix-en-Provence", "Marseille", "Paris", "Lyon", "Genève"):
                if candidate_city.lower() in low:
                    loc = candidate_city
                    break

            detected_contract = detect_contract(display_title, full_text, "cdi" if kind == "local" else kind)
            m = _mission(
                display_title, url, "LinkedIn (Post)",
                company=author, location=loc, remote=remote,
                rate=rate, published=published_str, contract=detected_contract,
            )
            m["details"] = low
            if any(k in low for k in ("social media", "community manager", "ugc", "content", "influence", "influenceur", "créat", "talent", "tiktok", "youtube")):
                if "Stratégie social media" in metiers:
                    m["metier"] = metiers["Stratégie social media"]
            elif "UI/UX design" in metiers:
                m["metier"] = metiers["UI/UX design"]
            results.append(m)

    return results


def shakebiz(kind: str, city: str) -> List[dict]:
    """Offres publiées sur le site de ShakeBiz : pages /job/ du « Nous rejoindre »."""
    if kind not in ("freelance", "cdi", "cdd"):
        return []

    try:
        r = requests.get("https://www.shakebiz.fr/nous-rejoindre/", timeout=20,
                         headers={"User-Agent": "Mozilla/5.0"})
        if r.status_code != 200:
            return []
    except Exception:
        return []

    soup = BeautifulSoup(r.text, "html.parser")
    metiers = {m.nom: m for m in recherche.METIERS}
    results = []

    for a in soup.find_all("a"):
        href = str(a.get("href") or "").strip()
        if "/job/" not in href:
            continue
        title = a.get_text(" ", strip=True)
        if not title or len(title) > 80:
            continue
        url = href if href.startswith("http") else "https://www.shakebiz.fr" + href
        summary = ""
        try:
            job = requests.get(url, timeout=20, headers={"User-Agent": "Mozilla/5.0"})
            if job.status_code == 200:
                job_soup = BeautifulSoup(job.text, "html.parser")
                meta = job_soup.find("meta", attrs={"name": "description"})
                if meta and meta.get("content"):
                    summary = re.sub(r"\s+", " ", meta.get("content")).strip()
        except Exception:
            pass

        contract = "stage" if "stage" in title.lower() else "cdi"
        metier = metiers.get("UI/UX design")
        if "social" in title.lower():
            metier = metiers.get("Stratégie social media")
        results.append(_mission(
            title, url, "ShakeBiz (site)",
            company="ShakeBiz", location="Nice",
            rate="", published=None, contract=contract,
        ))
        if metier:
            results[-1]["metier"] = metier
        if summary:
            results[-1]["details"] = summary[:2000].lower()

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


def _extract_meteojob_logos(soup: BeautifulSoup) -> dict:
    """Associe chaque companyId Meteojob à l'URL absolue de son logo depuis le HTML."""
    logos = {}
    for img in soup.find_all("img"):
        src = (img.get("src") or img.get("data-src") or "").strip()
        if not src:
            continue
        m = re.search(r"/(\d+)_IMAGE_(?:SMALL|MEDIUM|LARGE)\.[a-z0-9]+", src, re.I)
        if m:
            abs_url = src if src.startswith("http") else ("https://www.meteojob.com" + (src if src.startswith("/") else "/" + src))
            logos.setdefault(m.group(1), abs_url)
    return logos


def _meteojob_mission(offer: dict, default_contract: str, logo_map: Optional[dict] = None) -> dict:
    full_url = "https://www.meteojob.com" + ((offer.get("url") or {}).get("jobOffer") or "")
    salary = offer.get("salary") or {}
    ctypes_list = [str(c).upper() for c in (offer.get("contractTypes") or [])]
    ctypes = " ".join(ctypes_list)
    structured_contract = ""
    if any(c.startswith("ALTERN") or c.startswith("APPREN") for c in ctypes_list):
        structured_contract = "alternance"
    elif any(c.startswith("STAGE") for c in ctypes_list):
        structured_contract = "stage"
    elif any(c.startswith("INTERIM") for c in ctypes_list):
        structured_contract = "interim"
    elif any(c == "CDD" or c.startswith("CDD") for c in ctypes_list):
        structured_contract = "cdd"
    elif any(c.startswith("INDEP") or c.startswith("FREEL") for c in ctypes_list):
        structured_contract = "freelance"
    elif any(c == "CDI" or c.startswith("CDI") for c in ctypes_list):
        structured_contract = "cdi"
    desc_parts = []
    for key, prefix in (
        ("description", ""),
        ("profileDescription", "Profil recherché :\n"),
        ("benefits", "Avantages :\n"),
        ("companyDescription", "À propos de l'entreprise :\n"),
    ):
        raw_val = offer.get(key)
        if isinstance(raw_val, str) and raw_val.strip():
            txt = BeautifulSoup(raw_val, "html.parser").get_text(" ").strip()
            txt = re.sub(r"\s+", " ", txt).strip()
            if txt:
                desc_parts.append(prefix + txt)
    full_text = "\n\n".join(desc_parts).strip()
    detected = detect_contract(offer.get("title") or "", f"{ctypes} {full_text[:1500]}", structured_contract or default_contract)
    comp_obj = offer.get("company") or {}
    comp_id = str(comp_obj.get("id") or "").strip()
    mission = _mission(
        offer.get("title"),
        full_url,
        "Meteojob",
        company=comp_obj.get("name", ""),
        location=", ".join(l.get("name", "") for l in offer.get("locations") or []),
        rate=_meteojob_salary(salary) or salary.get("displaySalary") or "",
        published=offer.get("publicationDate"),
        contract=detected,
    )
    if logo_map and comp_id and logo_map.get(comp_id):
        mission["logo_url"] = logo_map[comp_id]
    locs = offer.get("locations") or []
    if locs and isinstance(locs[0], dict):
        if locs[0].get("lat") is not None and locs[0].get("lon") is not None:
            mission["lat"] = locs[0]["lat"]
            mission["lon"] = locs[0]["lon"]
    if full_text:
        mission["details"] = full_text.lower()
        mission["details_snippet"] = full_text[:12000]
        mission["required_years"] = _required_years(full_text)
        reqs = extract_requirements({"title": mission["title"], "details": full_text})
        mission["education"] = reqs.get("education", "")
        mission["certifications"] = reqs.get("certifications", "")
        mission["experience_req"] = reqs.get("experience_req", "")
        mission["skills_req"] = reqs.get("skills_req", "")
    raw_skills = [str(s).strip().title() for s in (offer.get("skills") or []) if isinstance(s, str) and s.strip()]
    if raw_skills and not mission.get("skills_req"):
        mission["skills_req"] = ", ".join(raw_skills[:8])
    if offer.get("drivingLicence") and "Permis" not in (mission.get("certifications") or ""):
        existing_c = [c.strip() for c in (mission.get("certifications") or "").split(",") if c.strip()]
        existing_c.append("Permis B")
        mission["certifications"] = ", ".join(existing_c[:4])
    return mission


def meteojob(kind: str, city: str) -> List[dict]:
    results = []
    for query in ("ux designer", "product designer"):
        response = _get("https://www.meteojob.com/jobs", params={"what": query})
        if not response:
            continue
        soup = BeautifulSoup(response.text, "html.parser")
        tag = soup.find("script", id="candidate-front-state")
        logo_map = _extract_meteojob_logos(soup)
        try:
            offers = json.loads(tag.string)["app:search:offers"]["content"]
        except (AttributeError, KeyError, TypeError, ValueError):
            continue
        for offer in offers:
            contracts = offer.get("contractTypes") or []
            is_freelance = any(c.startswith("INDEP") for c in contracts)
            if (kind == "freelance") != is_freelance:
                continue
            results.append(_meteojob_mission(offer, kind, logo_map))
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


def product_jobs_anywhere(kind: str, city: str) -> List[dict]:
    """Offres Product Designer de Product Jobs Anywhere ouvertes à la France (EMEA, Worldwide, France)."""
    # Principalement des contrats CDI / permanent ou non spécifiés
    if kind not in ("cdi", "freelance"):
        return []
    response = _get("https://productjobsanywhere.com/jobs/product-designers/")
    if not response:
        return []

    soup = BeautifulSoup(response.text, "html.parser")
    open_regions = ("worldwide", "emea", "france", "europe", "remote")
    now = datetime.now(timezone.utc)
    results = []

    for a in soup.find_all("a"):
        text = a.get_text(strip=True)
        if "View job:" not in text:
            continue
        title = text.replace("View job:", "").strip()
        link = (a.get("href") or "").split("?")[0]
        container = a.parent
        parts = [p.strip() for p in container.get_text(" | ", strip=True).split("|") if p.strip()]

        company = parts[0] if len(parts) > 0 else ""
        time_text = (parts[1] if len(parts) > 1 else "").lower()

        published = None
        if "today" in time_text or "just now" in time_text:
            published = now.isoformat()
        elif "yesterday" in time_text:
            published = (now - timedelta(days=1)).isoformat()
        else:
            match = re.search(r"(\d+)\s*(day|days|week|weeks|month|months|year|years)\s*ago", time_text)
            if match:
                val, unit = int(match.group(1)), match.group(2)
                days = val if "day" in unit else val * 7 if "week" in unit else val * 30 if "month" in unit else val * 365
                published = (now - timedelta(days=days)).isoformat()

        loc_parts = parts[3:] if len(parts) > 3 else []
        loc_str = " ".join(loc_parts).lower()
        if not any(reg in loc_str for reg in open_regions):
            continue

        location_desc = ", ".join(loc_parts) or "Remote (EMEA / Worldwide)"
        mission = _mission(
            title,
            link,
            "Product Jobs Anywhere",
            company=company,
            location=location_desc,
            remote="full",
            published=published,
            contract=kind,
        )
        results.append(mission)

    return results


# Marché français uniquement : moins de concurrence que les plateformes de remote international
SOURCES: List[Callable[[str, str], List[dict]]] = [
    free_work, collective, welcome_to_the_jungle, lehibou, works_404, codeur, meteojob, apec,
    hellowork, france_travail, linkedin, linkedin_posts, product_jobs_anywhere, indeed, glassdoor, shakebiz,
    talent_com, edrh_sud, hosco, nice_metropole, nice_etoile, cap3000, avenue_83, centre_mayol, cultura, major_brand_portals,
    crit_job, emploi_boulangerie, plany_jobs, sportyjob, profilculture, elan_hugodecrypte, career_sites_jobs, aggregator_jobs, interim_direct_jobs,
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
GIG_SOCIAL_RE = re.compile(
    r"\b(?:social media|réseaux sociaux|community manager|créat(?:eur|rice|ion) de contenu|influence|créateur ugc|ugc|brand content|talent manager)\b",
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


_PLACEHOLDER_OFFER_RE = re.compile(
    r"\b(?:example\s+(?:ag|gmbh|inc|corp|ltd|sas)|initiativbewerbung|lorem\s+ipsum|acme\s+(?:corp|inc)|test\s+company|demo\s+company)\b",
    re.I,
)


def is_abroad(mission: dict) -> bool:
    if _PLACEHOLDER_OFFER_RE.search(f"{mission.get('title', '')} {mission.get('company', '')}"):
        return True
    if mission["source"] == "Product Jobs Anywhere":
        return False
    return any(place in mission["location"].lower() for place in FOREIGN_LOCATIONS)


def is_intermediary(mission: dict) -> bool:
    """Cabinet de recrutement, ESN ou société de portage (d'après le nom de l'entreprise)."""
    return any(word in mission["company"].lower() for word in INTERMEDIARIES)


def is_french(mission: dict) -> bool:
    """Annonce rédigée en français ? (texte de l'annonce si disponible, sinon titre)."""
    src = (mission.get("source") or "").lower()
    if src == "product jobs anywhere" or src.startswith("site carrière") or src in {
        "france travail", "hellowork", "meteojob", "welcome to the jungle", "apec", "indeed", "linkedin",
    }:
        return True
    text = mission["details"][:3000] or mission["title"]
    french, english = len(FRENCH_WORDS.findall(text)), len(ENGLISH_WORDS.findall(text))
    if not mission["details"]:
        return english == 0 or french > 0  # titre seul : on écarte seulement les titres clairement anglais
    return french >= english


# --- Filtrage et score --------------------------------------------------------------------

def _city_term_in_location(term: str, raw_location: str) -> bool:
    """Vérifie qu'une ville correspond en tant que commune complète (évite Pons vs Saint-Pons, Garde vs La Garde-Freinet, etc.)."""
    norm_term = re.sub(r"['’]", " ", (term or "").lower()).strip()
    if not norm_term:
        return False
    # Si le terme recherché est un mot simple, on interdit un tiret collé avant/après (Saint-Pons, La Garde-Freinet)
    # tout en gardant un garde-fou si le site a remplacé les tirets par des espaces ("Saint Pons").
    norm_loc = re.sub(r"['’]", " ", (raw_location or "").lower())
    term_pattern = re.escape(norm_term).replace(r"\ ", r"[\s-]+")
    prefix_guard = "" if re.search(r"[\s-]", norm_term) else r"(?<!\bsaint[\s-])(?<!\bsainte[\s-])(?<!\bst[\s-])(?<!\bste[\s-])"
    return bool(re.search(rf"{prefix_guard}(?<![a-z0-9à-ÿ-]){term_pattern}(?![a-z0-9à-ÿ-])", norm_loc))


def is_local(mission: dict, city: str) -> bool:
    """L'offre est-elle dans la zone ? La zone de Nice (communes voisines) vient de config/recherche.yaml."""
    raw_loc = mission.get("location") or ""
    area = recherche.NICE_AREA if city.lower() in recherche.NICE_AREA else (city.lower(),)
    return any(_city_term_in_location(term, raw_loc) for term in area)


def is_relevant(mission: dict) -> bool:
    """L'offre correspond-elle à un des métiers de config/recherche.yaml ? Le métier est noté dans la mission."""
    title = mission["title"]
    if mission["source"] in GIG_SOURCES:
        # Projet client : besoin de design ou social media / influence explicite, sans développement ni print
        if GIG_EXCLUDED_RE.search(title) or not (GIG_DESIGN_RE.search(title) or CORE_DESIGN_RE.search(title) or GIG_SOCIAL_RE.search(title)):
            return False
        if recherche.is_too_senior(title):
            return False
        matched = recherche.match(title, "principale")
        mission["metier"] = matched or (recherche.METIERS[0] if recherche.METIERS else None)
    else:
        mission["metier"] = recherche.match(title, "principale")
        if not mission["metier"]:
            return False
    if mission.get("required_years") and mission["required_years"] > recherche.MAX_YEARS:
        return False
    return True


def is_light_onsite(mission: dict) -> bool:
    return mission["remote"] == "partial" and bool(LIGHT_ONSITE_RE.search(mission["details"]))


def is_reachable(mission: dict, city: str) -> bool:
    """L'offre est-elle compatible avec le lieu de travail voulu (config/recherche.yaml, section « lieu ») ?

    Dans la zone : sur place, hybride ou full remote, selon ce qui est coché.
    Hors zone : full remote, et hybride seulement si la présence est très légère (quelques jours par mois).
    """
    mode = {"full": "full_remote", "partial": "hybride"}.get(mission["remote"], "sur_place")
    if is_local(mission, city):
        return recherche.IN_AREA.get(mode, False)
    if mode == "full_remote":
        return recherche.OUT_OF_AREA["full_remote"]
    return recherche.OUT_OF_AREA["hybride_presence_legere"] and is_light_onsite(mission)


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


def score_mission(mission: dict, city: str, full_remote_only: bool = False) -> int:
    """Score sur 100 : poste (30) + lieu/remote (30) + concurrence (15) + fraîcheur (15) + bonus (15).

    En mode full_remote_only, le score concurrence est boosté pour mettre en avant
    les offres avec peu de candidats déclarés.
    """
    title = mission["title"].lower()

    # Correspondance avec le profil (30) : points du métier dans config/recherche.yaml
    metier = mission.get("metier") or recherche.match(mission["title"], "principale")
    score = (metier.points if metier else 10) + recherche.title_adjustment(mission["title"])

    # Lieu / télétravail (30)
    local = is_local(mission, city)
    if mission["remote"] == "full":
        score += 30 if local else 25
    elif local:
        score += 25
    elif is_light_onsite(mission):
        score += 10

    # Concurrence (15, ou 20 en mode full remote pour booster les offres peu vues)
    applicants = mission["applicants"]
    concurrence_max = 20 if full_remote_only else 15
    if applicants is None:
        score += 5
    elif applicants <= 25:
        score += concurrence_max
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

    from sources.http import contract_stability_delta
    score += contract_stability_delta(
        mission.get("contract") or "",
        f"{mission.get('title') or ''} {mission.get('details') or ''} {mission.get('summary') or ''}",
    )

    # Pénalité critères non souhaités / "Je ne suis pas intéressé"
    try:
        import recommendations
        penalty = recommendations.compute_penalty(
            company=mission.get("company", ""),
            title=mission.get("title", ""),
            metier=mission.get("metier", {}).nom if hasattr(mission.get("metier"), "nom") else str(mission.get("metier") or ""),
            summary=mission.get("summary", "")
        )
        score -= penalty
    except Exception:
        pass

    # Malus si la date de prise de poste mentionnée est déjà passée
    try:
        from datetime import date as _date
        _start_src = f"{mission.get('title') or ''} {mission.get('summary') or ''} {(mission.get('details_snippet') or mission.get('details') or '')[:1500]}"
        _sd_m = re.search(
            r"(?:prise\s+de\s+poste|[àa]\s+partir\s+du|[àa]\s+compter\s+du|d[eé]but(?:ant)?\s+le|d[eè]s\s+le)\s*[:\-]?\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})",
            _start_src,
            re.I,
        )
        if _sd_m:
            _d, _m, _y = int(_sd_m.group(1)), int(_sd_m.group(2)), int(_sd_m.group(3))
            if _date(_y, _m, _d) < _date.today():
                score -= 15
    except Exception:
        pass

    return max(0, min(score, 100))


def _format_french_date(iso_str: str) -> str:
    if not iso_str:
        return ""
    try:
        parts = iso_str[:10].split("-")
        if len(parts) == 3:
            y, m, d = parts[0], int(parts[1]), int(parts[2])
            months = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."]
            m_str = months[m - 1] if 1 <= m <= 12 else parts[1]
            return f"{d} {m_str} {y}"
    except Exception:
        pass
    return iso_str[:10]


from offer_enrichment import (
    EXPIRED_OFFER_RE,
    _CERT_PATTERNS,
    _EDU_PATTERNS,
    _SKILL_PATTERNS,
    _clean_html_description,
    _extract_client_company_from_text,
    _extract_jsonld_job,
    extract_requirements,
    fetch_offer_details as _fetch_offer_details_impl,
)


def fetch_offer_details(url: str, title: str = "") -> dict:
    """Délègue à `offer_enrichment.fetch_offer_details` avec la session HTTP et `detect_contract`."""
    return _fetch_offer_details_impl(
        url,
        title,
        session=_http_session(),
        headers=HEADERS,
        contract_detector=detect_contract,
    )


def describe(mission: dict, city: str) -> str:
    where = "Full remote" if mission["remote"] == "full" else mission["location"] or "Lieu non précisé"
    if mission["remote"] == "partial":
        where = f"{mission['location']} · " + ("présence très ponctuelle" if is_light_onsite(mission) else "remote partiel")
    parts = [mission["metier"].nom if mission.get("metier") else "", mission["company"], where, mission["rate"]]
    if mission["required_years"]:
        parts.append(f"{mission['required_years']} ans d'exp. demandés")
    if mission["applicants"] is not None:
        parts.append("≤ 25 candidats" if mission["applicants"] <= 25 else f"{mission['applicants']} candidats")
    if mission["published"]:
        parts.append(f"publiée le {_format_french_date(mission['published'])}")
    return " · ".join(p for p in parts if p)


_SOURCES_HEALTH_LOCK = threading.Lock()
_SOURCES_HEALTH: dict = {}


def _health_file() -> Path:
    return storage.DATA_DIR / "sources_health.json"


def _record_source_health(name: str, count: int, duration_s: float, error: str = "") -> None:
    entry = source_health_guard.record_result(name, count, duration_s, error=error)
    entry.setdefault("offers_count", count)
    if error:
        entry.setdefault("error", error)
    with _SOURCES_HEALTH_LOCK:
        _SOURCES_HEALTH[name] = entry
        try:
            hf = _health_file()
            hf.parent.mkdir(parents=True, exist_ok=True)
            hf.write_text(json.dumps(_SOURCES_HEALTH, ensure_ascii=False, indent=2), encoding="utf-8")
        except OSError:
            pass


def get_sources_health() -> dict:
    with _SOURCES_HEALTH_LOCK:
        if _SOURCES_HEALTH:
            return dict(_SOURCES_HEALTH)
        hf = _health_file()
        if hf.is_file():
            try:
                data = json.loads(hf.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    _SOURCES_HEALTH.update(data)
                    return dict(_SOURCES_HEALTH)
            except (OSError, ValueError):
                pass
        return {}


def _safe_run_source(name: str, fn) -> List[dict]:
    if source_health_guard.should_skip(name):
        return []
    t0 = time.time()
    try:
        res = fn() or []
        _record_source_health(name, len(res), time.time() - t0)
        return res
    except Exception as exc:
        _record_source_health(name, 0, time.time() - t0, error=str(exc))
        return []


def _collect_pool_bounded(pool: ThreadPoolExecutor, futs: dict, timeout_s: float) -> List[dict]:
    """Collecte les résultats d'un pool sans bloquer indéfiniment sur une source lente."""
    out: List[dict] = []
    try:
        done, not_done = _futures_wait(futs.keys(), timeout=timeout_s)
        for fut in done:
            try:
                batch = fut.result()
                if batch:
                    out.extend(batch)
            except Exception:
                pass
        for fut in not_done:
            fut.cancel()
            name = futs[fut]
            _record_source_health(name, 0, timeout_s, error=f"timeout >{int(timeout_s)}s")
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return out


def search_missions(kind: str, city: str = "Nice", limit: int = 10, full_remote_only: bool = False) -> List[Offer]:
    """Agrège et filtre les offres depuis toutes les sources.

    Si `full_remote_only` est True, seules les offres en full remote sont retournées,
    et le score concurrence est boosté pour mettre en avant les offres peu vues.
    La ville est utilisée uniquement comme localisation de référence (pour bonus local) ;
    en mode full remote, on passe « France » pour élargir la recherche à toutes les sources.
    """
    search_city = city if not full_remote_only else "France"
    ordered_sources = sorted(
        SOURCES,
        key=lambda s: source_health_guard.priority_key(getattr(s, "__name__", "source")),
    )
    pool = ThreadPoolExecutor(max_workers=max(1, len(ordered_sources)))
    futs = {
        pool.submit(
            _safe_run_source,
            getattr(source, "__name__", "source"),
            lambda s=source: s(kind, search_city),
        ): getattr(source, "__name__", "source")
        for source in ordered_sources
    }
    pool_timeout = 95.0 if is_fast_mode() else 120.0
    missions = _collect_pool_bounded(pool, futs, timeout_s=pool_timeout)

    unique = {}
    for mission in missions:
        if not mission["title"]:
            continue
        # Pour Nice, capture toutes les offres locales afin de laisser l'utilisateur filtrer côté interface
        is_nice_target = is_local(mission, city) and not is_abroad(mission)
        if not is_nice_target and not is_relevant(mission):
            continue
        # En mode full remote : on garde uniquement les offres full remote, peu importe la ville
        if full_remote_only:
            if mission["remote"] != "full":
                continue
        elif not is_reachable(mission, city):
            continue
        if is_abroad(mission) or (not is_nice_target and not is_french(mission)):
            continue
        # Même mission publiée sur plusieurs sites (ex: Meteojob / HelloWork / France Travail)
        key = offer_dedupe_key(mission["title"], mission["company"], mission.get("location", ""))
        if key not in unique:
            unique[key] = mission

    scored = [(m, score_mission(m, city, full_remote_only), describe(m, city)) for m in unique.values()]
    return to_offers(scored, kind, city, limit)


# Mots ignorés pour reconnaître une même entreprise derrière ses filiales et agences
COMPANY_NOISE = {
    "sas", "sasu", "sarl", "sa", "eurl", "group", "groupe", "holding", "france", "europe", "azur", "paris",
    "nice", "sophia", "lyon", "sud", "est", "ouest", "nord", "cote", "d", "de", "des", "du", "et", "la", "le", "les", "l", "the",
    "hotel", "hotels", "hotellerie", "restaurant", "magasin", "supermarche", "hypermarche",
}

_INSTITUTION_PREFIXES = {
    "centre", "hospitalier", "departement", "mairie", "universite", "institut", "association", "fondation",
}


_GENERIC_FIRST_WORDS = {
    "sushi", "pizza", "burger", "boulangerie", "patisserie", "coiffure", "garage",
    "pharmacie", "clinique", "cabinet", "agence", "studio", "atelier", "maison",
}


_COMPANY_GROUP_ALIASES = (
    (re.compile(r"\bmc\s*donald['’]?s?\b"), "mcdonalds"),
    (re.compile(r"\b(?:cooperative\s+u|u\s+commercants?|systeme\s+u|super\s+u|hyper\s+u|u\s+express|u\s+logistique)\b"), "systemeu"),
    (re.compile(r"\b(?:armonia|mahola)\b"), "armonia"),
    (re.compile(r"\b(?:centaurus|maison\s+albar)\b"), "centaurus"),
    (re.compile(r"\b(?:smcp|sandro|maje|fursac|claudie\s+pierlot)\b"), "smcp"),
    (re.compile(r"\b(?:groupement\s+mousquetaires|mousquetaires|intermarche|netto|bricomarche|bricorama|roady)\b"), "mousquetaires"),
    (re.compile(r"\bdecathlon\b"), "decathlon"),
    (re.compile(r"\b(?:provalliance|franck\s+provost|jean\s+louis\s+david)\b"), "provalliance"),
    (re.compile(r"\b(?:fnac|darty)\b"), "fnacdarty"),
    (re.compile(r"\b(?:galeries?\s+lafayette)\b"), "galerieslafayette"),
    (re.compile(r"\bsodexo\b"), "sodexo"),
    (re.compile(r"\belior\b"), "elior"),
    (re.compile(r"\bcarrefour\b"), "carrefour"),
    (re.compile(r"\b(?:campanile|kyriad|premiere\s+classe|golden\s+tulip)\b"), "campanile"),
    (re.compile(r"\b(?:accor|accorhotels?|novotel|mercure|ibis|sofitel|pullman|fairmont)\b"), "accor"),
)


def company_group(company: str) -> str:
    """'EXALT AZUR', 'eXalt', '@eXalt Azur' -> 'exalt' ; 'Maison Albar Hotels' / 'Groupe Centaurus' -> 'centaurus' ; '' si inconnue."""
    low = normalize_text(company)
    if any(k in low for k in ("confidentiel", "non communique", "entreprise anonyme")):
        return ""
    if "louvre" in low and "hotel" in low:
        return "campanile"
    for rx, canonical in _COMPANY_GROUP_ALIASES:
        if rx.search(low):
            return canonical
    words = [w for w in re.findall(r"[a-z0-9]+", low) if w not in COMPANY_NOISE]
    if len(words) >= 2 and len(words[0]) == 1 and len(words[1]) >= 3:
        words = words[1:]
    if not words:
        return ""
    if len(words) >= 3 and words[0] in _INSTITUTION_PREFIXES:
        return f"{words[0]}{words[1]}{words[2]}"
    if len(words) >= 2:
        return f"{words[0]}{words[1]}"
    return re.sub(r"^accorhotels?$", "accor", words[0])


def normalize_text(text: str) -> str:
    return unicodedata.normalize("NFKD", text or "").encode("ascii", "ignore").decode().lower()


_DEDUPE_GENDER_TAG_RE = re.compile(r"\(\s*(?:h/f/x|f/h/x|h-f-x|f-h-x|h/f|f/h|h-f|f-h|m/f|f/m)\s*\)|\b(?:h/f/x|f/h/x|h-f-x|f-h-x|h/f|f/h|h-f|f-h|m/f|f/m)\b")
_DEDUPE_INCLUSIVE_RE = re.compile(r"\((?:e|es|s|se|te|le|ere|rice|ne|ve)\)|[·.](?:e\.?s?|rice|se|te|ne|ve)\b")
_DEDUPE_CONTRACT_TAG_RE = re.compile(r"\b(?:cdi|cdd|interim|freelance|stage|alternance|urgent|nouveau)\b")


def normalize_title_for_dedupe(title: str) -> str:
    """Normalise un intitulé de poste pour détecter les doublons multi-sources."""
    t = normalize_text(title)
    t = re.sub(r"^(?:[a-z]{2}\s*[-–/]\s*){1,3}", "", t)
    t = _DEDUPE_GENDER_TAG_RE.sub(" ", t)
    t = _DEDUPE_INCLUSIVE_RE.sub("", t)
    t = _DEDUPE_CONTRACT_TAG_RE.sub(" ", t)
    return "".join(re.findall(r"[a-z0-9]+", t))[:60]


_TITLE_BRAND_FALLBACK_RE = re.compile(
    r"\b(mc\s*donald['’]?s?|burger\s*king|kfc|quick|starbucks|carrefour|auchan|leclerc|"
    r"intermarche|monoprix|franprix|lidl|aldi|decathlon|ikea|sephora|galeries?\s*lafayette|"
    r"lacoste|maison\s+albar|centaurus)\b",
    re.I,
)


def offer_dedupe_key(title: str, company: str, location: str = "") -> tuple:
    """Clé canonique (intitulé normalisé, entreprise ou ville) pour dédoublonner entre jobboards."""
    loc_words = [w for w in re.findall(r"[a-z]+", normalize_text(location)) if w not in {"france", "cedex"}]
    cleaned_title = normalize_text(title or "")
    if loc_words and len(loc_words[0]) >= 4:
        cleaned_title = re.sub(rf"\b{re.escape(loc_words[0])}\b", " ", cleaned_title)
    comp_key = company_group(company)
    if not comp_key:
        bm = _TITLE_BRAND_FALLBACK_RE.search(cleaned_title)
        if bm:
            comp_key = company_group(bm.group(1))
            cleaned_title = _TITLE_BRAND_FALLBACK_RE.sub(" ", cleaned_title)
    else:
        cleaned_title = re.sub(r"\bmc\s*donald['’]?s?\b", " ", cleaned_title)
    title_key = normalize_title_for_dedupe(cleaned_title)
    if comp_key:
        return (title_key, comp_key)
    return (title_key, loc_words[0] if loc_words else "")


def _dedupe_explicit_contract(title: str, contract: str = "") -> str:
    c = (contract or "").strip().lower()
    if c:
        return c
    m = _DEDUPE_CONTRACT_TAG_RE.search(normalize_text(title))
    return m.group(1) if m and m.lastindex else (m.group(0) if m else "")


def _contracts_conflict(c1: str, c2: str) -> bool:
    return bool(c1 and c2 and c1 != c2)


def to_offers(scored: List[tuple], kind: str, city: str, limit: Optional[int] = None) -> List[Offer]:
    """(mission, score, résumé) -> offres triées et dédoublonnées par URL et intitulé+entreprise."""
    seen_urls = set()
    seen_keys: dict = {}
    now = datetime.now().isoformat(timespec="seconds")
    offers = []
    for mission, score, summary in sorted(scored, key=lambda item: item[1], reverse=True):
        url = (mission.get("url") or "").strip()
        dk = offer_dedupe_key(mission["title"], mission["company"], mission.get("location", ""))
        mc = _dedupe_explicit_contract(mission["title"], mission.get("contract") or "")
        if url and url in seen_urls:
            continue
        if dk[0] and dk in seen_keys and any(not _contracts_conflict(mc, sc) for sc in seen_keys[dk]):
            continue
        if url:
            seen_urls.add(url)
        if dk[0]:
            seen_keys.setdefault(dk, []).append(mc)
        metier = mission.get("metier") or mission.get("family")  # recherche principale ou locale
        rich_text = " ".join(
            str(p) for p in (mission.get("title"), mission.get("details_snippet"), mission.get("details"), summary) if p
        )
        detected_contract = detect_contract(mission["title"], rich_text, mission.get("contract") or kind)
        reqs = extract_requirements({**mission, "details": rich_text})
        rate = (mission.get("rate") or "").strip()
        if not rate and rich_text:
            from sources.http import extract_rate_from_text
            rate = extract_rate_from_text(rich_text)
        company = (mission.get("company") or "").strip()
        if not company or company.lower() in {"france travail", "hellowork", "indeed", "meteojob", "linkedin", "talent.com", "404works", "confidentiel", "non communiqué"}:
            inferred_comp = _extract_client_company_from_text(rich_text)
            if inferred_comp:
                company = inferred_comp
        offers.append(Offer(
            title=mission["title"], url=url, source=mission["source"], summary=summary,
            offer_type=detected_contract, city=city, score=score, searched_at=now,
            metier=metier.nom if metier else "", company=company, location=mission["location"],
            remote=mission["remote"], rate=rate, published=str(mission["published"] or ""),
            education=reqs["education"] or mission.get("education", ""),
            certifications=reqs["certifications"] or mission.get("certifications", ""),
            experience_req=reqs["experience_req"] or mission.get("experience_req", ""),
            skills_req=reqs["skills_req"] or mission.get("skills_req", ""),
            details_snippet=mission.get("details_snippet") or reqs["details_snippet"],
            logo_url=mission.get("logo_url", ""),
            latitude=mission.get("latitude") if mission.get("latitude") is not None else mission.get("lat"),
            longitude=mission.get("longitude") if mission.get("longitude") is not None else mission.get("lon"),
        ))
    return offers[:limit] if limit and limit > 0 else offers


# --- Postes locaux (CDI sur site autour de la ville) -----------------------------------------
# Les métiers concernés sont ceux de config/recherche.yaml marqués « recherches: [locale] ».


def local_family(title: str) -> Optional["recherche.Metier"]:
    return recherche.match(title, "locale")


def _local_hellowork(query: str, city: str) -> List[dict]:
    seen_urls = set()
    params: dict = {"l": city}
    if "saintes" in (city or "").lower():
        params["r"] = "35"
    if query:
        params["k"] = query
    return _fetch_hellowork_paginated(params, "local", city, seen_urls)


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
    results = []
    seen_urls = set()
    where = {"nice": "Nice (06)", "toulon": "Toulon (83)", "saintes": "Saintes (17)"}.get((city or "").lower(), city)
    passes = [("DATE", 25 if not query else 5)]
    if not query:
        passes.append(("RELEVANCE", 10))
    for sorting, max_pages in passes:
        for page in range(1, max_pages + 1):
            params = {"what": query, "where": where, "page": page}
            if sorting == "DATE":
                params["sorting"] = "DATE"
            response = _get("https://www.meteojob.com/jobs", params=params)
            if not response:
                break
            soup = BeautifulSoup(response.text, "html.parser")
            tag = soup.find("script", id="candidate-front-state")
            logo_map = _extract_meteojob_logos(soup)
            try:
                offers = json.loads(tag.string)["app:search:offers"]["content"]
            except (AttributeError, KeyError, TypeError, ValueError):
                break
            if not offers:
                break
            added = 0
            for offer in offers:
                rel_url = (offer.get("url") or {}).get("jobOffer") or ""
                if not rel_url:
                    continue
                full_url = "https://www.meteojob.com" + rel_url
                if full_url in seen_urls:
                    continue
                seen_urls.add(full_url)
                added += 1
                results.append(_meteojob_mission(offer, "cdi", logo_map))
            if added == 0 and sorting == "DATE":
                break
    return results


def _local_linkedin(query: str, city: str) -> List[dict]:
    from sources.linkedin import linkedin_local
    return linkedin_local(query, city)


def _local_indeed(query: str, city: str) -> List[dict]:
    return [
        _indeed_mission(job, "cdi")
        for job in _indeed_jobs(query, city, contract=None, max_pages=5 if not query else 3)
    ]


def _local_glassdoor(query: str, city: str) -> List[dict]:
    return [_glassdoor_mission(job, "cdi") for job in _glassdoor_jobs(query, city)]


def _local_symbiose(query: str, city: str) -> List[dict]:
    if "nice" not in city.lower() or query:
        return []
    try:
        items = []
        seen_urls = set()
        for page in range(1, 20):
            r = _get("https://www.symbiose-emploi.com/emploi/nice", params={"page": page} if page > 1 else None)
            if not r:
                break
            soup = BeautifulSoup(r.text, "html.parser")
            added = 0
            for a in soup.find_all("a", href=True):
                href = a["href"]
                if not href.startswith("/offres/"):
                    continue
                full_url = f"https://www.symbiose-emploi.com{href}"
                if full_url in seen_urls:
                    continue
                title = a.text.strip()
                if not title or title.lower() == "voir l'offre":
                    continue
                seen_urls.add(full_url)
                added += 1
                card_el = a.parent.parent if (a.parent and a.parent.parent) else a.parent
                card_txt = re.sub(r"\s+", " ", card_el.get_text(" ", strip=True)) if card_el else ""
                items.append(_mission(
                    title,
                    full_url,
                    "Symbiose Emploi",
                    company="Symbiose Emploi",
                    location="Nice",
                    contract=detect_contract(title, card_txt, "cdi"),
                ))
            if added == 0:
                break
        return items
    except Exception:
        return []


def _local_nice_emplois(query: str, city: str) -> List[dict]:
    if "nice" not in (city or "").lower() or query:
        return []
    try:
        items = []
        seen_urls = set()
        r = _get("https://www.nice-emplois.com/")
        if not r:
            return []
        soup = BeautifulSoup(r.text, "html.parser")
        for a in soup.select("a[href*='/emplois/']"):
            href = (a.get("href") or "").strip()
            if not href:
                continue
            full_url = f"https://www.nice-emplois.com{href}" if href.startswith("/") else href
            if full_url in seen_urls:
                continue
            title = a.get_text(" ", strip=True)
            if not title or len(title) < 4 or "voir l'offre" in title.lower():
                continue
            seen_urls.add(full_url)
            card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
            parts = [p.strip() for p in card.get_text(" · ", strip=True).split(" · ") if p.strip()] if card else []
            comp = ""
            if len(parts) >= 2 and parts[1].lower() not in ("nice", "06", "nouveau", "voir l'offre"):
                comp = parts[1]
            items.append(_mission(
                title,
                full_url,
                "Nice Emplois",
                company=comp or "Nice Emplois",
                location="Nice",
                contract=detect_contract(title, " ".join(parts), "cdi"),
            ))
        return items
    except Exception:
        return []


def is_fast_mode(fast_mode: Optional[bool] = None) -> bool:
    """Retourne True en mode rapide (sources cœur uniquement, ex. passages fréquents de 4h)."""
    if fast_mode is not None:
        return bool(fast_mode)
    return os.getenv("SCRAPE_MODE", "full").strip().lower() == "fast"


# (nom_log, callable(q, city, fast_mode), tier [1=rapide/4h, 2=complet], supports_query)
_LOCAL_SOURCE_SPECS = [
    ("france_travail", lambda q, city, _f: _france_travail(q, "cdi", city, radius=35 if "saintes" in (city or "").lower() else 20), 1, True),
    ("hellowork", lambda q, city, _f: _local_hellowork(q, city), 1, True),
    ("meteojob", lambda q, city, _f: _local_meteojob(q, city), 1, True),
    ("wttj", lambda q, city, _f: _local_wttj(q, city), 1, True),
    ("linkedin", lambda q, city, _f: _local_linkedin(q, city), 1, True),
    ("indeed", lambda q, city, _f: _local_indeed(q, city), 1, True),
    ("glassdoor", lambda q, city, _f: _local_glassdoor(q, city), 1, True),
    ("symbiose", lambda q, city, _f: _local_symbiose(q, city), 1, True),
    ("nice_emplois", lambda q, city, _f: _local_nice_emplois(q, city), 1, False),
    ("linkedin_posts", lambda q, city, _f: linkedin_posts("local", city), 1, False),
    ("talent_com", lambda q, city, _f: talent_com("local", city), 1, False),
    ("edrh_sud", lambda q, city, _f: edrh_sud("local", city), 1, False),
    ("hosco", lambda q, city, _f: hosco("local", city), 1, False),
    ("lhotellerie_restauration", lambda q, city, _f: lhotellerie_restauration("local", city), 1, False),
    ("nice_etoile", lambda q, city, _f: nice_etoile("local", city), 1, False),
    ("cap3000", lambda q, city, _f: cap3000("local", city), 1, False),
    ("avenue_83", lambda q, city, _f: avenue_83("local", city), 1, False),
    ("centre_mayol", lambda q, city, _f: centre_mayol("local", city), 1, False),
    ("major_brand_portals", lambda q, city, _f: major_brand_portals("local", city), 1, False),
    ("jobspy_local", lambda q, city, _f: jobspy_local(q, city), 1, True),
    ("crit_job", lambda q, city, _f: crit_job("local", city), 1, False),
    ("emploi_boulangerie", lambda q, city, _f: emploi_boulangerie("local", city), 1, False),
    ("plany_jobs", lambda q, city, _f: plany_jobs("local", city), 1, False),
    ("extracadabra", lambda q, city, _f: extracadabra("local", city), 1, False),
    ("aeroport_nice", lambda q, city, _f: aeroport_nice("local", city), 1, False),
    ("armonia_evenementiel", lambda q, city, _f: armonia_evenementiel("local", city), 1, False),
    ("aladom_jobs", lambda q, city, _f: aladom_jobs("local", city), 1, False),
    ("interim_direct_jobs", lambda q, city, _f: interim_direct_jobs("local", city), 1, False),
    ("jooble_jobs", lambda q, city, fast: jooble_jobs("local", city, max_pages=2 if fast else 3), 1, False),
    ("career_sites_jobs", lambda q, city, fast: career_sites_jobs("local", city, max_sites=20 if fast else 0), 1, False),
    # Tier 2 : portails lents / navigateurs headless / niches / crédits externes
    ("browser_portals", lambda q, city, _f: browser_portals("local", city), 2, False),
    ("sportyjob", lambda q, city, _f: sportyjob("local", city), 2, False),
    ("profilculture", lambda q, city, _f: profilculture("local", city), 2, False),
    ("elan_hugodecrypte", lambda q, city, _f: elan_hugodecrypte("local", city), 2, False),
    ("bluewater_yachting", lambda q, city, _f: bluewater_yachting("local", city), 2, False),
    ("fashionjobs_jobs", lambda q, city, _f: fashionjobs_jobs("local", city), 2, False),
    ("aggregator_jobs", lambda q, city, _f: aggregator_jobs("local", city), 2, False),
    ("apify_social", lambda q, city, _f: __import__("sources.apify_social", fromlist=["auto_local_social_jobs"]).auto_local_social_jobs(city), 2, False),
]

LOCAL_SOURCES = [
    (lambda f: (lambda q, city: f(q, city, False) if (not q or sq) else []))(fn)
    for _name, fn, _tier, sq in _LOCAL_SOURCE_SPECS
]


def _compact_local_queries(fast: bool) -> List[str]:
    """Réduit les requêtes redondantes par métier pour limiter la charge HTTP/throttling."""
    per_metier = 2 if fast else 4
    picked: List[str] = [""]
    seen = {""}
    for metier in recherche.metiers("locale"):
        for q in list(metier.requetes)[:per_metier]:
            if q and q not in seen:
                seen.add(q)
                picked.append(q)
    return picked


def search_local_jobs(city: str = "Nice", limit: Optional[int] = None, fast_mode: Optional[bool] = None) -> List[Offer]:
    """Toutes offres autour de la ville (tous domaines pro + métiers « locale » de config/recherche.yaml)."""
    fast = is_fast_mode(fast_mode)
    local_queries = _compact_local_queries(fast)
    active_specs = [spec for spec in _LOCAL_SOURCE_SPECS if (not fast or spec[2] == 1)]
    tasks = [
        (name, fn, query)
        for name, fn, _tier, supports_query in active_specs
        for query in (local_queries if supports_query else [""])
    ]
    tasks.sort(key=lambda t: source_health_guard.priority_key(f"local:{t[0]}"))
    pool = ThreadPoolExecutor(max_workers=24)
    futs = {
        pool.submit(
            _safe_run_source,
            f"local:{task[0]}",
            lambda t=task: t[1](t[2], city, fast),
        ): f"local:{task[0]}"
        for task in tasks
    }
    pool_timeout = 110.0 if fast else 140.0
    jobs = _collect_pool_bounded(pool, futs, timeout_s=pool_timeout)

    unique = {}
    for job in jobs:
        family = local_family(job["title"])
        # Pour Nice, capture toutes les offres locales afin de laisser l'utilisateur filtrer côté interface
        if not family and is_local(job, city) and not is_abroad(job):
            family = recherche.Metier(
                nom="Emploi Local",
                points=10,
                requetes=(),
                titres=re.compile(r".*", re.I),
                exclure=None,
                recherches=("locale",),
            )
        if not family or not is_local(job, city) or is_abroad(job):
            continue
        key = offer_dedupe_key(job["title"], job["company"], job.get("location", ""))
        jc = _dedupe_explicit_contract(job["title"], job.get("contract") or "")
        bucket = unique.setdefault(key, [])
        if not any(not _contracts_conflict(jc, _dedupe_explicit_contract(ex["title"], ex.get("contract") or "")) for ex in bucket):
            job["family"] = family
            bucket.append(job)

    scored = []
    for bucket in unique.values():
      for job in bucket:
        loc_bonus = 30 if job.get("remote") == "full" else 25
        score = job["family"].points + loc_bonus + recherche.title_adjustment(job["title"])
        age = _age_days(job["published"])
        score += 3 if age is None else 15 if age <= 3 else 10 if age <= 7 else 5 if age <= 30 else 0
        score += 5  # concurrence inconnue
        if job["rate"]:
            score += 5
        if not is_intermediary(job):
            score += 5
        from sources.http import contract_stability_delta
        score += contract_stability_delta(
            job.get("contract") or "",
            f"{job.get('title') or ''} {job.get('details') or ''}",
        )
        try:
            import recommendations
            penalty = recommendations.compute_penalty(
                company=job.get("company", ""),
                title=job.get("title", ""),
                summary=job.get("details", ""),
            )
            score = max(0, score - penalty)
        except Exception:
            pass
        summary = f"{job['family'].nom} · " + describe(job, city)
        scored.append((job, max(0, min(score, 100)), summary))
    return to_offers(scored, "local", city, limit)
