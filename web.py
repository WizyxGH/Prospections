"""Interface locale de recherche d'offres et de gestion des prospects/réseau.

    python web.py                 # ouvre http://127.0.0.1:8765 dans le navigateur
    python web.py --port 9000 --no-browser

- Recherche et consultation des prospects locaux (prospects.db) avec messages prêts à copier.
- Actions directes : mise à jour du statut, prise de notes, programmation des relances.
- Suivi du réseau LinkedIn (network.db).
- Agrégation d'offres freelance et CDI (missions.py).
Écoute uniquement sur 127.0.0.1 : l'interface n'est pas exposée au réseau.
"""
import argparse
import gzip
import json
import os
import re
import sqlite3
import threading
import time
import unicodedata
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import date, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlparse
import urllib.request

import company_sync
import company_profiles
import followup
import missions
import recherche
import recommendations
from geo import build_geo_condition
from scraper_guard import quota_guard

_WEB_ROOT = Path(__file__).with_name("web")
_WEB_DIST = _WEB_ROOT / "dist"
WEB_DIR = _WEB_DIST if (_WEB_DIST / "index.html").exists() else _WEB_ROOT
PAGE = WEB_DIR / "index.html"
PROSPECTS_DB = Path("prospects.db")
NETWORK_DB = Path("network.db")


def get_db(path: Path) -> sqlite3.Connection:
    """Ouvre une connexion SQLite avec WAL et pragmas de haute performance."""
    conn = sqlite3.connect(path, timeout=10.0)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA journal_mode = WAL")
    conn.execute("PRAGMA synchronous = NORMAL")
    conn.execute("PRAGMA cache_size = -32000")
    conn.execute("PRAGMA temp_store = MEMORY")
    return conn


def extract_domain_root(url_or_domain: str) -> str:
    """Extrait la racine d'un nom de domaine pour matching (ex: app-basta.com -> basta, artich.io -> artich)."""
    if not url_or_domain:
        return ""
    d = re.sub(r"^https?://", "", url_or_domain.lower().strip()).split("/")[0].split("?")[0].split(":")[0]
    d = re.sub(r"^www\.", "", d)
    d = re.sub(r"\.(com|fr|io|org|net|co|app|dev|eu|ai|tech|agency)$", "", d)
    d = re.sub(r"^(app-|get-|my-)", "", d)
    return re.sub(r"[^a-z0-9]", "", d)


def normalize_brand(name: str) -> str:
    """Normalise un nom de marque pour réconcilier annonces et prospects."""
    if not name:
        return ""
    n = re.sub(r"\([^)]*\)", "", name.lower().strip())
    n = re.sub(r"\[[^\]]*\]", "", n)
    n = re.sub(r"\.(com|fr|io|org|net|co|app|dev|eu|ai|tech)", "", n)
    stopwords = {"sas", "sarl", "sa", "sasu", "eurl", "app", "site", "agence", "groupe", "group", "france", "rh", "recrutement"}
    tokens = [w for w in re.split(r"[^a-z0-9]+", n) if w and w not in stopwords]
    return "".join(tokens)


