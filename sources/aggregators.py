"""Connecteurs API officiels d'agrégation (Adzuna France, Jooble France, SerpApi Google Jobs)."""
import os
import re
from typing import List

from sources.http import _get, _mission, _post_json, detect_contract, extract_rate_from_text


def _normalize_city(city: str) -> str:
    raw = (city or "").strip()
    return raw if raw and raw.lower() != "france" else "Nice"


def adzuna_jobs(kind: str, city: str, max_pages: int = 2) -> List[dict]:
    """Récupère les offres Adzuna France si ADZUNA_APP_ID et ADZUNA_APP_KEY sont définis."""
    app_id = os.getenv("ADZUNA_APP_ID", "").strip()
    app_key = os.getenv("ADZUNA_APP_KEY", "").strip()
    if not app_id or not app_key:
        return []

    where = _normalize_city(city)
    results: List[dict] = []
    for page in range(1, max_pages + 1):
        params = {
            "app_id": app_id,
            "app_key": app_key,
            "results_per_page": 50,
            "where": where,
            "sort_by": "date",
            "content-type": "application/json",
        }
        if kind == "freelance":
            params["what"] = "freelance"
        elif kind == "cdi":
            params["permanent"] = 1
        elif kind == "cdd":
            params["contract"] = 1

        resp = _get(f"https://api.adzuna.com/v1/api/jobs/fr/search/{page}", params=params)
        if not resp:
            break
        try:
            payload = resp.json()
        except ValueError:
            break
        items = payload.get("results") if isinstance(payload, dict) else None
        if not isinstance(items, list) or not items:
            break

        for item in items:
            if not isinstance(item, dict):
                continue
            title = (item.get("title") or "").strip()
            url = (item.get("redirect_url") or "").strip()
            if not title or not url:
                continue
            comp = ((item.get("company") or {}).get("display_name") or "").strip()
            loc = ((item.get("location") or {}).get("display_name") or where).strip()
            desc = (item.get("description") or "").strip()
            published = (item.get("created") or "")[:10]
            s_min = item.get("salary_min")
            s_max = item.get("salary_max")
            rate = ""
            if s_min and s_max and s_min != s_max:
                rate = f"{int(s_min)}–{int(s_max)} €/an"
            elif s_min or s_max:
                rate = f"{int(s_min or s_max)} €/an"
            detected = detect_contract(title, f"{item.get('contract_type') or ''} {desc}".lower(), "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "freelance") and detected != kind:
                continue
            m = _mission(
                title,
                url,
                "Adzuna",
                company=comp,
                location=loc,
                rate=rate,
                published=published,
                contract=detected,
            )
            m["details"] = desc[:2000].lower()
            m["details_snippet"] = desc[:6000]
            results.append(m)
    return results


def google_jobs_serpapi(kind: str, city: str) -> List[dict]:
    """Récupère les offres Google Jobs via SerpApi (focus Nice uniquement, quota mensuel strict <= 220 req/mois)."""
    api_key = os.getenv("SERPAPI_API_KEY", "").strip()
    if not api_key:
        return []

    where = _normalize_city(city)
    if "nice" not in where.lower():
        return []

    from datetime import datetime, timezone
    import storage

    now_dt = datetime.now(timezone.utc)
    month_key = now_dt.strftime("%Y-%m")
    now_ts = now_dt.timestamp()
    monthly_cap = int(os.getenv("SERPAPI_MONTHLY_LIMIT", "220") or "220")
    min_interval_sec = int(os.getenv("SERPAPI_MIN_INTERVAL_SEC", "86400") or "86400")  # max 1 passage / 24h
    max_pages = max(1, min(5, int(os.getenv("SERPAPI_MAX_PAGES", "4") or "4")))  # 4 pages = ~40 offres/jour (~120/mois)

    quota = storage.get_app_state("serpapi_quota", {}) or {}
    if not isinstance(quota, dict) or quota.get("month") != month_key:
        quota = {"month": month_key, "count": 0, "last_ts": 0.0}
    if int(quota.get("count") or 0) >= monthly_cap:
        return []
    if now_ts - float(quota.get("last_ts") or 0.0) < min_interval_sec:
        return []

    q = f"emploi {where}" if kind == "local" else f"emploi {kind} {where}"
    all_items: List[dict] = []
    next_token = ""
    quota["last_ts"] = now_ts
    for _page in range(max_pages):
        if int(quota.get("count") or 0) >= monthly_cap:
            break
        params = {
            "engine": "google_jobs",
            "q": q,
            "location": f"{where}, France",
            "gl": "fr",
            "hl": "fr",
            "chips": "date_posted:3days",
            "api_key": api_key,
        }
        if next_token:
            params["next_page_token"] = next_token
        resp = _get("https://serpapi.com/search.json", params=params)
        quota["count"] = int(quota.get("count") or 0) + 1
        if not resp:
            break
        try:
            payload = resp.json()
        except ValueError:
            break
        page_items = payload.get("jobs_results") if isinstance(payload, dict) else None
        if not isinstance(page_items, list) or not page_items:
            break
        all_items.extend(page_items)
        pag = payload.get("serpapi_pagination") if isinstance(payload, dict) else None
        next_token = str((pag or {}).get("next_page_token") or "").strip()
        if not next_token:
            break
    try:
        storage.set_app_state("serpapi_quota", quota)
    except Exception:
        pass
    items = all_items

    results: List[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        title = (item.get("title") or "").strip()
        if not title:
            continue
        apply_opts = item.get("apply_options") or []
        url = ""
        if isinstance(apply_opts, list):
            _common_boards = ("francetravail.fr", "hellowork.com", "indeed.", "meteojob.com", "linkedin.com", "talent.com")
            for opt in apply_opts:
                if isinstance(opt, dict) and opt.get("link"):
                    cand_u = str(opt["link"]).strip()
                    if not any(b in cand_u.lower() for b in _common_boards):
                        url = cand_u
                        break
            if not url:
                for opt in apply_opts:
                    if isinstance(opt, dict) and opt.get("link"):
                        url = str(opt["link"]).strip()
                        break
        if not url:
            url = (item.get("share_link") or "").strip()
        if not url:
            continue
        comp = (item.get("company_name") or "").strip()
        loc = (item.get("location") or where).strip()
        desc = (item.get("description") or "").strip()
        via = (item.get("via") or "Google Jobs").replace("via ", "").strip()
        ext = item.get("detected_extensions") or {}
        sched = str(ext.get("schedule_type") or "")
        salary = str(ext.get("salary") or "").strip() or extract_rate_from_text(desc)
        remote = "full" if ext.get("work_from_home") else ""
        detected = detect_contract(title, f"{sched} {desc}".lower(), "cdi" if kind == "local" else kind)
        if kind in ("cdi", "cdd", "freelance") and detected != kind:
            continue
        m = _mission(
            title,
            url,
            f"Google Jobs ({via})" if via and via != "Google Jobs" else "Google Jobs",
            company=comp,
            location=loc,
            remote=remote,
            rate=salary,
            contract=detected,
        )
        m["details"] = desc[:2000].lower()
        m["details_snippet"] = desc[:6000]
        results.append(m)
    return results


def jooble_jobs(kind: str, city: str, max_pages: int = 3) -> List[dict]:
    """Récupère les offres Jooble France via son API officielle si JOOBLE_API_KEY est défini."""
    api_key = os.getenv("JOOBLE_API_KEY", "").strip()
    if not api_key:
        return []

    where = _normalize_city(city)
    radius = "35" if "saintes" in where.lower() else "20"
    kw = "freelance" if kind == "freelance" else ("cdd" if kind == "cdd" else "")
    results: List[dict] = []
    seen = set()
    for page in range(1, max_pages + 1):
        resp = _post_json(
            f"https://fr.jooble.org/api/{api_key}",
            {"keywords": kw, "location": where, "radius": radius, "page": str(page), "ResultOnPage": "100"},
        )
        if not resp:
            break
        try:
            payload = resp.json()
        except ValueError:
            break
        if not isinstance(payload, dict):
            break
        jobs = payload.get("jobs")
        if not isinstance(jobs, list) or not jobs:
            break
        for item in jobs:
            if not isinstance(item, dict):
                continue
            import html as _html
            title = re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " ", str(item.get("title") or "")))).strip()
            link = str(item.get("link") or "").strip()
            if not title or not link or link in seen:
                continue
            seen.add(link)
            snippet = re.sub(r"\s+", " ", _html.unescape(re.sub(r"<[^>]+>", " ", str(item.get("snippet") or "")))).strip()
            comp = str(item.get("company") or "").strip()
            loc = str(item.get("location") or where).strip()
            sal = str(item.get("salary") or "").strip() or extract_rate_from_text(snippet)
            jtype = str(item.get("type") or "").strip()
            orig_src = str(item.get("source") or "").strip()
            src_label = f"Jooble ({orig_src})" if orig_src and "jooble" not in orig_src.lower() else "Jooble"
            detected = detect_contract(title, f"{jtype} {snippet}".lower(), "cdi" if kind == "local" else kind)
            if kind in ("cdi", "cdd", "freelance") and detected != kind:
                continue
            m = _mission(
                title,
                link,
                src_label,
                company=comp,
                location=loc,
                rate=sal,
                published=str(item.get("updated") or "")[:10] or None,
                contract=detected,
            )
            m["details"] = snippet[:2000].lower()
            m["details_snippet"] = snippet[:6000]
            results.append(m)
    return results


def aggregator_jobs(kind: str, city: str) -> List[dict]:
    """Point d'entrée unique pour les APIs officielles d'agrégation configurées."""
    out: List[dict] = []
    seen = set()
    for fetcher in (adzuna_jobs, google_jobs_serpapi):
        for m in fetcher(kind, city):
            u = m.get("url")
            if u and u not in seen:
                seen.add(u)
                out.append(m)
    return out
