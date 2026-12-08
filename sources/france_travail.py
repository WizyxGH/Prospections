"""Scraper France Travail (avec segmentation parallèle par type de contrat)."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import os
import re
import threading
import time
from typing import List, Optional

from bs4 import BeautifulSoup

from sources.http import _get, _http_session, _mission, _text, detect_contract, extract_rate_from_text, normalize_rate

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


_FT_TOKEN_LOCK = threading.Lock()
_FT_TOKEN_CACHE = {"token": "", "expires_at": 0.0}


def _ft_api_token() -> Optional[str]:
    """Récupère un jeton OAuth2 France Travail (API Offres d'emploi v2) si configuré."""
    cid = (os.getenv("FRANCE_TRAVAIL_CLIENT_ID") or "").strip()
    csec = (os.getenv("FRANCE_TRAVAIL_CLIENT_SECRET") or "").strip()
    if not cid or not csec:
        return None
    with _FT_TOKEN_LOCK:
        if _FT_TOKEN_CACHE["token"] and time.monotonic() < _FT_TOKEN_CACHE["expires_at"] - 30:
            return _FT_TOKEN_CACHE["token"]
        try:
            r = _http_session().post(
                "https://entreprise.francetravail.fr/connexion/oauth2/access_token",
                params={"realm": "/partenaire"},
                data={
                    "grant_type": "client_credentials",
                    "client_id": cid,
                    "client_secret": csec,
                    "scope": "api_offresdemploiv2 o2dsoffre",
                },
                timeout=15,
            )
            if not r.ok:
                return None
            payload = r.json()
            tok = payload.get("access_token") or ""
            if tok:
                _FT_TOKEN_CACHE["token"] = tok
                _FT_TOKEN_CACHE["expires_at"] = time.monotonic() + int(payload.get("expires_in") or 1200)
                return tok
        except Exception:
            return None
    return None


def _ft_api_search(query: str, kind: str, city: str, radius: int = 30) -> Optional[List[dict]]:
    """Collecte structurée via l'API officielle France Travail Offres d'emploi v2."""
    token = _ft_api_token()
    if not token:
        return None
    city_key = (city or "").strip().lower()
    code = _FT_CITY_CODES.get(city_key)
    base_params: dict = {"sort": 1}
    if query:
        base_params["motsCles"] = query
    if code:
        base_params["commune"] = code
        base_params["distance"] = radius
    contract_map = {"CDI": "cdi", "CDD": "cdd", "MIS": "interim", "SAI": "cdd", "LIB": "independant"}
    if query and kind in ("cdi", "cdd"):
        base_params["typeContrat"] = kind.upper()

    results: List[dict] = []
    seen_ids = set()
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    for start in range(0, 3000, 150):
        params = {**base_params, "range": f"{start}-{start + 149}"}
        try:
            r = _http_session().get(
                "https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search",
                params=params,
                headers=headers,
                timeout=20,
            )
            if r.status_code == 204:
                break
            if not r.ok:
                return None if not results else results
            data = r.json()
        except Exception:
            return None if not results else results
        items = data.get("resultats") or []
        if not items:
            break
        for item in items:
            oid = str(item.get("id") or "").strip()
            if not oid or oid in seen_ids:
                continue
            seen_ids.add(oid)
            title = (item.get("intitule") or "").strip()
            if not title:
                continue
            ent = item.get("entreprise") or {}
            comp = re.sub(r"\s*[-–]\s*(?:\d{2,3}|2[AB])\s*$", "", str(ent.get("nom") or "").strip(), flags=re.I).strip()
            lieu = item.get("lieuTravail") or {}
            loc_raw = str(lieu.get("libelle") or city).strip()
            cp = str(lieu.get("codePostal") or "").strip()
            if cp and cp not in loc_raw:
                city_clean = re.sub(r"^\d{2,3}\s*[-–]\s*", "", loc_raw).strip()
                loc_lbl = f"{cp} {city_clean}".strip() if city_clean else cp
            else:
                loc_lbl = loc_raw
            desc = str(item.get("description") or "").strip()
            tc = str(item.get("typeContrat") or "").upper()
            tc_lbl = str(item.get("typeContratLibelle") or "")
            default_c = contract_map.get(tc, "cdi" if kind == "local" else kind)
            detected_c = detect_contract(title, f"{tc} {tc_lbl} {desc[:2000]}", default_c)
            sal = item.get("salaire") or {}
            raw_rate = str(sal.get("libelle") or sal.get("complement1") or "").strip()
            rate = normalize_rate(raw_rate, desc) or extract_rate_from_text(desc)
            pub = str(item.get("dateCreation") or "")[:10]
            url = str((item.get("origineOffre") or {}).get("urlOrigine") or f"https://candidat.francetravail.fr/offres/recherche/detail/{oid}")
            if "francetravail.fr" not in url:
                url = f"https://candidat.francetravail.fr/offres/recherche/detail/{oid}"
            remote = "full" if any(k in f"{title} {desc}".lower() for k in ("full remote", "100% télétravail", "télétravail total")) else ""
            m = _mission(title, url, "France Travail", company=comp, location=loc_lbl, remote=remote, rate=rate, published=pub, contract=detected_c)
            ent_logo = str(ent.get("logo") or "").strip()
            if ent_logo.startswith("http"):
                m["logo_url"] = ent_logo
            duree_lbl = str(item.get("dureeTravailLibelle") or "").strip()
            duree_conv = str(item.get("dureeTravailLibelleConverti") or "").strip()
            cond_ex = str(item.get("complementExercice") or item.get("conditionExercice") or "").strip()
            if duree_lbl and duree_conv and duree_conv.lower() not in duree_lbl.lower():
                hours_info = f"{duree_lbl} ({duree_conv})"
            else:
                hours_info = duree_lbl or duree_conv
            perm_labels = []
            for p in (item.get("permis") or []):
                if not isinstance(p, dict) or not p.get("libelle"):
                    continue
                p_name = str(p.get("libelle") or "").split(" - ")[0].strip()
                p_lbl = f"Permis {p_name}" if len(p_name) <= 3 else p_name
                p_exig = str(p.get("exigence") or "").strip().upper()
                if p_exig == "E":
                    perm_labels.append(f"{p_lbl} (exigé)")
                elif p_exig == "S":
                    perm_labels.append(f"{p_lbl} (souhaité)")
                else:
                    perm_labels.append(p_lbl)
                if len(perm_labels) >= 4:
                    break
            forms = [str(f.get("niveauLibelle") or f.get("domaineLibelle") or "").strip() for f in (item.get("formations") or []) if isinstance(f, dict)]
            forms = [f for f in forms if f]
            exp_lib = str(item.get("experienceLibelle") or "").strip()
            comps = [str(c.get("libelle") or "").strip() for c in (item.get("competences") or []) if isinstance(c, dict) and c.get("libelle")]
            langs = []
            for lg in (item.get("langues") or []):
                if not isinstance(lg, dict) or not lg.get("libelle"):
                    continue
                lg_name = str(lg["libelle"]).strip()
                exig = str(lg.get("exigence") or "").strip().upper()
                if exig == "E":
                    langs.append(f"{lg_name} (exigée)")
                elif exig == "S":
                    langs.append(f"{lg_name} (souhaitée)")
                else:
                    langs.append(lg_name)

            extra_lines = []
            if hours_info and hours_info.lower() not in desc.lower():
                extra_lines.append(f"Horaires : {hours_info}")
            if cond_ex and cond_ex.lower() not in desc.lower():
                extra_lines.append(f"Conditions : {cond_ex}")
            if exp_lib and exp_lib.lower() not in desc.lower():
                extra_lines.append(f"Expérience : {exp_lib}")
            if forms and ", ".join(forms[:2]).lower() not in desc.lower():
                extra_lines.append(f"Formation : {', '.join(forms[:3])}")
            if perm_labels and ", ".join(perm_labels).lower() not in desc.lower():
                extra_lines.append(f"Permis : {', '.join(perm_labels)}")
            if langs:
                extra_lines.append(f"Langues : {', '.join(langs[:4])}")
            if comps:
                extra_lines.append(f"Compétences : {', '.join(comps[:8])}")

            snippet = f"{chr(10).join(extra_lines)}\n\n{desc}".strip() if extra_lines else desc
            meta_parts = " ".join(
                p for p in (
                    title, tc_lbl, hours_info, cond_ex, item.get("romeLibelle") or "",
                    exp_lib, " ".join(forms[:3]), " ".join(perm_labels), " ".join(langs[:4]), " ".join(comps[:8]), desc,
                ) if p
            )
            m["details"] = meta_parts.lower()
            m["details_snippet"] = snippet[:6000]
            ft_lbl = str(item.get("appellationlibelle") or item.get("romeLibelle") or "").strip()
            ft_code = str(item.get("romeCode") or "").strip()
            if ft_lbl:
                m["metier_hint"] = ft_lbl
                m["metier"] = f"{ft_lbl} ({ft_code})" if ft_code else ft_lbl
            if lieu.get("latitude") is not None and lieu.get("longitude") is not None:
                m["latitude"] = lieu["latitude"]
                m["longitude"] = lieu["longitude"]
            if perm_labels:
                m["certifications"] = ", ".join(perm_labels)
            if forms:
                m["education"] = ", ".join(forms[:3])[:120]
            if exp_lib:
                m["experience_req"] = exp_lib[:80]
            if comps:
                m["skills_req"] = ", ".join(comps[:8])[:250]
            results.append(m)
        if len(items) < 150:
            break
    return results


def _france_travail(query: str, kind: str, city: str, radius: int = 30) -> List[dict]:
    api_res = _ft_api_search(query, kind, city, radius=radius)
    if api_res is not None:
        return api_res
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
                rate = normalize_rate(sal_m.group(1).strip(), desc) if sal_m else extract_rate_from_text(f"{title} {contrat_txt} {desc}")
                if not company:
                    from offer_enrichment import _extract_client_company_from_text
                    company = _extract_client_company_from_text(f"{title} {desc}")
                full_text = f"{title} {contrat_txt} {desc}".lower()
                remote = "full" if any(k in full_text for k in ("full remote", "100% télétravail", "télétravail total", "remote")) else ""
                mission = _mission(
                    title,
                    f"https://candidat.francetravail.fr/offres/recherche/detail/{offer_id}",
                    "France Travail",
                    company=company.strip(),
                    location=(location or city).strip(),
                    remote=remote,
                    rate=rate,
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
