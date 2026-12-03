"""Scraper Welcome to the Jungle (index public Algolia)."""
import json
import re
from typing import List
from urllib.parse import quote

from offer_enrichment import extract_requirements
from sources.http import _get, _mission, _post_json, _required_years

WTTJ_APP_ID = "CSEKHVMS53"
WTTJ_PUBLIC_KEY = "4bd8f6215d0cc52b26430765769e65a0"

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


def _wttj_format_rate(s_min, s_max, period: str, s_yearly_min=None) -> str:
    lo = s_min if isinstance(s_min, (int, float)) and s_min > 0 else None
    hi = s_max if isinstance(s_max, (int, float)) and s_max > 0 else None
    if lo is None and hi is None and isinstance(s_yearly_min, (int, float)) and s_yearly_min > 0:
        lo = s_yearly_min
    if lo is None and hi is None:
        return ""
    a = lo if lo is not None else hi
    b = hi if hi is not None else lo
    if a > b:
        a, b = b, a
    amount = f"{round(a)}–{round(b)}" if round(a) != round(b) else f"{round(a)}"
    if period == "yearly" or a >= 10000:
        k_a, k_b = round(a / 1000), round(b / 1000)
        k_amt = f"{k_a}–{k_b}" if k_a != k_b else f"{k_a}"
        return f"{k_amt} k€/an"
    p_lbl = {"monthly": " €/mois", "daily": " €/jour", "hourly": " €/h"}.get(period or "", " €")
    return f"{amount}{p_lbl}"


def _wttj_mission(hit: dict, kind: str) -> dict:
    organization = hit.get("organization") or {}
    rate = _wttj_format_rate(
        hit.get("salary_minimum"),
        hit.get("salary_maximum"),
        hit.get("salary_period") or "",
        hit.get("salary_yearly_minimum"),
    )

    offices = hit.get("offices") or []
    first_off = offices[0] if offices and isinstance(offices[0], dict) else {}
    addr_parts = [p for p in (first_off.get("address"), first_off.get("zip_code"), first_off.get("city")) if p]
    loc = ", ".join(addr_parts) if addr_parts else ", ".join(o.get("city") or "" for o in offices if isinstance(o, dict) and o.get("city"))

    contract = WTTJ_CONTRACT_MAP.get(hit.get("contract_type") or "", kind)
    mission = _mission(
        hit.get("name"),
        f"https://www.welcometothejungle.com/fr/companies/{organization.get('slug')}/jobs/{hit.get('slug')}",
        "Welcome to the Jungle",
        company=organization.get("name", ""),
        location=loc,
        remote={"fulltime": "full", "partial": "partial"}.get(hit.get("remote"), ""),
        rate=rate,
        published=hit.get("published_at"),
        contract=contract,
    )

    geoloc = hit.get("_geoloc") or {}
    if isinstance(geoloc, list) and geoloc:
        geoloc = geoloc[0]
    if isinstance(geoloc, dict) and geoloc.get("lat") and geoloc.get("lng"):
        mission["latitude"] = geoloc.get("lat")
        mission["longitude"] = geoloc.get("lng")

    sections = []
    if hit.get("summary"):
        sections.append(str(hit["summary"]).strip())
    km = hit.get("key_missions")
    if isinstance(km, list) and km:
        bullets = "\n".join(f"• {str(x).strip()}" for x in km if x and str(x).strip())
        if bullets:
            sections.append(f"Vos missions :\n{bullets}")
    elif isinstance(km, str) and km.strip():
        sections.append(f"Vos missions :\n{km.strip()}")
    if hit.get("profile"):
        sections.append(f"Profil recherché :\n{str(hit['profile']).strip()}")
    benefits = hit.get("benefits")
    if isinstance(benefits, list) and benefits:
        b_names = [
            (b.get("name") if isinstance(b, dict) else str(b)).strip()
            for b in benefits
            if (isinstance(b, dict) and b.get("name")) or (isinstance(b, str) and b.strip())
        ]
        if b_names:
            sections.append("Avantages :\n" + ", ".join(b_names[:15]))
    d_min = hit.get("contract_duration_minimum")
    d_max = hit.get("contract_duration_maximum")
    if d_min or d_max:
        dur = f"{d_min} à {d_max} mois" if d_min and d_max and d_min != d_max else f"{d_min or d_max} mois"
        sections.append(f"Durée du contrat : {dur}")

    full_text = "\n\n".join(sections).strip()
    flat_text = re.sub(r"\s+", " ", full_text).strip()
    if flat_text:
        mission["details"] = flat_text.lower()
        mission["details_snippet"] = full_text[:12000]
        mission["required_years"] = _required_years(flat_text)
        reqs = extract_requirements({"title": mission["title"], "details": flat_text})
        mission["certifications"] = reqs.get("certifications", "")
        mission["skills_req"] = reqs.get("skills_req", "")

    raw_tools = [
        (t.get("name") if isinstance(t, dict) else str(t)).strip()
        for t in (hit.get("tools") or [])
        if (isinstance(t, dict) and t.get("name")) or (isinstance(t, str) and t.strip())
    ]
    if raw_tools and not mission.get("skills_req"):
        mission["skills_req"] = ", ".join(raw_tools[:8])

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


def _local_wttj(query: str, city: str) -> List[dict]:
    hits = _wttj_hits(f"offices.country_code:FR AND offices.city:{city}", query, paginate=(not query))
    return [_wttj_mission(hit, "cdi") for hit in hits]
