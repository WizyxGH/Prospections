"""Scraper France Travail (avec segmentation parallèle par type de contrat)."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import re
from typing import List

from bs4 import BeautifulSoup

from sources.http import _get, _mission, _text, detect_contract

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
            ("LIB", "independant"),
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
                company = re.sub(r"\s*[-–]\s*(?:\d{2,3}|2[AB])\s*$", "", company.strip(), flags=re.I).strip()
                if re.fullmatch(r"\d{2,3}|2[AB]|entreprise|temps\s+partiel|temps\s+plein|non\s+communiqu[eé]|confidentiel", company, re.I):
                    company = ""
                title = _text(card.select_one("h2 .media-heading-title") or card.select_one("h2")).replace("(déjà vu)", "").strip()
                title = re.sub(r"\b(H\s*/\s*F)\s*\(\s*H\s*/\s*F\s*\)", r"\1", title, flags=re.I)
                title = re.sub(r"(\(\s*H\s*/\s*F\s*\))\s*\(\s*H\s*/\s*F\s*\)", r"\1", title, flags=re.I)
                desc = _text(card.select_one("p.description"))
                contrat_txt = _text(card.select_one("p.contrat"))
                date_txt = _text(card.select_one("p.date")).lower()
                pub_date = ""
                if "aujourd" in date_txt or re.search(r"il y a \d+\s*(?:heure|minute)", date_txt):
                    pub_date = datetime.now().strftime("%Y-%m-%d")
                elif "hier" in date_txt:
                    pub_date = (datetime.now() - timedelta(days=1)).strftime("%Y-%m-%d")
                elif (dm := re.search(r"il y a (\d+)\s*jour", date_txt)):
                    pub_date = (datetime.now() - timedelta(days=int(dm.group(1)))).strftime("%Y-%m-%d")
                sal_m = re.search(
                    r"(\d[\d\s.,]{1,8}\s*€(?:\s*[-–à]\s*\d[\d\s.,]{1,8}\s*€)?(?:\s*/\s*(?:an|mois|h|heure|j|jour))?)",
                    desc,
                    re.I,
                )
                full_text = f"{title} {contrat_txt} {desc}".lower()
                remote = "full" if any(k in full_text for k in ("full remote", "100% télétravail", "télétravail total", "remote")) else ""
                mission = _mission(
                    title,
                    f"https://candidat.francetravail.fr/offres/recherche/detail/{offer_id}",
                    "France Travail",
                    company=company.strip(),
                    location=(location or city).strip(),
                    remote=remote,
                    rate=sal_m.group(1).strip() if sal_m else "",
                    published=pub_date,
                    contract=detect_contract(title, full_text, default_kind),
                )
                mission["details"] = full_text
                if contrat_txt or desc:
                    mission["details_snippet"] = f"{contrat_txt}\n{desc}".strip()[:6000]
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
