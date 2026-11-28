"""Agrégation d'offres UI/UX (missions freelance ou CDI) depuis des sources qui répondent encore.

Marché français uniquement. On ne garde que les offres en français accessibles au profil :
full remote, autour de la ville choisie, ou avec une présence sur site très légère.
"""
import html
import json
import re
import threading
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from email.utils import parsedate_to_datetime
from functools import lru_cache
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

HEADERS = {"User-Agent": USER_AGENT, "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8"}
# Mots-clés envoyés aux sites : ceux des métiers de config/recherche.yaml (recherche « principale »)
QUERIES = recherche.queries("principale")

# Projets clients (Codeur, 404works) : un besoin d'interface explicite dans le titre
CORE_DESIGN_RE = re.compile(r"\b(?:ux|ui|product design|designer produit|interface)", re.I)
YEARS_RE = re.compile(
    r"(\d{1,2})\s*(?:[-–à]\s*\d{1,2}\s*)?\+?\s*(?:ans|années|an|years?|yrs)\b"
    r"(?=[^.]{0,40}(?:expérience|experience|minimum|en design|in design|as a))",
    re.I,
)



_THREAD_LOCAL = threading.local()


def _http_session() -> requests.Session:
    """Session HTTP réutilisée par thread (keep-alive + pool TLS)."""
    sess = getattr(_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        adapter = requests.adapters.HTTPAdapter(pool_connections=20, pool_maxsize=20)
        sess.mount("https://", adapter)
        sess.mount("http://", adapter)
        _THREAD_LOCAL.session = sess
    return sess


def _get(url: str, **kwargs) -> Optional[requests.Response]:
    try:
        response = _http_session().get(url, headers=kwargs.pop("headers", HEADERS), timeout=15, **kwargs)
        response.raise_for_status()
        return response
    except requests.RequestException:
        return None


def _text(element) -> str:
    return " ".join(element.stripped_strings) if element else ""


STAGE_RE = re.compile(r"\b(?:stage|stagiaire|internship|intern)\b", re.I)
ALTERNANCE_RE = re.compile(r"\b(?:alternance|alternant|alternante|apprentissage|apprenti|apprentie|contrat\s*pro|professionnalisation)\b", re.I)
INTERIM_RE = re.compile(r"\b(?:int[ée]rim(?:aire)?|mission\s*temporaire|travail\s*temporaire)\b", re.I)
CDD_RE = re.compile(r"\b(?:cdd|durée\s*déterminée|duree\s*determinee)\b", re.I)
FREELANCE_RE = re.compile(r"\b(?:freelance|indépendant|independant|prestation|sous-traitance|b2b|régie|forfait)\b", re.I)


def detect_contract(title: str, text: str = "", default_contract: str = "") -> str:
    """Détecte avec précision le type de contrat (alternance, stage, interim, cdd, freelance, cdi)."""
    combined = f"{title} {text}".lower()
    if INTERIM_RE.search(combined):
        return "interim"
    if ALTERNANCE_RE.search(combined):
        return "alternance"
    if STAGE_RE.search(combined):
        return "stage"
    if CDD_RE.search(combined):
        return "cdd"
    if FREELANCE_RE.search(combined):
        return "freelance"
    if default_contract and default_contract not in ("cdi", ""):
        return default_contract
    if re.search(r"\b(?:cdi|durée\s*indéterminée|duree\s*indeterminee)\b", combined):
        return "cdi"
    return default_contract or "cdi"


def _mission(title, url, source, company="", location="", remote="", rate="", published=None, contract="") -> dict:
    t = re.sub(r"\s+", " ", html.unescape(title or "")).strip()
    detected_contract = detect_contract(t, "", contract)
    return {
        "title": t,
        "url": url,
        "source": source,
        "company": re.sub(r"\s+", " ", company or "").strip(),
        "location": re.sub(r"\s+", " ", location or "").strip(),
        "remote": remote,  # "full", "partial" ou ""
        "rate": rate,
        "published": published,
        "contract": detected_contract,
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
    contract = "Freelance" if kind == "freelance" else ("CDD" if kind == "cdd" else "CDI")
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
        return response if response.status_code == 200 else None
    except Exception:  # curl_cffi lève ses propres exceptions réseau
        return None


INDEED_URL = "https://fr.indeed.com"
INDEED_CONTRACTS = {"freelance": "subcontract", "cdi": "permanent", "cdd": "temporary"}  # filtres « jt() » d'Indeed France
INDEED_REMOTE_FILTER = "attr(DSQF7)"  # filtre « Télétravail »
INDEED_CARDS_RE = re.compile(
    r'window\.mosaic\.providerData\["mosaic-provider-jobcards"\]\s*=\s*(\{.*?\});\s*window', re.S
)


def _indeed_jobs(query: str, location: str, contract: Optional[str] = None, remote: bool = False) -> List[dict]:
    """Cartes de résultats Indeed, lues dans le JSON que la page embarque (plus fiable que le HTML)."""
    filters = (f"jt({contract})" if contract else "") + (INDEED_REMOTE_FILTER if remote else "")
    params = {"q": query, "l": location, **({"sc": f"0kf:{filters};"} if filters else {})}
    response = _browser_get(f"{INDEED_URL}/jobs", params=params)
    match = INDEED_CARDS_RE.search(response.text) if response else None
    if not match:
        return []
    try:
        return json.loads(match.group(1))["metaData"]["mosaicProviderJobCardsModel"]["results"]
    except (KeyError, TypeError, ValueError):
        return []


def _indeed_mission(job: dict, kind: str) -> dict:
    remote_type = ((job.get("remoteWorkModel") or {}).get("type") or "").upper()
    published = None
    if job.get("pubDate"):
        published = datetime.fromtimestamp(job["pubDate"] / 1000, tz=timezone.utc).isoformat()
    mission = _mission(
        job.get("displayTitle") or job.get("title"),
        f"{INDEED_URL}/viewjob?jk={job.get('jobkey')}",
        "Indeed",
        company=job.get("company") or "",
        location=job.get("formattedLocation") or "",
        remote="full" if remote_type == "REMOTE_ALWAYS" else "partial" if remote_type else "",
        rate=(job.get("salarySnippet") or {}).get("text") or "",
        published=published,
        contract=kind,
    )
    snippet = BeautifulSoup(job.get("snippet") or "", "html.parser").get_text(" ").lower()
    mission["details"] = snippet
    mission["required_years"] = _required_years(snippet)
    mission["job_types"] = [t.lower() for t in job.get("jobTypes") or []]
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


@lru_cache(maxsize=32)
def _glassdoor_location(term: str) -> Optional[dict]:
    """Identifiant Glassdoor d'une ville ou d'un pays, via leur autocomplétion (rien d'écrit en dur)."""
    response = _get(
        f"{GLASSDOOR_URL}/autocomplete/location",
        params={"term": term, "maxLocationsToReturn": 1, "locationTypeFilters": "CITY,COUNTRY", "caller": "jobs"},
    )
    try:
        return response.json()[0] if response else None
    except (IndexError, ValueError):
        return None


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
        meta[lid] = {
            "attrs": attrs,
            "pay_period": period_m.group(1) if period_m else "",
            "age_days": int(age_m.group(1)) if age_m else None,
        }
    return meta


def _glassdoor_jobs(query: str, location_term: str, remote: bool = False) -> List[dict]:
    location = _glassdoor_location(location_term)
    if not location:
        return []
    place = _slug(location.get("cityName") or location.get("countryName") or location_term)
    keywords = _slug(query)
    code = ("IC" if location.get("locationType") == "C" else "IN") + str(location["locationId"])
    url = (
        f"{GLASSDOOR_URL}/Emploi/{place}-{keywords}-emplois-SRCH_IL.0,{len(place)}_{code}"
        f"_KO{len(place) + 1},{len(place) + 1 + len(keywords)}.htm"
    )
    response = _get(url, params={"remoteWorkType": 1} if remote else None)
    if not response:
        return []
    meta_by_id = _extract_glassdoor_meta(response.text)
    jobs = []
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
        })
    return jobs


