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
        mission["details_snippet"] = full_text[:12000]
        mission["required_years"] = _required_years(full_text)
        reqs = extract_requirements({"title": mission["title"], "details": full_text})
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
