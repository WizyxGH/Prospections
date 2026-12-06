"""Intégration des APIs France Travail (ROMEO v2 pour classification métier, La Bonne Boite v2 pour prospects)."""
from datetime import datetime
import os
from pathlib import Path
import re
import threading
import time
from typing import Dict, Iterable, List, Optional, Sequence

from sources.http import _http_session
import storage

_TOKEN_LOCK = threading.Lock() 
_TOKENS: Dict[str, tuple[str, float]] = {}

_CITY_COMMUNE_CODES = {
    "nice": "06088",
    "toulon": "83137",
    "saintes": "17415",
    "pons": "17283",
}


def _ft_oauth_token(scope: str) -> Optional[str]:
    cid = (os.getenv("FRANCE_TRAVAIL_CLIENT_ID") or "").strip()
    csec = (os.getenv("FRANCE_TRAVAIL_CLIENT_SECRET") or "").strip()
    if not cid or not csec:
        return None
    with _TOKEN_LOCK:
        cached = _TOKENS.get(scope)
        if cached and cached[0] and time.monotonic() < cached[1] - 30:
            return cached[0]
        try:
            r = _http_session().post(
                "https://entreprise.francetravail.fr/connexion/oauth2/access_token",
                params={"realm": "/partenaire"},
                data={
                    "grant_type": "client_credentials",
                    "client_id": cid,
                    "client_secret": csec,
                    "scope": scope,
                },
                timeout=15,
            )
            if not r.ok:
                return None
            data = r.json()
            tok = data.get("access_token") or ""
            if tok:
                exp = time.monotonic() + int(data.get("expires_in") or 1200)
                _TOKENS[scope] = (tok, exp)
                return tok
        except Exception:
            return None
    return None


def predict_rome_batch(titles: Sequence[str], min_score: float = 0.45) -> Dict[str, str]:
    """Prédit le libellé ROME officiel pour une liste d'intitulés via ROMEO v2."""
    clean_titles = [t.strip() for t in titles if t and t.strip()]
    if not clean_titles:
        return {}
    token = _ft_oauth_token("api_romeov2")
    if not token:
        return {}
    mapping: Dict[str, str] = {}
    headers = {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}
    for i in range(0, len(clean_titles), 40):
        chunk = clean_titles[i : i + 40]
        payload = {
            "appellations": [{"intitule": t, "identifiant": str(idx)} for idx, t in enumerate(chunk)],
            "options": {"nomAppelant": "prospections", "nbResultats": 1},
        }
        try:
            r = _http_session().post(
                "https://api.francetravail.io/partenaire/romeo/v2/predictionMetiers",
                json=payload,
                headers=headers,
                timeout=15,
            )
            if r.ok:
                preds = r.json()
                if isinstance(preds, list):
                    for idx, item in enumerate(preds):
                        if idx >= len(chunk):
                            break
                        mets = item.get("metiersRome") or []
                        if mets and float(mets[0].get("scorePrediction") or 0) >= min_score:
                            lbl = (mets[0].get("libelleAppellation") or mets[0].get("libelleRome") or "").strip()
                            code = (mets[0].get("codeRome") or "").strip()
                            if lbl:
                                mapping[chunk[idx]] = f"{lbl} ({code})" if code else lbl
        except Exception:
            pass
        if i + 40 < len(clean_titles):
            time.sleep(0.4)
    return mapping


def enrich_offers_romeo(db_path: Path, max_titles: int = 2000) -> int:
    """Renseigne `offers.metier` via ROMEO v2 pour les offres actives sans intitulé ROME officiel."""
    if not storage.db_exists(db_path):
        return 0
    conn = storage.connect(db_path)
    try:
        rows = conn.execute(
            """
            SELECT id, title, metier
            FROM offers
            WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté')
              AND TRIM(COALESCE(title, '')) != ''
            ORDER BY
              CASE WHEN LOWER(COALESCE(city, '')) = 'nice' THEN 0 ELSE 1 END ASC,
              CASE WHEN source = 'France Travail' THEN 0 ELSE 1 END ASC,
              first_seen_at DESC
            LIMIT ?
            """,
            (max_titles * 6,),
        ).fetchall()
        if not rows:
            return 0
        title_ids: Dict[str, List[int]] = {}
        for oid, title, metier in rows:
            if not title:
                continue
            if re.search(r"\([A-Z]\d{4}\)\s*$", str(metier or "")):
                continue
            if title not in title_ids and len(title_ids) >= max_titles:
                continue
            title_ids.setdefault(title, []).append(int(oid))
        titles = list(title_ids.keys())
        if not titles:
            return 0
        preds = predict_rome_batch(titles)
        if not preds:
            return 0
        updates = [
            (rome_lbl, oid)
            for title, rome_lbl in preds.items()
            for oid in title_ids.get(title, ())
        ]
        if not updates:
            return 0
        conn.executemany("UPDATE offers SET metier = ? WHERE id = ?", updates)
        conn.commit()
        return len(updates)
    finally:
        conn.close()