def _glassdoor_mission(job: dict, kind: str) -> dict:
    attrs = job.get("attrs") or []
    attrs_str = " · ".join(attrs)
    combined_text = f"{job['text']} {attrs_str}".strip()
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
    if attrs:
        reqs = extract_requirements({"title": job["title"], "details": combined_text})
        mission["education"] = reqs.get("education", "")
        mission["certifications"] = reqs.get("certifications", "")
        mission["experience_req"] = reqs.get("experience_req", "")
        skill_attrs = [a for a in attrs if a.lower() not in ("en présentiel", "hybride", "télétravail", "cdd", "cdi", "stage", "alternance", "intérim", "temps plein", "temps partiel") and not a.lower().startswith("niveau ")]
        mission["skills_req"] = reqs.get("skills_req") or ", ".join(skill_attrs[:8])
        mission["details_snippet"] = f"{job['text'][:400]} | Attributs : {attrs_str}"[:1200]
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
    """Signaux forts issus des posts publics LinkedIn (mots-clés élargis, marché caché)."""
    if kind != "freelance" or cffi_requests is None:
        return []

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
        # Strong signals for Influence & Social Media
        'site:linkedin.com/posts "je recherche" "influence" freelance',
        'site:linkedin.com/posts "nous recherchons" "marketing d\'influence" freelance',
        'site:linkedin.com/posts "besoin" "créateur de contenu" freelance',
        'site:linkedin.com/posts "je recherche" "social media manager" freelance',
        'site:linkedin.com/posts "mission freelance" "talent manager" influence',
        'site:linkedin.com/posts "freelance" "community manager" mission',
        'site:linkedin.com/posts "freelance" "créateur UGC" mission',
        'site:linkedin.com/posts "renfort" "social media" freelance',
        'site:linkedin.com/posts "mission freelance" "chef de projet influence"',
        'site:linkedin.com/posts "creative strategist" freelance',
        'site:linkedin.com/posts "stratégie créative" freelance',
        # Strong signals from founders & startups (e.g., searching for a 'crack', 'pepite', without forcing 'freelance')
        'site:linkedin.com/posts "cherche" "crack" "ux"',
        'site:linkedin.com/posts "cherche" "crack" "ui"',
        'site:linkedin.com/posts "recherche" "crack" "ux"',
        'site:linkedin.com/posts "recherche" "crack" "product design"',
        'site:linkedin.com/posts "cherche un crack" "design"',
        'site:linkedin.com/posts "cherche" "pépite" "ui/ux"',
        'site:linkedin.com/posts "qui connaît" "crack" "ux"',
        'site:linkedin.com/posts "on cherche" "crack" "ux/ui"',
        'site:linkedin.com/posts "besoin d\'un crack" "design"',
    ]
    if city and city.lower() != "france":
        queries.append(f'site:linkedin.com/posts freelance designer "{city}"')

    def _fetch(q: str):
        items = []
        try:
            r = cffi_requests.get("https://fr.search.yahoo.com/search", params={"p": q}, impersonate="chrome124", timeout=12)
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
                if "linkedin.com/posts/" not in clean_href or "es.linkedin.com" in clean_href:
                    continue
                items.append((clean_href, a.get_text(" ", strip=True), snip.get_text(" ", strip=True) if snip else ""))
        except Exception:
            pass
        return items

    with ThreadPoolExecutor(max_workers=6) as pool:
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

            m = _mission(
                display_title, url, "LinkedIn (Post)",
                company=author, location=loc, remote=remote,
                rate=rate, published=published_str, contract="freelance",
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


def france_travail(kind: str, city: str) -> List[dict]:
    if kind not in ("cdi", "cdd", "freelance"):
        return []
    if kind == "freelance":
        queries = [
            "ux ui freelance", "product designer freelance", "webdesigner freelance",
            "social media freelance", "influence freelance", "créateur de contenu freelance",
            "community manager freelance", "créateur ugc freelance"
        ]
    else:
        queries = [
            "ux ui designer", "product designer", "webdesigner", "designer",
            "social media", "community manager", "créateur de contenu", "marketing influence", "chargé influence"
        ]

    seen = {}
    for q in queries:
        for m in _france_travail(q, kind, city):
            seen[m["url"]] = m
    return list(seen.values())


_FT_CITY_CODES = {
    "nice": "06088",
    "toulon": "83137",
    "pons": "17283",
    "saintes": "17415",
    "cognac": "16102",
    "paris": "75056",
    "lyon": "69123",
    "marseille": "13055",
    "bordeaux": "33063",
    "toulouse": "31555",
    "nantes": "44109",
}


def _france_travail(query: str, kind: str, city: str, radius: int = 30) -> List[dict]:
    base_params: dict = {"tri": 0}
    if query:
        base_params["motsCles"] = query
    city_key = (city or "").strip().lower()
    if city_key and city_key != "france":
        code = _FT_CITY_CODES.get(city_key)
        if code:
            base_params["lieux"] = code
            base_params["rayon"] = radius

    if query:
        segments = [("CDD", "cdd")] if kind == "cdd" else ([("CDI", "cdi")] if kind == "cdi" else [("", kind)])
    else:
        segments = [
            ("CDI", "cdi"),
            ("CDD", "cdd"),
            ("MIS", "interim"),
            ("SAI", "cdd"),
            ("LIB", "freelance"),
            ("", kind),
        ]

    def _fetch_segment(seg: tuple) -> List[tuple]:
        ft_contract, default_kind = seg
        seg_params = dict(base_params)
        if ft_contract:
            seg_params["typeContrat"] = ft_contract
        seg_items: List[tuple] = []
        seg_ids = set()
        for start in range(0, 3000, 20):
            params = {**seg_params, "range": f"{start}-{start + 19}"}
            response = _get("https://candidat.francetravail.fr/offres/recherche", params=params)
            if not response:
                break
            cards = BeautifulSoup(response.text, "html.parser").select("li.result")
            if not cards:
                break
            added = 0
            for card in cards:
                offer_id = card.get("data-id-offre")
                if not offer_id or offer_id in seg_ids:
                    continue
                seg_ids.add(offer_id)
                added += 1
                subtext = _text(card.select_one("p.subtext"))
                company, _, location = subtext.partition(" - ")
                title = _text(card.select_one("h2")).replace("(déjà vu)", "").strip()
                desc = _text(card.select_one("p.description"))
                full_text = f"{title} {desc}".lower()
                remote = "full" if any(k in full_text for k in ("full remote", "100% télétravail", "télétravail total", "remote")) else ""
                mission = _mission(
                    title,
                    f"https://candidat.francetravail.fr/offres/recherche/detail/{offer_id}",
                    "France Travail",
                    company=company.strip(),
                    location=(location or city).strip(),
                    remote=remote,
                    contract=detect_contract(title, full_text, default_kind),
                )
                mission["details"] = full_text
                seg_items.append((offer_id, mission))
            if len(cards) < 15 or added == 0:
                break
        return seg_items

    if len(segments) > 1:
        with ThreadPoolExecutor(max_workers=len(segments)) as pool:
            batches = list(pool.map(_fetch_segment, segments))
    else:
        batches = [_fetch_segment(segments[0])]

    results = []
    seen_ids = set()
    for batch in batches:
        for offer_id, mission in batch:
            if offer_id not in seen_ids:
                seen_ids.add(offer_id)
                results.append(mission)
    return results


def _post_json(url: str, payload, headers: Optional[dict] = None) -> Optional[requests.Response]:
    try:
        response = _http_session().post(url, json=payload, headers={**HEADERS, **(headers or {})}, timeout=15)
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


def _wttj_hits(filters: str, query: str = "", paginate: bool = False) -> List[dict]:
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
    all_hits: List[dict] = []
    page = 0
    while True:
        response = _post_json(
            f"https://{app_id}-dsn.algolia.net/1/indexes/*/queries",
            {"requests": [{
                "indexName": "wttj_jobs_production_fr_published_at_desc",
                "params": f"hitsPerPage=100&page={page}&query={quote(query)}&filters={quote(filters)}",
            }]},
            headers={
                "x-algolia-application-id": app_id,
                "x-algolia-api-key": api_key,
                "Referer": "https://www.welcometothejungle.com/",
                "Origin": "https://www.welcometothejungle.com",
            },
        )
        if not response:
            break
        res0 = response.json().get("results", [{}])[0]
        hits = res0.get("hits", [])
        if not hits:
            break
        all_hits.extend(hits)
        nb_pages = int(res0.get("nbPages") or 1)
        page += 1
        if not paginate or page >= nb_pages or page >= 20:
            break
    return all_hits


WTTJ_CONTRACT_MAP = {
    "temporary": "cdd",
    "freelance": "freelance",
    "internship": "stage",
    "apprenticeship": "alternance",
    "full_time": "cdi",
    "vie": "cdd",
}

WTTJ_EDU_MAP = {
    "no_diploma": "Sans diplôme",
    "bep_cap": "CAP / BEP",
    "high_school": "Bac",
    "bac_2": "Bac+2 / BTS-DUT",
    "bac_3": "Bac+3 / Licence",
    "bac_4": "Bac+4",
    "bac_5": "Bac+5 / Master",
    "phd": "Doctorat",
}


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

    contract = WTTJ_CONTRACT_MAP.get(hit.get("contract_type") or "", kind)
    mission = _mission(
        hit.get("name"),
        f"https://www.welcometothejungle.com/fr/companies/{organization.get('slug')}/jobs/{hit.get('slug')}",
        "Welcome to the Jungle",
        company=organization.get("name", ""),
        location=", ".join(o.get("city") or "" for o in hit.get("offices") or []),
        remote={"fulltime": "full", "partial": "partial"}.get(hit.get("remote"), ""),
        rate=rate,
        published=hit.get("published_at"),
        contract=contract,
    )

    parts = []
    if hit.get("summary"):
        parts.append(str(hit["summary"]).strip())
    km = hit.get("key_missions")
    if isinstance(km, list) and km:
        parts.append("Missions : " + "; ".join(str(x).strip() for x in km if x))
    elif isinstance(km, str) and km.strip():
        parts.append(km.strip())
    if hit.get("profile"):
        parts.append("Profil : " + str(hit["profile"]).strip())
    full_text = re.sub(r"\s+", " ", " ".join(parts)).strip()
    if full_text:
        mission["details"] = full_text.lower()
        mission["details_snippet"] = full_text[:1200]
        mission["required_years"] = _required_years(full_text)

    exp_min = hit.get("experience_level_minimum")
    if isinstance(exp_min, (int, float)) and exp_min >= 0:
        exp_int = int(round(exp_min))
        mission["experience_req"] = "Débutant accepté" if exp_int == 0 else f"{exp_int} ans+"
        if mission["required_years"] is None and exp_int > 0:
            mission["required_years"] = exp_int

    edu_raw = hit.get("education_level")
    if isinstance(edu_raw, str) and edu_raw:
        mission["education"] = WTTJ_EDU_MAP.get(edu_raw, edu_raw)

    return mission


def welcome_to_the_jungle(kind: str, city: str) -> List[dict]:
    contract = "freelance" if kind == "freelance" else ("temporary" if kind == "cdd" else "full_time")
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


def is_abroad(mission: dict) -> bool:
    if mission["source"] == "Product Jobs Anywhere":
        return False
    return any(place in mission["location"].lower() for place in FOREIGN_LOCATIONS)


def is_intermediary(mission: dict) -> bool:
    """Cabinet de recrutement, ESN ou société de portage (d'après le nom de l'entreprise)."""
    return any(word in mission["company"].lower() for word in INTERMEDIARIES)


def is_french(mission: dict) -> bool:
    """Annonce rédigée en français ? (texte de l'annonce si disponible, sinon titre)."""
    if mission["source"] == "Product Jobs Anywhere":
        return True
    text = mission["details"][:3000] or mission["title"]
    french, english = len(FRENCH_WORDS.findall(text)), len(ENGLISH_WORDS.findall(text))
    if not mission["details"]:
        return english == 0 or french > 0  # titre seul : on écarte seulement les titres clairement anglais
    return french >= english


# --- Filtrage et score --------------------------------------------------------------------

def is_local(mission: dict, city: str) -> bool:
    """L'offre est-elle dans la zone ? La zone de Nice (communes voisines) vient de config/recherche.yaml."""
    location = mission["location"].lower()
    area = recherche.NICE_AREA if city.lower() in recherche.NICE_AREA else (city.lower(),)
    return any(term in location for term in area)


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


_EDU_PATTERNS = [
    (r"\b(?:bac\s*\+\s*5|master|m2|ing[eé]nieur|école\s+d'ing[eé]nieur|école\s+de\s+commerce)\b", "Bac+5 / Master"),
    (r"\b(?:bac\s*\+\s*[34]|licence|bachelor|m1|but)\b", "Bac+3 / Licence"),
    (r"\b(?:bac\s*\+\s*2|bts|dut|deust)\b", "Bac+2 / BTS-DUT"),
    (r"\b(?:cap|bep|titre\s+professionnel)\b", "CAP / BEP"),
    (r"\b(?:baccalaur[eé]at|niveau\s+bac|\bbac\b)\b", "Bac"),
]

_CERT_PATTERNS = [
    (r"\bcqp\s*asa\b", "CQP ASA"),
    (r"\bsst\b|sauveteur\s+secouriste", "SST"),
    (r"\btoeic\b", "TOEIC"),
    (r"\btoefl\b", "TOEFL"),
    (r"\bcaces\b", "CACES"),
    (r"\bhabilitation\s+[eé]lectrique\b", "Habilitation électrique"),
    (r"\bbafa\b", "BAFA"),
    (r"\bbnssa\b", "BNSSA"),
    (r"\bps[ce]1\b", "PSC1"),
    (r"\bpermis\s*b\b|permis\s*obligatoire|v[eé]hicul[eé]", "Permis B"),
    (r"\bportfolio\b|\bbook\b", "Portfolio / Book"),
]

_SKILL_PATTERNS = [
    "Figma", "Design System", "Adobe XD", "Sketch", "Photoshop", "Illustrator",
    "InDesign", "After Effects", "Premiere Pro", "Canva", "Webflow", "Framer",
    "Shopify", "WordPress", "React", "TypeScript", "JavaScript", "Python",
    "HTML", "CSS", "SEO", "SEA", "Google Ads", "Meta Ads", "Notion", "Excel",
    "Pack Office", "HubSpot", "Salesforce", "Anglais", "Copywriting", "UX Research",
]


def extract_requirements(mission: dict) -> dict:
    """Extrait les prérequis structurés (diplômes, certifications, expérience, compétences) depuis l'annonce."""
    title = mission.get("title") or ""
    details = mission.get("details") or ""
    text = f"{title} {details}".lower()

    education = []
    for pat, label in _EDU_PATTERNS:
        if re.search(pat, text, re.I) and label not in education:
            education.append(label)

    certifications = []
    for pat, label in _CERT_PATTERNS:
        if re.search(pat, text, re.I) and label not in certifications:
            certifications.append(label)

    experience_req = ""
    req_years = mission.get("required_years")
    if req_years:
        experience_req = f"{req_years}+ ans d'exp."
    elif re.search(r"d[eé]butant\s+accept[eé]|ouvert\s+aux\s+d[eé]butants|sans\s+exp[eé]rience|aucune\s+exp[eé]rience|premi[eè]re\s+exp[eé]rience|0\s*[àa\-]\s*2\s*ans?", text, re.I):
        experience_req = "Junior / Débutant accepté"
    else:
        range_m = re.search(
            r"(?:exp[eé]rience[^.\n]{0,40}?)(\d{1,2})\s*(?:à|a|-|–)\s*(\d{1,2})\s*ans?|\b(\d{1,2})\s*(?:à|a|-|–)\s*(\d{1,2})\s*ans?\s*(?:d'exp|minimum|requis|exig[eé]|souhait[eé])",
            text,
            re.I,
        )
        single_m = re.search(
            r"(?:exp[eé]rience(?:\s+(?:exig[eé]e?|souhait[eé]e?|requise?|minimum))?\s*[:\-]?\s*(?:de\s+|d')?(?:au\s+moins\s+|minimum\s+)?)(\d{1,2})\s*\+?\s*an(?:s|\(s\))?|(\d{1,2})\s*\+?\s*an(?:s|\(s\))?\s*(?:d'exp[eé]rience|minimum|d'exp)",
            text,
            re.I,
        )
        if range_m:
            y1 = range_m.group(1) or range_m.group(3)
            y2 = range_m.group(2) or range_m.group(4)
            experience_req = f"{y1}–{y2} ans d'exp."
        elif single_m:
            yrs = int(single_m.group(1) or single_m.group(2))
            if yrs == 0:
                experience_req = "Junior / Débutant accepté"
            elif yrs == 1:
                experience_req = "1+ an d'exp."
            else:
                experience_req = f"{yrs}+ ans d'exp."
        elif re.search(r"\b(?:senior|s[eé]nior|expert|lead)\b", text, re.I):
            experience_req = "Senior (5+ ans)"
        elif re.search(r"\b(?:confirm[eé]e?|interm[eé]diaire)\b", text, re.I):
            experience_req = "Confirmé (2-5 ans)"
        elif re.search(r"\bjunior\b", text, re.I):
            experience_req = "Junior"

    skills = [
        sk for sk in _SKILL_PATTERNS
        if re.search(rf"(?<!\w){re.escape(sk.lower())}(?!\w)", text)
    ]

    snippet = re.sub(r"\s+", " ", details).strip()[:400]
    return {
        "education": ", ".join(education[:2]),
        "certifications": ", ".join(certifications[:4]),
        "experience_req": experience_req,
        "skills_req": ", ".join(skills[:8]),
        "details_snippet": snippet,
    }


EXPIRED_OFFER_RE = re.compile(
    r"n['’]est plus disponible|offre expir[ée]e|annonce expir[ée]e|offre pourvue|poste pourvu|"
    r"cette offre n['’]existe plus|no longer available|job has expired|position has been filled|"
    r"page introuvable|offre supprim[ée]e",
    re.I,
)


def _extract_jsonld_job(soup: BeautifulSoup) -> dict:
    """Extrait les données structurées Schema.org JobPosting si présentes dans la page."""
    def _walk(node):
        if isinstance(node, dict):
            t = node.get("@type")
            if t == "JobPosting" or (isinstance(t, list) and "JobPosting" in t):
                return node
            for v in node.values():
                found = _walk(v)
                if found:
                    return found
        elif isinstance(node, list):
            for item in node:
                found = _walk(item)
                if found:
                    return found
        return None

    for sc in soup.find_all("script", attrs={"type": "application/ld+json"}):
        raw = sc.string or sc.get_text() or ""
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
        except Exception:
            continue
        job = _walk(data)
        if job:
            return job
    return {}


def _clean_html_description(raw_html: str) -> str:
    if not raw_html:
        return ""
    frag = BeautifulSoup(html.unescape(raw_html), "html.parser")
    for br in frag.find_all(["br", "p", "li", "h2", "h3", "h4"]):
        br.insert_before("\n")
    txt = frag.get_text(" ")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in txt.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def fetch_offer_details(url: str, title: str = "") -> dict:
    """Télécharge la fiche complète d'une offre et en extrait description complète + prérequis."""
    if not url or not url.startswith("http"):
        return {}
    try:
        resp = _http_session().get(url, headers=HEADERS, timeout=15, allow_redirects=True)
    except requests.RequestException:
        return {}
    if resp.status_code in (404, 410):
        return {"expired": True}
    if not resp.ok:
        return {}
    soup = BeautifulSoup(resp.text, "html.parser")
    job_ld = _extract_jsonld_job(soup)

    for tag in soup(["script", "style", "noscript", "svg", "nav", "header", "footer"]):
        tag.decompose()

    ld_desc = _clean_html_description(job_ld.get("description") or "")
    container = (
        soup.select_one("[itemprop='description']")
        or soup.select_one(".show-more-less-html__markup")
        or soup.select_one(".description__text")
        or soup.select_one("[data-truncate-text-target='content']")
        or soup.select_one("[data-cy='jobDescription']")
        or soup.select_one(".cc-job-description")
        or soup.select_one("#job-description")
        or soup.select_one(".job-description")
        or soup.select_one(".offer-description")
        or soup.select_one("[class*='jobDescription']")
        or soup.select_one("article")
        or soup.select_one("main")
        or soup.body
        or soup
    )
    dom_text = _clean_html_description(str(container)) if container else ""
    text = ld_desc if len(ld_desc) >= 120 else (dom_text or ld_desc)
    flat_check = re.sub(r"\s+", " ", text).strip()
    if EXPIRED_OFFER_RE.search(flat_check[:2500]):
        return {"expired": True}
    if len(flat_check) < 40:
        return {}

    reqs = extract_requirements({"title": title, "details": flat_check[:12000]})
    reqs["details_snippet"] = text[:6000]

    emp_type = str(job_ld.get("employmentType") or "")
    detected_c = detect_contract(title, f"{emp_type} {flat_check[:3000]}", "")
    if detected_c:
        reqs["contract"] = detected_c
    if job_ld.get("datePosted"):
        reqs["published"] = str(job_ld["datePosted"])[:32]
    if str(job_ld.get("jobLocationType") or "").upper() == "TELECOMMUTE":
        reqs["remote"] = "full"

    base_sal = job_ld.get("baseSalary")
    if isinstance(base_sal, dict):
        val = base_sal.get("value") or {}
        if isinstance(val, dict) and (val.get("minValue") or val.get("value")):
            lo = val.get("minValue") or val.get("value")
            hi = val.get("maxValue")
            unit = str(val.get("unitText") or "").upper()
            unit_lbl = {"MONTH": "/mois", "YEAR": "/an", "DAY": "/jour", "HOUR": "/h"}.get(unit, "")
            reqs["rate"] = f"{lo}–{hi} € {unit_lbl}".strip() if hi and hi != lo else f"{lo} € {unit_lbl}".strip()

    if not reqs.get("rate"):
        rate_match = re.search(
            r"(\d[\d\s.,]{1,8}\s*€(?:\s*[-–à]\s*\d[\d\s.,]{1,8}\s*€)?(?:\s*/\s*(?:an|mois|jour|heure)|(?:\s+par\s+(?:an|mois|jour|heure)))?)",
            flat_check[:4000],
            re.I,
        )
        if rate_match:
            reqs["rate"] = rate_match.group(1).strip()
    return reqs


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


def search_missions(kind: str, city: str = "Nice", limit: int = 10, full_remote_only: bool = False) -> List[Offer]:
    """Agrège et filtre les offres depuis toutes les sources.

    Si `full_remote_only` est True, seules les offres en full remote sont retournées,
    et le score concurrence est boosté pour mettre en avant les offres peu vues.
    La ville est utilisée uniquement comme localisation de référence (pour bonus local) ;
    en mode full remote, on passe « France » pour élargir la recherche à toutes les sources.
    """
    search_city = city if not full_remote_only else "France"
    with ThreadPoolExecutor(max_workers=len(SOURCES)) as pool:
        batches = pool.map(lambda source: source(kind, search_city), SOURCES)
        missions = [mission for batch in batches for mission in batch]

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
        if is_abroad(mission) or not is_french(mission):
            continue
        # Même mission publiée sur plusieurs sites : "KatchMe Consulting" et "Katchme" -> "katchm"
        key = (re.sub(r"\W+", "", mission["title"].lower())[:40], re.sub(r"\W+", "", mission["company"].lower())[:6])
        if key not in unique:
            unique[key] = mission

    scored = [(m, score_mission(m, city, full_remote_only), describe(m, city)) for m in unique.values()]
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


def to_offers(scored: List[tuple], kind: str, city: str, limit: Optional[int] = None) -> List[Offer]:
    """(mission, score, résumé) -> offres triées et dédoublonnées par URL / intitulé+entreprise."""
    seen = set()
    now = datetime.now().isoformat(timespec="seconds")
    offers = []
    for mission, score, summary in sorted(scored, key=lambda item: item[1], reverse=True):
        url = (mission.get("url") or "").strip()
        dedupe_key = url or (re.sub(r"\W+", "", mission["title"].lower())[:40], company_group(mission["company"]))
        if dedupe_key in seen:
            continue
        seen.add(dedupe_key)
        metier = mission.get("metier") or mission.get("family")  # recherche principale ou locale
        detected_contract = detect_contract(mission["title"], mission.get("details", ""), mission.get("contract") or kind)
        reqs = extract_requirements(mission)
        offers.append(Offer(
            title=mission["title"], url=url, source=mission["source"], summary=summary,
            offer_type=detected_contract, city=city, score=score, searched_at=now,
            metier=metier.nom if metier else "", company=mission["company"], location=mission["location"],
            remote=mission["remote"], rate=mission["rate"], published=str(mission["published"] or ""),
            education=reqs["education"] or mission.get("education", ""),
            certifications=reqs["certifications"] or mission.get("certifications", ""),
            experience_req=reqs["experience_req"] or mission.get("experience_req", ""),
            skills_req=reqs["skills_req"] or mission.get("skills_req", ""),
            details_snippet=mission.get("details_snippet") or reqs["details_snippet"],
        ))
    return offers[:limit] if limit and limit > 0 else offers


# --- Postes locaux (CDI sur site autour de la ville) -----------------------------------------
# Les métiers concernés sont ceux de config/recherche.yaml marqués « recherches: [locale] ».


def local_family(title: str) -> Optional["recherche.Metier"]:
    return recherche.match(title, "locale")


def _local_hellowork(query: str, city: str) -> List[dict]:
    results = []
    seen_urls = set()
    max_page = 120 if not query else 25
    for page in range(1, max_page + 1):
        params: dict = {"l": city, "p": page}
        if query:
            params["k"] = query
            params["c"] = "CDI"
        response = _get("https://www.hellowork.com/fr-fr/emploi/recherche.html", params=params)
        if not response:
            break
        links = BeautifulSoup(response.text, "html.parser").select("a[href*='/fr-fr/emplois/']")
        if not links:
            break
        for link in links:
            href = "https://www.hellowork.com" + link["href"].split("?")[0]
            if href in seen_urls:
                continue
            seen_urls.add(href)
            parts = (link.get("title") or "").rsplit(" - ", 1)
            card = link.find_parent("li") or link.find_parent("article") or link.parent
            card_text = _text(card) if card else ""
            salary_m = re.search(r"(\d[\d\s.,]{1,8}\s*€(?:\s*[-–à]\s*\d[\d\s.,]{1,8}\s*€)?(?:\s*/\s*(?:an|mois|h|heure|j|jour))?)", card_text, re.I)
            low = card_text.lower()
            remote = "full" if "télétravail complet" in low or "full remote" in low else "partial" if "télétravail" in low or "hybride" in low else ""
            m = _mission(
                parts[0] or _text(link),
                href,
                "HelloWork",
                company=parts[1] if len(parts) > 1 else "",
                location=city,
                rate=salary_m.group(1).strip() if salary_m else "",
                remote=remote,
                contract=detect_contract(parts[0] or "", low, "cdi"),
            )
            m["details"] = low[:1500]
            results.append(m)
        if len(links) < 15:
            break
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
    results = []
    seen_urls = set()
    where = f"{city} (06)" if city.lower() == "nice" else city
    max_pages = 30 if not query else 5
    for page in range(1, max_pages + 1):
        response = _get("https://www.meteojob.com/jobs", params={"what": query, "where": where, "page": page})
        if not response:
            break
        tag = BeautifulSoup(response.text, "html.parser").find("script", id="candidate-front-state")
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
            ctypes = " ".join(offer.get("contractTypes") or [])
            results.append(_mission(
                offer.get("title"), full_url, "Meteojob",
                company=(offer.get("company") or {}).get("name", ""),
                location=", ".join(l.get("name", "") for l in offer.get("locations") or []),
                rate=_meteojob_salary(offer.get("salary") or {}),
                published=offer.get("publicationDate"),
                contract=detect_contract(offer.get("title") or "", ctypes, "cdi"),
            ))
        if added == 0:
            break
    return results


def _local_wttj(query: str, city: str) -> List[dict]:
    hits = _wttj_hits(f"offices.country_code:FR AND offices.city:{city}", query, paginate=(not query))
    return [_wttj_mission(hit, "cdi") for hit in hits]


def _local_linkedin(query: str, city: str) -> List[dict]:
    results = []
    seen_urls = set()
    max_start = 150 if not query else 50
    for start in range(0, max_start, 25):
        params = {"keywords": query, "location": f"{city}, France", "distance": "25", "start": start}
        response = _get(
            "https://www.linkedin.com/jobs-guest/jobs/api/seeMoreJobPostings/search",
            params=params,
        )
        if not response:
            break
        cards = BeautifulSoup(response.text, "html.parser").select("div.base-card")
        if not cards:
            break
        added = 0
        for card in cards:
            link = card.select_one("a.base-card__full-link")
            if not link:
                continue
            href = link["href"].split("?")[0]
            if href in seen_urls:
                continue
            seen_urls.add(href)
            added += 1
            title = _text(card.select_one(".base-search-card__title"))
            date_tag = card.select_one("time")
            results.append(_mission(
                title, href, "LinkedIn",
                company=_text(card.select_one(".base-search-card__subtitle")),
                location=_text(card.select_one(".job-search-card__location")),
                published=date_tag.get("datetime") if date_tag else None,
                contract=detect_contract(title, "", "cdi"),
            ))
        if added == 0:
            break
    return results


def _local_indeed(query: str, city: str) -> List[dict]:
    return [_indeed_mission(job, "cdi") for job in _indeed_jobs(query, city, INDEED_CONTRACTS["cdi"])]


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
                items.append(_mission(
                    title,
                    full_url,
                    "Symbiose Emploi",
                    company="Symbiose Emploi",
                    location="Nice",
                    contract=detect_contract(title, "", "cdi"),
                ))
            if added == 0:
                break
        return items
    except Exception:
        return []


LOCAL_SOURCES = [
    lambda q, city: _france_travail(q, "cdi", city, radius=20),
    _local_hellowork, _local_meteojob, _local_wttj, _local_linkedin, _local_indeed, _local_glassdoor, _local_symbiose,
]


def search_local_jobs(city: str = "Nice", limit: Optional[int] = None) -> List[Offer]:
    """Toutes offres autour de la ville (tous domaines pro + métiers « locale » de config/recherche.yaml)."""
    local_queries = [""] + list(recherche.queries("locale"))
    tasks = [(source, query) for query in local_queries for source in LOCAL_SOURCES]
    with ThreadPoolExecutor(max_workers=12) as pool:
        batches = pool.map(lambda task: task[0](task[1], city), tasks)
        jobs = [job for batch in batches for job in batch]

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
        key = (re.sub(r"\W+", "", job["title"].lower())[:40], re.sub(r"\W+", "", job["company"].lower())[:6])
        if key not in unique:
            job["family"] = family
            unique[key] = job

    scored = []
    for job in unique.values():
        score = job["family"].points + 30 + recherche.title_adjustment(job["title"])  # poste + lieu (toujours local)
        age = _age_days(job["published"])
        score += 3 if age is None else 15 if age <= 3 else 10 if age <= 7 else 5 if age <= 30 else 0
        score += 5  # concurrence inconnue
        if job["rate"]:
            score += 5
        if not is_intermediary(job):
            score += 5
        summary = f"{job['family'].nom} · " + describe(job, city)
        scored.append((job, min(score, 100), summary))
    return to_offers(scored, "local", city, limit)