def ensure_offers_table(conn: sqlite3.Connection):
    """Garantit l'existence de la table de stockage persistant des offres."""
    conn.execute("""
        CREATE TABLE IF NOT EXISTS offers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            url TEXT UNIQUE,
            title TEXT,
            company TEXT,
            location TEXT,
            remote TEXT,
            contract TEXT,
            source TEXT,
            rate TEXT,
            score INTEGER,
            summary TEXT,
            metier TEXT,
            city TEXT,
            published TEXT,
            first_seen_at TEXT,
            last_seen_at TEXT,
            status TEXT DEFAULT 'nouveau',
            notes TEXT DEFAULT '',
            education TEXT DEFAULT '',
            certifications TEXT DEFAULT '',
            experience_req TEXT DEFAULT '',
            skills_req TEXT DEFAULT '',
            details_snippet TEXT DEFAULT ''
        )
    """)
    for col in ("education", "certifications", "experience_req", "skills_req", "details_snippet"):
        try:
            conn.execute(f"ALTER TABLE offers ADD COLUMN {col} TEXT DEFAULT ''")
        except Exception:
            pass
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_url ON offers(url)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_contract ON offers(contract)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_score ON offers(score DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_status ON offers(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_company ON offers(company)")


def ensure_indexes():
    """Garantit l'existence des index pour des requêtes instantanées."""
    if PROSPECTS_DB.exists():
        conn = get_db(PROSPECTS_DB)
        try:
            ensure_offers_table(conn)
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_score ON prospects(score DESC)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_status ON prospects(status)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_city ON prospects(city)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_dept ON prospects(departement)")
        except Exception:
            pass
        finally:
            conn.close()
    if NETWORK_DB.exists():
        conn = get_db(NETWORK_DB)
        try:
            conn.execute("CREATE INDEX IF NOT EXISTS idx_network_score ON network(score DESC)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_network_status ON network(status)")
        except Exception:
            pass
        finally:
            conn.close()


def store_offers(offers: list) -> int:
    """Stocke ou met à jour les offres dans SQLite en préservant le statut et les notes utilisateur."""
    if not offers or not PROSPECTS_DB.exists():
        return 0
    now = datetime.now().isoformat(timespec="seconds")
    saved = 0
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        rows = []
        for o in offers:
            url = (o.get("url") or "").strip()
            if not url:
                continue
            contract = missions.detect_contract(
                o.get("title") or "",
                o.get("summary") or o.get("details") or "",
                o.get("contract") or o.get("offer_type") or ""
            )
            score = int(o.get("score") or 0)
            rows.append((
                url,
                o.get("title") or "",
                o.get("company") or "",
                o.get("location") or "",
                o.get("remote") or "",
                contract,
                o.get("source") or "",
                o.get("rate") or "",
                score,
                o.get("summary") or "",
                o.get("metier") or "",
                o.get("city") or "",
                o.get("published") or "",
                now,
                now,
                o.get("education") or "",
                o.get("certifications") or "",
                o.get("experience_req") or "",
                o.get("skills_req") or "",
                o.get("details_snippet") or "",
            ))
        if rows:
            conn.executemany("""
                INSERT INTO offers (
                    url, title, company, location, remote, contract, source,
                    rate, score, summary, metier, city, published, first_seen_at, last_seen_at, status, notes,
                    education, certifications, experience_req, skills_req, details_snippet
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nouveau', '', ?, ?, ?, ?, ?)
                ON CONFLICT(url) DO UPDATE SET
                    title = excluded.title,
                    company = excluded.company,
                    location = excluded.location,
                    remote = excluded.remote,
                    contract = excluded.contract,
                    source = excluded.source,
                    rate = excluded.rate,
                    score = excluded.score,
                    summary = excluded.summary,
                    metier = excluded.metier,
                    city = excluded.city,
                    published = COALESCE(excluded.published, offers.published),
                    last_seen_at = excluded.last_seen_at,
                    education = CASE WHEN excluded.education != '' THEN excluded.education ELSE offers.education END,
                    certifications = CASE WHEN excluded.certifications != '' THEN excluded.certifications ELSE offers.certifications END,
                    experience_req = CASE WHEN excluded.experience_req != '' THEN excluded.experience_req ELSE offers.experience_req END,
                    skills_req = CASE WHEN excluded.skills_req != '' THEN excluded.skills_req ELSE offers.skills_req END,
                    details_snippet = CASE WHEN excluded.details_snippet != '' THEN excluded.details_snippet ELSE offers.details_snippet END
            """, rows)
            conn.commit()
            _bump_db_version()
        return len(rows)
    finally:
        conn.close()


def get_stored_offers(
    q: str = "",
    contract: str = "",
    remote: str = "",
    status: str = "",
    metier: str = "",
    min_score: int = 0,
    limit: int = 10000,
) -> list:
    """Récupère les offres stockées en base avec filtres instantanés."""
    if not PROSPECTS_DB.exists():
        return []
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        clauses, params = [], []
        if min_score > 0:
            clauses.append("score >= ?")
            params.append(min_score)
        if contract in ("freelance", "cdi", "cdd", "alternance", "stage", "interim"):
            clauses.append("contract = ?")
            params.append(contract)
        if remote == "full":
            clauses.append("remote = 'full'")
        if status:
            clauses.append("status = ?")
            params.append(status)
        else:
            clauses.append("status NOT IN ('expiré', 'rejeté')")
        if metier:
            clauses.append("metier LIKE ?")
            params.append(f"%{metier}%")
        if q.strip():
            for word in q.strip().split():
                clauses.append(
                    "(title LIKE ? OR company LIKE ? OR summary LIKE ? OR notes LIKE ? "
                    "OR details_snippet LIKE ? OR skills_req LIKE ? OR education LIKE ? OR experience_req LIKE ?)"
                )
                pat = f"%{word}%"
                params.extend([pat] * 8)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        sql = f"SELECT * FROM offers {where_sql} ORDER BY score DESC, last_seen_at DESC LIMIT ?"
        params.append(limit)
        rows = conn.execute(sql, params).fetchall()

        # Réconciliation O(1) avec les entreprises du CRM
        domain_map: dict = {}
        brand_map: dict = {}
        try:
            for p_row in conn.execute("SELECT siren, name, website, status, score, sector, size, decision_makers FROM prospects").fetchall():
                p_siren, p_name, p_web, p_st, p_sc, p_sec, p_sz, p_dm = p_row
                match_obj = {
                    "siren": p_siren,
                    "name": p_name,
                    "status": p_st,
                    "website": p_web,
                    "score": p_sc,
                    "sector": p_sec or "",
                    "size": p_sz or "",
                    "decision_makers": p_dm or "",
                }
                dom = extract_domain_root(p_web)
                brand = normalize_brand(p_name)
                if dom and len(dom) >= 3 and dom not in domain_map:
                    domain_map[dom] = match_obj
                if brand and len(brand) >= 3 and brand not in brand_map:
                    brand_map[brand] = match_obj
        except Exception:
            pass

        results = []
        for r in rows:
            o = dict(r)
            o_brand = normalize_brand(o.get("company", ""))
            o_dom = extract_domain_root(o.get("url", ""))
            p_match = (
                domain_map.get(o_dom)
                or domain_map.get(o_brand)
                or brand_map.get(o_brand)
                or brand_map.get(o_dom)
            )
            o["prospect_match"] = p_match
            o = recommendations.apply_recommendations_to_offer(o)
            results.append(o)
        return results
    finally:
        conn.close()


def update_offer(url: str, status: str = None, notes: str = None) -> bool:
    """Met à jour le statut ou les notes d'une offre enregistrée."""
    if not PROSPECTS_DB.exists() or not url:
        return False
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        updates, params = [], []
        if status is not None:
            updates.append("status = ?")
            params.append(status)
        if notes is not None:
            updates.append("notes = ?")
            params.append(notes)
        if not updates:
            return False
        params.append(url)
        conn.execute(f"UPDATE offers SET {', '.join(updates)} WHERE url = ?", params)
        conn.commit()
        return True
    finally:
        conn.close()


SEARCH_TYPES = {
    "freelance": lambda city, remote: missions.search_missions("freelance", city, RESULT_LIMIT, full_remote_only=remote),
    "cdi": lambda city, remote: missions.search_missions("cdi", city, RESULT_LIMIT, full_remote_only=remote),
    "cdd": lambda city, remote: missions.search_missions("cdd", city, RESULT_LIMIT, full_remote_only=remote),
    "local": lambda city, remote: [] if remote else missions.search_local_jobs(city, RESULT_LIMIT),
}
RESULT_LIMIT = int(os.getenv("WEB_RESULT_LIMIT", "1500"))
CACHE_SECONDS = int(os.getenv("WEB_CACHE_SECONDS", "1800"))
_cache: dict = {}
_cache_lock = threading.Lock()


def run_search(types: list, city: str, remote: bool, force: bool = False) -> dict:
    key = (tuple(sorted(types)), city.lower(), remote)
    if not force:
        with _cache_lock:
            cached = _cache.get(key)
            if cached and time.time() - cached["at"] < CACHE_SECONDS:
                return {**cached["result"], "cached": True}

    started = time.time()
    offers, errors = [], []
    with ThreadPoolExecutor(max_workers=min(len(types), 8)) as pool:
        futures = {kind: pool.submit(SEARCH_TYPES[kind], city, remote) for kind in types}
        for kind, future in futures.items():
            try:
                offers.extend(asdict(offer) for offer in future.result())
            except Exception as error:  # une recherche en échec ne doit pas masquer les autres
                errors.append(f"{kind} : {error}")

    new_count = 0
    if offers:
        try:
            new_count = store_offers(offers)
            # Enrichit les offres renvoyées avec leur statut, first_seen_at et notes stockés
            stored_map = {row["url"]: row for row in get_stored_offers(limit=len(offers) * 3)}
            for o in offers:
                u = o.get("url")
                if u and u in stored_map:
                    o["status"] = stored_map[u].get("status", "nouveau")
                    o["notes"] = stored_map[u].get("notes", "")
                    o["first_seen_at"] = stored_map[u].get("first_seen_at", "")
                    o["last_seen_at"] = stored_map[u].get("last_seen_at", "")
        except Exception:
            pass

    result = {
        "offers": offers,
        "errors": errors,
        "seconds": round(time.time() - started),
        "cached": False,
        "new_count": new_count
    }
    with _cache_lock:
        _cache[key] = {"at": time.time(), "result": result}
    return result


def config_payload() -> dict:
    return {
        "city": recherche.DEFAULT_CITY,
        "metiers": [{"nom": m.nom, "recherches": list(m.recherches)} for m in recherche.METIERS],
        "types": list(SEARCH_TYPES),
        "has_prospects": PROSPECTS_DB.exists(),
        "has_network": NETWORK_DB.exists(),
    }


def get_all_network_contacts() -> list:
    if not NETWORK_DB.exists():
        return []
    conn = get_db(NETWORK_DB)
    try:
        rows = conn.execute("SELECT name, company, title, linkedin_url, connected_on, degree FROM network").fetchall()
        return [dict(r) for r in rows]
    except Exception:
        return []
    finally:
        conn.close()


def find_network_matches(prospect_name: str, network_contacts: list) -> list:
    if not prospect_name or not network_contacts:
        return []
    t = unicodedata.normalize("NFKD", prospect_name).encode("ascii", "ignore").decode()
    t = re.sub(r"[^a-z0-9 ]+", " ", t.lower()).strip()
    stop = {"sas", "sarl", "sa", "sasu", "groupe", "group", "france", "the", "ste", "nice", "paca", "solutions"}
    p_tokens = set(w for w in t.split() if len(w) >= 3 and w not in stop)
    if not p_tokens:
        return []

    matches = []
    for c in network_contacts:
        comp = c.get("company") or ""
        ct = unicodedata.normalize("NFKD", comp).encode("ascii", "ignore").decode()
        ct = re.sub(r"[^a-z0-9 ]+", " ", ct.lower()).strip()
        c_tokens = set(w for w in ct.split() if len(w) >= 3 and w not in stop)
        if p_tokens & c_tokens:
            matches.append(c)
    return matches


def get_prospects(
    q: str = "",
    loc: str = "",
    radius: str = "",
    status: str = "",
    size: str = "",
    min_score: int = 0,
    has_email: bool = False,
    limit: int = 250,
) -> list:
    if not PROSPECTS_DB.exists():
        return []
    conn = get_db(PROSPECTS_DB)
    try:
        clauses, params = [], []

        if min_score > 0:
            clauses.append("score >= ?")
            params.append(min_score)

        if status:
            if status == "actifs":
                clauses.append("LOWER(status) NOT IN ('pas intéressé', 'ne recrute pas', 'blacklisté', 'archivé', 'refusé')")
            else:
                clauses.append("LOWER(status) = LOWER(?)")
                params.append(status)

        if size:
            if size == "micro":
                clauses.append("size_code IN ('01', '02', '03')")
            elif size == "pme":
                clauses.append("size_code IN ('11', '12')")
            elif size == "eti":
                clauses.append("size_code IN ('21', '22', '31', '32')")

        if has_email:
            clauses.append("(emails != '' AND emails IS NOT NULL)")

        # Gestion du lieu et du rayon géographique
        geo_clause, geo_params = build_geo_condition(loc, radius, is_prospect=True)
        if geo_clause:
            clauses.append(geo_clause)
            params.extend(geo_params)

        # Mots-clés de recherche
        q_clean = q.strip().lower()
        if q_clean:
            for word in q_clean.split():
                clauses.append("(name LIKE ? OR sector LIKE ? OR decision_makers LIKE ? OR notes LIKE ? OR emails LIKE ?)")
                pat = f"%{word}%"
                params.extend([pat, pat, pat, pat, pat])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        query = f"SELECT * FROM prospects {where_sql} ORDER BY score DESC, updated_at DESC LIMIT ?"
        params.append(limit)

        rows = conn.execute(query, params).fetchall()
        net_contacts = get_all_network_contacts()

        offers_lookup = []
        try:
            for o_row in conn.execute("SELECT company, title, url, source, score, contract, remote, rate, summary FROM offers WHERE status NOT IN ('expiré', 'rejeté')").fetchall():
                o_comp, o_title, o_url, o_src, o_sc, o_ct, o_rm, o_rt, o_sm = o_row
                offers_lookup.append({
                    "company": o_comp,
                    "title": o_title,
                    "url": o_url,
                    "source": o_src,
                    "score": o_sc,
                    "contract": o_ct or "",
                    "remote": o_rm or "",
                    "rate": o_rt or "",
                    "summary": o_sm or "",
                    "brand": normalize_brand(o_comp),
                    "domain": extract_domain_root(o_url),
                })
        except Exception:
            pass

        results = []
        for r in rows:
            p = dict(r)
            p_brand = normalize_brand(p.get("name", ""))
            p_dom = extract_domain_root(p.get("website", ""))
            active_offer = None
            for o in offers_lookup:
                if p_dom and len(p_dom) >= 3 and (p_dom == o["domain"] or p_dom == o["brand"]):
                    active_offer = {
                        "title": o["title"],
                        "url": o["url"],
                        "company": o["company"],
                        "source": o["source"],
                        "score": o["score"],
                        "contract": o["contract"],
                        "remote": o["remote"],
                        "rate": o["rate"],
                        "summary": o["summary"],
                    }
                    break
                elif p_brand and len(p_brand) >= 3 and (p_brand == o["brand"] or p_brand == o["domain"]):
                    active_offer = {
                        "title": o["title"],
                        "url": o["url"],
                        "company": o["company"],
                        "source": o["source"],
                        "score": o["score"],
                        "contract": o["contract"],
                        "remote": o["remote"],
                        "rate": o["rate"],
                        "summary": o["summary"],
                    }
                    break
            p["active_offer"] = active_offer
            p["network_connections"] = find_network_matches(p.get("name", ""), net_contacts)
            p = recommendations.apply_recommendations_to_prospect(p)
            results.append(p)
        return results
    except Exception:
        return []
    finally:
        conn.close()


def update_prospect(siren: str, status: str = None, notes: str = None, next_action_at: str = None, relances: int = None) -> bool:
    if not PROSPECTS_DB.exists():
        return False
    conn = get_db(PROSPECTS_DB)
    try:
        updates, params = [], []
        if status is not None:
            updates.append("status = ?")
            params.append(status)
            if status.lower() in ("refusé", "archivé", "blacklisté") and next_action_at is None:
                updates.append("next_action_at = ''")
        if notes is not None:
            updates.append("notes = ?")
            params.append(notes)
        if next_action_at is not None:
            updates.append("next_action_at = ?")
            params.append(next_action_at)
        if relances is not None:
            updates.append("relances = ?")
            params.append(relances)
        if not updates:
            return False
        params.append(siren)
        conn.execute(f"UPDATE prospects SET {', '.join(updates)} WHERE siren = ?", params)
        # Si le prospect est marqué "refusé" ou "archivé", archiver également ses offres actives associées
        if status is not None and status.lower() in ("refusé", "archivé"):
            row = conn.execute("SELECT name, website FROM prospects WHERE siren = ?", (siren,)).fetchone()
            if row:
                p_brand = normalize_brand(row["name"] or "")
                p_dom = extract_domain_root(row["website"] or "")
                for off in conn.execute("SELECT url, company FROM offers WHERE status NOT IN ('archivé', 'expiré', 'rejeté')").fetchall():
                    o_brand = normalize_brand(off["company"] or "")
                    o_dom = extract_domain_root(off["url"] or "")
                    if (p_dom and len(p_dom) >= 3 and (p_dom == o_dom or p_dom == o_brand)) or (p_brand and len(p_brand) >= 3 and (p_brand == o_brand or p_brand == o_dom)):
                        conn.execute("UPDATE offers SET status = 'archivé' WHERE url = ?", (off["url"],))
        conn.commit()
        return True
    finally:
        conn.close()


def prospect_mark_sent(siren: str) -> dict:
    if not PROSPECTS_DB.exists():
        return {"error": "Base prospects.db absente"}
    conn = get_db(PROSPECTS_DB)
    try:
        row = conn.execute("SELECT * FROM prospects WHERE siren = ?", (siren,)).fetchone()
        if not row:
            return {"error": "Prospect introuvable"}
        current_status = str(row["status"] or "à contacter").strip()
        current_relances = int(row["relances"] or 0)
        today = date.today()

        if current_status in ("à contacter", ""):
            next_status = "email envoyé"
            next_relances = 1
            next_date = (today + timedelta(days=4)).isoformat()
        elif current_status in ("email envoyé", "contacté"):
            next_status = "relance 1"
            next_relances = 2
            next_date = (today + timedelta(days=6)).isoformat()
        elif current_status == "relance 1":
            next_status = "relance 2"
            next_relances = 3
            next_date = ""
        else:
            next_status = "relance 1"
            next_relances = current_relances + 1
            next_date = (today + timedelta(days=4)).isoformat()

        conn.execute(
            "UPDATE prospects SET status = ?, relances = ?, next_action_at = ? WHERE siren = ?",
            (next_status, next_relances, next_date, siren),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM prospects WHERE siren = ?", (siren,)).fetchone()
        return dict(updated)
    finally:
        conn.close()


def get_network(q: str = "", loc: str = "", radius: str = "all", status: str = "", limit: int = 250) -> list:
    if not NETWORK_DB.exists():
        return []
    conn = get_db(NETWORK_DB)
    try:
        clauses, params = [], []
        # Filtrage géographique cohérent avec le rayon
        geo_clause, geo_params = build_geo_condition(loc, radius, is_prospect=False)
        if geo_clause:
            clauses.append(geo_clause)
            params.extend(geo_params)
        if status:
            if status == "actifs":
                clauses.append("LOWER(status) NOT IN ('pas intéressé', 'ne recrute pas', 'blacklisté', 'archivé', 'refusé')")
            else:
                clauses.append("LOWER(status) = LOWER(?)")
                params.append(status)
        if q.strip():
            for word in q.strip().split():
                clauses.append("(name LIKE ? OR company LIKE ? OR title LIKE ? OR notes LIKE ?)")
                pat = f"%{word}%"
                params.extend([pat, pat, pat, pat])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        query = f"SELECT * FROM network {where_sql} ORDER BY score DESC, updated_at DESC LIMIT ?"
        params.append(limit)

        rows = conn.execute(query, params).fetchall()
        return [dict(r) for r in rows]
    except Exception:
        return []
    finally:
        conn.close()


def update_network(linkedin_url: str, status: str = None, notes: str = None) -> bool:
    if not NETWORK_DB.exists():
        return False
    conn = get_db(NETWORK_DB)
    try:
        updates, params = [], []
        if status is not None:
            updates.append("status = ?")
            params.append(status)
        if notes is not None:
            updates.append("notes = ?")
            params.append(notes)
        if not updates:
            return False
        params.append(linkedin_url)
        conn.execute(f"UPDATE network SET {', '.join(updates)} WHERE linkedin_url = ?", params)
        conn.commit()
        return True
    finally:
        conn.close()


_COMPANY_DOMAIN_CACHE: dict[str, str] = {}
_COMPANY_DOMAIN_LOCK = threading.Lock()
_RESPONSE_CACHE: dict[str, tuple[int, bytes, bytes]] = {}
_RESPONSE_CACHE_LOCK = threading.Lock()
_DB_VERSION = 1


def _bump_db_version():
    global _DB_VERSION
    with _RESPONSE_CACHE_LOCK:
        _DB_VERSION += 1
        _RESPONSE_CACHE.clear()
_COMPANY_DOMAIN_FILE = Path(__file__).resolve().parent / "data" / "company_domains.json"
_IGNORED_LOGO_HOSTS = {
    "linkedin.com", "indeed.com", "indeed.fr", "hellowork.com", "francetravail.fr",
    "pole-emploi.fr", "glassdoor.com", "glassdoor.fr", "welcometothejungle.com",
    "malt.fr", "malt.com", "free-work.com", "meteojob.com", "apec.fr", "cadremploi.fr",
}


def _resolve_company_domain(company_name: str) -> str:
    """Résout le domaine web probable d'une entreprise avec cache disque."""
    key = re.sub(r"\s+", " ", (company_name or "").strip().lower())
    if not key or key in ("entreprise", "confidentiel", "anonyme", "non précisé", "client final", "—", "-"):
        return ""
    with _COMPANY_DOMAIN_LOCK:
        if not _COMPANY_DOMAIN_CACHE and _COMPANY_DOMAIN_FILE.exists():
            try:
                _COMPANY_DOMAIN_CACHE.update(json.loads(_COMPANY_DOMAIN_FILE.read_text(encoding="utf-8")))
            except Exception:
                pass
        if key in _COMPANY_DOMAIN_CACHE:
            return _COMPANY_DOMAIN_CACHE[key]

    domain = ""
    try:
        req = urllib.request.Request(
            f"https://autocomplete.clearbit.com/v1/companies/suggest?query={quote(company_name.strip())}",
            headers={"User-Agent": "Mozilla/5.0"},
        )
        with urllib.request.urlopen(req, timeout=3) as resp:
            items = json.loads(resp.read().decode("utf-8"))
            for item in items or []:
                d = (item.get("domain") or "").strip().lower()
                if d and not any(d == h or d.endswith("." + h) for h in _IGNORED_LOGO_HOSTS):
                    domain = d
                    break
    except Exception:
        domain = ""

    with _COMPANY_DOMAIN_LOCK:
        _COMPANY_DOMAIN_CACHE[key] = domain
        try:
            _COMPANY_DOMAIN_FILE.parent.mkdir(parents=True, exist_ok=True)
            _COMPANY_DOMAIN_FILE.write_text(json.dumps(_COMPANY_DOMAIN_CACHE, ensure_ascii=False, indent=2), encoding="utf-8")
        except Exception:
            pass
    return domain


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlparse(self.path)
        params = {key: values[-1] for key, values in parse_qs(url.query).items()}
        if url.path == "/":
            self._send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
        elif url.path == "/favicon.ico":
            # Reponse 204 No Content pour eviter l'erreur 404 dans la console du navigateur
            self.send_response(204)
            self.end_headers()
        elif url.path == "/api/config":
            self._json(config_payload())
        elif url.path == "/api/company-logo":
            name = params.get("name", "").strip()
            domain = _resolve_company_domain(name) if name else ""
            if domain:
                self.send_response(302)
                self.send_header("Location", f"https://www.google.com/s2/favicons?domain={quote(domain)}&sz=64")
                self.send_header("Cache-Control", "public, max-age=86400")
                self.end_headers()
            else:
                self.send_response(404)
                self.end_headers()
        elif url.path == "/api/prospects":
            q = params.get("q", "")
            loc = params.get("loc", "")
            radius = params.get("radius", "")
            status = params.get("status", "")
            size = params.get("size", "")
            try:
                min_score = int(params.get("min_score", "0"))
            except ValueError:
                min_score = 0
            has_email = params.get("has_email") in ("1", "true")
            self._cached_json(
                f"prospects:{q}:{loc}:{radius}:{status}:{size}:{min_score}:{has_email}",
                lambda: {"prospects": get_prospects(q, loc, radius, status, size, min_score, has_email)},
            )
        elif url.path == "/api/network":
            q = params.get("q", "")
            loc = params.get("loc", "")
            radius = params.get("radius", "all")
            status = params.get("status", "")
            self._cached_json(
                f"network:{q}:{loc}:{radius}:{status}",
                lambda: {"network": get_network(q, loc, radius, status=status)},
            )
        elif url.path == "/api/offers/detail":
            offer_url = params.get("url", "").strip()
            if not offer_url or not PROSPECTS_DB.exists():
                self._json({"error": "url requise"}, 400)
                return
            conn = get_db(PROSPECTS_DB)
            try:
                ensure_offers_table(conn)
                row = conn.execute("SELECT * FROM offers WHERE url = ?", (offer_url,)).fetchone()
                if not row:
                    self._json({"error": "Offre introuvable"}, 404)
                    return
                o = dict(row)
                expired = o.get("status") == "expiré"
                if not expired and not (o.get("details_snippet") or "").strip():
                    extra = missions.fetch_offer_details(offer_url, o.get("title") or "")
                    if extra.get("expired"):
                        expired = True
                        o["status"] = "expiré"
                        o["score"] = 0
                        conn.execute("UPDATE offers SET status = 'expiré', score = 0 WHERE url = ?", (offer_url,))
                        conn.commit()
                        _bump_db_version()
                    elif extra:
                        for k in ("details_snippet", "education", "certifications", "experience_req", "skills_req", "rate"):
                            if extra.get(k) and not (o.get(k) or "").strip():
                                o[k] = extra[k]
                        conn.execute(
                            """UPDATE offers SET
                                details_snippet = COALESCE(NULLIF(details_snippet, ''), ?),
                                education = COALESCE(NULLIF(education, ''), ?),
                                certifications = COALESCE(NULLIF(certifications, ''), ?),
                                experience_req = COALESCE(NULLIF(experience_req, ''), ?),
                                skills_req = COALESCE(NULLIF(skills_req, ''), ?),
                                rate = COALESCE(NULLIF(rate, ''), ?)
                               WHERE url = ?""",
                            (
                                o.get("details_snippet") or "",
                                o.get("education") or "",
                                o.get("certifications") or "",
                                o.get("experience_req") or "",
                                o.get("skills_req") or "",
                                o.get("rate") or "",
                                offer_url,
                            ),
                        )
                        conn.commit()
                        _bump_db_version()
                self._json({"offer": o, "expired": expired})
            finally:
                conn.close()
        elif url.path == "/api/offers":
            q = params.get("q", "")
            contract = params.get("contract", "")
            remote = params.get("remote", "")
            status = params.get("status", "")
            metier = params.get("metier", "")
            try:
                min_score = int(params.get("min_score", "0"))
            except ValueError:
                min_score = 0
            try:
                limit = int(params.get("limit", "10000"))
            except ValueError:
                limit = 10000
            def _build_offers():
                stored = get_stored_offers(q=q, contract=contract, remote=remote, status=status, metier=metier, min_score=min_score, limit=limit)
                counts = {"nouveau": 0, "sauvegardé": 0, "postulé": 0, "archivé": 0, "expiré": 0}
                if PROSPECTS_DB.exists():
                    try:
                        c = get_db(PROSPECTS_DB)
                        for row in c.execute("SELECT status, count(*) FROM offers GROUP BY status").fetchall():
                            st = (row[0] or "nouveau").lower()
                            if st in counts:
                                counts[st] = row[1]
                        c.close()
                    except Exception:
                        pass
                return {"offers": stored, "total": len(stored), "counts": counts}
            self._cached_json(
                f"offers:{q}:{contract}:{remote}:{status}:{metier}:{min_score}:{limit}",
                _build_offers,
            )
        elif url.path == "/api/recommendations":
            self._json(recommendations.get_recommendations())
        elif url.path == "/api/settings":
            self._json(recommendations.get_user_settings())
        elif url.path == "/api/search":
            types = [t for t in params.get("types", "").split(",") if t in SEARCH_TYPES]
            city = params.get("city", "").strip() or recherche.DEFAULT_CITY
            if not types:
                self._json({"error": "Choisis au moins un type de recherche."}, 400)
                return
            self._json(run_search(types, city, params.get("remote") == "1", force=params.get("force") == "1"))
        else:
            # Fichiers statiques (CSS, JS, SVG, images...)
            clean_path = url.path.lstrip("/")
            if clean_path and not clean_path.startswith("api/"):
                try:
                    file_path = (WEB_DIR / clean_path).resolve()
                    if file_path.is_file() and str(file_path).startswith(str(WEB_DIR.resolve())):
                        ext = file_path.suffix.lower()
                        mime_map = {
                            ".css": "text/css; charset=utf-8",
                            ".js": "application/javascript; charset=utf-8",
                            ".svg": "image/svg+xml",
                            ".png": "image/png",
                            ".jpg": "image/jpeg",
                            ".jpeg": "image/jpeg",
                            ".ico": "image/x-icon",
                            ".json": "application/json; charset=utf-8",
                            ".html": "text/html; charset=utf-8",
                        }
                        content_type = mime_map.get(ext, "application/octet-stream")
                        cache_hdr = "public, max-age=31536000, immutable" if clean_path.startswith("assets/") else "no-store"
                        self._send(200, file_path.read_bytes(), content_type, cache_control=cache_hdr)
                        return
                except Exception:
                    pass
                if Path(clean_path).suffix == "":
                    self._send(200, PAGE.read_bytes(), "text/html; charset=utf-8")
                    return
            self._send(404, b"introuvable", "text/plain; charset=utf-8")

    def do_POST(self):
        url = urlparse(self.path)
        length = int(self.headers.get("Content-Length", 0))
        body = self.rfile.read(length) if length > 0 else b"{}"
        try:
            data = json.loads(body.decode("utf-8")) if body else {}
        except Exception:
            self._json({"error": "JSON invalide"}, 400)
            return

        if url.path == "/api/offers/update":
            offer_url = data.get("url")
            if not offer_url:
                self._json({"error": "url requise"}, 400)
                return
            ok = update_offer(offer_url, status=data.get("status"), notes=data.get("notes"))
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/offers/dismiss":
            url_str = data.get("url")
            if not url_str:
                self._json({"error": "url requise"}, 400)
                return
            title = data.get("title", "")
            company = data.get("company", "")
            category = data.get("category", "")
            keyword = data.get("keyword", "")
            ok = recommendations.dismiss_offer(
                url_str,
                title=title,
                company=company,
                category=category,
                keyword=keyword,
                block_company=bool(data.get("block_company", False)),
            )
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/recommendations/restore":
            url_str = data.get("url")
            ok = recommendations.restore_offer(url_str)
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/recommendations/unblock-company":
            company = data.get("company", "")
            ok = recommendations.unblock_company(company)
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/recommendations/unblock-keyword":
            keyword = data.get("keyword", "")
            ok = recommendations.unblock_keyword(keyword)
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/recommendations/reset":
            ok = recommendations.reset_recommendations()
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/settings/notifications":
            current = recommendations.get_user_settings()
            if "notifications" not in current:
                current["notifications"] = {}
            current["notifications"].update(data.get("notifications", {}))
            ok = recommendations.save_user_settings(current)
            self._json({"ok": ok, "settings": current})
        elif url.path == "/api/settings/profile":
            current = recommendations.get_user_settings()
            profile = current.get("profile") or {}
            profile.update(data.get("profile", {}))
            current["profile"] = profile
            ok = recommendations.save_user_settings(current)
            rescored = recommendations.rescore_offers_from_profile(profile) if ok else 0
            _bump_db_version()
            self._json({"ok": ok, "settings": current, "rescored": rescored})
        elif url.path == "/api/settings/alerts":
            current = recommendations.get_user_settings()
            alerts = data.get("alerts", [])
            if isinstance(alerts, list):
                current["alerts"] = alerts
            ok = recommendations.save_user_settings(current)
            self._json({"ok": ok, "settings": current})
        elif url.path == "/api/prospects/update":
            siren = data.get("siren")
            if not siren:
                self._json({"error": "siren requis"}, 400)
                return
            ok = update_prospect(
                siren,
                status=data.get("status"),
                notes=data.get("notes"),
                next_action_at=data.get("next_action_at"),
                relances=data.get("relances"),
            )
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/prospects/sent":
            siren = data.get("siren")
            if not siren:
                self._json({"error": "siren requis"}, 400)
                return
            res = prospect_mark_sent(siren)
            _bump_db_version()
            self._json(res)
        elif url.path == "/api/network/update":
            url_val = data.get("linkedin_url")
            if not url_val:
                self._json({"error": "linkedin_url requis"}, 400)
                return
            ok = update_network(url_val, status=data.get("status"), notes=data.get("notes"))
            _bump_db_version()
            self._json({"ok": ok})
        else:
            self._send(404, b"introuvable", "text/plain; charset=utf-8")

    def _cached_json(self, cache_key: str, builder_fn):
        with _RESPONSE_CACHE_LOCK:
            ver = _DB_VERSION
            entry = _RESPONSE_CACHE.get(cache_key)
        etag = f'"{ver}"'
        if (self.headers.get("If-None-Match") or "").strip() == etag and entry and entry[0] == ver:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            return
        if not entry or entry[0] != ver:
            raw = json.dumps(builder_fn(), ensure_ascii=False).encode("utf-8")
            gz = gzip.compress(raw, compresslevel=5) if len(raw) > 1024 else raw
            with _RESPONSE_CACHE_LOCK:
                if _DB_VERSION == ver:
                    if len(_RESPONSE_CACHE) >= 64:
                        _RESPONSE_CACHE.clear()
                    _RESPONSE_CACHE[cache_key] = (ver, raw, gz)
        else:
            _, raw, gz = entry

        accept_enc = (self.headers.get("Accept-Encoding") or "").lower()
        use_gzip = "gzip" in accept_enc and len(raw) > 1024
        payload = gz if use_gzip else raw
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _json(self, payload: dict, status: int = 200):
        self._send(status, json.dumps(payload, ensure_ascii=False).encode("utf-8"), "application/json; charset=utf-8")

    def _send(self, status: int, body: bytes, content_type: str, cache_control: str = "no-store"):
        accept_enc = (self.headers.get("Accept-Encoding") or "").lower()
        use_gzip = "gzip" in accept_enc and len(body) > 1024
        payload = gzip.compress(body, compresslevel=5) if use_gzip else body
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("Content-Length", str(len(payload)))
        self.send_header("Cache-Control", cache_control)
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, format, *args):
        pass


def get_local_ip() -> str:
    try:
        import socket
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"


def _daily_scrape_loop():
    """Tâche de fond quotidienne : récupère automatiquement les nouvelles annonces chaque jour."""
    state_file = Path(__file__).resolve().parent / "data" / "last_auto_scrape.json"
    cities = ["Nice", "Toulon", "Pons", "Saintes"]
    while True:
        try:
            should_run = False
            now = time.time()
            if state_file.exists():
                try:
                    data = json.loads(state_file.read_text(encoding="utf-8"))
                    if now - float(data.get("last_run_ts", 0)) >= 86400:
                        should_run = True
                except Exception:
                    should_run = True
            else:
                should_run = True

            if should_run:
                total_alert_hits = 0
                for city in cities:
                    quota_key = f"daily_scrape_{city.lower()}"
                    if not quota_guard.can_scrape(quota_key, monthly_limit=35):
                        continue
                    try:
                        # Mise à jour quotidienne légère : on cible les nouveautés sans saturer les quotas
                        res = run_search(["freelance", "cdi", "cdd", "local"], city, False, force=True)
                        quota_guard.record_request(quota_key)
                        total_alert_hits += len(res.get("offers") or [])
                    except Exception:
                        pass
                try:
                    added_companies = company_sync.sync_companies_from_offers(PROSPECTS_DB, max_lookups=80)
                    if added_companies > 0:
                        _bump_db_version()
                    profile_updates = company_profiles.enrich_missing_companies(
                        PROSPECTS_DB, max_companies=30
                    )
                    if profile_updates["websites_added"] or profile_updates["linkedin_added"]:
                        _bump_db_version()
                    if profile_updates["attempted"]:
                        print(
                            "Enrichissement entreprises : "
                            f"{profile_updates['attempted']} recherchées, "
                            f"{profile_updates['websites_added']} sites et "
                            f"{profile_updates['linkedin_added']} LinkedIn ajoutés."
                        )
                except Exception as exc:
                    print(f"Erreur de synchronisation/enrichissement des entreprises : {exc}")
                alerts = [a for a in (recommendations.get_user_settings().get("alerts") or []) if a.get("enabled")]
                state_file.parent.mkdir(parents=True, exist_ok=True)
                state_file.write_text(
                    json.dumps({
                        "last_run_ts": now,
                        "last_run_iso": datetime.now().isoformat(timespec="seconds"),
                        "cities": cities,
                        "active_alerts": len(alerts),
                        "offers_processed": total_alert_hits,
                    }, indent=2),
                    encoding="utf-8",
                )
        except Exception:
            pass
        time.sleep(3600)


def main():
    parser = argparse.ArgumentParser(description="Interface locale de recherche d'offres")
    parser.add_argument("--host", type=str, default=os.getenv("WEB_HOST", "0.0.0.0"), help="Adresse d'écoute (0.0.0.0 pour accès réseau local / mobile)")
    parser.add_argument("--port", type=int, default=int(os.getenv("PORT") or os.getenv("WEB_PORT") or "8765"))
    parser.add_argument("--no-browser", action="store_true", help="Ne pas ouvrir le navigateur")
    args = parser.parse_args()

    server = ThreadingHTTPServer((args.host, args.port), Handler)
    lan_ip = get_local_ip()
    local_url = f"http://localhost:{args.port}"
    mobile_url = f"http://{lan_ip}:{args.port}"

    print(f"\n=======================================================")
    print(f"🚀 Cockpit démarré avec succès !")
    print(f"💻 Accès PC / Local       : {local_url}")
    print(f"📱 Accès Mobile (même Wi-Fi) : {mobile_url}")
    print(f"=======================================================\n")

    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, [local_url]).start()
    threading.Thread(target=_daily_scrape_loop, daemon=True).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt.")


if __name__ == "__main__":
    main()
