"""Collecteur multi-sources via python-jobspy (Indeed, Glassdoor, Google Jobs)."""
import math
import re
from typing import List, Optional, Sequence

from sources.http import _mission, detect_contract


def _format_jobspy_rate(row) -> str:
    min_a = row.get("min_amount")
    max_a = row.get("max_amount")
    interval = str(row.get("interval") or "").lower()
    if min_a is not None and isinstance(min_a, float) and math.isnan(min_a):
        min_a = None
    if max_a is not None and isinstance(max_a, float) and math.isnan(max_a):
        max_a = None
    if not min_a and not max_a:
        return ""
    unit = "€/h" if "hour" in interval else ("€/mois" if "month" in interval else "€/an")
    lo = int(round(float(min_a))) if min_a else 0
    hi = int(round(float(max_a))) if max_a else 0
    if lo and hi and hi > lo:
        return f"{lo}–{hi} {unit}"
    val = lo or hi
    return f"{val} {unit}" if val else ""


def _row_to_mission(row, default_contract: str, default_city: str) -> Optional[dict]:
    title = str(row.get("title") or "").strip()
    url = str(row.get("job_url") or row.get("job_url_direct") or "").strip()
    if not title or not url or title.lower() == "nan":
        return None
    site_raw = str(row.get("site") or "indeed").strip().lower()
    source_map = {"indeed": "Indeed", "glassdoor": "Glassdoor", "google": "Google Jobs", "linkedin": "LinkedIn"}
    source = source_map.get(site_raw, site_raw.title())
    comp = str(row.get("company") or "").strip()
    if comp.lower() == "nan":
        comp = ""
    loc = str(row.get("location") or default_city).strip()
    if loc.lower() == "nan":
        loc = default_city
    loc = re.sub(r",\s*(?:[A-Z]{2}|[A-Z]\d)\s*,\s*France$", "", loc, flags=re.IGNORECASE).strip()
    desc = str(row.get("description") or "").strip()
    if desc.lower() == "nan":
        desc = ""
    desc = re.sub(r"(?:Nous utilisons des cookies|Préférences de cookies)[\s\S]*$", "", desc, flags=re.IGNORECASE).strip()
    desc = re.sub(r"(?:^|\n)\s*Questions?\s+(?:de\s+candidature|de\s+l['’]employeur|pos[eé]es?\s+par\s+l['’]employeur)\s*:?[\s\S]*$", "", desc, flags=re.IGNORECASE).strip()
    job_type = str(row.get("job_type") or "").strip()
    if job_type.lower() == "nan":
        job_type = ""
    pub = str(row.get("date_posted") or "")[:10]
    if pub.lower() in ("nan", "none", "nat"):
        pub = ""
    is_remote = bool(row.get("is_remote") is True)
    remote = "full" if is_remote else ("partial" if "télétravail" in desc.lower() or "hybride" in desc.lower() else "")
    rate = _format_jobspy_rate(row)
    contract = detect_contract(title, f"{job_type} {desc[:2500]}", default_contract)
    m = _mission(title, url, source, company=comp, location=loc, remote=remote, rate=rate, published=pub or None, contract=contract)
    logo = str(row.get("company_logo") or "").strip()
    if logo.startswith("http"):
        m["logo_url"] = logo
    job_level = str(row.get("job_level") or "").strip()
    if job_level and job_level.lower() != "nan":
        lvl_low = job_level.lower()
        if "internship" in lvl_low or "entry" in lvl_low:
            m["experience_req"] = "Junior / Débutant accepté"
        elif "associate" in lvl_low:
            m["experience_req"] = "1–2 ans"
        elif "mid-senior" in lvl_low:
            m["experience_req"] = "3–5 ans"
        elif "director" in lvl_low or "executive" in lvl_low:
            m["experience_req"] = "5+ ans"
    extra_meta = []
    industry = str(row.get("company_industry") or "").strip()
    if industry and industry.lower() != "nan":
        extra_meta.append(f"Secteur : {industry}")
    employees = str(row.get("company_num_employees") or "").strip()
    if employees and employees.lower() != "nan":
        extra_meta.append(f"Effectif : {employees}")
    emails = row.get("emails")
    if isinstance(emails, (list, tuple)) and emails:
        clean_emails = [str(e).strip() for e in emails if e and "@" in str(e)]
        if clean_emails:
            extra_meta.append(f"Contact : {', '.join(clean_emails[:2])}")
    elif isinstance(emails, str) and "@" in emails and emails.lower() != "nan":
        extra_meta.append(f"Contact : {emails.strip()}")
    meta_prefix = ("\n".join(extra_meta) + "\n\n") if extra_meta else ""
    m["details"] = f"{title} {job_type} {job_level} {industry} {desc}".lower()[:6000]
    if desc or meta_prefix:
        m["details_snippet"] = f"{meta_prefix}{desc}".strip()[:6000]
    return m


