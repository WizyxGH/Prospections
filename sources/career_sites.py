"""Scraper automatique des pages carrières & ATS (Lever, Greenhouse, SmartRecruiters, Teamtailor, JSON-LD) depuis les sites des prospects."""
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import gzip
import html
import json
import re
import threading
import time
from typing import Dict, List, Optional, Tuple
from urllib.parse import parse_qs, quote, urljoin, urlparse

from bs4 import BeautifulSoup

import storage
from storage import PROSPECTS_DB
from sources.http import _get, _http_session, _mission, _post_json, _text, detect_contract, fetch_many_sync, parse_html_fast

_ATS_PATTERNS = {
    "lever": re.compile(r"https?://jobs\.lever\.co/([a-zA-Z0-9._-]+)", re.I),
    "greenhouse": re.compile(r"https?://(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io/([a-zA-Z0-9._-]+)", re.I),
    "smartrecruiters": re.compile(r"https?://(?:jobs|careers)\.smartrecruiters\.com/([a-zA-Z0-9._-]+)", re.I),
    "workable": re.compile(r"https?://apply\.workable\.com/([a-zA-Z0-9._-]+)", re.I),
    "ashby": re.compile(r"https?://jobs\.ashbyhq\.com/([a-zA-Z0-9._-]+)", re.I),
    "recruitee": re.compile(r"https?://([a-zA-Z0-9-]+)\.recruitee\.com", re.I),
    "teamtailor": re.compile(r"(https?://(?!(?:www|tt|api|app|cdn)\.teamtailor\.com)[a-zA-Z0-9.-]+\.teamtailor\.com)", re.I),
    "taleez": re.compile(r"https?://(?:www\.)?taleez\.com/careers/([a-zA-Z0-9._-]+)", re.I),
}

_CAREER_LINK_RE = re.compile(
    r"\b(?:carri[eè]res?|recrutement|nous\s+rejoindre|rejoignez[- ]nous|careers?|jobs?|offres?\s+d['’]emploi)\b",
    re.I,
)


def _strip_html(raw_html: str) -> str:
    if not raw_html:
        return ""
    unescaped = html.unescape(html.unescape(raw_html))
    txt = BeautifulSoup(unescaped, "html.parser").get_text("\n")
    txt = html.unescape(txt)
    if "<" in txt and ">" in txt:
        txt = re.sub(r"<[^>]{1,120}>", " ", txt)
    txt = re.sub(r"<[a-zA-Z!/][^>]{0,60}$", "", txt)
    lines = [re.sub(r"\s+", " ", l).strip() for l in txt.splitlines()]
    return "\n".join(l for l in lines if l)


