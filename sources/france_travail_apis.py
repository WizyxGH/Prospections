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


_LOCAL_ROME_RULES: tuple[tuple[re.Pattern, str], ...] = (
    (re.compile(r"\b(?:fleuriste|art\s+floral|composition\s+florale)\b", re.I), "Fleuriste (D1206)"),
    (re.compile(r"\b(?:plongeur|plongeuse|plonge)\b", re.I), "Plongeur / Plongeuse en restauration (G1605)"),
    (re.compile(r"\b(?:mise\s+en\s+rayon|employ[eé]\s+(?:de\s+)?libre[- ]service|els)\b", re.I), "Mise en rayon libre-service (D1507)"),
    (re.compile(r"\b(?:h[oô]te(?:sse)?\s+de\s+caisse|caissi(?:er|[eè]re))\b", re.I), "Personnel de caisse (D1508)"),
    (re.compile(r"\b(?:boulangerie|p[aâ]tisserie|viennoiserie)\b.*\b(?:vend|accueil|rayon|employ[eé])\b|\b(?:vend|accueil|employ[eé]).*\b(?:boulangerie|p[aâ]tisserie)\b", re.I), "Vente en alimentation / boulangerie (D1106)"),
    (re.compile(r"\b(?:boulang(?:er|[eè]re)|tourier)\b", re.I), "Boulangerie - viennoiserie (D1102)"),
    (re.compile(r"\bp[aâ]tissi(?:er|[eè]re)\b", re.I), "Pâtisserie, confiserie, chocolaterie et glacerie (D1104)"),
    (re.compile(r"\b(?:serveu(?:r|se)|chef\s+de\s+rang|ma[iî]tre\s+d['’]h[oô]tel|commis\s+de\s+salle)\b", re.I), "Service en restauration (G1803)"),
    (re.compile(r"\b(?:barman|barmaid|barista|sommelier|barmans)\b", re.I), "Café, bar et brasserie (G1801)"),
    (re.compile(r"\b(?:cuisini(?:er|[eè]re)|chef\s+de\s+partie|commis\s+de\s+cuisine|second\s+de\s+cuisine|pizza[iï]olo)\b", re.I), "Personnel de cuisine (G1602)"),
    (re.compile(r"\b[eé]quipi(?:er|[eè]re)(?:\s+polyvalent)?\b", re.I), "Équipier polyvalent de restauration rapide (G1603)"),
    (re.compile(r"\b(?:r[eé]ceptionniste|night\s+audit|concierge\s+d['’]h[oô]tel)\b", re.I), "Réception en hôtellerie (G1703)"),
    (re.compile(r"\b(?:femme\s+de\s+chambre|valet\s+de\s+chambre|gouvernant(?:e)?)\b", re.I), "Personnel d'étage (G1501)"),
    (re.compile(r"\b(?:agent\s+d['’]entretien|technicien\s+de\s+surface|m[eé]nage|propret[eé]|nettoyage)\b", re.I), "Nettoyage de locaux (K2204)"),
    (re.compile(r"\b(?:agent\s+de\s+s[eé]curit[eé]|ssiap|vigile)\b", re.I), "Sécurité et surveillance privées (K2503)"),
    (re.compile(r"\b(?:pr[eé]parateur\s+de\s+commandes?|magasinier)\b", re.I), "Magasinage et préparation de commandes (N1103)"),
    (re.compile(r"\b(?:cariste|caces)\b", re.I), "Conduite d'engins de déplacement des charges (N1101)"),
    (re.compile(r"\b(?:livreur|chauffeur[- ]livreur|coursier)\b", re.I), "Livraison / Conduite et livraison par tournées (N4105)"),
    (re.compile(r"\b(?:t[eé]l[eé]conseiller|t[eé]l[eé]op[eé]rateur|t[eé]l[eé]prospection|centre\s+d['’]appels)\b", re.I), "Téléconseil et télévente (D1408)"),
    (re.compile(r"\b(?:conseiller\s+(?:de|en)\s+vente|vendeur|vendeuse|boutique|magasin|pr[eê]t[- ]?[aà][- ]?porter|luxe)\b", re.I), "Vente en habillement et accessoires de la personne (D1214)"),
    (re.compile(r"\b(?:ui\s*\/?\s*ux|ux\s*\/?\s*ui|product\s+designer|webdesigner|graphiste|directeur\s+artistique|motion\s+design)\b", re.I), "Conception de contenus multimédias (E1104)"),
    (re.compile(r"\b(?:d[eé]veloppeu(?:r|se)|software\s+engineer|fullstack|front[- ]?end|back[- ]?end|devops)\b", re.I), "Études et développement informatique (M1805)"),
    (re.compile(r"\b(?:community\s+manager|social\s+media|charg[eé]\s+de\s+communication|marketing\s+digital)\b", re.I), "Communication (E1103)"),
    (re.compile(r"\b(?:r[eé]ception|h[oô]te(?:sse)?\s+d['’]accueil|agent\s+d['’]accueil|secr[eé]taire|assistant(?:e)?\s+administrati)\b", re.I), "Accueil et renseignements (M1601)"),
    (re.compile(r"\bcomptable\b", re.I), "Comptabilité (M1203)"),
    (re.compile(r"\b(?:technicien\s+de\s+maintenance|maintenance\s+multitechnique|agent\s+technique)\b", re.I), "Entretien et surveillance du patrimoine bâti (I1203)"),
)


def infer_local_rome(title: str, existing_metier: str = "") -> str:
    """Retourne un libellé avec code ROME officiel (ex: 'Fleuriste (D1206)') si absent."""
    cur = (existing_metier or "").strip()
    if re.search(r"\([A-Z]\d{4}\)\s*$", cur):
        return cur
    t = (title or "").strip()
    if t:
        for pat, rome_label in _LOCAL_ROME_RULES:
            if pat.search(t):
                return rome_label
    return cur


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
                            if code:
                                lbl = re.sub(rf"^{re.escape(code)}\s*[:\-–]\s*", "", lbl, flags=re.I).strip()
                            else:
                                lbl = re.sub(r"^[A-Z]\d{4}\s*[:\-–]\s*", "", lbl).strip()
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
        for t in titles:
            if t not in preds:
                local_lbl = infer_local_rome(t)
                if local_lbl and re.search(r"\([A-Z]\d{4}\)\s*$", local_lbl):
                    preds[t] = local_lbl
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