def jobspy_local(query: str, city: str, results_wanted: int = 80) -> List[dict]:
    """Collecte Indeed / Glassdoor / LinkedIn autour de `city` via python-jobspy en parallèle."""
    try:
        from jobspy import scrape_jobs
    except ImportError:
        return []
    from concurrent.futures import ThreadPoolExecutor, wait as _futures_wait

    sites = ("indeed", "glassdoor", "linkedin")

    def _run_site(site: str) -> List[dict]:
        loc_arg = city if site == "glassdoor" else f"{city}, France"
        rw = 300 if (not query and site in ("glassdoor", "linkedin")) else (min(results_wanted, 100) if (query and site == "linkedin") else results_wanted)
        kwargs = {
            "site_name": [site],
            "search_term": query or ("emploi" if site == "glassdoor" else ""),
            "location": loc_arg,
            "distance": 25,
            "results_wanted": rw,
            "hours_old": 336 if site == "linkedin" else 168,
            "country_indeed": "France",
            "verbose": 0,
        }
        if site == "linkedin":
            kwargs["linkedin_fetch_description"] = True
        try:
            df = scrape_jobs(**kwargs)
        except Exception:
            return []
        if df is None or len(df) == 0:
            return []
        out: List[dict] = []
        for _, row in df.iterrows():
            m = _row_to_mission(row.to_dict(), "cdi", city)
            if m:
                out.append(m)
        return out

    results: List[dict] = []
    seen = set()
    pool = ThreadPoolExecutor(max_workers=len(sites))
    futs = [pool.submit(_run_site, s) for s in sites]
    try:
        done, _ = _futures_wait(futs, timeout=60.0)
        for fut in done:
            try:
                for m in fut.result() or []:
                    if m["url"] not in seen:
                        seen.add(m["url"])
                        results.append(m)
            except Exception:
                continue
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return results


def jobspy_search(kind: str, city: str, queries: Sequence[str], results_wanted: int = 25) -> List[dict]:
    """Recherche ciblée via python-jobspy (Indeed / Glassdoor) en parallèle."""
    try:
        from jobspy import scrape_jobs
    except ImportError:
        return []
    from concurrent.futures import ThreadPoolExecutor, wait as _futures_wait

    job_type = "contract" if kind == "freelance" else ("temporary" if kind == "cdd" else "fulltime")
    tasks = [
        (q, site, loc)
        for q in queries[:6]
        for site in ("indeed", "glassdoor")
        for loc in (("France", city) if site == "glassdoor" else ("France", f"{city}, France"))
    ]

    def _run_task(q: str, site: str, loc: str) -> List[dict]:
        try:
            df = scrape_jobs(
                site_name=[site],
                search_term=q,
                location=loc,
                distance=25,
                results_wanted=results_wanted,
                job_type=job_type,
                hours_old=336,
                country_indeed="France",
                verbose=0,
            )
        except Exception:
            return []
        if df is None or len(df) == 0:
            return []
        out: List[dict] = []
        for _, row in df.iterrows():
            m = _row_to_mission(row.to_dict(), kind, city)
            if m:
                out.append(m)
        return out

    results: List[dict] = []
    seen = set()
    pool = ThreadPoolExecutor(max_workers=6)
    futs = [pool.submit(_run_task, q, s, loc) for q, s, loc in tasks]
    try:
        done, _ = _futures_wait(futs, timeout=75.0)
        for fut in done:
            try:
                for m in fut.result() or []:
                    if m["url"] not in seen:
                        seen.add(m["url"])
                        results.append(m)
            except Exception:
                continue
    finally:
        pool.shutdown(wait=False, cancel_futures=True)
    return results