def fetch_bonne_boite(
    city: str,
    jobs: Iterable[str] = ("design", "marketing", "communication", "web", "commerce", "vente"),
    distance: int = 20,
    page_size: int = 15,
) -> List[dict]:
    """Récupère les entreprises locales à fort potentiel d'embauche via La Bonne Boite v2."""
    token = _ft_oauth_token("api_labonneboitev2 search office")
    if not token:
        return []
    city_l = (city or "").strip().lower()
    commune = _CITY_COMMUNE_CODES.get(city_l)
    headers = {"Authorization": f"Bearer {token}"}
    seen_sirens = set()
    companies: List[dict] = []
    job_list = list(jobs)
    for idx, job in enumerate(job_list):
        params: dict = {"job": job, "distance": distance, "page_size": page_size, "city": city}
        if commune:
            params["citycode"] = commune
        try:
            r = _http_session().get(
                "https://api.francetravail.io/partenaire/labonneboite/v2/recherche",
                params=params,
                headers=headers,
                timeout=15,
            )
            if not r.ok:
                continue
            items = (r.json() or {}).get("items") or []
        except Exception:
            continue
        for it in items:
            siret = str(it.get("siret") or "").strip()
            siren = siret[:9] if len(siret) >= 9 else ""
            name = str(it.get("office_name") or it.get("company_name") or "").strip()
            if not siren or not name or siren in seen_sirens:
                continue
            seen_sirens.add(siren)
            hmin = it.get("headcount_min")
            hmax = it.get("headcount_max")
            size = f"{hmin}–{hmax} sal." if hmin and hmax else (f"{hmin}+ sal." if hmin else "")
            loc = it.get("location") or {}
            postcode = str(it.get("postcode") or "").strip()
            companies.append(
                {
                    "siren": siren,
                    "name": name,
                    "sector": str(it.get("naf_label") or "").strip(),
                    "naf": str(it.get("naf") or "").strip(),
                    "size": size,
                    "city": str(it.get("city") or city).strip(),
                    "departement": postcode[:2] if len(postcode) >= 2 else "",
                    "address": f"{postcode} {it.get('city') or city}".strip(),
                    "latitude": loc.get("lat"),
                    "longitude": loc.get("lon"),
                    "score": int(min(95, max(55, round(float(it.get("hiring_potential") or 70))))),
                }
            )
        if idx + 1 < len(job_list):
            time.sleep(0.6)
    return companies


def sync_bonne_boite_prospects(
    db_path: Path,
    cities: Sequence[str] = ("Nice", "Toulon", "Saintes"),
    max_per_city: int = 20,
) -> int:
    """Ajoute les entreprises à fort potentiel La Bonne Boite absentes du CRM."""
    if not storage.db_exists(db_path):
        return 0
    if not _ft_oauth_token("api_labonneboitev2 search office"):
        return 0
    now = datetime.now().isoformat(timespec="seconds")
    rows_to_insert = []
    seen = set()
    for city in cities:
        for comp in fetch_bonne_boite(city)[:max_per_city]:
            if comp["siren"] in seen:
                continue
            seen.add(comp["siren"])
            rows_to_insert.append(
                (
                    comp["siren"],
                    comp["name"],
                    comp["score"],
                    comp["sector"],
                    comp["naf"],
                    comp["size"],
                    "",
                    comp["city"],
                    comp["departement"],
                    comp["address"],
                    comp["latitude"],
                    comp["longitude"],
                    "",
                    0,
                    "—",
                    "à contacter",
                    now,
                )
            )
    if not rows_to_insert:
        return 0
    conn = storage.connect(db_path)
    try:
        conn.executemany(
            """
            INSERT OR IGNORE INTO prospects (
                siren, name, score, sector, naf, size, size_code,
                city, departement, address, latitude, longitude, created, age_years,
                decision_makers, status, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            rows_to_insert,
        )
        conn.commit()
        return len(rows_to_insert)
    finally:
        conn.close()