def _fetch_lever(slug: str, company: str, default_loc: str, kind: str) -> List[dict]:
    resp = _get(f"https://api.lever.co/v0/postings/{slug}", params={"mode": "json"})
    if not resp:
        return []
    try:
        items = resp.json()
    except ValueError:
        return []
    if not isinstance(items, list):
        return []
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("text") or "").strip()
        url = (item.get("hostedUrl") or "").strip()
        if not title or not url:
            continue
        cats = item.get("categories") or {}
        loc = (cats.get("location") or default_loc or "").strip()
        commitment = (cats.get("commitment") or "").strip()
        workplace = (item.get("workplaceType") or "").lower()
        remote = "full" if "remote" in workplace else ("partial" if "hybrid" in workplace else "")
        desc = _strip_html(item.get("description") or item.get("descriptionPlain") or "")
        low = f"{title} {commitment} {desc}".lower()
        detected = detect_contract(title, f"{commitment} {low}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, url, "Carrière (Lever)", company=company, location=loc, remote=remote, contract=detected)
        m["details"] = low[:2000]
        m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


def _fetch_greenhouse(slug: str, company: str, default_loc: str, kind: str) -> List[dict]:
    resp = _get(f"https://boards-api.greenhouse.io/v1/boards/{slug}/jobs", params={"content": "true"})
    if not resp:
        return []
    try:
        data = resp.json()
    except ValueError:
        return []
    items = data.get("jobs") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return []
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("title") or "").strip()
        url = (item.get("absolute_url") or "").strip()
        if not title or not url:
            continue
        loc = ((item.get("location") or {}).get("name") or default_loc or "").strip()
        desc = _strip_html(item.get("content") or "")
        low = f"{title} {loc} {desc}".lower()
        remote = "full" if "remote" in low or "télétravail complet" in low else ("partial" if "hybride" in low or "télétravail" in low else "")
        detected = detect_contract(title, low, "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, url, "Carrière (Greenhouse)", company=company, location=loc, remote=remote, contract=detected)
        m["details"] = low[:2000]
        m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


def _expand_city_terms(city_hint: str) -> List[str]:
    c = (city_hint or "").strip().lower()
    if c == "nice":
        return ["Nice", "Cagnes", "Saint-Laurent", "Antibes", "Cannes", "Valbonne", "Sophia"]
    if c == "toulon":
        return ["Toulon", "La Valette", "La Garde", "La Seyne", "Hyères"]
    if c == "saintes":
        return ["Saintes", "Cognac", "Pons", "Royan"]
    if c:
        return [city_hint.strip()]
    return ["Nice", "Cagnes", "Antibes", "Cannes", "Toulon", "Saintes", ""]


def _fetch_smartrecruiters(slug: str, company: str, default_loc: str, kind: str) -> List[dict]:
    search_terms = _expand_city_terms(default_loc)
    items: List[dict] = []
    seen_ids = set()
    for term in search_terms:
        params = {"limit": "100" if term == "" else "50", "country": "fr"}
        if term:
            params["q"] = term
        resp = _get(f"https://api.smartrecruiters.com/v1/companies/{slug}/postings", params=params)
        if not resp:
            continue
        try:
            data = resp.json()
        except ValueError:
            continue
        batch = data.get("content") if isinstance(data, dict) else None
        if not isinstance(batch, list):
            continue
        for it in batch:
            jid = it.get("id") if isinstance(it, dict) else None
            if jid and jid not in seen_ids:
                seen_ids.add(jid)
                items.append(it)
    if not items:
        return []
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("name") or "").strip()
        jid = item.get("id") or ""
        if not title or not jid:
            continue
        offer_company = company
        tl = title.lower()
        if company == "Intermarché":
            for brand in ("Netto", "Bricomarché", "Bricorama", "Roady", "Rapid Pare-Brise", "Agromousquetaires"):
                if brand.lower() in tl:
                    offer_company = brand
                    break
        elif company == "Campanile":
            for brand in ("Kyriad", "Première Classe", "Golden Tulip", "Tulip Inn", "Royal Tulip"):
                if brand.lower() in tl:
                    offer_company = brand
                    break
        url = f"https://jobs.smartrecruiters.com/{slug}/{jid}"
        loc_obj = item.get("location") or {}
        street = str(loc_obj.get("address") or "").strip()
        cp = str(loc_obj.get("postalCode") or "").strip()
        city_s = str(loc_obj.get("city") or loc_obj.get("country") or default_loc or "").strip()
        if cp and not _LOCAL_SITEMAP_RE.search(f"{cp} {city_s}"):
            continue
        if default_loc and cp and not _LOCAL_SITEMAP_RE.search(f"{cp} {city_s}"):
            continue
        cp_city = f"{cp} {city_s}".strip() if (cp and cp not in city_s) else city_s
        loc = ", ".join(p for p in (street if (street and street.lower() not in city_s.lower()) else "", cp_city) if p) or city_s
        remote = "full" if loc_obj.get("remote") else ""
        emp = ((item.get("typeOfEmployment") or {}).get("label") or "").strip()
        published = (item.get("releasedDate") or "")[:10]
        low = f"{title} {emp} {loc}".lower()
        detected = detect_contract(title, f"{emp} {low}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, url, "Carrière (SmartRecruiters)", company=offer_company, location=loc, remote=remote, published=published, contract=detected)
        m["details"] = low
        m["_sr_id"] = jid
        if loc_obj.get("latitude") is not None and loc_obj.get("longitude") is not None:
            try:
                m["lat"] = float(loc_obj["latitude"])
                m["lon"] = float(loc_obj["longitude"])
            except (TypeError, ValueError):
                pass
        out.append(m)

    def _enrich_sr(m: dict) -> dict:
        jid = m.pop("_sr_id", "")
        if not jid:
            return m
        dr = _get(f"https://api.smartrecruiters.com/v1/companies/{slug}/postings/{jid}")
        if not dr or not dr.ok:
            return m
        try:
            dd = dr.json()
        except ValueError:
            return m
        sections = ((dd.get("jobAd") or {}).get("sections") or {}) if isinstance(dd, dict) else {}
        parts = []
        for sk in ("companyDescription", "jobDescription", "qualifications", "additionalInformation"):
            sec = sections.get(sk)
            if isinstance(sec, dict) and sec.get("text"):
                txt = _strip_html(sec["text"])
                if txt:
                    parts.append(txt)
        if parts:
            full_desc = "\n\n".join(parts)
            m["details_snippet"] = full_desc[:6000]
            m["details"] = f"{m.get('title', '')} {full_desc}".lower()[:2000]
            m["contract"] = detect_contract(m.get("title", ""), f"{m.get('details', '')[:1500]}", m.get("contract") or "cdi")
        dloc = dd.get("location") if isinstance(dd, dict) and isinstance(dd.get("location"), dict) else {}
        if dloc.get("latitude") is not None and dloc.get("longitude") is not None and "lat" not in m:
            try:
                m["lat"] = float(dloc["latitude"])
                m["lon"] = float(dloc["longitude"])
            except (TypeError, ValueError):
                pass
        return m

    with ThreadPoolExecutor(max_workers=6) as pool:
        enriched = list(pool.map(_enrich_sr, out[:25]))
    for rem in out[25:]:
        rem.pop("_sr_id", None)
        enriched.append(rem)
    return [m for m in enriched if not (kind in ("cdi", "cdd", "freelance") and m.get("contract") != kind)]


def _fetch_workable(slug: str, company: str, default_loc: str, kind: str) -> List[dict]:
    resp = _post_json(f"https://apply.workable.com/api/v3/accounts/{slug}/jobs", {"query": "", "location": [], "department": [], "worktype": [], "remote": []})
    if not resp:
        return []
    try:
        data = resp.json()
    except ValueError:
        return []
    items = data.get("results") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return []
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("title") or "").strip()
        shortcode = (item.get("shortcode") or "").strip()
        url = f"https://apply.workable.com/{slug}/j/{shortcode}/" if shortcode else ""
        if not title or not url:
            continue
        loc_obj = item.get("location") or {}
        loc = (loc_obj.get("city") or loc_obj.get("country") or default_loc or "").strip()
        workplace = str(item.get("workplace") or "").lower()
        remote = "full" if "remote" in workplace else ("partial" if "hybrid" in workplace else "")
        emp_type = str(item.get("type") or "").strip()
        published = (item.get("published") or "")[:10]
        low = f"{title} {emp_type} {loc}".lower()
        detected = detect_contract(title, f"{emp_type} {low}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, url, "Carrière (Workable)", company=company, location=loc, remote=remote, published=published, contract=detected)
        m["details"] = low
        out.append(m)
    return out


def _fetch_ashby(slug: str, company: str, default_loc: str, kind: str) -> List[dict]:
    resp = _get(f"https://api.ashbyhq.com/posting-api/job-board/{slug}")
    if not resp:
        return []
    try:
        data = resp.json()
    except ValueError:
        return []
    items = data.get("jobs") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return []
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("title") or "").strip()
        url = (item.get("jobUrl") or item.get("applyUrl") or "").strip()
        if not title or not url:
            continue
        loc = (item.get("location") or default_loc or "").strip()
        emp = str(item.get("employmentType") or "").strip()
        remote = "full" if item.get("isRemote") else ""
        published = (item.get("publishedAt") or "")[:10]
        desc = _strip_html(item.get("descriptionHtml") or item.get("descriptionPlain") or "")
        low = f"{title} {emp} {desc}".lower()
        detected = detect_contract(title, f"{emp} {low}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, url, "Carrière (Ashby)", company=company, location=loc, remote=remote, published=published, contract=detected)
        m["details"] = low[:2000]
        m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


def _fetch_recruitee(slug: str, company: str, default_loc: str, kind: str) -> List[dict]:
    resp = _get(f"https://{slug}.recruitee.com/api/offers/")
    if not resp:
        return []
    try:
        data = resp.json()
    except ValueError:
        return []
    items = data.get("offers") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return []
    out = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("title") or "").strip()
        url = (item.get("careers_url") or "").strip()
        if not title or not url:
            continue
        loc = (item.get("location") or item.get("city") or default_loc or "").strip()
        remote = "full" if item.get("remote") else ("partial" if item.get("hybrid") else "")
        emp = str(item.get("employment_type_code") or "").strip()
        published = (item.get("published_at") or "")[:10]
        desc = _strip_html(item.get("description") or "")
        low = f"{title} {emp} {desc}".lower()
        detected = detect_contract(title, f"{emp} {low}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, url, "Carrière (Recruitee)", company=company, location=loc, remote=remote, published=published, contract=detected)
        m["details"] = low[:2000]
        m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


def _fetch_teamtailor(base_url: str, company: str, default_loc: str, kind: str, max_pages: int = 5) -> List[dict]:
    """Récupère les offres d'un portail Teamtailor (domaine *.teamtailor.com ou domaine dédié) via /jobs.json."""
    out: List[dict] = []
    next_url: Optional[str] = f"{base_url.rstrip('/')}/jobs.json"
    pages = 0
    while next_url and pages < max_pages:
        pages += 1
        try:
            r = _get(next_url)
            if not r or not r.ok:
                break
            data = r.json()
        except Exception:
            break
        items = data.get("items") or []
        if not items:
            break
        for it in items:
            title = (it.get("title") or "").strip()
            job_url = (it.get("url") or "").strip()
            if not title or not job_url:
                continue
            desc = _strip_html(it.get("content_html") or it.get("content_text") or "")
            low = f"{title} {desc}".lower()
            detected = detect_contract(title, low, "cdi")
            if kind in ("cdi", "cdd", "freelance") and detected != kind:
                continue
            remote = "full" if any(k in low for k in ("full remote", "100% télétravail", "100% teletravail", "100% remote")) else ""
            loc = default_loc
            jp = it.get("_jobposting") if isinstance(it.get("_jobposting"), dict) else {}
            jloc = jp.get("jobLocation")
            if isinstance(jloc, list) and jloc:
                jloc = jloc[0]
            if isinstance(jloc, dict):
                addr = jloc.get("address") or {}
                if isinstance(addr, dict) and addr.get("addressLocality"):
                    loc = str(addr["addressLocality"]).strip()
            if default_loc and default_loc.lower() in low:
                loc = default_loc
            elif not loc and ("nice" in title.lower() or "nice" in desc[:400].lower()):
                loc = "Nice"
            m = _mission(
                title,
                job_url,
                "Site Carrière",
                company=company,
                location=loc,
                remote=remote,
                published=(it.get("date_published") or "")[:10],
                contract=detected,
            )
            m["details"] = low[:2000]
            m["details_snippet"] = desc[:6000]
            out.append(m)
        next_url = data.get("next_url")
    return out


def _match_ats_in_html(html_txt: str, name: str, default_loc: str, kind: str, page_url: str = "") -> Optional[List[dict]]:
    fetchers = {
        "lever": _fetch_lever,
        "greenhouse": _fetch_greenhouse,
        "smartrecruiters": _fetch_smartrecruiters,
        "workable": _fetch_workable,
        "ashby": _fetch_ashby,
        "recruitee": _fetch_recruitee,
        "teamtailor": _fetch_teamtailor,
    }
    if "teamtailor-cdn.com" in html_txt.lower() and page_url:
        parsed = urlparse(page_url)
        if parsed.scheme and parsed.netloc:
            return _fetch_teamtailor(f"{parsed.scheme}://{parsed.netloc}", name, default_loc, kind)
    for ats, rx in _ATS_PATTERNS.items():
        m = rx.search(html_txt)
        if m and ats in fetchers:
            return fetchers[ats](m.group(1), name, default_loc, kind)
    return None


def _extract_jsonld_jobs(soup: BeautifulSoup, page_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    out = []
    scripts = soup.select("script[type='application/ld+json']") if hasattr(soup, "select") else soup.css("script[type='application/ld+json']")
    if hasattr(scripts, "matches"):
        scripts = scripts.matches
    for script in scripts:
        raw = (script.text() if hasattr(script, "text") and not hasattr(script, "stripped_strings") else (script.string or script.get_text() or "")).strip()
        if not raw or "JobPosting" not in raw:
            continue
        try:
            data = json.loads(raw)
        except ValueError:
            continue
        stack = data if isinstance(data, list) else [data]
        for node in stack:
            if not isinstance(node, dict):
                continue
            if "@graph" in node and isinstance(node["@graph"], list):
                stack.extend(node["@graph"])
                continue
            if node.get("@type") != "JobPosting":
                continue
            title = (node.get("title") or "").strip()
            url = (node.get("url") or page_url).strip()
            if not title:
                continue
            loc = default_loc
            jl_lat, jl_lon = None, None
            jl = node.get("jobLocation")
            if isinstance(jl, list) and jl:
                jl = jl[0]
            if isinstance(jl, dict):
                addr = jl.get("address") or {}
                if isinstance(addr, dict):
                    street = str(addr.get("streetAddress") or "").strip().strip(" -–,")
                    cp = str(addr.get("postalCode") or "").strip()
                    city_a = str(addr.get("addressLocality") or "").strip()
                    cp_city = f"{cp} {city_a}".strip() if (cp and cp not in city_a) else city_a
                    parts = [p for p in (street if (street and street != cp and street.lower() not in city_a.lower()) else "", cp_city) if p]
                    if parts:
                        loc = ", ".join(parts)
                geo = jl.get("geo") if isinstance(jl.get("geo"), dict) else {}
                if geo.get("latitude") is not None and geo.get("longitude") is not None:
                    try:
                        jl_lat = float(geo["latitude"])
                        jl_lon = float(geo["longitude"])
                    except (TypeError, ValueError):
                        pass
            desc = _strip_html(node.get("description") or "")
            wh = str(node.get("workHours") or "").strip()
            if wh and wh.lower() not in desc.lower():
                desc = f"Horaires : {wh}\n\n{desc}" if desc else f"Horaires : {wh}"
            emp = str(node.get("employmentType") or "")
            low = f"{title} {emp} {desc}".lower()
            detected = detect_contract(title, f"{emp} {low}", "cdi")
            if kind in ("cdi", "cdd", "freelance") and detected != kind:
                continue
            remote = "full" if str(node.get("jobLocationType") or "").upper() == "TELECOMMUTE" else ""
            rate = ""
            bs = node.get("baseSalary")
            if isinstance(bs, dict):
                cur = str(bs.get("currency") or "EUR").replace("EUR", "€")
                val = bs.get("value")
                if isinstance(val, dict):
                    lo_v, hi_v = val.get("minValue"), val.get("maxValue")
                    unit = {"YEAR": "/an", "MONTH": "/mois", "HOUR": "/h", "DAY": "/j"}.get(str(val.get("unitText") or "").upper(), "")
                    if lo_v and hi_v:
                        rate = f"{lo_v}-{hi_v} {cur}{unit}".strip()
                    elif lo_v or hi_v:
                        rate = f"{lo_v or hi_v} {cur}{unit}".strip()
                elif val:
                    rate = f"{val} {cur}".strip()
            m = _mission(title, url, "Site Carrière", company=company, location=loc, remote=remote, rate=rate, published=(node.get("datePosted") or "")[:10], contract=detected)
            if jl_lat is not None and jl_lon is not None:
                m["lat"] = jl_lat
                m["lon"] = jl_lon
            m["details"] = low[:2000]
            m["details_snippet"] = desc[:6000]
            out.append(m)
    return out


_LOCAL_SITEMAP_RE = re.compile(
    r"(?:nice|saint[- ]laurent|cap[- ]?3000|cannes|antibes|grasse|menton|cagnes|monaco|toulon|valette|mayol|avenue[- ]?83|hy[eè]res|saintes|(?<!-[A-Z]{2}-)\b(?:06|83|17)\d{3}\b)",
    re.I,
)


_CACHE_LOCK = threading.Lock()
_CACHE_TTL_SECS = 1800.0
_SITEMAP_XML_CACHE: Dict[str, Tuple[float, str]] = {}
_JOB_PAGE_CACHE: Dict[Tuple[str, str], Tuple[float, List[dict]]] = {}
_CAREER_PORTAL_CACHE: Dict[Tuple[str, str, str], Tuple[float, List[dict]]] = {}


def _cache_get(cache: dict, key):
    now = time.monotonic()
    with _CACHE_LOCK:
        entry = cache.get(key)
        if entry and (now - entry[0]) < _CACHE_TTL_SECS:
            return entry[1]
    return None


def _cache_set(cache: dict, key, value) -> None:
    with _CACHE_LOCK:
        cache[key] = (time.monotonic(), value)


def _fetch_sitemap_jsonld(sitemap_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres locales depuis un sitemap XML (SuccessFactors / portail carrières) via JSON-LD ou HTML."""
    xml_text = _cache_get(_SITEMAP_XML_CACHE, sitemap_url)
    if xml_text is None:
        resp = _get(sitemap_url)
        if not resp or not resp.ok:
            return []
        xml_text = resp.text
        _cache_set(_SITEMAP_XML_CACHE, sitemap_url, xml_text)
    urls = []
    for u in re.findall(r"https?://[^\s<\"']+", xml_text):
        low_u = u.lower()
        if not any(seg in low_u for seg in ("/job/", "/jobs/", "/offre", "/nos-offres/", "/annonce/", "/emploi/", "/offerta/", "/nuova-apertura/", "/job-opening/")):
            continue
        if "jobs.ikea.com" in low_u and "/fr/emploi/" not in low_u:
            continue
        if "careers.lacoste.com" in low_u and "/fr/" not in low_u:
            continue
        if "jobs.sephora.com" in low_u and "/france/" not in low_u:
            continue
        if any(seg in low_u for seg in ("/usa/", "/canada/", "/singapore/", "/middleeast/", "/uk/", "/germany/")):
            continue
        parsed_u = urlparse(u)
        if "jobs.ikea.com" in low_u:
            segs = [s for s in parsed_u.path.split("/") if s]
            slug = segs[2] if len(segs) >= 3 else ""
        else:
            slug = re.sub(r"/\d+(?:/\d+)?/?$", "", parsed_u.path)
        is_numeric_job = bool(re.search(r"/(?:nos-offres|jobs)/\d+/?$", parsed_u.path))
        if is_numeric_job or _LOCAL_SITEMAP_RE.search(slug):
            urls.append(u)
    if not urls:
        return []
    loc_hint = (default_loc or "").strip().lower()
    if loc_hint:
        urls.sort(key=lambda u: (0 if loc_hint in u.lower() else 1, u))
    unique_urls = list(dict.fromkeys(urls))
    if max_jobs and max_jobs > 0:
        unique_urls = unique_urls[:max_jobs]

    def _parse_job_html(job_url: str, final_url: str, html_text: str) -> List[dict]:
        if "notify_job_ad_close" in (final_url or "").lower():
            return []
        dom = parse_html_fast(html_text)
        is_sel = hasattr(dom, "css")
        ld_jobs = _extract_jsonld_jobs(dom, final_url or job_url, company, default_loc, kind)
        if ld_jobs:
            _cache_set(_JOB_PAGE_CACHE, (job_url, kind), [dict(item) for item in ld_jobs])
            return ld_jobs
        sel_one = (lambda s: dom.css_first(s)) if is_sel else (lambda s: dom.select_one(s))
        title_el = sel_one("h1[itemprop='title'], h1, meta[property='og:title']")
        title = _text(title_el)
        if not title:
            og = sel_one("meta[property='og:title']")
            if og:
                title = ((og.attributes.get("content") if is_sel else og.get("content")) or "").strip()
        if not title:
            return []
        desc_el = sel_one("[itemprop='description'], .jobdescription, main")
        desc = _strip_html(desc_el.html if (desc_el and is_sel) else str(desc_el)) if desc_el else ""
        loc_el = sel_one("[itemprop='addressLocality'], .jobLocation")
        loc = _text(loc_el)
        if not loc:
            if any(seg in (final_url or job_url).lower() for seg in ("/france/", "/fr/", ".fr/")):
                loc = default_loc
            else:
                return []
        low = f"{title} {loc} {desc}".lower()
        detected = detect_contract(title, low, "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            return []
        m = _mission(title, final_url or job_url, "Site Carrière", company=company, location=loc, contract=detected)
        m["details"] = low[:2000]
        m["details_snippet"] = desc[:6000]
        return [m]

    out: List[dict] = []
    uncached_urls: List[str] = []
    for u in unique_urls:
        cached = _cache_get(_JOB_PAGE_CACHE, (u, kind))
        if cached is not None:
            out.extend(dict(item) for item in cached)
        else:
            uncached_urls.append(u)
    if uncached_urls:
        fetched = fetch_many_sync(uncached_urls, concurrency=24, timeout=15.0)
        for u in uncached_urls:
            item = fetched.get(u)
            if not item:
                continue
            st, final_u, body = item
            if st < 200 or st >= 400 or not body:
                continue
            out.extend(_parse_job_html(u, final_u, body))
    return out


def _fetch_talentview(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres d'un portail Talentview (*.talentview.io) via son sitemap + API funnel."""
    parsed = urlparse(base_url)
    host = parsed.netloc.lower()
    company_slug = host.split(".")[0] if host.endswith(".talentview.io") else ""
    if not company_slug:
        return []
    origin = f"{parsed.scheme or 'https'}://{parsed.netloc}"
    sitemap_resp = _get(f"{origin}/sitemap.xml")
    if not sitemap_resp or not sitemap_resp.ok:
        return []
    sub_sitemaps = re.findall(r"<loc>([^<]+)</loc>", sitemap_resp.text)
    jobs_sm = next((u for u in sub_sitemaps if "/jobs/" in u), "")
    if not jobs_sm:
        return []
    sm_resp = _get(jobs_sm)
    if not sm_resp or not sm_resp.ok:
        return []
    raw_bytes = sm_resp.content or b""
    xml_txt = gzip.decompress(raw_bytes).decode("utf-8", errors="ignore") if raw_bytes[:2] == b"\x1f\x8b" else sm_resp.text
    job_urls = [u for u in re.findall(r"<loc>([^<]+)</loc>", xml_txt) if "/jobs/" in u]
    if max_jobs and max_jobs > 0:
        job_urls = job_urls[:max_jobs]
    if not job_urls:
        return []

    headers = {"Origin": origin, "Referer": f"{origin}/", "Accept": "application/json"}

    def _fetch_campaign(job_url: str) -> Optional[dict]:
        slug = job_url.rstrip("/").split("/")[-1]
        if not slug:
            return None
        try:
            r = _http_session().get(
                f"https://api.talentview.io/funnel/v2/companies/{company_slug}/campaigns/{slug}",
                headers=headers,
                timeout=12,
            )
            if not r.ok:
                return None
            d = r.json()
        except Exception:
            return None
        if not isinstance(d, dict) or d.get("is_draft") or d.get("is_online") is False:
            return None
        title = (d.get("name") or "").strip()
        if not title:
            return None
        addr = d.get("address") if isinstance(d.get("address"), dict) else {}
        loc = re.sub(r",\s*France$", "", str(addr.get("name") or addr.get("city") or default_loc or "").strip(), flags=re.I)
        jtype = str(d.get("job_type") or "").strip()
        desc = _strip_html((d.get("description") or "") + "\n" + (d.get("profile") or ""))
        low = f"{title} {jtype} {loc} {desc}".lower()
        detected = detect_contract(title, f"{jtype} {low[:2000]}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            return None
        rl = str(d.get("remote_level") or "").lower()
        remote = "full" if "full" in rl or "100" in rl else ("partial" if "partial" in rl or "hybrid" in rl else "")
        rate = ""
        smin, smax = d.get("salary_min"), d.get("salary_max")
        if smin or smax:
            unit = str(d.get("salary_unit") or "year")
            cur = str(d.get("salary_currency") or "€")
            if smin and smax:
                rate = f"{int(smin)}-{int(smax)} {cur}/{unit}"
            else:
                rate = f"{int(smin or smax)} {cur}/{unit}"
        m = _mission(
            title,
            f"{origin}/jobs/{slug}",
            "Site Carrière",
            company=company,
            location=loc,
            remote=remote,
            rate=rate,
            published=str(d.get("last_activation_at") or "")[:10] or None,
            contract=detected,
        )
        m["details"] = low[:2000]
        m["details_snippet"] = desc[:6000]
        if addr.get("lat") is not None and addr.get("lon") is not None:
            try:
                m["lat"] = float(addr["lat"])
                m["lon"] = float(addr["lon"])
            except (TypeError, ValueError):
                pass
        return m

    out: List[dict] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(_fetch_campaign, job_urls):
            if res:
                out.append(res)
    return out


def _fetch_metro_jobs(base_url: str, company: str, default_loc: str, kind: str, max_pages: int = 20, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres locales depuis recrutement.metro.fr/jobs via pagination + JSON-LD."""
    parsed = urlparse(base_url)
    origin = f"{parsed.scheme or 'https'}://{parsed.netloc}"
    urls: List[str] = []
    loc_hint = (default_loc or "").strip().lower()
    for page in range(1, max_pages + 1):
        r = _get(f"{origin}/jobs", params={"page": page})
        if not r or not r.ok:
            break
        soup = BeautifulSoup(r.text, "html.parser")
        page_links = [urljoin(origin, a.get("href") or "") for a in soup.select("a[href*='/job/']")]
        if not page_links:
            break
        for u in page_links:
            if _LOCAL_SITEMAP_RE.search(u) or (loc_hint and loc_hint in u.lower()):
                if u not in urls:
                    urls.append(u)
    if not urls:
        return []

    def _fetch_one(job_url: str) -> List[dict]:
        jr = _get(job_url)
        if not jr or not jr.ok:
            return []
        return _extract_jsonld_jobs(BeautifulSoup(jr.text, "html.parser"), jr.url, company, default_loc, kind)

    out: List[dict] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(_fetch_one, urls[:max_jobs] if max_jobs and max_jobs > 0 else urls):
            if res:
                out.extend(res)
    return out


def _fetch_hw_recruteur_sitemap(sitemap_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres d'un portail HelloWork Recruteur (/offer/<id>-<b64>) via sitemap.xml + JSON-LD."""
    resp = _get(sitemap_url)
    if not resp or not resp.ok:
        return []
    all_urls = [u for u in re.findall(r"<loc>([^<]+)</loc>", resp.text) if "/offer/" in u]
    if not all_urls:
        return []
    loc_hint = (default_loc or "").strip().lower()
    filtered: List[str] = []
    if len(all_urls) > 25:
        for u in all_urls:
            part = u.rstrip("/").split("-")[-1]
            try:
                dec = base64.b64decode(part + "==").decode("utf-8", errors="ignore")
            except Exception:
                dec = ""
            if _LOCAL_SITEMAP_RE.search(dec) or (loc_hint and loc_hint in dec.lower()):
                filtered.append(u)
        if not filtered:
            filtered = all_urls[:40]
    else:
        filtered = all_urls
    target_urls = filtered[:max_jobs] if max_jobs and max_jobs > 0 else filtered[:120]

    def _fetch_one(job_url: str) -> List[dict]:
        jr = _get(job_url)
        if not jr or not jr.ok:
            return []
        return _extract_jsonld_jobs(BeautifulSoup(jr.text, "html.parser"), jr.url, company, default_loc, kind)

    out: List[dict] = []
    deadline = time.monotonic() + 35.0
    with ThreadPoolExecutor(max_workers=6) as pool:
        futs = [pool.submit(_fetch_one, u) for u in target_urls]
        try:
            for f in as_completed(futs, timeout=max(1.0, deadline - time.monotonic())):
                try:
                    res = f.result()
                    if res:
                        out.extend(res)
                except Exception:
                    continue
        except Exception:
            for f in futs:
                f.cancel()
    return out


def _fetch_leclerc(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres E.Leclerc depuis /les-offres/?localisation=<ville>."""
    city_q = (default_loc or "").strip()
    r = _get(base_url, params={"localisation": city_q} if city_q else None)
    if not r or not r.ok:
        return []
    soup = BeautifulSoup(r.text, "html.parser")
    out: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/detail-offre/']"):
        href = urljoin("https://www.recrutement.leclerc", a.get("href") or "")
        if not href or href in seen:
            continue
        seen.add(href)
        card = a.find_parent("article") or a.find_parent("div") or a
        parts = [p.strip() for p in card.stripped_strings if p.strip()]
        if not parts:
            continue
        contract_raw = parts[0] if len(parts) >= 3 else ""
        loc = parts[1] if len(parts) >= 3 else (city_q or "")
        title = parts[2] if len(parts) >= 3 else parts[0]
        if not title or len(title) < 4:
            continue
        low = f"{title} {contract_raw} {loc}".lower()
        detected = detect_contract(title, f"{contract_raw} {low}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, href, "Site Carrière", company=company, location=loc, contract=detected)
        m["details"] = low[:2000]
        m["details_snippet"] = " · ".join(parts[:5])
        out.append(m)
        if max_jobs and max_jobs > 0 and len(out) >= max_jobs:
            break
    return out


_O2_CITY_SLUGS = {
    "nice": "nice-06088",
    "toulon": "toulon-83137",
    "saintes": "saintes-17415",
}


def _fetch_o2(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres locales O2 depuis o2recrute.fr/offres-emploi/-/offre/localisation/<slug>."""
    city_key = (default_loc or "").strip().lower()
    slug = _O2_CITY_SLUGS.get(city_key)
    target_url = f"https://www.o2recrute.fr/offres-emploi/-/offre/localisation/{slug}" if slug else base_url
    r = _get(target_url)
    if not r or not r.ok:
        return []
    soup = BeautifulSoup(r.text, "html.parser")
    urls: List[str] = []
    for a in soup.select("a[href^='/l/'], a[href*='o2recrute.fr/l/']"):
        href = urljoin("https://www.o2recrute.fr", a.get("href") or "")
        if href and href not in urls:
            urls.append(href)
            if max_jobs and max_jobs > 0 and len(urls) >= max_jobs:
                break
    if not urls:
        return []

    def _fetch_one(job_url: str) -> List[dict]:
        jr = _get(job_url)
        if not jr or not jr.ok:
            return []
        return _extract_jsonld_jobs(BeautifulSoup(jr.text, "html.parser"), jr.url, company, default_loc, kind)

    out: List[dict] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(_fetch_one, urls):
            if res:
                out.extend(res)
    return out


def _fetch_bricodepot(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres Brico Dépôt depuis recrute.bricodepot.fr/api/jobs."""
    city_q = (default_loc or "").strip()
    params = {"limit": max_jobs if max_jobs and max_jobs > 0 else 500, **({"location": city_q} if city_q else {})}
    try:
        r = _http_session().get("https://recrute.bricodepot.fr/api/jobs", params=params, headers={"Accept": "application/json"}, timeout=15)
        if not r.ok:
            return []
        jobs = (r.json() or {}).get("jobs") or []
    except Exception:
        return []
    out: List[dict] = []
    for item in jobs:
        d = item.get("data") if isinstance(item, dict) else None
        if not isinstance(d, dict):
            continue
        title = (d.get("title") or "").strip()
        slug = (d.get("slug") or d.get("req_id") or "").strip()
        if not title or not slug:
            continue
        url = f"https://recrute.bricodepot.fr/jobs/{slug}?lang=fr-fr"
        street = str(d.get("street_address") or "").strip()
        cp = str(d.get("postal_code") or "").strip()
        city_b = str(d.get("city") or d.get("location_name") or city_q or "").strip()
        cp_city = f"{cp} {city_b}".strip() if (cp and cp not in city_b) else city_b
        loc = ", ".join(p for p in (street if (street and street.lower() not in city_b.lower()) else "", cp_city) if p) or city_b
        desc = _strip_html(d.get("description") or "")
        emp = str(d.get("employment_type") or "").strip()
        low = f"{title} {emp} {loc} {desc}".lower()
        detected = detect_contract(title, f"{emp} {low[:2000]}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, url, "Site Carrière", company=company, location=loc, published=str(d.get("create_date") or "")[:10] or None, contract=detected)
        if d.get("latitude") is not None and d.get("longitude") is not None:
            try:
                m["lat"] = float(d["latitude"])
                m["lon"] = float(d["longitude"])
            except (TypeError, ValueError):
                pass
        m["details"] = low[:2000]
        m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


def _fetch_grandfrais(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres Grand Frais depuis content-offres-between-lat-and-long."""
    r = _get("https://recrutement.grandfrais.com/nous-rejoindre/content-offres-between-lat-and-long")
    if not r or not r.ok:
        return []
    soup = BeautifulSoup(r.text, "html.parser")
    loc_hint = (default_loc or "").strip().lower()
    out: List[dict] = []
    seen = set()
    for a in soup.select("a[href^='/nous-rejoindre/']"):
        href = (a.get("href") or "").strip()
        if len(href) <= 25 or href in seen:
            continue
        card = a.find_parent("article") or a.find_parent("li") or a.find_parent("div")
        parts = [re.sub(r"\s+", " ", p).strip() for p in (card.stripped_strings if card else a.stripped_strings) if p.strip()]
        if len(parts) < 3:
            continue
        card_txt = " · ".join(parts)
        if loc_hint and loc_hint not in card_txt.lower() and not _LOCAL_SITEMAP_RE.search(card_txt):
            continue
        seen.add(href)
        title = parts[1] if len(parts) >= 4 else parts[0]
        contract_raw = parts[2] if len(parts) >= 4 else parts[1]
        loc = parts[3] if len(parts) >= 4 else (default_loc or "")
        low = f"{title} {contract_raw} {loc}".lower()
        detected = detect_contract(title, f"{contract_raw} {low}", "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(title, urljoin("https://recrutement.grandfrais.com", href), "Site Carrière", company=company, location=loc, contract=detected)
        m["details"] = low[:2000]
        m["details_snippet"] = card_txt
        out.append(m)
        if max_jobs and max_jobs > 0 and len(out) >= max_jobs:
            break
    return out


def _fetch_nous_recrutons(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres d'un portail *.nous-recrutons.fr via /offres-emploi/ + JobPosting JSON-LD."""
    try:
        from curl_cffi import requests as cffi_requests
    except Exception:
        return []
    try:
        resp = cffi_requests.get(base_url, impersonate="chrome", timeout=15, verify=False)
        if not resp.ok:
            return []
    except Exception:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    postes = []
    seen = set()
    for a in soup.select("a[href*='/poste/']"):
        u = urljoin(base_url, (a.get("href") or "").strip())
        if u and u not in seen:
            seen.add(u)
            postes.append(u)
    out: List[dict] = []
    for job_url in (postes[:max_jobs] if max_jobs and max_jobs > 0 else postes):
        try:
            jr = cffi_requests.get(job_url, impersonate="chrome", timeout=12, verify=False)
            if not jr.ok:
                continue
        except Exception:
            continue
        js = BeautifulSoup(jr.text, "html.parser")
        out.extend(_extract_jsonld_jobs(js, jr.url, company, default_loc, kind))
    return out


def _fetch_digitalrecruiters_sitemap(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 30) -> List[dict]:
    """Récupère les offres d'un portail DigitalRecruiters via sitemap.xml + JobPosting JSON-LD."""
    parsed = urlparse(base_url)
    if not parsed.scheme or not parsed.netloc:
        return []
    path_low = parsed.path.rstrip("/").lower()
    sitemap_url = (
        base_url
        if path_low.endswith(".xml")
        else (f"{parsed.scheme}://{parsed.netloc}/fr/sitemap.xml" if path_low == "/fr" else f"{parsed.scheme}://{parsed.netloc}/sitemap.xml")
    )
    resp = _get(sitemap_url)
    if (not resp or not resp.ok) and sitemap_url.endswith("/fr/sitemap.xml"):
        resp = _get(f"{parsed.scheme}://{parsed.netloc}/sitemap.xml")
    if not resp or not resp.ok:
        return []
    urls = re.findall(r"<loc>\s*([^<\s]+/annonce/[^<\s]+)\s*</loc>", resp.text, flags=re.IGNORECASE)
    if not urls:
        return []
    loc_hint = (default_loc or "").strip().lower()
    dept_hints = {
        "nice": ("-06", "nice", "cagnes", "antibes", "cannes", "saint-laurent", "menton", "grasse", "villeneuve-loubet"),
        "toulon": ("-83", "toulon", "hyeres", "la-seyne", "frejus", "draguignan"),
        "saintes": ("-17", "saintes", "pons", "royan", "rochefort", "la-rochelle"),
    }
    hints = dept_hints.get(loc_hint, (loc_hint,)) if loc_hint else ()
    if hints:
        matched = [u for u in urls if any(h in u.lower() for h in hints)]
        urls = matched if matched else urls[:min(15, max_jobs or 15)]
    unique_urls = list(dict.fromkeys(urls))[: (max_jobs if max_jobs and max_jobs > 0 else 30)]

    def _fetch_one(job_url: str) -> List[dict]:
        j_resp = _get(job_url)
        if not j_resp or not j_resp.ok:
            return []
        soup = BeautifulSoup(j_resp.text, "html.parser")
        return _extract_jsonld_jobs(soup, j_resp.url, company, default_loc, kind)

    out: List[dict] = []
    with ThreadPoolExecutor(max_workers=8) as pool:
        for res in pool.map(_fetch_one, unique_urls):
            if res:
                out.extend(res)
    return out


def _fetch_csod(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 50) -> List[dict]:
    """Récupère les offres d'un portail Cornerstone OnDemand (*.csod.com) via son API JSON."""
    resp = _get(base_url)
    if not resp or not resp.ok:
        return []
    tok_m = (
        re.search(r'"token"\s*:\s*"(eyJ[^"]+)"', resp.text)
        or re.search(r'(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})', resp.text)
    )
    if not tok_m:
        return []
    tok = tok_m.group(1)
    api_m = re.search(r'https://[a-z0-9.-]+\.api\.csod\.com', resp.text, re.I)
    api_base = api_m.group(0).rstrip("/") if api_m else "https://eu-cdg.api.csod.com"
    parsed = urlparse(base_url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    qs = parse_qs(parsed.query)
    corp = (qs.get("c") or [parsed.netloc.split(".")[0]])[0]
    site_m = re.search(r'/careersite/(\d+)/', parsed.path)
    site_id = int(site_m.group(1)) if site_m else 1
    payload: dict = {
        "careerSiteId": site_id,
        "careerSitePageId": site_id,
        "pageNumber": 1,
        "pageSize": min(100, max(20, max_jobs)),
        "cultureId": 13,
        "searchText": "",
    }
    if qs.get("cfdd[0][id]") and qs.get("cfdd[0][options][0]"):
        try:
            payload["customFieldDropdowns"] = [
                {"id": int(qs["cfdd[0][id]"][0]), "options": [int(qs["cfdd[0][options][0]"][0])]}
            ]
        except ValueError:
            pass
    api_resp = _post_json(
        f"{api_base}/rec-job-search/external/jobs",
        payload,
        headers={
            "Authorization": f"Bearer {tok}",
            "Origin": origin,
            "Referer": f"{origin}/",
        },
    )
    if not api_resp or not api_resp.ok:
        return []
    try:
        reqs = ((api_resp.json().get("data") or {}).get("requisitions") or [])
    except ValueError:
        return []
    out: List[dict] = []
    for req in reqs:
        rid = req.get("requisitionId")
        title = str(req.get("displayJobTitle") or "").strip()
        if not rid or not title:
            continue
        locs = req.get("locations") or []
        loc_parts = []
        countries = set()
        for l in locs:
            if isinstance(l, dict):
                c = str(l.get("city") or "").strip()
                co = str(l.get("country") or "").strip().upper()
                if co:
                    countries.add(co)
                if c:
                    loc_parts.append(c.title() if c.isupper() else c)
        if countries and "FR" not in countries:
            continue
        loc = ", ".join(dict.fromkeys(loc_parts)) or default_loc or "France"
        desc = _strip_html(str(req.get("externalDescription") or ""))
        detected = detect_contract(title, f"{title} {desc}".lower(), "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        pub_raw = str(req.get("postingEffectiveDate") or "").strip()
        pub_iso = None
        pm = re.match(r"(\d{2})/(\d{2})/(\d{4})", pub_raw)
        if pm:
            pub_iso = f"{pm.group(3)}-{pm.group(2)}-{pm.group(1)}"
        job_url = f"{origin}/ux/ats/careersite/{site_id}/home/requisition/{rid}?c={quote(corp)}&lang=fr-FR"
        m = _mission(
            title,
            job_url,
            "Site Carrière",
            company=company,
            location=loc,
            published=pub_iso,
            contract=detected,
        )
        m["details"] = f"{title} {loc} {desc}".lower()[:2000]
        if desc:
            m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


def _fetch_workday(board_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 0) -> List[dict]:
    """Récupère les offres d'un portail Workday (*.myworkdayjobs.com) via son API JSON CXS."""
    parsed = urlparse(board_url)
    host = parsed.netloc
    if not host or "myworkdayjobs.com" not in host.lower():
        return []
    tenant = host.split(".")[0]
    parts = [p for p in parsed.path.split("/") if p]
    if not parts:
        return []
    site = parts[-1]
    api_base = f"{parsed.scheme or 'https'}://{host}/wday/cxs/{tenant}/{site}"
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    search_city = (default_loc or "").strip()
    search_terms = _expand_city_terms(search_city) if search_city else ["Nice", "Cagnes", "Antibes", "Cannes", "Toulon", "Saintes", "France"]
    postings: List[dict] = []
    seen_paths = set()
    for term in search_terms:
        for offset in (0, 20):
            try:
                r = _http_session().post(
                    f"{api_base}/jobs",
                    json={"appliedFacets": {}, "limit": 20, "offset": offset, "searchText": term},
                    headers=headers,
                    timeout=15,
                )
                if not r.ok:
                    break
                data = r.json() or {}
                batch = data.get("jobPostings") or []
                for jp in batch:
                    ep = (jp.get("externalPath") or "").strip()
                    if ep and ep not in seen_paths:
                        seen_paths.add(ep)
                        postings.append(jp)
                total = int(data.get("total") or 0)
                if len(batch) < 20 or offset + 20 >= total or (max_jobs and max_jobs > 0 and len(postings) >= max_jobs * 2):
                    break
            except Exception:
                break

    city_low = search_city.lower()
    city_terms_low = [t.lower() for t in search_terms if t]
    filtered = []
    for jp in postings:
        title = (jp.get("title") or "").strip()
        ext_path = (jp.get("externalPath") or "").strip()
        loc_txt = (jp.get("locationsText") or "").strip()
        if not title or not ext_path:
            continue
        if city_low:
            hay_loc = f"{loc_txt} {ext_path}".lower()
            if not _LOCAL_SITEMAP_RE.search(hay_loc) and not any(t in hay_loc for t in city_terms_low):
                continue
        elif loc_txt and not _LOCAL_SITEMAP_RE.search(f"{loc_txt} {ext_path}"):
            continue
        filtered.append(jp)
        if max_jobs and max_jobs > 0 and len(filtered) >= max_jobs:
            break

    if not filtered:
        return []

    def _fetch_one(jp: dict) -> Optional[dict]:
        title = (jp.get("title") or "").strip()
        ext_path = (jp.get("externalPath") or "").strip()
        loc_txt = (jp.get("locationsText") or search_city or "").strip()
        job_url = f"{parsed.scheme or 'https'}://{host}/{site}{ext_path}"
        desc = ""
        pub = ""
        time_type = ""
        try:
            dr = _http_session().get(f"{api_base}{ext_path}", headers={"Accept": "application/json"}, timeout=15)
            if dr.ok:
                info = (dr.json() or {}).get("jobPostingInfo") or {}
                job_url = (info.get("externalUrl") or job_url).strip()
                loc_txt = (info.get("location") or loc_txt).strip()
                pub = str(info.get("startDate") or "")[:10]
                tt = str(info.get("timeType") or "").strip()
                time_type = {"Full time": "Temps plein", "Part time": "Temps partiel"}.get(tt, tt)
                desc = _strip_html(info.get("jobDescription") or "")
        except Exception:
            pass
        if time_type and time_type.lower() not in desc.lower():
            desc = f"Horaires : {time_type}\n\n{desc}" if desc else f"Horaires : {time_type}"
        low = f"{title} {time_type} {desc}".lower()
        detected = detect_contract(title, low[:2000], "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            return None
        m = _mission(title, job_url, "Site Carrière", company=company, location=loc_txt, published=pub or None, contract=detected)
        m["details"] = low[:6000]
        m["details_snippet"] = desc[:6000] or title
        return m

    out: List[dict] = []
    with ThreadPoolExecutor(max_workers=6) as pool:
        for res in pool.map(_fetch_one, filtered):
            if res:
                out.append(res)
    return out


def _fetch_canda_rss(name: str, default_loc: str, kind: str) -> List[dict]:
    """Parse le flux RSS/XML public de C&A (jobs.canda.com/sitemap.xml) filtré sur la France."""
    import xml.etree.ElementTree as ET
    from sources.http import extract_rate_from_text

    resp = _get("https://jobs.canda.com/sitemap.xml")
    if not resp or not resp.text:
        return []
    try:
        root = ET.fromstring(resp.text)
    except ET.ParseError:
        return []

    out: List[dict] = []
    seen_urls = set()
    loc_re = re.compile(r"\(([^()]+),\s*([A-Z]{2}),\s*(\d{3,5})\)\s*$")
    g_loc_re = re.compile(r"^\s*([^,]+),\s*([A-Z]{2}),\s*(\d{3,5})\s*$")
    for item in root.findall("./channel/item"):
        raw_title = (item.findtext("title") or "").strip()
        url = (item.findtext("link") or "").strip()
        if not raw_title or not url or url in seen_urls:
            continue
        m_loc = loc_re.search(raw_title)
        g_loc_txt = (item.findtext("{http://base.google.com/ns/1.0}location") or "").strip()
        m_gloc = g_loc_re.match(g_loc_txt) if not m_loc else None
        country = (m_loc.group(2) if m_loc else (m_gloc.group(2) if m_gloc else "")).upper()
        if country != "FR":
            continue
        seen_urls.add(url)
        city_name = (m_loc.group(1) if m_loc else m_gloc.group(1)).strip()
        cp = (m_loc.group(3) if m_loc else m_gloc.group(3)).strip().zfill(5)
        loc = f"{cp} {city_name}"
        title = raw_title[: m_loc.start()].strip() if m_loc else raw_title
        if title.startswith("FR_") and "_" in title:
            title = re.sub(r"^FR_", "", title).replace("_", " ").strip()
            title = re.sub(r"\bHF\b", "H/F", title)
        raw_desc = item.findtext("description") or ""
        desc = _strip_html(raw_desc)
        detected = detect_contract(title, desc, "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        rate = extract_rate_from_text(desc)
        m = _mission(
            title,
            url,
            "Site Carrière",
            company=name or "C&A",
            location=loc or default_loc,
            rate=rate,
            contract=detected,
        )
        m["details"] = f"{title} {loc} {desc}".lower()[:2500]
        if desc:
            m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


_CAREER_INFLIGHT_LOCK = threading.Lock()
_CAREER_INFLIGHT: Dict[tuple, threading.Event] = {}


def _scrape_company_career(name: str, website: str, default_loc: str, kind: str) -> List[dict]:
    base = website.strip()
    if not base:
        return []
    if not base.startswith(("http://", "https://")):
        base = f"https://{base}"
    cache_key = (base, (default_loc or "").strip().lower(), kind)
    cached_portal = _cache_get(_CAREER_PORTAL_CACHE, cache_key)
    if cached_portal is not None:
        return [dict(item) for item in cached_portal]

    is_owner = False
    with _CAREER_INFLIGHT_LOCK:
        cached_portal = _cache_get(_CAREER_PORTAL_CACHE, cache_key)
        if cached_portal is not None:
            return [dict(item) for item in cached_portal]
        ev = _CAREER_INFLIGHT.get(cache_key)
        if ev is None:
            ev = threading.Event()
            _CAREER_INFLIGHT[cache_key] = ev
            is_owner = True

    if not is_owner:
        ev.wait(timeout=60.0)
        cached_portal = _cache_get(_CAREER_PORTAL_CACHE, cache_key)
        return [dict(item) for item in cached_portal] if cached_portal is not None else []

    try:
        res = _scrape_company_career_uncached(name, base, default_loc, kind)
        _cache_set(_CAREER_PORTAL_CACHE, cache_key, [dict(item) for item in res])
        return res
    finally:
        with _CAREER_INFLIGHT_LOCK:
            _CAREER_INFLIGHT.pop(cache_key, None)
            ev.set()


def _fetch_wp_posts(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 40, post_type: str = "posts") -> List[dict]:
    """Récupère les offres d'un portail WordPress (ex: Intersport, Pokawa) via /wp-json/wp/v2/<post_type>."""
    parsed = urlparse(base_url)
    root = f"{parsed.scheme}://{parsed.netloc}"
    loc_hint = (default_loc or "").strip()
    out: List[dict] = []
    seen: set = set()
    for query_param in ([f"&search={loc_hint}"] if loc_hint else []) + [""]:
        api_url = f"{root}/wp-json/wp/v2/{post_type}?per_page={min(max_jobs, 50)}{query_param}"
        resp = _get(api_url)
        if not resp or not resp.ok:
            continue
        try:
            posts = resp.json()
        except ValueError:
            continue
        if not isinstance(posts, list):
            continue
        for post in posts:
            if not isinstance(post, dict):
                continue
            link = (post.get("link") or "").strip()
            if not link or link in seen:
                continue
            seen.add(link)
            title = html.unescape(_strip_html((post.get("title") or {}).get("rendered") or ""))
            desc = _strip_html((post.get("content") or {}).get("rendered") or "")
            if not title:
                continue
            low = f"{title} {desc}".lower()
            if loc_hint and loc_hint.lower() not in low and not _LOCAL_SITEMAP_RE.search(low):
                continue
            detected = detect_contract(title, low, "cdi")
            if kind in ("cdi", "cdd", "freelance") and detected != kind:
                continue
            loc = loc_hint if (loc_hint and loc_hint.lower() in low) else default_loc
            m = _mission(title, link, "Site Carrière", company=company, location=loc, contract=detected)
            m["details"] = low[:2000]
            m["details_snippet"] = desc[:6000]
            if post.get("date"):
                m["published"] = str(post["date"])[:10]
            out.append(m)
            if len(out) >= max_jobs:
                return out
    return out


def _fetch_ciffreobona(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres locales depuis corporate.ciffreobona.fr/offres/ (Ciffréo Bona / Balitrand)."""
    resp = _get(base_url)
    if not resp or not resp.ok:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    out: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/emploi/']"):
        href = urljoin(resp.url, (a.get("href") or "").strip())
        if not href or href in seen or not _LOCAL_SITEMAP_RE.search(href):
            continue
        seen.add(href)
        title = _text(a)
        if not title or len(title) < 4:
            continue
        dept_m = re.search(r"/emploi/(\d{2})/", href)
        loc = f"{dept_m.group(1)}" if dept_m else default_loc
        detected = detect_contract(title, href, "cdi")
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        out.append(_mission(title, href, "Site Carrière", company=company, location=loc, contract=detected))
    return out


def _scrape_company_career_uncached(name: str, base: str, default_loc: str, kind: str) -> List[dict]:

    parsed_base = urlparse(base)
    host_low = parsed_base.netloc.lower()
    if "jobs.ef.com" in host_low:
        return _fetch_ef_oracle(base, name, default_loc, kind)
    if "groupecentaurus.com" in host_low or "recrutement.monoprix.fr" in host_low or "recrutement.aubureau.fr" in host_low or "careers.am-vintage.com" in host_low or "recrutement.citya.com" in host_low:
        return _fetch_digitalrecruiters_sitemap(base, name, default_loc, kind)
    if "careers.marriott.com" in host_low or "jobs.marriott.com" in host_low:
        return _fetch_marriott_sitemap(base, name, default_loc, kind)
    if "recrute.bricodepot.fr" in host_low:
        return _fetch_bricodepot(base, name, default_loc, kind)
    if "recrutement.grandfrais.com" in host_low:
        return _fetch_grandfrais(base, name, default_loc, kind)
    if "jobs.canda.com" in host_low:
        return _fetch_canda_rss(name, default_loc, kind)
    if (
        "jobs.sephora.com" in host_low
        or "jobs.kinepolis.com" in host_low
        or "recrute.carrefour.fr" in host_low
        or "jobs.ikea.com" in host_low
        or "joinus.decathlon.fr" in host_low
        or "nousrejoindre.naturalia.fr" in host_low
        or "careers.pandoragroup.com" in host_low
        or "emploi.sncf.com" in host_low
        or "recrute.leroymerlin.fr" in host_low
        or "b-hive.group" in host_low
        or "careers.lacoste.com" in host_low
        or "careers.msccruises.com" in host_low
        or "fr.action.jobs" in host_low
        or "careers.oniverse.it" in host_low
        or "careers.groupepvcp.com" in host_low
        or "barriere-recrute.com" in host_low
        or "emplois.lidl.fr" in host_low
        or "actualgroup.com" in host_low
        or "careers.fedex.com" in host_low
        or "careers.subdued.com" in host_low
    ):
        sm_url = base if parsed_base.path.lower().endswith(".xml") else f"{parsed_base.scheme}://{parsed_base.netloc}/sitemap.xml"
        return _fetch_sitemap_jsonld(sm_url, name, default_loc, kind, max_jobs=0)
    if "recrutement.intersport.fr" in host_low:
        return _fetch_wp_posts(base, name, default_loc, kind)
    if "mcdonalds-recrute.fr" in host_low:
        return _fetch_mcdonalds(base, name, default_loc, kind)
    if "csod.com" in host_low:
        return _fetch_csod(base, name, default_loc, kind)
    if "talentdetection.com" in host_low:
        return _fetch_talentdetection(base, name, default_loc, kind)
    if "devenir-aviateur.gouv.fr" in host_low:
        return _fetch_devenir_aviateur(base, name, default_loc, kind)
    if "recrutement.vacancesbleues.fr" in host_low:
        return _fetch_vacances_bleues(base, name, default_loc, kind)
    if "emploi.castorama.fr" in host_low:
        return _fetch_sitemap_jsonld("https://emploi.castorama.fr/job-sitemap.xml", name, default_loc, kind, max_jobs=20)
    if "recrute.but.fr" in host_low:
        return _fetch_but(base, name, default_loc, kind)
    if "recrutement-nocibe.fr" in host_low:
        return _fetch_nocibe(base, name, default_loc, kind)
    if "recrutement.picard.fr" in host_low:
        return _fetch_picard_wp(base, name, default_loc, kind)
    if "recrutement.pokawa.com" in host_low:
        return _fetch_wp_posts(base, name, default_loc, kind, post_type="offre-demploi")
    if "talentview.io" in host_low:
        return _fetch_talentview(base, name, default_loc, kind)
    if "recrutement.metro.fr" in host_low:
        return _fetch_metro_jobs(base, name, default_loc, kind)
    if any(h in host_low for h in ("recrutement.flunch.fr", "carrieres.fnacdarty.com", "recrutement.i-run.fr", "recrutement.groupe-eram.com")):
        return _fetch_hw_recruteur_sitemap(base, name, default_loc, kind)
    if "recrutement.leclerc" in host_low:
        return _fetch_leclerc(base, name, default_loc, kind)
    if "o2recrute.fr" in host_low:
        return _fetch_o2(base, name, default_loc, kind)
    if "nous-recrutons.fr" in host_low:
        return _fetch_nous_recrutons(base, name, default_loc, kind)
    if "carrieres.jott.com" in host_low or "nous-rejoindre.panorama.group" in host_low or "carrieres.groupegalerieslafayette.com" in host_low:
        return _fetch_teamtailor(f"https://{host_low}", name, default_loc, kind)
    if "rejoindre.histoiredor.com" in host_low:
        return _fetch_histoiredor(base, name, default_loc, kind)
    if "centrakor.com" in host_low:
        return _fetch_centrakor(base, name, default_loc, kind)
    if "galeries-bartoux.com" in host_low:
        return _fetch_galeries_bartoux(base, name, default_loc, kind)
    if "rougier-ple.fr" in host_low:
        return _fetch_rougier_ple(base, name, default_loc, kind)
    if "recrutement.nicecotedazur.org" in host_low:
        return _fetch_nice_cotedazur(base, name, default_loc, kind)
    if "cityone.fr" in host_low:
        return _fetch_cityone(base, name, default_loc, kind)
    if "shiva.fr" in host_low:
        return _fetch_shiva(base, name, default_loc, kind)
    if "mercato-emploi.com" in host_low:
        return _fetch_mercato_wp(base, name, default_loc, kind)
    if host_low.endswith(".recruitee.com"):
        return _fetch_recruitee(host_low.split(".")[0], name, default_loc, kind)
    if "corporate.ciffreobona.fr" in host_low:
        return _fetch_ciffreobona(base, name, default_loc, kind)
    if "myworkdayjobs.com" in host_low:
        return _fetch_workday(base, name, default_loc, kind)
    sr_match = _ATS_PATTERNS["smartrecruiters"].search(base)
    if sr_match:
        return _fetch_smartrecruiters(sr_match.group(1), name, default_loc, kind)

    resp = _get(base)
    if not resp:
        return []
    html_txt = resp.text
    html_low = html_txt.lower()
    if "wp-job-manager" in html_low or "jm-ajax" in html_low:
        wp_jobs = _fetch_wp_job_manager(resp.url, name, default_loc, kind)
        if wp_jobs:
            return wp_jobs
    if "cleverconnect.com" in html_low or "jobs.cerbahealthcare.com" in host_low:
        cc_jobs = _fetch_cleverconnect_sitemap(resp.url, name, default_loc, kind)
        if cc_jobs:
            return cc_jobs
    ats_jobs = _match_ats_in_html(html_txt, name, default_loc, kind, page_url=resp.url)
    if ats_jobs is not None:
        return ats_jobs

    soup = BeautifulSoup(html_txt, "html.parser")
    jobs = _extract_jsonld_jobs(soup, resp.url, name, default_loc, kind)
    if jobs:
        return jobs

    # Chercher un lien Carrières / Recrutement sur la page d'accueil
    career_urls: List[str] = []
    base_host = urlparse(resp.url).netloc.lower()
    for a in soup.select("a[href]"):
        href = (a.get("href") or "").strip()
        if not href or href.startswith(("#", "mailto:", "tel:", "javascript:")):
            continue
        label = _text(a)
        if _CAREER_LINK_RE.search(href) or _CAREER_LINK_RE.search(label):
            full = urljoin(resp.url, href)
            if full not in career_urls:
                career_urls.append(full)
                if len(career_urls) >= 2:
                    break

    if not career_urls:
        parsed = urlparse(resp.url)
        career_urls = [f"{parsed.scheme}://{base_host}/recrutement", f"{parsed.scheme}://{base_host}/careers"]

    for cu in career_urls[:2]:
        c_resp = _get(cu)
        if not c_resp:
            continue
        c_html = c_resp.text
        c_ats_jobs = _match_ats_in_html(c_html, name, default_loc, kind, page_url=c_resp.url)
        if c_ats_jobs is not None:
            return c_ats_jobs
        c_soup = BeautifulSoup(c_html, "html.parser")
        c_jobs = _extract_jsonld_jobs(c_soup, c_resp.url, name, default_loc, kind)
        if c_jobs:
            return c_jobs
    return []


_CURATED_CAREER_SITES: List[Tuple[str, str, str]] = [
    ("Lagardère", "https://careers.lagardere.com/jobs", ""),
    ("Petit Bateau", "https://petit-bateau.csod.com/ux/ats/careersite/1/home?c=petit-bateau&cfdd[0][id]=138&cfdd[0][options][0]=100&country=fr&lang=fr-FR", ""),
    ("Groupe Centaurus", "https://careers.groupecentaurus.com/fr/annonces", ""),
    ("EF Education First", "https://jobs.ef.com/en/sites/ef/jobs", ""),
    ("C&A", "https://jobs.canda.com/sitemap.xml", ""),
    ("Sephora", "https://jobs.sephora.com/sitemap.xml", ""),
    ("Kinepolis", "https://jobs.kinepolis.com/sitemap.xml", ""),
    ("Ponant", "https://ponant.nous-recrutons.fr/offres-emploi/", ""),
    ("Ponant UMS", "https://ums.nous-recrutons.fr/offres-emploi/", ""),
    ("Chanel", "https://cc.wd3.myworkdayjobs.com/fr-FR/ChanelCareers", ""),
    ("Carrefour", "https://recrute.carrefour.fr/wp-content/themes/crf-2.01-menuV1/offers-sitemap.xml", ""),
    ("IKEA", "https://jobs.ikea.com/fr/sitemap.xml", ""),
    ("La Redoute", "https://laredoute-talent.talentview.io/", ""),
    ("Sergent Major", "https://carrieres.groupe-gpe.com/jobs", ""),
    ("METRO", "https://recrutement.metro.fr/jobs", ""),
    ("Intermarché", "https://jobs.smartrecruiters.com/GroupementMousquetaires", ""),
    ("Campanile", "https://jobs.smartrecruiters.com/LouvreHotelsGroup", ""),
    ("Amadeus", "https://amadeus.wd502.myworkdayjobs.com/jobs", ""),
    ("Fnac Darty", "https://carrieres.fnacdarty.com/sitemap.xml", ""),
    ("Flunch", "https://recrutement.flunch.fr/sitemap.xml", ""),
    ("i-Run", "https://recrutement.i-run.fr/sitemap.xml", ""),
    ("E.Leclerc", "https://www.recrutement.leclerc/les-offres/", ""),
    ("O2", "https://www.o2recrute.fr/offres-emploi", ""),
    ("Monoprix", "https://recrutement.monoprix.fr/fr", ""),
    ("Brico Dépôt", "https://recrute.bricodepot.fr/jobs", ""),
    ("Grand Frais", "https://recrutement.grandfrais.com/", ""),
    ("Weldom", "https://rejoins.weldom.fr/jobs", ""),
    ("H&M", "https://jobs.smartrecruiters.com/HMGroup", ""),
    ("Cultura", "https://cultura.myworkdayjobs.com/fr-FR/Cultura", ""),
    ("Nike", "https://nike.wd1.myworkdayjobs.com/nke", ""),
    ("Hively Hospitality", "https://hively-hospitality.talentview.io/", ""),
    ("Groupe Éram", "https://recrutement.groupe-eram.com/sitemap.xml", ""),
    ("Aroma-Zone", "https://careers.aroma-zone.com/jobs", ""),
    ("Decathlon", "https://joinus.decathlon.fr/fr/sitemap.xml", ""),
    ("SMCP (Sandro / Maje / Fursac)", "https://jobs.smartrecruiters.com/SMCP", ""),
    ("Lapeyre", "https://jobs.smartrecruiters.com/Lapeyre", ""),
    ("Naturalia", "https://nousrejoindre.naturalia.fr/sitemap.xml", ""),
    ("Pandora", "https://careers.pandoragroup.com/sitemap-d59320e0-fr-fr.xml", ""),
    ("SNCF", "https://emploi.sncf.com/sitemap-jobs.xml", ""),
    ("Leroy Merlin", "https://recrute.leroymerlin.fr/sitemap-jobs.xml", ""),
    ("B-HIVE Group", "https://b-hive.group/__sitemap__/fr-FR.xml", ""),
    ("JOTT", "https://carrieres.jott.com", ""),
    ("Jules", "https://jules.talentview.io/", ""),
    ("Lacoste", "https://careers.lacoste.com/fr/sitemap.xml", ""),
    ("Kiabi", "https://jobs.smartrecruiters.com/Kiabi", ""),
    ("Boulanger", "https://jobs.smartrecruiters.com/Boulanger", ""),
    ("Sodexo", "https://jobs.smartrecruiters.com/Sodexo", ""),
    ("Accor", "https://jobs.smartrecruiters.com/Accor", ""),
    ("Action", "https://fr.action.jobs/sitemap-vacancies.xml", ""),
    ("Lidl", "https://emplois.lidl.fr/sitemap-jobs.xml", ""),
    ("Picard", "https://www.recrutement.picard.fr/", ""),
    ("Galeries Bartoux", "https://www.galeries-bartoux.com/en/jobs/", ""),
    ("Rougier & Plé", "https://www.rougier-ple.fr/content/10-nos-offres-d-emploi", ""),
    ("Ville & Métropole de Nice", "https://recrutement.nicecotedazur.org/front-jobs.html", "Nice"),
    ("Kave Home", "https://kavehome.teamtailor.com", ""),
    ("PVH (Tommy Hilfiger / Calvin Klein)", "https://pvh.wd1.myworkdayjobs.com/PVH_Careers", ""),
    ("Michael Kors", "https://capri.wd1.myworkdayjobs.com/Michael_Kors", ""),
    ("JD Sports", "https://jdsports.teamtailor.com", ""),
    ("Citya", "https://recrutement.citya.com/fr/sitemap.xml", ""),
    ("Actual", "https://www.actualgroup.com/__sitemap__/offres.xml", ""),
    ("CityOne", "https://cityone.fr/sitemap.xml", ""),
    ("Shiva", "https://www.shiva.fr/wp-content/uploads/sitemaps/sitemap-agences-offres-emploi.xml", ""),
    ("Le Mercato de l'Emploi", "https://mercato-emploi.com/", ""),
    ("Minor Hotels (Anantara / NH)", "https://jobs.smartrecruiters.com/MinorInternational", ""),
    ("Provalliance (Franck Provost / JLD)", "https://jobs.smartrecruiters.com/Provalliance", ""),
    ("Sisley", "https://jobs.smartrecruiters.com/Sisley", ""),
    ("Pierre & Vacances / Center Parcs", "https://careers.groupepvcp.com/fr/sitemap.xml", ""),
    ("Groupe Barrière", "https://www.barriere-recrute.com/offres-emploi-sitemap1.xml", ""),
    ("KFC", "https://kfcrecrute.talentview.io/", ""),
    ("Nocibé", "https://recrutement-nocibe.fr/front-jobs.html", ""),
    ("BUT", "https://recrute.but.fr/", ""),
    ("Conforama", "https://jobs.smartrecruiters.com/Conforama", ""),
    ("Maisons du Monde", "https://maisonsdumonde.wd3.myworkdayjobs.com/Site_carriere", ""),
    ("Castorama", "https://emploi.castorama.fr/job-sitemap.xml", ""),
    ("Vacances Bleues", "https://recrutement.vacancesbleues.fr/nos-offres-demploi/", ""),
    ("McDonald's", "https://www.mcdonalds-recrute.fr/offres-emploi-mcdonalds/", ""),
    ("Banana Moon", "https://www.talentdetection.com/banana-moon/53960-dpCIyhU93a/accueil", ""),
    ("Armée de l'Air et de l'Espace", "https://devenir-aviateur.gouv.fr/postuler/nos-postes-disponibles", ""),
    ("Fitness Park", "https://fitnesspark.teamtailor.com", ""),
    ("Horace", "https://horace.teamtailor.com", ""),
    ("Bleu Libellule", "https://bleulibellule.teamtailor.com", ""),
    ("EssilorLuxottica (Sunglass Hut)", "https://jobs.smartrecruiters.com/EssilorLuxottica", ""),
    ("Primark", "https://jobs.smartrecruiters.com/Primark", ""),
    ("Salomon", "https://jobs.smartrecruiters.com/Salomon", ""),
    ("Eric Bompard", "https://jobs.smartrecruiters.com/EricBompard", ""),
    ("Zadig & Voltaire", "https://jobs.smartrecruiters.com/ZadigEtVoltaire", ""),
    ("Faguo", "https://faguo.teamtailor.com", ""),
    ("Intersport (Teamtailor)", "https://intersport.teamtailor.com", ""),
    ("VF Corp (Vans / North Face / Timberland)", "https://vfc.wd5.myworkdayjobs.com/vfc_careers", ""),
    ("Oniverse (Calzedonia / Intimissimi)", "https://careers.oniverse.it/sitemap.xml", ""),
    ("Pokawa", "https://recrutement.pokawa.com/", ""),
    ("Au Bureau", "https://recrutement.aubureau.fr/", ""),
    ("Ciffréo Bona / Balitrand", "https://corporate.ciffreobona.fr/offres/", ""),
    ("Panorama Hospitality (Bocca Mar)", "https://nous-rejoindre.panorama.group", ""),
    ("Groupe Galeries Lafayette", "https://carrieres.groupegalerieslafayette.com", ""),
    ("Le Temps des Cerises", "https://letempsdescerises.nous-recrutons.fr/", ""),
    ("Subway", "https://subwayrecrute.recruitee.com/", ""),
    ("Courir", "https://jobs.smartrecruiters.com/Courir", ""),
    ("Mango", "https://mango.wd3.myworkdayjobs.com/fr-FR/Mango_Work_Your_Passion", ""),
    ("Boulangerie Ange", "https://boulangerie-ange.recruitee.com/", ""),
    ("MSC Cruises", "https://careers.msccruises.com/sitemap.xml", ""),
    ("Heytens", "https://heytens.recruitee.com/", ""),
    ("La Casa de las Carcasas", "https://lacasadelascarcasas.teamtailor.com", ""),
    ("Histoire d'Or", "https://rejoindre.histoiredor.com/offres-emploi/", ""),
    ("Centrakor", "https://www.centrakor.com/recrutement/", ""),
    ("Basic-Fit", "https://basicfit.wd103.myworkdayjobs.com/BasicFit_Career_Site_france", ""),
    ("Groupe Bertrand (Au Bureau / Hippopotamus / Léon / Volfoni)", "https://recrutement.bertrand-franchise.com", ""),
    ("Biocoop Jardin d'Eden", "https://www.biocoopjardindeden.fr/offres-d-emploi", "Nice"),
    ("Satoriz", "https://satoriz.fr/recrutement/", ""),
    ("Cerba HealthCare", "https://fr.jobs.cerbahealthcare.com/", ""),
    ("American Vintage", "https://careers.am-vintage.com/", ""),
    ("Marriott International", "https://careers.marriott.com/sitemap.xml", ""),
    ("MS Mode", "https://msmode.recruitee.com/", ""),
    ("FedEx", "https://careers.fedex.com/sitemap-c84076ce-fr-fr.xml", ""),
    ("Subdued", "https://careers.subdued.com/sitemap.xml", ""),
]


def _fetch_histoiredor(base: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape le portail WordPress Histoire d'Or (rejoindre.histoiredor.com/offres-emploi/)."""
    items: List[dict] = []
    seen: set = set()
    page = 1
    max_pages = 8
    while page <= max_pages:
        page_url = "https://rejoindre.histoiredor.com/offres-emploi/" if page == 1 else f"https://rejoindre.histoiredor.com/offres-emploi/page/{page}/"
        resp = _get(page_url)
        if not resp or not resp.ok:
            break
        soup = BeautifulSoup(resp.text, "html.parser")
        if page == 1:
            nums = [
                int(m.group(1))
                for a in soup.find_all("a", href=True)
                for m in [re.search(r"/page/(\d+)/", a["href"])]
                if m
            ]
            if nums:
                max_pages = min(20, max(nums))
        added = 0
        for a in soup.find_all("a", href=True):
            href = a["href"].strip()
            if "/offre-demploi/" not in href or href in seen:
                continue
            seen.add(href)
            card = a.find_parent("article") or a.parent.parent.parent
            raw_parts = [p.strip() for p in card.get_text(" | ", strip=True).split(" | ") if p.strip()] if card else []
            title = raw_parts[0] if raw_parts else a.get_text(" ", strip=True)
            loc = default_loc or "France"
            contract_txt = ""
            for part in raw_parts[1:]:
                if re.search(r"histoire\s*d['’]or\s*[–\-]", part, re.I):
                    loc = re.sub(r"^.*?histoire\s*d['’]or\s*[–\-]\s*", "", part, flags=re.I).strip() or loc
                elif re.search(r"\b(?:cdi|cdd|stage|alternance|int[eé]rim)\b", part, re.I):
                    contract_txt = part
            c_low = f"{title} {contract_txt}".lower()
            if "alternance" in c_low or "apprentissage" in c_low:
                contract = "alternance"
            elif "stage" in c_low:
                contract = "stage"
            elif "cdd" in c_low:
                contract = "cdd"
            else:
                contract = "cdi"
            items.append({
                "title": title,
                "company": name or "Histoire d'Or",
                "location": loc,
                "remote": "no",
                "contract": contract,
                "url": href,
                "source": "Carrière · Histoire d'Or",
                "summary": contract_txt,
            })
            added += 1
        if added == 0:
            break
        page += 1
    return items


def _fetch_galeries_bartoux(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres Galeries Bartoux (/en/jobs/)."""
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/en/jobs/'], a[href*='/fr/jobs/']"):
        href = urljoin(base_url, (a.get("href") or "").strip())
        if href.rstrip("/").endswith("/jobs") or href in seen:
            continue
        title = _text(a)
        if not title or len(title) < 4:
            continue
        seen.add(href)
        loc = default_loc or "France"
        loc_m = re.search(r"[–\-]\s*([A-ZÀ-Ÿa-zà-ÿ'’\- ]{2,35})$", title)
        if loc_m:
            loc = loc_m.group(1).strip()
        items.append({
            "title": title,
            "company": name or "Galeries Bartoux",
            "location": loc,
            "remote": "no",
            "contract": "cdi",
            "url": href,
            "source": f"Carrière · {name or 'Galeries Bartoux'}",
            "summary": "",
        })
    return items


def _fetch_rougier_ple(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres Rougier & Plé (/content/10-nos-offres-d-emploi)."""
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='indeed.com/viewjob']"):
        href = (a.get("href") or "").strip()
        if not href.startswith("http") or href in seen or "voir" not in _text(a).lower():
            continue
        seen.add(href)
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        parts = [p.strip() for p in card.get_text(" | ", strip=True).split(" | ") if p.strip()] if card else []
        parts = [p for p in parts if "voir" not in p.lower()]
        if not parts:
            continue
        title = parts[0]
        loc = parts[1] if len(parts) >= 2 else (default_loc or "France")
        contract_hint = parts[2] if len(parts) >= 3 else ""
        c_low = f"{title} {contract_hint}".lower()
        contract = "alternance" if "alternan" in c_low else ("stage" if "stage" in c_low else ("cdd" if "cdd" in c_low else "cdi"))
        items.append({
            "title": title,
            "company": name or "Rougier & Plé",
            "location": loc,
            "remote": "no",
            "contract": contract,
            "url": href,
            "source": f"Carrière · {name or 'Rougier & Plé'}",
            "summary": contract_hint,
        })
    return items


def _fetch_nice_cotedazur(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres Ville de Nice / Métropole Nice Côte d'Azur / CCAS."""
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='front-jobs-detail.html']"):
        href = urljoin(base_url, (a.get("href") or "").strip())
        if href in seen:
            continue
        title = _text(a)
        if not title or len(title) < 4:
            continue
        seen.add(href)
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        card_txt = _text(card) if card else ""
        c_low = f"{title} {card_txt}".lower()
        contract = "stage" if "stage" in c_low else ("alternance" if ("alternan" in c_low or "apprenti" in c_low) else ("cdd" if ("cdd" in c_low or "vacataire" in c_low or "contractuel" in c_low) else "fonctionnaire"))
        dl_m = re.search(r"Date limite\s*:\s*([0-9\-/]{8,10})", card_txt, re.I)
        summary = f"Date limite : {dl_m.group(1)}" if dl_m else ""
        items.append({
            "title": title,
            "company": name or "Métropole Nice Côte d'Azur",
            "location": default_loc or "Nice",
            "remote": "no",
            "contract": contract,
            "url": href,
            "source": "Carrière · Nice Côte d'Azur",
            "summary": summary,
        })
    return items


def _fetch_cityone(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres CityOne (/rejoignez-nous/) via cityone.fr/sitemap.xml."""
    sm_url = base_url if base_url.lower().endswith(".xml") else "https://cityone.fr/sitemap.xml"
    resp = _get(sm_url)
    if not resp:
        return []
    urls = [u.strip() for u in re.findall(r"<loc>\s*([^<]+?)\s*</loc>", resp.text) if "/rejoignez-nous/" in u]
    if not urls:
        return []
    target_locs = ("nice", "toulon", "saintes", "pons", "cannes", "antibes", "monaco", "hyeres", "var", "alpes-maritimes")
    prioritized = [u for u in urls if any(t in u.lower() for t in target_locs)] + [u for u in urls if not any(t in u.lower() for t in target_locs)]
    selected = prioritized[:25]
    pages = fetch_many_sync(selected, concurrency=6, timeout=10.0)
    items: List[dict] = []
    for u in selected:
        _st, _fu, html_txt = pages.get(u, (0, "", ""))
        if not html_txt or not isinstance(html_txt, str):
            continue
        soup = BeautifulSoup(html_txt, "html.parser")
        h1 = soup.select_one("h1")
        title = _text(h1) if h1 else ""
        if not title:
            continue
        loc = default_loc or "France"
        loc_m = re.search(r"[–\-]\s*([A-ZÀ-Ÿa-zà-ÿ'’\- ()]{2,40})$", title)
        if loc_m:
            loc = re.sub(r"\s*\([^)]*\)", "", loc_m.group(1)).strip()
        c_low = title.lower()
        contract = "stage" if "stage" in c_low else ("alternance" if "alternan" in c_low else ("cdd" if "cdd" in c_low else "cdi"))
        items.append({
            "title": title,
            "company": name or "CityOne",
            "location": loc,
            "remote": "no",
            "contract": contract,
            "url": u,
            "source": "Carrière · CityOne",
            "summary": "",
        })
    return items


def _fetch_shiva(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres locales Shiva via sitemap-agences-offres-emploi.xml."""
    sm_url = base_url if base_url.lower().endswith(".xml") else "https://www.shiva.fr/wp-content/uploads/sitemaps/sitemap-agences-offres-emploi.xml"
    resp = _get(sm_url)
    if not resp:
        return []
    urls = [u.strip() for u in re.findall(r"<loc>\s*([^<]+?)\s*</loc>", resp.text) if "/emploi-" in u]
    target_locs = ("nice", "toulon", "saintes", "pons", "cannes", "antibes", "cagnes", "hyeres", "la-seyne")
    selected = [u for u in urls if any(t in u.lower() for t in target_locs)][:20]
    if not selected:
        return []
    pages = fetch_many_sync(selected, concurrency=6, timeout=10.0)
    items: List[dict] = []
    for u in selected:
        _st, _fu, html_txt = pages.get(u, (0, "", ""))
        if not html_txt or not isinstance(html_txt, str):
            continue
        soup = BeautifulSoup(html_txt, "html.parser")
        h1 = soup.select_one("h1")
        raw_h1 = _text(h1) if h1 else ""
        if not raw_h1:
            continue
        title = re.sub(r"^Offre\s+d['’]Emploi\s*:\s*", "", raw_h1, flags=re.I).strip()
        loc = default_loc or "France"
        loc_m = re.search(r"\b[àa]\s+([A-ZÀ-Ÿa-zà-ÿ'’\- ]+?)(?:\s*\((\d{5})\))?$", title)
        if loc_m:
            city_part = loc_m.group(1).strip()
            cp_part = loc_m.group(2) or ""
            loc = f"{cp_part} {city_part}".strip() if cp_part else city_part
        items.append({
            "title": title,
            "company": name or "Shiva",
            "location": loc,
            "remote": "no",
            "contract": "cdi",
            "url": u,
            "source": "Carrière · Shiva",
            "summary": "",
        })
    return items


def _fetch_mercato_wp(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres locales Le Mercato de l'Emploi via l'API REST WordPress /wp-json/wp/v2/annonce."""
    cities = [default_loc] if default_loc else ["Nice", "Toulon", "Saintes"]
    items: List[dict] = []
    seen = set()
    for city in cities:
        try:
            r = _get(f"https://mercato-emploi.com/wp-json/wp/v2/annonce?search={quote(city)}&per_page=20")
            if not r:
                continue
            data = r.json()
            if not isinstance(data, list):
                continue
            for post in data:
                link = (post.get("link") or "").strip()
                if not link or link in seen:
                    continue
                seen.add(link)
                title = html.unescape(re.sub(r"<[^>]+>", " ", (post.get("title") or {}).get("rendered") or "")).strip()
                if not title:
                    continue
                content_html = (post.get("content") or {}).get("rendered") or ""
                content_txt = html.unescape(re.sub(r"<[^>]+>", " ", content_html))
                content_txt = re.sub(r"\s+", " ", content_txt).strip()
                items.append({
                    "title": title,
                    "company": name or "Le Mercato de l'Emploi",
                    "location": city,
                    "remote": "no",
                    "contract": "cdi",
                    "url": link,
                    "source": "Mercato de l'Emploi",
                    "published": str(post.get("date") or "")[:10],
                    "summary": content_txt[:220],
                    "details_snippet": content_txt[:5000],
                })
        except Exception:
            continue
    return items


def _fetch_mcdonalds(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres restaurants McDonald's France depuis mcdonalds-recrute.fr."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    queries = [default_loc] if (default_loc and default_loc.lower() not in ("france", "toute la france")) else [""]
    if default_loc and "saintes" in default_loc.lower():
        queries.append("Pons")
    job_urls: List[str] = []
    seen = set()
    for q_loc in queries:
        search_url = (
            f"https://www.mcdonalds-recrute.fr/offres-emploi-mcdonalds/?s={quote(q_loc)}"
            if q_loc
            else "https://www.mcdonalds-recrute.fr/offres-emploi-mcdonalds/"
        )
        resp = _get(search_url)
        if not resp:
            continue
        soup = BeautifulSoup(resp.text, "html.parser")
        for a in soup.select("a[href*='/offres-emploi-mcdonalds/']"):
            href = urljoin("https://www.mcdonalds-recrute.fr", (a.get("href") or "").strip())
            if href.rstrip("/") == "https://www.mcdonalds-recrute.fr/offres-emploi-mcdonalds" or href in seen:
                continue
            seen.add(href)
            job_urls.append(href)
    if not job_urls:
        return []
    pages = fetch_many_sync(job_urls[:20], concurrency=6, timeout=10.0)
    items: List[dict] = []
    for u in job_urls[:20]:
        _st, _final_u, html_txt = pages.get(u, (0, "", ""))
        if not html_txt or not isinstance(html_txt, str):
            continue
        js = BeautifulSoup(html_txt, "html.parser")
        h1 = js.select_one("h1")
        title = _text(h1) if h1 else ""
        if not title:
            continue
        body_txt = _text(js.select_one("main, article, .entry-content")) or _text(js)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", body_txt)
        if m_loc:
            loc = re.sub(r"\s+Voir l['’]itin[eé]raire.*$", "", m_loc.group(1), flags=re.I).strip()
        detected = detect_contract(title, body_txt[:1500], "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, u, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = body_txt.lower()[:2000]
        item["details_snippet"] = body_txt[:6000]
        items.append(item)
    return items


def _fetch_talentdetection(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres d'un portail TalentDetection (ex. Banana Moon)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/fr-fr/emplois/']"):
        href = urljoin(base_url, (a.get("href") or "").strip())
        if not href or href in seen:
            continue
        title = _text(a)
        if not title or len(title) < 4:
            continue
        seen.add(href)
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        card_txt = _text(card) if card else title
        loc = default_loc or "Monaco / Nice"
        m_loc = re.search(r"\b(Monaco|Nice|Paris|Lyon|Marseille|Cannes|Antibes|[A-ZÀ-Ÿ][a-zà-ÿ\-]+\s*-\s*\d{2,5})\b", card_txt)
        if m_loc:
            loc = m_loc.group(1).strip()
        detected = detect_contract(title, card_txt, "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = card_txt.lower()[:2000]
        item["details_snippet"] = card_txt[:2000]
        items.append(item)
    return items


def _fetch_picard_wp(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres Picard Surgelés via l'API WordPress /wp-json/wp/v2/posts."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://www.recrutement.picard.fr/wp-json/wp/v2/posts?per_page=30")
    if not resp:
        return []
    try:
        posts = resp.json()
    except Exception:
        return []
    if not isinstance(posts, list):
        return []
    items: List[dict] = []
    for p in posts:
        if not isinstance(p, dict):
            continue
        title = html.unescape(BeautifulSoup((p.get("title") or {}).get("rendered") or "", "html.parser").get_text(" ", strip=True)).strip()
        href = (p.get("link") or "").strip()
        if not title or not href or "candidature spontanée" in title.lower():
            continue
        content_html = (p.get("content") or {}).get("rendered") or ""
        body_txt = BeautifulSoup(content_html, "html.parser").get_text(" ", strip=True)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", body_txt)
        if m_loc:
            loc = m_loc.group(1).strip()
        detected = detect_contract(title, body_txt[:1500], "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected, published=(p.get("date") or "")[:10] or None)
        item["details"] = body_txt.lower()[:2000]
        item["details_snippet"] = body_txt[:4000]
        items.append(item)
    return items


def _fetch_nocibe(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres Nocibé depuis recrutement-nocibe.fr/front-jobs.html."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://recrutement-nocibe.fr/front-jobs.html")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='front-jobs-detail.html']"):
        href = urljoin("https://recrutement-nocibe.fr/", (a.get("href") or "").strip())
        if not href or href in seen:
            continue
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        card_txt = _text(card) if card else _text(a)
        title_el = card.select_one("h2, h3, h4, .job-title, strong") if card else None
        title = _text(title_el) if title_el else _text(a)
        if not title or len(title) < 4 or title.lower() in ("voir l'offre", "postuler", "détails"):
            title = card_txt.split(" - ")[0].strip()[:100]
        if not title or len(title) < 4:
            continue
        seen.add(href)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{2,5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", card_txt)
        if m_loc:
            loc = m_loc.group(1).strip()
        detected = detect_contract(title, card_txt, "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = card_txt.lower()[:2000]
        item["details_snippet"] = card_txt[:2000]
        items.append(item)
    return items


def _fetch_but(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres BUT France depuis recrute.but.fr via curl_cffi."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    try:
        from curl_cffi import requests as cffi_req
    except ImportError:
        return []

    def _cffi_get(u: str) -> str:
        try:
            r = cffi_req.get(u, impersonate="chrome", timeout=12)
            return r.text if r.status_code == 200 else ""
        except Exception:
            return ""

    city_slug = re.sub(r"[^a-z0-9]+", "-", (default_loc or "").lower()).strip("-")
    urls_to_try = []
    if city_slug and city_slug not in ("france", "toute-la-france"):
        urls_to_try.append(f"https://recrute.but.fr/ville/{city_slug}/")
        if city_slug == "nice":
            urls_to_try.append("https://recrute.but.fr/ville/antibes/")
    urls_to_try.append("https://recrute.but.fr/")

    offer_links: List[str] = []
    seen_links = set()
    for page_u in urls_to_try:
        html_txt = _cffi_get(page_u)
        if not html_txt:
            continue
        soup = BeautifulSoup(html_txt, "html.parser")
        for a in soup.select("a[href*='/offres/']"):
            href = urljoin("https://recrute.but.fr", (a.get("href") or "").strip())
            if href not in seen_links:
                seen_links.add(href)
                offer_links.append(href)
        if offer_links and page_u != "https://recrute.but.fr/":
            break

    pages: Dict[str, str] = {}
    if offer_links:
        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = {pool.submit(_cffi_get, u): u for u in offer_links[:15]}
            for fut in as_completed(futs):
                u = futs[fut]
                try:
                    pages[u] = fut.result() or ""
                except Exception:
                    pages[u] = ""

    items: List[dict] = []
    for u in offer_links[:15]:
        body = pages.get(u, "")
        if not body:
            continue
        js = BeautifulSoup(body, "html.parser")
        h1 = js.select_one("h1")
        title = _text(h1) if h1 else ""
        if not title:
            continue
        txt = _text(js.select_one("main, article")) or _text(js)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", txt)
        if m_loc:
            loc = re.sub(r"\s+(?:Pourquoi\s+nous|Voir\s+l['’]itin[eé]raire).*$", "", m_loc.group(1), flags=re.I).strip()
        detected = detect_contract(title, txt[:1500], "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, u, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = txt.lower()[:2000]
        item["details_snippet"] = txt[:6000]
        items.append(item)
    return items


def _fetch_vacances_bleues(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres Vacances Bleues depuis recrutement.vacancesbleues.fr/nos-offres-demploi/."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://recrutement.vacancesbleues.fr/nos-offres-demploi/")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    by_url: Dict[str, List[str]] = {}
    for a in soup.select("a[href*='/nos-offres-demploi/']"):
        href = urljoin("https://recrutement.vacancesbleues.fr", (a.get("href") or "").strip())
        if href.rstrip("/") == "https://recrutement.vacancesbleues.fr/nos-offres-demploi" or "/category" in href:
            continue
        txt = _text(a)
        if txt:
            by_url.setdefault(href, []).append(txt)
    items: List[dict] = []
    for href, parts in by_url.items():
        title = parts[0] if parts else ""
        if not title or len(title) < 4:
            continue
        loc = parts[1] if len(parts) > 1 else (default_loc or "France")
        detected = detect_contract(title, " ".join(parts), "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = " ".join(parts).lower()[:2000]
        item["details_snippet"] = " · ".join(parts)[:2000]
        items.append(item)
    return items


def _fetch_devenir_aviateur(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les postes disponibles de l'Armée de l'Air et de l'Espace."""
    if kind not in ("cdi", "local"):
        return []
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/postes/']"):
        href = urljoin("https://devenir-aviateur.gouv.fr", (a.get("href") or "").strip())
        if not href or href in seen:
            continue
        raw_txt = _text(a)
        title = re.split(r"\s+Poste\s+n[°o]\s*", raw_txt, maxsplit=1, flags=re.I)[0].strip()
        if not title or len(title) < 4:
            continue
        seen.add(href)
        item = _mission(title, href, f"Carrière · {company}", company=company, location=default_loc or "France", contract="cdi")
        item["details"] = raw_txt.lower()[:2000]
        item["details_snippet"] = raw_txt[:2000]
        items.append(item)
    return items


def _fetch_wp_job_manager(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape générique des widgets WordPress WP Job Manager via /jm-ajax/get_listings/."""
    parsed = urlparse(base_url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    ajax_url = f"{origin}/jm-ajax/get_listings/"
    items: List[dict] = []
    seen: set = set()
    page = 1
    max_pages = 10
    while page <= max_pages:
        try:
            r = _http_session().post(
                ajax_url,
                data={"per_page": 50, "page": page, "show_pagination": "false"},
                headers={"User-Agent": "Mozilla/5.0", "X-Requested-With": "XMLHttpRequest"},
                timeout=12,
            )
            if not r.ok:
                break
            payload = r.json()
        except Exception:
            break
        if page == 1 and payload.get("max_num_pages"):
            try:
                max_pages = min(20, int(payload["max_num_pages"]))
            except Exception:
                pass
        html_chunk = payload.get("html") or ""
        if not html_chunk:
            break
        soup = BeautifulSoup(html_chunk, "html.parser")
        lis = soup.select("li.job_listing")
        if not lis:
            break
        for li in lis:
            a = li.select_one("a[href]")
            if not a:
                continue
            href = urljoin(origin, (a.get("href") or "").strip())
            if not href or href in seen:
                continue
            seen.add(href)
            parts = [p.strip() for p in li.get_text(" | ", strip=True).split(" | ") if p.strip()]
            title_el = li.select_one("h3, h4, .position h3, .position")
            title = _text(title_el) if title_el else (parts[0] if parts else _text(a))
            loc_el = li.select_one(".location")
            loc = _text(loc_el) if loc_el else (parts[1] if len(parts) > 1 else default_loc or "France")
            type_el = li.select_one(".job-type, .meta .job-type")
            c_txt = _text(type_el) if type_el else " ".join(parts)
            contract = detect_contract(title, c_txt, "cdi")
            if kind in ("cdi", "cdd", "freelance") and contract != kind:
                continue
            item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=contract)
            lat = (li.get("data-latitude") or "").strip()
            lon = (li.get("data-longitude") or "").strip()
            if lat and lon:
                try:
                    item["latitude"] = float(lat)
                    item["longitude"] = float(lon)
                except Exception:
                    pass
            items.append(item)
        page += 1
    return items


def _fetch_cleverconnect_sitemap(base_url: str, company: str, default_loc: str, kind: str, max_urls: int = 250) -> List[dict]:
    """Scrape générique des portails CleverConnect (Next.js) via /sitemap-jobs.xml + JobPosting JSON-LD."""
    parsed = urlparse(base_url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    sm_resp = _get(f"{origin}/sitemap-jobs.xml")
    if not sm_resp or not sm_resp.ok:
        return []
    urls = re.findall(r"<loc>([^<]+)</loc>", sm_resp.text)
    if not urls:
        return []
    urls = urls[:max_urls]
    out: List[dict] = []
    seen: set = set()

    def _one(u: str) -> List[dict]:
        r = _get(u)
        if not r or not r.ok:
            return []
        return _extract_jsonld_jobs(BeautifulSoup(r.text, "html.parser"), r.url, company, default_loc, kind)

    with ThreadPoolExecutor(max_workers=24) as pool:
        futs = [pool.submit(_one, u) for u in urls]
        for f in as_completed(futs):
            try:
                for it in f.result() or []:
                    u = it.get("url")
                    if u and u not in seen:
                        seen.add(u)
                        out.append(it)
            except Exception:
                continue
    return out


def _fetch_centrakor(base: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape le portail recrutement Centrakor (centrakor.com/recrutement/)."""
    items: List[dict] = []
    seen: set = set()
    page = 1
    max_pages = 8
    while page <= max_pages:
        page_url = "https://www.centrakor.com/recrutement/" if page == 1 else f"https://www.centrakor.com/recrutement/?page={page}"
        resp = _get(page_url)
        if not resp or not resp.ok:
            break
        soup = BeautifulSoup(resp.text, "html.parser")
        if page == 1:
            nums = [
                int(m.group(1))
                for a in soup.find_all("a", href=True)
                for m in [re.search(r"[?&]page=(\d+)", a["href"])]
                if m
            ]
            if nums:
                max_pages = min(20, max(nums))
        added = 0
        for a in soup.find_all("a", href=True):
            href = a["href"].strip()
            if "/recrutement/offre/" not in href:
                continue
            full_url = urljoin("https://www.centrakor.com", href)
            if full_url in seen:
                continue
            seen.add(full_url)
            card = a.find_parent(["article", "li", "div"])
            if card and len(card.get_text(strip=True)) < 30:
                card = card.parent
            parts = [p.strip() for p in card.get_text(" | ", strip=True).split(" | ") if p.strip()] if card else []
            title = parts[0] if parts else a.get_text(" ", strip=True)
            contract_txt = ""
            loc = default_loc or "France"
            start_txt = ""
            for idx, part in enumerate(parts):
                low = part.lower()
                nxt = parts[idx + 1] if idx + 1 < len(parts) else ""
                if "type de contrat" in low and nxt:
                    contract_txt = nxt
                elif low == "lieu" and nxt:
                    loc = nxt
                elif "date de début" in low and nxt:
                    start_txt = nxt
            c_low = f"{title} {contract_txt}".lower()
            if "alternance" in c_low or "apprentissage" in c_low:
                contract = "alternance"
            elif "stage" in c_low:
                contract = "stage"
            elif "cdd" in c_low or "durée déterminée" in c_low:
                contract = "cdd"
            else:
                contract = "cdi"
            summary = " · ".join(p for p in [contract_txt, f"Début : {start_txt}" if start_txt else ""] if p)
            items.append({
                "title": title,
                "company": name or "Centrakor",
                "location": loc,
                "remote": "no",
                "contract": contract,
                "url": full_url,
                "source": "Carrière · Centrakor",
                "summary": summary,
            })
            added += 1
        if added == 0:
            break
        page += 1
    return items


def _fetch_galeries_bartoux(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres Galeries Bartoux (/en/jobs/)."""
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/en/jobs/'], a[href*='/fr/jobs/']"):
        href = urljoin(base_url, (a.get("href") or "").strip())
        if href.rstrip("/").endswith("/jobs") or href in seen:
            continue
        title = _text(a)
        if not title or len(title) < 4:
            continue
        seen.add(href)
        loc = default_loc or "France"
        loc_m = re.search(r"[–\-]\s*([A-ZÀ-Ÿa-zà-ÿ'’\- ]{2,35})$", title)
        if loc_m:
            loc = loc_m.group(1).strip()
        items.append({
            "title": title,
            "company": name or "Galeries Bartoux",
            "location": loc,
            "remote": "no",
            "contract": "cdi",
            "url": href,
            "source": f"Carrière · {name or 'Galeries Bartoux'}",
            "summary": "",
        })
    return items


def _fetch_rougier_ple(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres Rougier & Plé (/content/10-nos-offres-d-emploi)."""
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='indeed.com/viewjob']"):
        href = (a.get("href") or "").strip()
        if not href.startswith("http") or href in seen or "voir" not in _text(a).lower():
            continue
        seen.add(href)
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        parts = [p.strip() for p in card.get_text(" | ", strip=True).split(" | ") if p.strip()] if card else []
        parts = [p for p in parts if "voir" not in p.lower()]
        if not parts:
            continue
        title = parts[0]
        loc = parts[1] if len(parts) >= 2 else (default_loc or "France")
        contract_hint = parts[2] if len(parts) >= 3 else ""
        c_low = f"{title} {contract_hint}".lower()
        contract = "alternance" if "alternan" in c_low else ("stage" if "stage" in c_low else ("cdd" if "cdd" in c_low else "cdi"))
        items.append({
            "title": title,
            "company": name or "Rougier & Plé",
            "location": loc,
            "remote": "no",
            "contract": contract,
            "url": href,
            "source": f"Carrière · {name or 'Rougier & Plé'}",
            "summary": contract_hint,
        })
    return items


def _fetch_nice_cotedazur(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres Ville de Nice / Métropole Nice Côte d'Azur / CCAS."""
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='front-jobs-detail.html']"):
        href = urljoin(base_url, (a.get("href") or "").strip())
        if href in seen:
            continue
        title = _text(a)
        if not title or len(title) < 4:
            continue
        seen.add(href)
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        card_txt = _text(card) if card else ""
        c_low = f"{title} {card_txt}".lower()
        contract = "stage" if "stage" in c_low else ("alternance" if ("alternan" in c_low or "apprenti" in c_low) else ("cdd" if ("cdd" in c_low or "vacataire" in c_low or "contractuel" in c_low) else "fonctionnaire"))
        dl_m = re.search(r"Date limite\s*:\s*([0-9\-/]{8,10})", card_txt, re.I)
        summary = f"Date limite : {dl_m.group(1)}" if dl_m else ""
        items.append({
            "title": title,
            "company": name or "Métropole Nice Côte d'Azur",
            "location": default_loc or "Nice",
            "remote": "no",
            "contract": contract,
            "url": href,
            "source": "Carrière · Nice Côte d'Azur",
            "summary": summary,
        })
    return items


def _fetch_cityone(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres CityOne (/rejoignez-nous/) via cityone.fr/sitemap.xml."""
    sm_url = base_url if base_url.lower().endswith(".xml") else "https://cityone.fr/sitemap.xml"
    resp = _get(sm_url)
    if not resp:
        return []
    urls = [u.strip() for u in re.findall(r"<loc>\s*([^<]+?)\s*</loc>", resp.text) if "/rejoignez-nous/" in u]
    if not urls:
        return []
    target_locs = ("nice", "toulon", "saintes", "pons", "cannes", "antibes", "monaco", "hyeres", "var", "alpes-maritimes")
    prioritized = [u for u in urls if any(t in u.lower() for t in target_locs)] + [u for u in urls if not any(t in u.lower() for t in target_locs)]
    selected = prioritized[:25]
    pages = fetch_many_sync(selected, concurrency=6, timeout=10.0)
    items: List[dict] = []
    for u in selected:
        _st, _fu, html_txt = pages.get(u, (0, "", ""))
        if not html_txt or not isinstance(html_txt, str):
            continue
        soup = BeautifulSoup(html_txt, "html.parser")
        h1 = soup.select_one("h1")
        title = _text(h1) if h1 else ""
        if not title:
            continue
        loc = default_loc or "France"
        loc_m = re.search(r"[–\-]\s*([A-ZÀ-Ÿa-zà-ÿ'’\- ()]{2,40})$", title)
        if loc_m:
            loc = re.sub(r"\s*\([^)]*\)", "", loc_m.group(1)).strip()
        c_low = title.lower()
        contract = "stage" if "stage" in c_low else ("alternance" if "alternan" in c_low else ("cdd" if "cdd" in c_low else "cdi"))
        items.append({
            "title": title,
            "company": name or "CityOne",
            "location": loc,
            "remote": "no",
            "contract": contract,
            "url": u,
            "source": "Carrière · CityOne",
            "summary": "",
        })
    return items


def _fetch_shiva(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres locales Shiva via sitemap-agences-offres-emploi.xml."""
    sm_url = base_url if base_url.lower().endswith(".xml") else "https://www.shiva.fr/wp-content/uploads/sitemaps/sitemap-agences-offres-emploi.xml"
    resp = _get(sm_url)
    if not resp:
        return []
    urls = [u.strip() for u in re.findall(r"<loc>\s*([^<]+?)\s*</loc>", resp.text) if "/emploi-" in u]
    target_locs = ("nice", "toulon", "saintes", "pons", "cannes", "antibes", "cagnes", "hyeres", "la-seyne")
    selected = [u for u in urls if any(t in u.lower() for t in target_locs)][:20]
    if not selected:
        return []
    pages = fetch_many_sync(selected, concurrency=6, timeout=10.0)
    items: List[dict] = []
    for u in selected:
        _st, _fu, html_txt = pages.get(u, (0, "", ""))
        if not html_txt or not isinstance(html_txt, str):
            continue
        soup = BeautifulSoup(html_txt, "html.parser")
        h1 = soup.select_one("h1")
        raw_h1 = _text(h1) if h1 else ""
        if not raw_h1:
            continue
        title = re.sub(r"^Offre\s+d['’]Emploi\s*:\s*", "", raw_h1, flags=re.I).strip()
        loc = default_loc or "France"
        loc_m = re.search(r"\b[àa]\s+([A-ZÀ-Ÿa-zà-ÿ'’\- ]+?)(?:\s*\((\d{5})\))?$", title)
        if loc_m:
            city_part = loc_m.group(1).strip()
            cp_part = loc_m.group(2) or ""
            loc = f"{cp_part} {city_part}".strip() if cp_part else city_part
        items.append({
            "title": title,
            "company": name or "Shiva",
            "location": loc,
            "remote": "no",
            "contract": "cdi",
            "url": u,
            "source": "Carrière · Shiva",
            "summary": "",
        })
    return items


def _fetch_mercato_wp(base_url: str, name: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape les offres locales Le Mercato de l'Emploi via l'API REST WordPress /wp-json/wp/v2/annonce."""
    cities = [default_loc] if default_loc else ["Nice", "Toulon", "Saintes"]
    items: List[dict] = []
    seen = set()
    for city in cities:
        try:
            r = _get(f"https://mercato-emploi.com/wp-json/wp/v2/annonce?search={quote(city)}&per_page=20")
            if not r:
                continue
            data = r.json()
            if not isinstance(data, list):
                continue
            for post in data:
                link = (post.get("link") or "").strip()
                if not link or link in seen:
                    continue
                seen.add(link)
                title = html.unescape(re.sub(r"<[^>]+>", " ", (post.get("title") or {}).get("rendered") or "")).strip()
                if not title:
                    continue
                content_html = (post.get("content") or {}).get("rendered") or ""
                content_txt = html.unescape(re.sub(r"<[^>]+>", " ", content_html))
                content_txt = re.sub(r"\s+", " ", content_txt).strip()
                items.append({
                    "title": title,
                    "company": name or "Le Mercato de l'Emploi",
                    "location": city,
                    "remote": "no",
                    "contract": "cdi",
                    "url": link,
                    "source": "Mercato de l'Emploi",
                    "published": str(post.get("date") or "")[:10],
                    "summary": content_txt[:220],
                    "details_snippet": content_txt[:5000],
                })
        except Exception:
            continue
    return items


def _fetch_mcdonalds(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres restaurants McDonald's France depuis mcdonalds-recrute.fr."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    queries = [default_loc] if (default_loc and default_loc.lower() not in ("france", "toute la france")) else [""]
    if default_loc and "saintes" in default_loc.lower():
        queries.append("Pons")
    job_urls: List[str] = []
    seen = set()
    for q_loc in queries:
        search_url = (
            f"https://www.mcdonalds-recrute.fr/offres-emploi-mcdonalds/?s={quote(q_loc)}"
            if q_loc
            else "https://www.mcdonalds-recrute.fr/offres-emploi-mcdonalds/"
        )
        resp = _get(search_url)
        if not resp:
            continue
        soup = BeautifulSoup(resp.text, "html.parser")
        for a in soup.select("a[href*='/offres-emploi-mcdonalds/']"):
            href = urljoin("https://www.mcdonalds-recrute.fr", (a.get("href") or "").strip())
            if href.rstrip("/") == "https://www.mcdonalds-recrute.fr/offres-emploi-mcdonalds" or href in seen:
                continue
            seen.add(href)
            job_urls.append(href)
    if not job_urls:
        return []
    pages = fetch_many_sync(job_urls[:20], concurrency=6, timeout=10.0)
    items: List[dict] = []
    for u in job_urls[:20]:
        _st, _final_u, html_txt = pages.get(u, (0, "", ""))
        if not html_txt or not isinstance(html_txt, str):
            continue
        js = BeautifulSoup(html_txt, "html.parser")
        h1 = js.select_one("h1")
        title = _text(h1) if h1 else ""
        if not title:
            continue
        body_txt = _text(js.select_one("main, article, .entry-content")) or _text(js)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", body_txt)
        if m_loc:
            loc = re.sub(r"\s+Voir l['’]itin[eé]raire.*$", "", m_loc.group(1), flags=re.I).strip()
        detected = detect_contract(title, body_txt[:1500], "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, u, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = body_txt.lower()[:2000]
        item["details_snippet"] = body_txt[:6000]
        items.append(item)
    return items


def _fetch_talentdetection(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres d'un portail TalentDetection (ex. Banana Moon)."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/fr-fr/emplois/']"):
        href = urljoin(base_url, (a.get("href") or "").strip())
        if not href or href in seen:
            continue
        title = _text(a)
        if not title or len(title) < 4:
            continue
        seen.add(href)
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        card_txt = _text(card) if card else title
        loc = default_loc or "Monaco / Nice"
        m_loc = re.search(r"\b(Monaco|Nice|Paris|Lyon|Marseille|Cannes|Antibes|[A-ZÀ-Ÿ][a-zà-ÿ\-]+\s*-\s*\d{2,5})\b", card_txt)
        if m_loc:
            loc = m_loc.group(1).strip()
        detected = detect_contract(title, card_txt, "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = card_txt.lower()[:2000]
        item["details_snippet"] = card_txt[:2000]
        items.append(item)
    return items


def _fetch_picard_wp(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres Picard Surgelés via l'API WordPress /wp-json/wp/v2/posts."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://www.recrutement.picard.fr/wp-json/wp/v2/posts?per_page=30")
    if not resp:
        return []
    try:
        posts = resp.json()
    except Exception:
        return []
    if not isinstance(posts, list):
        return []
    items: List[dict] = []
    for p in posts:
        if not isinstance(p, dict):
            continue
        title = html.unescape(BeautifulSoup((p.get("title") or {}).get("rendered") or "", "html.parser").get_text(" ", strip=True)).strip()
        href = (p.get("link") or "").strip()
        if not title or not href or "candidature spontanée" in title.lower():
            continue
        content_html = (p.get("content") or {}).get("rendered") or ""
        body_txt = BeautifulSoup(content_html, "html.parser").get_text(" ", strip=True)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", body_txt)
        if m_loc:
            loc = m_loc.group(1).strip()
        detected = detect_contract(title, body_txt[:1500], "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected, published=(p.get("date") or "")[:10] or None)
        item["details"] = body_txt.lower()[:2000]
        item["details_snippet"] = body_txt[:4000]
        items.append(item)
    return items


def _fetch_nocibe(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres Nocibé depuis recrutement-nocibe.fr/front-jobs.html."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://recrutement-nocibe.fr/front-jobs.html")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='front-jobs-detail.html']"):
        href = urljoin("https://recrutement-nocibe.fr/", (a.get("href") or "").strip())
        if not href or href in seen:
            continue
        card = a.parent.parent if (a.parent and a.parent.parent) else a.parent
        card_txt = _text(card) if card else _text(a)
        title_el = card.select_one("h2, h3, h4, .job-title, strong") if card else None
        title = _text(title_el) if title_el else _text(a)
        if not title or len(title) < 4 or title.lower() in ("voir l'offre", "postuler", "détails"):
            title = card_txt.split(" - ")[0].strip()[:100]
        if not title or len(title) < 4:
            continue
        seen.add(href)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{2,5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", card_txt)
        if m_loc:
            loc = m_loc.group(1).strip()
        detected = detect_contract(title, card_txt, "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = card_txt.lower()[:2000]
        item["details_snippet"] = card_txt[:2000]
        items.append(item)
    return items


def _fetch_but(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres BUT France depuis recrute.but.fr via curl_cffi."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    try:
        from curl_cffi import requests as cffi_req
    except ImportError:
        return []

    def _cffi_get(u: str) -> str:
        try:
            r = cffi_req.get(u, impersonate="chrome", timeout=12)
            return r.text if r.status_code == 200 else ""
        except Exception:
            return ""

    city_slug = re.sub(r"[^a-z0-9]+", "-", (default_loc or "").lower()).strip("-")
    urls_to_try = []
    if city_slug and city_slug not in ("france", "toute-la-france"):
        urls_to_try.append(f"https://recrute.but.fr/ville/{city_slug}/")
        if city_slug == "nice":
            urls_to_try.append("https://recrute.but.fr/ville/antibes/")
    urls_to_try.append("https://recrute.but.fr/")

    offer_links: List[str] = []
    seen_links = set()
    for page_u in urls_to_try:
        html_txt = _cffi_get(page_u)
        if not html_txt:
            continue
        soup = BeautifulSoup(html_txt, "html.parser")
        for a in soup.select("a[href*='/offres/']"):
            href = urljoin("https://recrute.but.fr", (a.get("href") or "").strip())
            if href not in seen_links:
                seen_links.add(href)
                offer_links.append(href)
        if offer_links and page_u != "https://recrute.but.fr/":
            break

    pages: Dict[str, str] = {}
    if offer_links:
        with ThreadPoolExecutor(max_workers=6) as pool:
            futs = {pool.submit(_cffi_get, u): u for u in offer_links[:15]}
            for fut in as_completed(futs):
                u = futs[fut]
                try:
                    pages[u] = fut.result() or ""
                except Exception:
                    pages[u] = ""

    items: List[dict] = []
    for u in offer_links[:15]:
        body = pages.get(u, "")
        if not body:
            continue
        js = BeautifulSoup(body, "html.parser")
        h1 = js.select_one("h1")
        title = _text(h1) if h1 else ""
        if not title:
            continue
        txt = _text(js.select_one("main, article")) or _text(js)
        loc = default_loc or "France"
        m_loc = re.search(r"\b(\d{5}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ'’\-\s]{2,30})\b", txt)
        if m_loc:
            loc = re.sub(r"\s+(?:Pourquoi\s+nous|Voir\s+l['’]itin[eé]raire).*$", "", m_loc.group(1), flags=re.I).strip()
        detected = detect_contract(title, txt[:1500], "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, u, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = txt.lower()[:2000]
        item["details_snippet"] = txt[:6000]
        items.append(item)
    return items


def _fetch_vacances_bleues(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les offres Vacances Bleues depuis recrutement.vacancesbleues.fr/nos-offres-demploi/."""
    if kind not in ("cdi", "cdd", "local"):
        return []
    resp = _get("https://recrutement.vacancesbleues.fr/nos-offres-demploi/")
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    by_url: Dict[str, List[str]] = {}
    for a in soup.select("a[href*='/nos-offres-demploi/']"):
        href = urljoin("https://recrutement.vacancesbleues.fr", (a.get("href") or "").strip())
        if href.rstrip("/") == "https://recrutement.vacancesbleues.fr/nos-offres-demploi" or "/category" in href:
            continue
        txt = _text(a)
        if txt:
            by_url.setdefault(href, []).append(txt)
    items: List[dict] = []
    for href, parts in by_url.items():
        title = parts[0] if parts else ""
        if not title or len(title) < 4:
            continue
        loc = parts[1] if len(parts) > 1 else (default_loc or "France")
        detected = detect_contract(title, " ".join(parts), "cdi")
        if kind in ("cdi", "cdd") and detected != kind:
            continue
        item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=detected)
        item["details"] = " ".join(parts).lower()[:2000]
        item["details_snippet"] = " · ".join(parts)[:2000]
        items.append(item)
    return items


def _fetch_devenir_aviateur(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Récupère les postes disponibles de l'Armée de l'Air et de l'Espace."""
    if kind not in ("cdi", "local"):
        return []
    resp = _get(base_url)
    if not resp:
        return []
    soup = BeautifulSoup(resp.text, "html.parser")
    items: List[dict] = []
    seen = set()
    for a in soup.select("a[href*='/postes/']"):
        href = urljoin("https://devenir-aviateur.gouv.fr", (a.get("href") or "").strip())
        if not href or href in seen:
            continue
        raw_txt = _text(a)
        title = re.split(r"\s+Poste\s+n[°o]\s*", raw_txt, maxsplit=1, flags=re.I)[0].strip()
        if not title or len(title) < 4:
            continue
        seen.add(href)
        item = _mission(title, href, f"Carrière · {company}", company=company, location=default_loc or "France", contract="cdi")
        item["details"] = raw_txt.lower()[:2000]
        item["details_snippet"] = raw_txt[:2000]
        items.append(item)
    return items


def _fetch_wp_job_manager(base_url: str, company: str, default_loc: str, kind: str) -> List[dict]:
    """Scrape générique des widgets WordPress WP Job Manager via /jm-ajax/get_listings/."""
    parsed = urlparse(base_url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    ajax_url = f"{origin}/jm-ajax/get_listings/"
    items: List[dict] = []
    seen: set = set()
    page = 1
    max_pages = 10
    while page <= max_pages:
        try:
            r = _http_session().post(
                ajax_url,
                data={"per_page": 50, "page": page, "show_pagination": "false"},
                headers={"User-Agent": "Mozilla/5.0", "X-Requested-With": "XMLHttpRequest"},
                timeout=12,
            )
            if not r.ok:
                break
            payload = r.json()
        except Exception:
            break
        if page == 1 and payload.get("max_num_pages"):
            try:
                max_pages = min(20, int(payload["max_num_pages"]))
            except Exception:
                pass
        html_chunk = payload.get("html") or ""
        if not html_chunk:
            break
        soup = BeautifulSoup(html_chunk, "html.parser")
        lis = soup.select("li.job_listing")
        if not lis:
            break
        for li in lis:
            a = li.select_one("a[href]")
            if not a:
                continue
            href = urljoin(origin, (a.get("href") or "").strip())
            if not href or href in seen:
                continue
            seen.add(href)
            parts = [p.strip() for p in li.get_text(" | ", strip=True).split(" | ") if p.strip()]
            title_el = li.select_one("h3, h4, .position h3, .position")
            title = _text(title_el) if title_el else (parts[0] if parts else _text(a))
            loc_el = li.select_one(".location")
            loc = _text(loc_el) if loc_el else (parts[1] if len(parts) > 1 else default_loc or "France")
            type_el = li.select_one(".job-type, .meta .job-type")
            c_txt = _text(type_el) if type_el else " ".join(parts)
            contract = detect_contract(title, c_txt, "cdi")
            if kind in ("cdi", "cdd", "freelance") and contract != kind:
                continue
            item = _mission(title, href, f"Carrière · {company}", company=company, location=loc, contract=contract)
            lat = (li.get("data-latitude") or "").strip()
            lon = (li.get("data-longitude") or "").strip()
            if lat and lon:
                try:
                    item["latitude"] = float(lat)
                    item["longitude"] = float(lon)
                except Exception:
                    pass
            items.append(item)
        page += 1
    return items


def _fetch_marriott_sitemap(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 80) -> List[dict]:
    """Scrape les offres Marriott International (Paradox.ai) via sitemapindex + JobPosting JSON-LD."""
    sm_resp = _get("https://careers.marriott.com/sitemap.xml")
    if not sm_resp or not sm_resp.ok:
        return []
    sub_urls = [
        u for u in re.findall(r"<loc>([^<]+)</loc>", sm_resp.text)
        if u.endswith("-fr.xml") or u.endswith("-en.xml")
    ]
    if not sub_urls:
        return []
    sub_fetched = fetch_many_sync(sub_urls, concurrency=6, timeout=15.0)
    loc_hint = (default_loc or "").strip().lower()
    job_urls: List[str] = []
    seen_u: set = set()
    for _u, (_st, _fu, body) in sub_fetched.items():
        if not body:
            continue
        for ju in re.findall(r"<loc>([^<]+)</loc>", body):
            if "/job/" not in ju or ju in seen_u:
                continue
            low = ju.lower()
            if _LOCAL_SITEMAP_RE.search(low) or (loc_hint and loc_hint in low) or any(
                k in low for k in ("monaco", "cap-d-ail", "cannes", "antibes", "sophia", "toulon", "saint-tropez", "marseille", "aix-en-provence")
            ):
                seen_u.add(ju)
                job_urls.append(ju)
    if not job_urls:
        return []
    fetched = fetch_many_sync(job_urls[:max_jobs], concurrency=10, timeout=15.0)
    out: List[dict] = []
    seen_out: set = set()
    for ju, (st, fu, body) in fetched.items():
        if st < 200 or st >= 400 or not body:
            continue
        for it in _extract_jsonld_jobs(BeautifulSoup(body, "html.parser"), fu or ju, company, default_loc, kind):
            u = it.get("url")
            if u and u not in seen_out:
                seen_out.add(u)
                out.append(it)
    return out


def _fetch_ef_oracle(base_url: str, company: str, default_loc: str, kind: str, max_jobs: int = 40) -> List[dict]:
    """Scrape les offres EF Education First (Oracle Recruiting Cloud CX_1001)."""
    api_url = (
        "https://fa-evad-saasfaprod1.fa.ocs.oraclecloud.com/hcmRestApi/resources/latest/recruitingCEJobRequisitions"
        "?onlyData=true&expand=requisitionList.secondaryLocations"
        "&finder=findReqs;siteNumber=CX_1001,limit=50,locationId=100000323110062"
    )
    resp = _get(api_url)
    if not resp or not resp.ok:
        return []
    try:
        data = resp.json()
    except ValueError:
        return []
    reqs = ((data.get("items") or [{}])[0] or {}).get("requisitionList") or []
    out: List[dict] = []
    for req in reqs[:max_jobs]:
        jid = str(req.get("Id") or "").strip()
        title = str(req.get("Title") or "").strip()
        if not jid or not title:
            continue
        loc = str(req.get("PrimaryLocation") or default_loc or "Nice").strip()
        if not any(k in loc.lower() for k in ("france", "nice", "toulon", "saintes", "pons", "monaco")):
            continue
        loc = re.sub(r",\s*Provence-Alpes-Cote d'Azur,\s*France$", "", loc, flags=re.I).strip() or "Nice"
        desc = str(req.get("ShortDescriptionStr") or "").strip()
        pub = str(req.get("PostedDate") or "")[:10]
        detected = detect_contract(title, f"{title} {desc}".lower(), "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(
            title,
            f"https://jobs.ef.com/en/sites/ef/job/{jid}",
            "Site Carrière",
            company=company or "EF Education First",
            location=loc,
            published=pub or None,
            contract=detected,
        )
        m["details"] = f"{title} {loc} {desc}".lower()[:2000]
        if desc:
            m["details_snippet"] = desc[:6000]
        out.append(m)
    return out


def career_sites_jobs(kind: str, city: str, max_sites: int = 0) -> List[dict]:
    """Scrape les pages carrières & ATS publics des prospects ayant un site web connu."""
    if kind not in ("cdi", "cdd", "freelance", "local") or not storage.db_exists(PROSPECTS_DB):
        return []
    conn = storage.connect(PROSPECTS_DB)
    try:
        sql = """
            SELECT name, website, city
            FROM prospects
            WHERE COALESCE(TRIM(website), '') != ''
              AND COALESCE(status, 'à contacter') NOT IN ('blacklist', 'ne recrute pas')
            ORDER BY CASE WHEN LOWER(COALESCE(city, '')) LIKE ? THEN 0 ELSE 1 END, score DESC
        """
        params: tuple = (f"%{(city or '').strip().lower()}%",)
        if max_sites and max_sites > 0:
            sql += " LIMIT ?"
            params = (*params, max_sites)
        rows = conn.execute(sql, params).fetchall()
    except Exception:
        return []
    finally:
        conn.close()

    curated_targets: List[Tuple[str, str, str]] = list(_CURATED_CAREER_SITES)
    prospect_targets: List[Tuple[str, str, str]] = [
        (r[0] or "", r[1] or "", r[2] or city) for r in rows if (r[0] or "").strip() and (r[1] or "").strip()
    ]
    if not curated_targets and not prospect_targets:
        return []

    from concurrent.futures import wait as _futures_wait
    results: List[dict] = []
    seen_urls = set()
    city_hints = (
        "myworkdayjobs.com", "smartrecruiters.com", "recrutement.leclerc", "o2recrute.fr",
        "recrute.bricodepot.fr", "recrutement.grandfrais.com", "recrutement.intersport.fr",
        "careers.pandoragroup.com", "careers.lacoste.com", "joinus.decathlon.fr",
        "jobs.sephora.com", "recrute.carrefour.fr", "jobs.ikea.com", "emploi.sncf.com",
        "fr.action.jobs", "careers.oniverse.it", "b-hive.group", "jobs.ef.com",
    )

    def _run_batch(batch: List[Tuple[str, str, str]], timeout_s: float) -> None:
        if not batch or timeout_s <= 0:
            return
        pool = ThreadPoolExecutor(max_workers=40)
        futs = [
            pool.submit(
                _scrape_company_career,
                name,
                web,
                pcity or (city if any(h in web.lower() for h in city_hints) else ""),
                kind,
            )
            for name, web, pcity in batch
        ]
        try:
            done, _ = _futures_wait(futs, timeout=timeout_s)
            for fut in done:
                try:
                    for item in fut.result() or []:
                        u = item.get("url")
                        if u and u not in seen_urls:
                            seen_urls.add(u)
                            results.append(item)
                except Exception:
                    continue
        finally:
            pool.shutdown(wait=False, cancel_futures=True)

    deadline = time.monotonic() + 130.0
    _run_batch(curated_targets, timeout_s=95.0)
    _run_batch(prospect_targets, timeout_s=max(0.0, deadline - time.monotonic()))
    return results
