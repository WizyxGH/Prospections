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
import sys
from pathlib import Path
_CORE_DIR = str(Path(__file__).resolve().parent / "core")
if _CORE_DIR not in sys.path:
    sys.path.insert(0, _CORE_DIR)
import gzip
import hmac
import json
import os
import re
import shutil
import sqlite3
import tarfile
import tempfile
import threading
import time
import unicodedata
import webbrowser
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import date, datetime, timedelta
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import List, Optional
from urllib.parse import parse_qs, quote, urlparse
import urllib.request

import app
import company_sync
import company_profiles
import missions
import push_alerts
import recherche
import recommendations
import storage
import email_alerts
import users
import web_push
from geo import build_geo_condition
from scraper_guard import quota_guard

_WEB_ROOT = Path(__file__).with_name("web")
_WEB_DIST = _WEB_ROOT / "dist"
WEB_DIR = _WEB_DIST if (_WEB_DIST / "index.html").exists() else _WEB_ROOT
PAGE = WEB_DIR / "index.html"
PROSPECTS_DB = storage.PROSPECTS_DB
NETWORK_DB = storage.NETWORK_DB


_WAL_ENABLED_DBS: set[str] = set()
_WAL_LOCK = threading.Lock()


def get_db(path: Path):
    """Ouvre une connexion SQLite locale (avec WAL) ou Turso selon la configuration."""
    conn = storage.connect(path, timeout=10.0)
    conn.row_factory = sqlite3.Row
    if isinstance(conn, sqlite3.Connection):
        key = str(path)
        if key not in _WAL_ENABLED_DBS:
            with _WAL_LOCK:
                if key not in _WAL_ENABLED_DBS:
                    conn.execute("PRAGMA journal_mode = WAL")
                    _WAL_ENABLED_DBS.add(key)
        conn.execute("PRAGMA synchronous = NORMAL")
        conn.execute("PRAGMA cache_size = -4000")
        conn.execute("PRAGMA temp_store = FILE")
        conn.execute("PRAGMA mmap_size = 0")
    return conn


@lru_cache(maxsize=4096)
def extract_domain_root(url_or_domain: str) -> str:
    """Extrait la racine d'un nom de domaine pour matching (ex: app-basta.com -> basta, artich.io -> artich)."""
    if not url_or_domain:
        return ""
    d = re.sub(r"^https?://", "", url_or_domain.lower().strip()).split("/")[0].split("?")[0].split(":")[0]
    d = re.sub(r"^www\.", "", d)
    d = re.sub(r"\.(com|fr|io|org|net|co|app|dev|eu|ai|tech|agency)$", "", d)
    d = re.sub(r"^(app-|get-|my-)", "", d)
    return re.sub(r"[^a-z0-9]", "", d)


@lru_cache(maxsize=4096)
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


_ENSURED_OFFER_DBS: set[str] = set()
_ENSURED_OFFER_DBS_LOCK = threading.Lock()


def ensure_offers_table(conn: sqlite3.Connection):
    """Garantit l'existence de la table de stockage persistant des offres."""
    try:
        db_row = conn.execute("PRAGMA database_list").fetchone()
        db_key = str(db_row[2]) if db_row and len(db_row) > 2 and db_row[2] else ""
    except Exception:
        db_key = ""
    if db_key:
        with _ENSURED_OFFER_DBS_LOCK:
            if db_key in _ENSURED_OFFER_DBS:
                return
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
            details_snippet TEXT DEFAULT '',
            details_fetched INTEGER DEFAULT 0,
            latitude REAL,
            longitude REAL,
            offer_flags TEXT DEFAULT ''
        )
    """)
    for col in ("education", "certifications", "experience_req", "skills_req", "details_snippet", "offer_flags"):
        try:
            conn.execute(f"ALTER TABLE offers ADD COLUMN {col} TEXT DEFAULT ''")
        except Exception:
            pass
    for col in ("latitude", "longitude"):
        try:
            conn.execute(f"ALTER TABLE offers ADD COLUMN {col} REAL")
        except Exception:
            pass
    try:
        conn.execute("ALTER TABLE offers ADD COLUMN details_fetched INTEGER DEFAULT 0")
    except Exception:
        pass
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_url ON offers(url)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_contract ON offers(contract)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_score ON offers(score DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_status ON offers(status)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_company ON offers(company)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_company_lower ON offers(LOWER(company))")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_first_seen ON offers(first_seen_at DESC, score DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_last_seen ON offers(last_seen_at DESC)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_source ON offers(source)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_city ON offers(city)")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS offer_merges (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            keep_url TEXT NOT NULL,
            drop_url TEXT UNIQUE NOT NULL,
            keep_company TEXT DEFAULT '',
            drop_company TEXT DEFAULT '',
            keep_title TEXT DEFAULT '',
            drop_title TEXT DEFAULT '',
            created_at TEXT
        )
    """)
    conn.execute("""
        CREATE TABLE IF NOT EXISTS learned_company_aliases (
            alias_key TEXT PRIMARY KEY,
            canonical_key TEXT NOT NULL,
            alias_raw TEXT DEFAULT '',
            canonical_raw TEXT DEFAULT '',
            created_at TEXT
        )
    """)
    try:
        uv_row = conn.execute("PRAGMA user_version").fetchone()
        uv = int(uv_row[0]) if uv_row else 0
    except Exception:
        uv = 0
    if uv < 1:
        try:
            conn.execute(
                "UPDATE offers SET skills_req = '' "
                "WHERE skills_req = 'HTML' AND url LIKE '%.html%' "
                "AND lower(COALESCE(details_snippet, '')) NOT LIKE '%html%'"
            )
            conn.execute(
                "UPDATE offers SET contract = 'franchise' "
                "WHERE status NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','freelance','independant') "
                "AND (lower(COALESCE(title,'')) LIKE '%franchis%' OR lower(COALESCE(company,'')) LIKE '%franchis%' OR lower(COALESCE(details_snippet,'')) GLOB '*[0-9][0-9] franchis*')"
            )
            conn.execute(
                "UPDATE offers SET contract = 'associe' "
                "WHERE status NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','freelance') "
                "AND lower(COALESCE(title,'')) GLOB '*associ[ée]*' AND lower(COALESCE(title,'')) NOT LIKE '%associé au%' AND lower(COALESCE(title,'')) NOT LIKE '%associé à %'"
            )
            conn.execute(
                "UPDATE offers SET contract = 'fonctionnaire' "
                "WHERE status NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) = 'cdi' "
                "AND (lower(COALESCE(title,'')) LIKE '%fonctionnaire%' OR lower(COALESCE(title,'')) LIKE '%fonction publique%')"
            )
            conn.execute(
                "UPDATE offers SET contract = 'service_civique' "
                "WHERE status NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','cdd','stage','freelance','independant') "
                "AND (lower(COALESCE(title,'')) LIKE '%service civique%' OR lower(COALESCE(summary,'')) LIKE '%service civique%')"
            )
            conn.execute(
                "UPDATE offers SET contract = 'benevolat' "
                "WHERE status NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','cdd','stage','freelance','independant') "
                "AND (lower(COALESCE(title,'')) LIKE '%bénévolat%' OR lower(COALESCE(title,'')) LIKE '%benevolat%' "
                "OR lower(COALESCE(title,'')) LIKE '%bénévole%' OR lower(COALESCE(title,'')) LIKE '%benevole%' "
                "OR lower(COALESCE(summary,'')) LIKE '%bénévolat%' OR lower(COALESCE(summary,'')) LIKE '%benevolat%')"
            )
            conn.execute(
                "UPDATE offers SET contract = 'independant' "
                "WHERE status NOT IN ('expiré','rejeté') AND LOWER(COALESCE(contract,'')) IN ('cdi','freelance') "
                "AND (lower(COALESCE(company,'')) IN ('onestaff','brigad','capifrance','optimhome','iad','iad france','safti','efficity','bsk immobilier','megagence') "
                "OR (lower(COALESCE(title,'')) LIKE '%mandataire%' AND lower(COALESCE(title,'')) NOT LIKE '%judiciaire%') "
                "OR lower(COALESCE(title,'')) LIKE '%auto-entrepreneur%' OR lower(COALESCE(title,'')) LIKE '%auto entrepreneur%' "
                "OR lower(COALESCE(title,'')) LIKE '%indépendant%' OR lower(COALESCE(title,'')) LIKE '%independant%' "
                "OR lower(COALESCE(title,'')) GLOB '*[ (]vdi[ ).]*' OR lower(COALESCE(title,'')) LIKE '%devenez votre propre patron%' "
                "OR lower(COALESCE(details_snippet,'')) GLOB '*[0-9][0-9] indépendant*' "
                "OR lower(COALESCE(details_snippet,'')) GLOB '*[0-9][0-9] independant*')"
            )
            conn.execute(
                "UPDATE offers SET company = '' "
                "WHERE TRIM(COALESCE(company,'')) GLOB '[0-9][0-9]' "
                "   OR TRIM(COALESCE(company,'')) GLOB '[0-9][0-9][0-9]' "
                "   OR lower(TRIM(COALESCE(company,''))) IN ('2a','2b') "
                "   OR lower(TRIM(COALESCE(company,''))) LIKE 'settings_%'"
            )
            conn.execute("PRAGMA user_version = 1")
            conn.commit()
        except Exception:
            pass
    try:
        conn.execute("""
            CREATE VIRTUAL TABLE IF NOT EXISTS offers_fts USING fts5(
                title, company, summary, notes, details_snippet, skills_req, education, experience_req,
                content='offers', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
            )
        """)
        conn.execute("""
            CREATE TRIGGER IF NOT EXISTS offers_ai AFTER INSERT ON offers BEGIN
                INSERT INTO offers_fts(rowid, title, company, summary, notes, details_snippet, skills_req, education, experience_req)
                VALUES (new.id, new.title, new.company, new.summary, new.notes, new.details_snippet, new.skills_req, new.education, new.experience_req);
            END
        """)
        conn.execute("""
            CREATE TRIGGER IF NOT EXISTS offers_ad AFTER DELETE ON offers BEGIN
                INSERT INTO offers_fts(offers_fts, rowid, title, company, summary, notes, details_snippet, skills_req, education, experience_req)
                VALUES ('delete', old.id, old.title, old.company, old.summary, old.notes, old.details_snippet, old.skills_req, old.education, old.experience_req);
            END
        """)
        conn.execute("""
            CREATE TRIGGER IF NOT EXISTS offers_au AFTER UPDATE ON offers BEGIN
                INSERT INTO offers_fts(offers_fts, rowid, title, company, summary, notes, details_snippet, skills_req, education, experience_req)
                VALUES ('delete', old.id, old.title, old.company, old.summary, old.notes, old.details_snippet, old.skills_req, old.education, old.experience_req);
                INSERT INTO offers_fts(rowid, title, company, summary, notes, details_snippet, skills_req, education, experience_req)
                VALUES (new.id, new.title, new.company, new.summary, new.notes, new.details_snippet, new.skills_req, new.education, new.experience_req);
            END
        """)
        has_offers = conn.execute("SELECT 1 FROM offers LIMIT 1").fetchone()
        has_fts = conn.execute("SELECT 1 FROM offers_fts_docsize LIMIT 1").fetchone()
        if has_offers and not has_fts:
            conn.execute("INSERT INTO offers_fts(offers_fts) VALUES('rebuild')")
            conn.commit()
    except sqlite3.OperationalError:
        pass
    if db_key:
        with _ENSURED_OFFER_DBS_LOCK:
            _ENSURED_OFFER_DBS.add(db_key)


def _compute_offer_flags_json(o: dict) -> str:
    """Calcule un index JSON compact (RQTH, horaires, nuit, week-end, expérience, permis, langues) pour éviter de charger details_snippet en liste."""
    import unicodedata
    import offer_enrichment
    title = str(o.get("title") or "")
    company = str(o.get("company") or "")
    summary = str(o.get("summary") or "")
    snippet = str(o.get("details_snippet") or "")[:4000]
    rate = str(o.get("rate") or "")
    exp_req = str(o.get("experience_req") or "")
    certs = str(o.get("certifications") or "")
    raw = f"{title} {company} {summary} {snippet}"
    norm = unicodedata.normalize("NFKD", raw).encode("ascii", "ignore").decode("ascii").lower()
    flags: dict = {}
    if (
        re.search(r"\bentreprises?\s+adaptees?\b|\besat\b|\bafpjr\b", norm)
        or re.search(r"reconnues?\s+travailleurs?\s+handicapes?", norm)
        or re.search(r"(?:poste|offre|emploi)\s+(?:reserve|dedie)e?\s+[^.\n]{0,40}(?:rqth|handicap)", norm)
        or re.search(r"\b(?:rqth|boeth)\s*(?:obligatoire|exigee?|requise?|indispensable)\b", norm)
    ):
        flags["rqth"] = 1
    title_low = title.lower()
    pt_re = re.compile(r"temps partiel|mi-temps|mi temps|part-?time|\b(?:[1-9]|[12]\d|3[0-2])\s*h(?:eures?)?(?:\s*(?:/|\s*par\s*)?sem(?:aine)?|\s*hebdo)\b|\b(?:1[5-9]|2\d|3[0-2])\s*h(?:eures?)?(?:\s*[-–|,]|\s*$)", re.I)
    if pt_re.search(title_low) or (not re.search(r"\b(?:temps plein|full-?time|35\s*h|37\s*h|38\s*h|39\s*h)\b", title_low, re.I) and pt_re.search(f"{summary} {snippet}".lower())):
        flags["wt"] = "parttime"
    elif re.search(r"\b(?:temps\s+plein|temps\s+complet|full[- ]?time|forfait\s+jours?|forfait\s+cadre|21[468]\s+jours?)\b", f"{title_low} {summary} {snippet}".lower(), re.I):
        flags["wt"] = "fulltime"
    hrs_text = f"{title} {summary} {rate} {snippet}".lower()
    hm = (
        re.search(r"\b(\d{1,2})\s*(?:h|heures?)\s*(?:hebdo(?:madaire)?|(?:/|\s*par\s*)?sem(?:aine)?)\b", hrs_text)
        or re.search(r"\bbase\s*(\d{1,2})\s*(?:h|heures?)\b", hrs_text)
        or re.search(r"(?:horaires?|dur[eé]e(?:\s+du\s+travail)?|temps\s+de\s+travail)\s*[:\-]?\s*(\d{1,2})\s*h\b", hrs_text)
        or re.search(r"\btemps\s+partiel\s*\(?\s*(\d{1,2})(?:[.,]\d+)?\s*h\b", hrs_text)
        or re.search(r"(?:^|[^0-9àa\-–])\b(2\d|3[0-9]|4[0-2])\s*h(?:eures?)?\b(?!\s*\d|\s*(?:à|a|-|–|au)\s*\d)", hrs_text)
    )
    if hm:
        h = int(hm.group(1))
        if 5 <= h <= 60:
            flags["hrs"] = h
            if "wt" not in flags:
                flags["wt"] = "parttime" if h < 33 else "fulltime"
    elif re.search(r"temps plein|full[- ]?time", hrs_text):
        flags["hrs"] = 35
    elif re.search(r"mi-temps|mi temps", hrs_text):
        flags["hrs"] = 18

    slot_m = re.search(
        r"(?:\bde\s+)?(?:(\d{1,2})\s*h\s*([0-5]\d)?|(minuit(?:\s+et\s+demi)?|midi(?:\s+et\s+demi)?))\s*(?:à|a|-|–|au|jusqu['’]?[àa])\s*(?:(\d{1,2})\s*h\s*([0-5]\d)?|(minuit(?:\s+et\s+demi)?|midi(?:\s+et\s+demi)?))\b",
        hrs_text,
        re.I,
    )
    if slot_m:
        def _parse_slot_part(h_g, m_g, word_g):
            if word_g:
                w = word_g.lower()
                h_val = 0 if "minuit" in w else 12
                m_val = "30" if "demi" in w else "00"
                return h_val, m_val
            return int(h_g), (m_g or "")
        h1, m1 = _parse_slot_part(slot_m.group(1), slot_m.group(2), slot_m.group(3))
        h2, m2 = _parse_slot_part(slot_m.group(4), slot_m.group(5), slot_m.group(6))
        if 0 <= h1 <= 23 and 0 <= h2 <= 23 and h1 != h2:
            flags["slot"] = f"{h1}h{m1}–{h2:02d}h{m2}" if h2 == 0 else f"{h1}h{m1}–{h2}h{m2}"
            if h2 <= 5 or h2 >= 22:
                flags["night"] = 1
                flags.setdefault("shift", "soir" if h1 >= 16 else "nuit")

    if re.search(r"\b(?:travail\s+de\s+nuit|poste\s+de\s+nuit|horaires?\s+de\s+nuit|nocturne|nocturnes|veilleur\s+de\s+nuit)\b", raw, re.I):
        flags["shift"] = "nuit"
        flags["night"] = 1
    elif re.search(r"\b(?:sans\s+coupure|journ[eé]e\s+continue|en\s+continu)\b", raw, re.I):
        flags["shift"] = "continu"
    elif re.search(r"\b(?:avec\s+coupure|horaires?\s+(?:de|en)\s+coupure|service\s+midi\s+et\s+soir)\b", raw, re.I):
        flags["shift"] = "coupure"
    elif re.search(r"\b(?:2x8|3x8|horaires?\s+d[eé]cal[eé]s|astreinte)\b", raw, re.I):
        flags["shift"] = "decale"
        flags["night"] = 1
    elif re.search(r"\b(?:en\s+soir[eé]e|travail\s+le\s+soir|horaires?\s+de\s+soir[eé]e)\b", raw, re.I):
        flags["shift"] = "soir"
        flags["night"] = 1
    elif re.search(r"\b(?:travail\s+de\s+jour|horaires?\s+de\s+journ[eé]e|en\s+journ[eé]e)\b", raw, re.I):
        flags["shift"] = "jour"
    elif re.search(r"travail de nuit|\bnuit\b|nocturne|nocturnes|horaires d[eé]cal[eé]s|soir[eé]e|astreinte|2x8|3x8|\b(?:de\s+garde|garde\s+de\s+nuit)\b", raw, re.I):
        flags["night"] = 1
    if re.search(r"\b(?:du\s+lundi\s+au\s+samedi|lundi\s+(?:au|[-–])\s*samedi)\b", raw, re.I):
        flags["days"] = "lun_sam"
        flags["wknd"] = 1
    elif re.search(r"\b(?:du\s+lundi\s+au\s+vendredi|lundi\s+(?:au|[-–])\s*vendredi)\b", raw, re.I):
        flags["days"] = "lun_ven"

    wknd_cleaned = re.sub(
        r"(?:pas\s+de\s+travail|jamais|sans|hors|repos(?:\s+hebdomadaire)?)\s+(?:le\s+|les\s+|en\s+)?(?:week[- ]?ends?|samedi(?:s)?(?:\s+et\s+dimanche(?:s)?)?|dimanche(?:s)?(?:\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?)?|jours?\s+f[eé]ri[eé]s?)",
        " ", raw.lower()
    )
    if re.search(r"\b(?:week[- ]?ends?(?:\s+et\s+jours?\s+f[eé]ri[eé]s?)?|samedi\s+et\s+dimanche|dimanches?\s+et\s+(?:jours?\s+)?f[eé]ri[eé]s?|jours?\s+f[eé]ri[eé]s?|travail(?:ler|lez)?\s+(?:le\s+|les\s+)?(?:week[- ]?end|samedi|dimanche)|(?:\+\s*)?\d*\s*dimanches?\s*(?:par\s+mois|\/\s*mois)?|7\s*j\s*/\s*7|6\s*j\s*/\s*7)\b", wknd_cleaned):
        flags["wknd"] = 1
    exp_text = f"{exp_req} {title} {summary} {snippet}".lower()
    if re.search(r"d[eé]butant|sans\s+exp[eé]rience|aucune\s+exp[eé]rience|stage|alternance", exp_text):
        flags["exp"] = 0
    elif re.search(r"\bjunior\b|premi[eè]re\s+exp[eé]rience|1[eè]re\s+exp[eé]rience|0\s*[àa–-]\s*2\s*ans?", exp_text):
        flags["exp"] = 1
    else:
        rm = re.match(r"^\s*(\d{1,2})\s*\+?\s*an(?:\(s\)|s)?\b", exp_req.strip(), re.I) or re.search(r"(\d{1,2})\s*(?:à|a|–|-)\s*(\d{1,2})\s*an(?:\(s\)|s)?", exp_text) or re.search(r"(?:exp[eé]rience[^.\n]{0,30}?|minimum\s+|au\s+moins\s+)(\d{1,2})\s*\+?\s*an|\b(\d{1,2})\s*\+?\s*an(?:s|\(s\))?\s*(?:d['’]exp|minimum|\(?\s*(?:requis[e]?|exig[eé]e?|souhait[eé]e?|obligatoire|indispensable)\s*\)?)", exp_text)
        mm = None
        if not rm:
            exp_months_src = re.sub(
                r"\b(?:cdd|contrat|mission|stage|alternance|int[eé]rim|dur[eé]e|pendant|renouvelable|sur)\s*(?:de\s+|d['’]|:\s*)?\d{1,2}\s*mois\b",
                " ",
                exp_text,
            )
            mm = re.search(
                r"(?:exp[eé]rience[^.\n]{0,30}?|minimum\s+|au\s+moins\s+)(\d{1,2})\s*mois\b|\b(\d{1,2})\s*mois\s*(?:d['’]exp|minimum|\(?\s*(?:requis[e]?|exig[eé]e?|souhait[eé]e?|obligatoire|indispensable)\s*\)?)",
                exp_months_src,
            )
        if rm:
            flags["exp"] = int(rm.group(1) or rm.group(2))
        elif mm:
            mos = int(mm.group(1) or mm.group(2))
            if 1 <= mos <= 36:
                flags["exp"] = round(mos / 12, 1)
        elif re.search(r"\b(?:senior|s[eé]nior|lead|expert|principal)\b", exp_text):
            flags["exp"] = 5
        elif re.search(r"\bexp[eé]riment[eé](?:e|s)?\b", exp_text):
            flags["exp"] = 3
        elif re.search(r"\b(?:confirm[eé]e?|interm[eé]diaire)\b", exp_text):
            flags["exp"] = 2
        elif re.search(r"justifiez\s+d['’]une\s+exp[eé]rience|exp[eé]rience\s+(?:r[eé]ussie|significative|solide|confirm[eé]e|exig[eé]e|demand[eé]e|requise|similaire)", exp_text):
            flags["exp"] = 1
    lic_source = re.sub(
        r"\b(?:sans|pas\s+de|aucun)\s+(?:permis|caces)\b|\bpermis\s+de\s+(?:construire|demolir|amenager|lotir|sejour|travail|chasse|peche)\b|\bpermis(?:\s+de\s+conduire)?\s+non\s+(?:exige|requis|obligatoire)\b|\b(?:permis(?:\s+[a-z0-9]{1,3})?|caces(?:\s+(?:r\s*\d{1,4}|\d{1,2})(?:\s*[,/&+\- ]\s*(?:r\s*\d{1,4}|\d{1,2}))*)?)\s+(?:(?:est|serait)\s+un\s+(?:\+|(?:plus|atout|avantage)\b)|(?:apprecie|souhaite|recommande|facultatif|optionnel)\b|un\s+(?:\+|(?:plus|atout)\b))",
        " ",
        f"{certs} {norm}",
    )
    raw_lic_cs = re.sub(
        r"\b(?:sans|pas\s+de|aucun)\s+permis\b",
        " ",
        f"{certs} {raw}",
        flags=re.I,
    )
    lics = []
    for pat, code in (
        (r"\bpermis\s*(?:ce|ec)\b|super\s*poids\s*lourd", "ce"),
        (r"\bpermis\s*c1?\b|\bpermis\s*(?:pl|poids\s*lourds?)\b", "c"),
        (r"\b[Pp]ermis\s+DE\b|\bpermis\s+D\.E\.?\b", "de"),
        (r"\bpermis\s*d1?\b", "d"),
        (r"\bpermis\s*(?:be|eb)\b", "be"),
        (r"\bpermis\s*am\b|\bbsr\b|\bbrevet\s+de\s+securite\s+routiere\b", "am"),
        (r"\bpermis\s*a[12]?\b|\bpermis\s*moto\b", "a"),
        (r"\bpermis\s*b\b|(?:permis\s+(?:de\s+conduire\s+)?(?:obligatoire|exige|requis|indispensable|valide|en\s+cours\s+de\s+validite)|(?:titulaire|disposer|avoir)\s+(?:du|le)\s+permis|etre\s+vehicule)(?!\s*(?:am|a[12]?|c[e1]?|d[e1]?)\b)|vehicule\s+(?:personnel|individuel|indispensable|exige|requis|de\s+(?:fonction|service|societe)|fourni)", "b"),
        (r"\bcaces\b", "caces"),
        (r"\bfimo\b|\bfco\b", "fimo"),
    ):
        if code == "de":
            if re.search(pat, raw_lic_cs):
                lics.append(code)
        elif re.search(pat, lic_source):
            lics.append(code)
    if lics:
        flags["lic"] = lics
    langs_req = []
    langs_opt = []
    opt_lang_re = re.compile(r"\b(?:un\s+plus|serait\s+un\s+plus|atout|apprecie|souhaite|souhaitable|optionnel|bonus|idealement|notions?)\b")
    strong_lang_re = re.compile(r"\b(?:obligatoire|exigee?|indispensable|imperatif|requis)\b")
    for pat, code in (
        (r"\b(?:anglais|english|fluent|toeic|toefl)\b", "en"),
        (r"\b(?:espagnol|spanish|castillan)\b", "es"),
        (r"\b(?:italien|italian)\b", "it"),
        (r"\b(?:allemand|german)\b", "de"),
        (r"\b(?:neerlandais|dutch|flamand)\b", "nl"),
        (r"\b(?:portugais|portuguese)\b", "pt"),
        (r"\b(?:arabe|arabic)\b", "ar"),
        (r"\b(?:russe|russian)\b", "ru"),
        (r"\b(?:chinois|mandarin|chinese)\b", "zh"),
        (r"\b(?:japonais|japanese)\b", "ja"),
        (r"\b(?:vietnamien(?:ne)?|viet|vietnamese)\b", "vi"),
        (r"\b(?:coreen(?:ne)?|korean)\b", "ko"),
        (r"\b(?:polonais|polish)\b", "pl"),
        (r"\b(?:turc|turkish)\b", "tr"),
    ):
        lm = re.search(pat, norm)
        if lm:
            win_start = max(0, lm.start() - 50)
            win_end = min(len(norm), lm.end() + 60)
            before_seg = norm[win_start : lm.start()]
            after_seg = norm[lm.end() : win_end]
            sep_b = max(before_seg.rfind("."), before_seg.rfind(";"), before_seg.rfind("\n"))
            clause_start = win_start + sep_b + 1 if sep_b >= 0 else win_start
            after_seps = [p for p in (after_seg.find("."), after_seg.find(";"), after_seg.find("\n")) if p >= 0]
            clause_end = lm.end() + min(after_seps) if after_seps else win_end
            ctx = re.sub(
                r"\b(?:permis(?:\s+de\s+conduire)?(?:\s+[a-z0-9]{1,3})?|vehicule(?:e|s)?)\s+[^.;\n]{0,40}",
                " ",
                norm[clause_start:clause_end],
            )
            if opt_lang_re.search(ctx) and not strong_lang_re.search(ctx):
                langs_opt.append(code)
            else:
                langs_req.append(code)
    if langs_req:
        flags["lang"] = langs_req
    if langs_opt:
        flags["lang_opt"] = langs_opt
    cert_raw = re.sub(
        r"\b(?:sans|aucun|pas\s+de)\s+(?:haccp|caces|bafa|bnssa|ssiap|sst|carte\s+pro\w*|habilitation\s+electrique)\b|\b(?:haccp|caces|bafa|bnssa|ssiap|sst)\s+non\s+(?:exigee?|requise?|obligatoire)\b",
        " ",
        f"{certs} {norm}",
    )
    cert_codes = []
    for crule in getattr(offer_enrichment, "_RULES_DATA", {}).get("certifications", []):
        ckey = crule.get("key")
        cpat = crule.get("pattern")
        if not ckey or not cpat or ckey == "caces":
            continue
        if re.search(cpat, cert_raw, re.I):
            cert_codes.append(ckey)
    if cert_codes:
        flags["cert"] = cert_codes
    if re.search(
        r"\b(?:dans\s+le\s+cadre\s+d['’]un\s+remplacement|remplacement\s+(?:de\s+(?:cong[eé]|maternit[eé]|parental|maladie|arr[eê]t|absence|salari[eé]|collaborateur|coll[eè]gue|poste)|temporaire|d['’]un\s+cong[eé]|d['’]une\s+personne)|pour\s+pallier\s+une\s+absence)\b",
        raw,
        re.I,
    ):
        flags["repl"] = 1
    m_multi = re.search(
        r"\b([2-9]|[1-9]\d)\s+postes?\s*(?:[àa]\s+pourvoir|disponibles?|ouverts?|recherch[eé]s?)\b|\bnombre\s+de\s+postes?\s*[:\-]?\s*([2-9]|[1-9]\d)\b|\brecrut(?:e|ons)\s+([2-9]|[1-9]\d)\s+(?:personnes?|candidats?|vendeurs?|employ[eé]s?|collaborateurs?|conseillers?)\b",
        raw,
        re.I,
    )
    if m_multi:
        flags["multi"] = int(next(g for g in m_multi.groups() if g))
    elif re.search(
        r"\b(?:recherch(?:e|ons)|recrut(?:e|ons)|embauch(?:e|ons))\s+plusieurs\b|\bplusieurs\s+(?:postes?\s*(?:[àa]\s+pourvoir)?|candidats?|personnes?|recrutements?|profils?|employ[eé](?:\(?e\)?s?)?|vendeur(?:\(?se\)?s?)?|conseill(?:er|ère)(?:\(?s\)?)?|serveu(?:r|se)s?|cuisinier(?:\(?e\)?s?)?|[eé]quipi(?:er|ère)(?:\(?s\)?)?|collaborat(?:eur|rice)(?:\(?s\)?)?|h[oô]te(?:sse)?s?|agents?|op[eé]rateurs?)\b|\bmultiple\s+(?:positions?|openings?)\b",
        raw,
        re.I,
    ):
        flags["multi"] = 2
    logo_url = str(o.get("logo_url") or "").strip()
    if logo_url.startswith("http"):
        flags["logo"] = logo_url
    return json.dumps(flags, ensure_ascii=False)


def ensure_indexes():
    """Garantit l'existence des index pour des requêtes instantanées."""
    if storage.db_exists(PROSPECTS_DB):
        conn = get_db(PROSPECTS_DB)
        try:
            ensure_offers_table(conn)
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_score ON prospects(score DESC)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_status ON prospects(status)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_city ON prospects(city)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_dept ON prospects(departement)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_siren ON prospects(siren)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_name ON prospects(name)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_prospects_name_lower ON prospects(LOWER(name))")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_status_score_seen ON offers(status, score DESC, last_seen_at DESC)")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_city_lower ON offers(LOWER(city))")
            conn.execute("CREATE INDEX IF NOT EXISTS idx_offers_details_fetched ON offers(details_fetched, status)")
        except Exception:
            pass
        finally:
            conn.close()
    if storage.db_exists(NETWORK_DB):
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
    if not offers or not storage.db_exists(PROSPECTS_DB):
        return 0
    now = datetime.now().isoformat(timespec="seconds")
    saved = 0
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        existing_by_key = {}
        rejected_pairs = set()
        rejected_keys = set()
        for erow in conn.execute("SELECT url, title, company, location, city, status FROM offers").fetchall():
            edk = missions.offer_dedupe_key(erow["title"] or "", erow["company"] or "", erow["location"] or erow["city"] or "")
            if edk[0] and edk not in existing_by_key:
                existing_by_key[edk] = erow["url"]
            if (erow["status"] or "") in ("rejeté", "expiré"):
                rt = (erow["title"] or "").strip().lower()
                rc = (erow["company"] or "").strip().lower()
                if rt and (erow["status"] or "") == "rejeté":
                    rejected_pairs.add((rt, rc))
                if edk[0]:
                    rejected_keys.add(edk)

        rows = []
        seen_urls = set()
        for o in offers:
            url = (o.get("url") or "").strip()
            if not url:
                continue
            title = o.get("title") or ""
            company = o.get("company") or ""
            t_low = title.strip().lower()
            c_low = company.strip().lower()
            location = re.sub(r"^[HF]\s+(?=[A-Za-zÀ-ÿ]{3,})", "", (o.get("location") or "").strip())
            city = o.get("city") or ""
            dk = missions.offer_dedupe_key(title, company, location or city)
            if (t_low, c_low) in rejected_pairs or (t_low, "") in rejected_pairs or (dk[0] and dk in rejected_keys):
                continue
            if dk[0] and dk in existing_by_key:
                url = existing_by_key[dk]
            elif dk[0]:
                existing_by_key[dk] = url
            if url in seen_urls:
                continue
            seen_urls.add(url)
            contract = missions.detect_contract(
                title,
                o.get("summary") or o.get("details") or "",
                o.get("contract") or o.get("offer_type") or ""
            )
            score = int(o.get("score") or 0)
            if score <= 0:
                try:
                    sc_in = {
                        "applicants": None,
                        "required_years": None,
                        "published": None,
                        "details": str(o.get("details") or o.get("details_snippet") or "")[:2000].lower(),
                        **o,
                    }
                    score = int(missions.score_mission(sc_in, city or location) or 0)
                except Exception:
                    score = 0
            raw_metier = str(o.get("metier") or "")
            if not re.search(r"\([A-Z]\d{4}\)\s*$", raw_metier):
                try:
                    from sources.france_travail_apis import infer_local_rome
                    inferred = infer_local_rome(title, raw_metier)
                    if inferred:
                        raw_metier = inferred
                except Exception:
                    pass
            rows.append((
                url,
                title,
                company,
                location,
                o.get("remote") or "",
                contract,
                o.get("source") or "",
                o.get("rate") or "",
                score,
                o.get("summary") or "",
                raw_metier,
                city,
                o.get("published") or "",
                now,
                now,
                o.get("education") or "",
                o.get("certifications") or "",
                o.get("experience_req") or "",
                o.get("skills_req") or "",
                o.get("details_snippet") or "",
                _compute_offer_flags_json(o),
                o.get("latitude") if o.get("latitude") is not None else o.get("lat"),
                o.get("longitude") if o.get("longitude") is not None else o.get("lon"),
            ))
        if rows:
            conn.executemany("""
                INSERT INTO offers (
                    url, title, company, location, remote, contract, source,
                    rate, score, summary, metier, city, published, first_seen_at, last_seen_at, status, notes,
                    education, certifications, experience_req, skills_req, details_snippet, offer_flags,
                    latitude, longitude
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'nouveau', '', ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(url) DO UPDATE SET
                    title = excluded.title,
                    company = CASE
                        WHEN excluded.company != '' AND (
                            offers.company IS NULL OR offers.company = ''
                            OR LOWER(offers.company) IN ('hellowork','indeed','france travail','pôle emploi','meteojob','linkedin','glassdoor','confidentiel','entreprise anonyme','non communiqué')
                        ) THEN excluded.company
                        ELSE offers.company
                    END,
                    location = excluded.location,
                    remote = excluded.remote,
                    contract = excluded.contract,
                    source = CASE WHEN COALESCE(offers.source, '') = '' THEN excluded.source ELSE offers.source END,
                    rate = excluded.rate,
                    score = MAX(excluded.score, offers.score),
                    summary = CASE WHEN length(excluded.summary) > length(offers.summary) THEN excluded.summary ELSE offers.summary END,
                    metier = excluded.metier,
                    city = excluded.city,
                    published = COALESCE(excluded.published, offers.published),
                    last_seen_at = excluded.last_seen_at,
                    education = CASE WHEN excluded.education != '' THEN excluded.education ELSE offers.education END,
                    certifications = CASE WHEN excluded.certifications != '' THEN excluded.certifications ELSE offers.certifications END,
                    experience_req = CASE WHEN excluded.experience_req != '' THEN excluded.experience_req ELSE offers.experience_req END,
                    skills_req = CASE WHEN excluded.skills_req != '' THEN excluded.skills_req ELSE offers.skills_req END,
                    details_snippet = CASE WHEN length(excluded.details_snippet) > length(COALESCE(offers.details_snippet, '')) THEN excluded.details_snippet ELSE offers.details_snippet END,
                    offer_flags = CASE WHEN excluded.offer_flags LIKE '%"logo"%' THEN excluded.offer_flags WHEN offers.offer_flags LIKE '%"logo"%' THEN offers.offer_flags WHEN length(excluded.details_snippet) >= length(COALESCE(offers.details_snippet, '')) OR COALESCE(offers.offer_flags, '') = '' THEN excluded.offer_flags ELSE offers.offer_flags END,
                    status = CASE WHEN offers.status = 'expiré' THEN 'nouveau' ELSE offers.status END,
                    latitude = COALESCE(offers.latitude, excluded.latitude),
                    longitude = COALESCE(offers.longitude, excluded.longitude)
            """, rows)
            conn.commit()
            _bump_db_version()
        return len(rows)
    finally:
        conn.close()


def expire_stale_offers(
    days_unseen: int = 5,
    days_published: int = 21,
    max_seconds: int = 180,
    max_batch: int = 0,
    expired_favorites_out: Optional[List[dict]] = None,
) -> int:
    """Vérifie en ligne les offres 'nouveau' anciennes et les favoris ('sauvegardé') dans un budget temps, et n'expire que celles hors ligne."""
    import offer_enrichment
    if not storage.db_exists(PROSPECTS_DB):
        return 0
    cutoff_unseen = (datetime.now() - timedelta(days=days_unseen)).isoformat(timespec="seconds")
    cutoff_fav = (datetime.now() - timedelta(hours=12)).isoformat(timespec="seconds")
    cutoff_pub = (datetime.now() - timedelta(days=days_published)).strftime("%Y-%m-%d")
    now = datetime.now().isoformat(timespec="seconds")
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        # Fast-path : marque expirées les offres dont le snippet stocké indique déjà l'expiration (ex. Indeed, Symbiose)
        snippet_expired = conn.execute(
            """
            UPDATE offers SET status = 'expiré', score = 0
             WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté')
               AND (
                     LOWER(COALESCE(details_snippet, '')) LIKE '%cette offre a expiré sur indeed%'
                  OR LOWER(COALESCE(details_snippet, '')) LIKE '%offre a expiré%'
                  OR LOWER(COALESCE(details_snippet, '')) LIKE '%offre expirée%'
                  OR LOWER(COALESCE(details_snippet, '')) LIKE '%cette offre est terminée%'
                  OR LOWER(COALESCE(details_snippet, '')) LIKE '%offre est terminée%'
                  OR LOWER(COALESCE(details_snippet, '')) LIKE '%offre terminée%'
               )
            """
        ).rowcount or 0
        deadline_rows = conn.execute(
            """
            SELECT id, summary, details_snippet
              FROM offers
             WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté')
               AND (COALESCE(summary, '') != '' OR COALESCE(details_snippet, '') != '')
            """
        ).fetchall()
        deadline_ids = [
            (r[0],)
            for r in deadline_rows
            if offer_enrichment.is_offer_deadline_passed(f"{r[1] or ''} {(r[2] or '')[:2500]}")
        ]
        if deadline_ids:
            conn.executemany("UPDATE offers SET status = 'expiré', score = 0 WHERE id = ?", deadline_ids)
            snippet_expired += len(deadline_ids)
        if snippet_expired:
            conn.commit()
            _bump_db_version()
        sql = """
            SELECT url, title, company, location, city, contract, rate, score, last_seen_at,
                   COALESCE(status, 'nouveau') AS status
              FROM offers
             WHERE (
                     COALESCE(status, 'nouveau') = 'nouveau'
                     AND (
                           (COALESCE(last_seen_at, '') != '' AND last_seen_at < ?)
                        OR (length(COALESCE(published, '')) >= 10 AND substr(published, 1, 10) LIKE '____-__-__' AND substr(published, 1, 10) < ?)
                     )
                   )
                OR (
                     status = 'sauvegardé'
                     AND (COALESCE(last_seen_at, '') = '' OR last_seen_at < ?)
                   )
             ORDER BY CASE WHEN status = 'sauvegardé' THEN 0 ELSE 1 END, last_seen_at ASC
        """
        params: tuple = (cutoff_unseen, cutoff_pub, cutoff_fav)
        if max_batch and max_batch > 0:
            sql += " LIMIT ?"
            params = (cutoff_unseen, cutoff_pub, cutoff_fav, max_batch)
        candidates = conn.execute(sql, params).fetchall()
    finally:
        conn.close()

    if not candidates:
        return 0

    deadline = time.monotonic() + max_seconds
    cand_by_url = {row["url"]: dict(row) for row in candidates}

    def _verify(row):
        if time.monotonic() >= deadline:
            return (row["url"], "skipped")
        url = row["url"]
        try:
            res = offer_enrichment.fetch_offer_details(
                url,
                row["title"] or "",
                headers={"User-Agent": app.USER_AGENT},
            )
        except Exception:
            return (url, "unknown")
        if not isinstance(res, dict):
            return (url, "unknown")
        if res.get("expired"):
            return (url, "expired")
        if res.get("details_snippet"):
            return (url, "online")
        return (url, "unknown")

    with ThreadPoolExecutor(max_workers=12) as pool:
        outcomes = list(pool.map(_verify, candidates))

    cutoff_stale_unknown = (datetime.now() - timedelta(days=14)).isoformat(timespec="seconds")
    expired_urls = [
        (u,)
        for u, st in outcomes
        if st == "expired"
        or (
            st == "unknown"
            and (cand_by_url.get(u) or {}).get("status") == "nouveau"
            and bool((cand_by_url.get(u) or {}).get("last_seen_at"))
            and str((cand_by_url.get(u) or {}).get("last_seen_at")) < cutoff_stale_unknown
        )
    ]
    if expired_favorites_out is not None:
        for u, st in outcomes:
            if st == "expired":
                item = cand_by_url.get(u)
                if item and item.get("status") == "sauvegardé":
                    expired_favorites_out.append(item)
    online_urls = [(now, u) for u, st in outcomes if st == "online"]
    conn = get_db(PROSPECTS_DB)
    try:
        if expired_urls:
            conn.executemany("UPDATE offers SET status = 'expiré', score = 0 WHERE url = ?", expired_urls)
        if online_urls:
            conn.executemany("UPDATE offers SET last_seen_at = ? WHERE url = ?", online_urls)
        if expired_urls or online_urls:
            conn.commit()
            _bump_db_version()
        return len(expired_urls)
    finally:
        conn.close()


def _notify_expired_favorites(expired_favorites: List[dict]) -> None:
    """Envoie une notification push/e-mail si des offres en favoris ont expiré et que l'option est activée."""
    if not expired_favorites:
        return
    try:
        settings = recommendations.get_user_settings()
    except Exception as exc:
        print(f"Impossible de lire les paramètres utilisateur (favoris expirés) : {exc}")
        return
    notif = settings.get("notifications") or {}
    if notif.get("favorite_expired_enabled") is False:
        return
    push_enabled = bool(notif.get("push_enabled"))
    email_enabled = bool(notif.get("email_enabled"))
    email_to = str(notif.get("email_to") or "").strip()
    count = len(expired_favorites)

    if push_enabled:
        try:
            sample = str(expired_favorites[0].get("title") or "Annonce")
            body = (
                f"Votre favori « {sample} » n'est plus disponible."
                if count == 1
                else f"{count} annonces enregistrées en favoris ne sont plus disponibles (dont « {sample} »)."
            )
            push_result = web_push.send_notification({
                "title": "Favori expiré" if count == 1 else f"{count} favoris expirés",
                "body": body,
                "icon": "./favicon.svg",
                "badge": "./favicon.svg",
                "tag": "radar-expired-favorites",
                "data": {"url": os.getenv("SITE_URL", "./")},
            })
            print(f"Notifications push (favoris expirés) : {push_result['sent']} envoyée(s), {push_result['failed']} échec(s).")
        except Exception as exc:
            print(f"Échec d'envoi push (favoris expirés) : {exc}")

    if email_enabled and email_to:
        try:
            mail_result = email_alerts.send_expired_favorites_email(email_to, expired_favorites)
            if mail_result.get("sent"):
                print(f"Alerte e-mail favoris expirés envoyée à {email_to} ({count} offre(s)).")
            else:
                print(f"Alerte e-mail favoris expirés non envoyée : {mail_result.get('error')}")
        except Exception as exc:
            print(f"Échec d'envoi e-mail (favoris expirés) : {exc}")


def get_company_detail(name: str = "", siren: str = "") -> dict:
    """Charge rapidement la fiche entreprise et ses offres via requêtes indexées."""
    if not storage.db_exists(PROSPECTS_DB):
        return {"prospect": None, "offers": []}
    cname = (name or "").strip()
    csiren = (siren or "").strip()
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        prospect = None
        if csiren:
            row = conn.execute("SELECT * FROM prospects WHERE siren = ? LIMIT 1", (csiren,)).fetchone()
            if row:
                prospect = dict(row)
        if prospect is None and cname:
            row = conn.execute("SELECT * FROM prospects WHERE LOWER(name) = LOWER(?) LIMIT 1", (cname,)).fetchone()
            if row:
                prospect = dict(row)
            else:
                brand = normalize_brand(cname)
                probe = brand if len(brand) >= 3 else cname.lower()
                row = conn.execute("SELECT * FROM prospects WHERE LOWER(name) LIKE ? ORDER BY score DESC LIMIT 1", (f"%{probe}%",)).fetchone()
                if row:
                    prospect = dict(row)

        match_obj = None
        if prospect:
            raw_locs = prospect.get("locations")
            try:
                parsed_locs = json.loads(raw_locs) if isinstance(raw_locs, str) and raw_locs.strip().startswith("[") else (raw_locs if isinstance(raw_locs, list) else [])
            except Exception:
                parsed_locs = []
            prospect["locations"] = parsed_locs
            match_obj = {
                "siren": prospect.get("siren") or "",
                "name": prospect.get("name") or "",
                "status": prospect.get("status") or "",
                "website": prospect.get("website") or "",
                "score": prospect.get("score") or 0,
                "address": prospect.get("address") or "",
                "city": prospect.get("city") or "",
            }
            if prospect.get("hq_address"):
                match_obj["hq_address"] = prospect["hq_address"]
            if parsed_locs:
                match_obj["locations"] = parsed_locs
            if prospect.get("sector"):
                match_obj["sector"] = prospect["sector"]
            if prospect.get("size"):
                match_obj["size"] = prospect["size"]
            if prospect.get("decision_makers"):
                match_obj["decision_makers"] = prospect["decision_makers"]

        terms = []
        for raw_t in (cname, (prospect or {}).get("name") or ""):
            t = raw_t.strip()
            if t and t.lower() not in [x.lower() for x in terms]:
                terms.append(t)
            b = normalize_brand(t)
            if b and len(b) >= 4 and b not in [x.lower() for x in terms]:
                terms.append(b)

        offers = []
        if terms:
            cols = [r[1] for r in conn.execute("PRAGMA table_info(offers)").fetchall()]
            select_exprs = ["'' AS details_snippet" if c == "details_snippet" else c for c in cols]
            like_clauses = ["LOWER(company) LIKE ?" for _ in terms]
            params = [f"%{t.lower()}%" for t in terms]
            sql = (
                f"SELECT {', '.join(select_exprs)} FROM offers "
                f"WHERE status NOT IN ('expiré', 'rejeté') AND ({' OR '.join(like_clauses)}) "
                "ORDER BY score DESC, last_seen_at DESC LIMIT 250"
            )
            for r in conn.execute(sql, params).fetchall():
                o = dict(r)
                if match_obj:
                    o["prospect_match"] = match_obj
                offers.append(o)
        return {"prospect": prospect, "offers": offers}
    finally:
        conn.close()


def get_stored_offers(
    q: str = "",
    contract: str = "",
    remote: str = "",
    status: str = "",
    metier: str = "",
    min_score: int = 0,
    limit: int = 3500,
    offset: int = 0,
) -> list:
    """Récupère les offres stockées en base avec filtres instantanés."""
    if not storage.db_exists(PROSPECTS_DB):
        return []
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        clauses, params = [], []
        if min_score > 0:
            clauses.append("score >= ?")
            params.append(min_score)
        if contract in ("freelance", "cdi", "cdd", "alternance", "stage", "stage_lycee", "interim", "independant", "franchise", "associe", "fonctionnaire", "service_civique", "benevolat"):
            clauses.append("contract = ?")
            params.append(contract)
        if remote == "full":
            clauses.append("remote = 'full'")
        if status:
            clauses.append("status = ?")
            params.append(status)
        else:
            clauses.append("status NOT IN ('expiré', 'rejeté')")
        clauses.append("url NOT IN (SELECT drop_url FROM offer_merges)")
        if metier:
            clauses.append("metier LIKE ?")
            params.append(f"%{metier}%")
        if q.strip():
            tokens = [re.sub(r"[^\wÀ-ÿ]", "", w) for w in q.strip().split()]
            tokens = [t for t in tokens if t]
            fts_used = False
            if tokens:
                try:
                    conn.execute("SELECT 1 FROM offers_fts LIMIT 1").fetchone()
                    fts_query = " ".join(f'"{t}"*' for t in tokens)
                    clauses.append("id IN (SELECT rowid FROM offers_fts WHERE offers_fts MATCH ?)")
                    params.append(fts_query)
                    fts_used = True
                except sqlite3.OperationalError:
                    fts_used = False
            if not fts_used:
                for word in q.strip().split():
                    clauses.append(
                        "(title LIKE ? OR company LIKE ? OR summary LIKE ? OR notes LIKE ? "
                        "OR details_snippet LIKE ? OR skills_req LIKE ? OR education LIKE ? OR experience_req LIKE ?)"
                    )
                    pat = f"%{word}%"
                    params.extend([pat] * 8)
        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        cols = [r[1] for r in conn.execute("PRAGMA table_info(offers)").fetchall()]
        select_exprs = [
            "'' AS details_snippet" if c == "details_snippet" else c
            for c in cols
        ]
        sql = (
            f"SELECT {', '.join(select_exprs)} FROM offers {where_sql} "
            "ORDER BY CASE WHEN status IN ('sauvegardé', 'postulé') THEN 0 ELSE 1 END, score DESC, last_seen_at DESC LIMIT ? OFFSET ?"
        )
        params.append(min(limit, 5000) if limit > 0 else 5000)
        params.append(max(0, offset))
        rows = conn.execute(sql, params).fetchall()

        # Réconciliation O(1) avec les entreprises du CRM
        domain_map: dict = {}
        brand_map: dict = {}
        try:
            p_cols = {r[1] for r in conn.execute("PRAGMA table_info(prospects)").fetchall()}
            hq_sel = ", hq_address" if "hq_address" in p_cols else ", ''"
            locs_sel = ", locations" if "locations" in p_cols else ", '[]'"
            for p_row in conn.execute(f"SELECT siren, name, website, status, score, sector, size, decision_makers, address, city{hq_sel}{locs_sel} FROM prospects").fetchall():
                p_siren, p_name, p_web, p_st, p_sc, p_sec, p_sz, p_dm, p_addr, p_city, p_hq, p_locs = p_row
                try:
                    parsed_locs = json.loads(p_locs) if isinstance(p_locs, str) and p_locs.strip().startswith("[") else []
                except Exception:
                    parsed_locs = []
                match_obj = {
                    "siren": p_siren,
                    "name": p_name,
                    "status": p_st,
                    "website": p_web,
                    "score": p_sc,
                    "address": p_addr or "",
                    "city": p_city or "",
                }
                if p_hq:
                    match_obj["hq_address"] = p_hq
                if parsed_locs:
                    match_obj["locations"] = parsed_locs
                if p_sec:
                    match_obj["sector"] = p_sec
                if p_sz:
                    match_obj["size"] = p_sz
                if p_dm:
                    match_obj["decision_makers"] = p_dm
                dom = extract_domain_root(p_web)
                brand = normalize_brand(p_name)
                if dom and len(dom) >= 3 and dom not in domain_map:
                    domain_map[dom] = match_obj
                if brand and len(brand) >= 3 and brand not in brand_map:
                    brand_map[brand] = match_obj
        except Exception:
            pass

        recs = recommendations.get_recommendations()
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
            if p_match:
                o["prospect_match"] = p_match
            o = recommendations.apply_recommendations_to_offer(o, data=recs)
            results.append(o)
        return results
    finally:
        conn.close()


def _new_offers_before_storage(offers: list) -> list:
    if not offers or not storage.db_exists(PROSPECTS_DB):
        return []
    by_url = {}
    for offer in offers:
        url = offer.get("url")
        if url and url not in by_url:
            by_url[url] = offer
    if not by_url:
        return []

    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        urls = list(by_url)
        existing = set()
        for start in range(0, len(urls), 500):
            batch = urls[start:start + 500]
            placeholders = ",".join("?" for _ in batch)
            rows = conn.execute(
                f"SELECT url FROM offers WHERE url IN ({placeholders})",
                batch,
            ).fetchall()
            existing.update(row["url"] for row in rows)
        existing_pairs = set()
        existing_keys = set()
        for r in conn.execute("SELECT title, company, location, city FROM offers").fetchall():
            rt = (r["title"] or "").strip().lower()
            rc = (r["company"] or "").strip().lower()
            if rt and rc:
                existing_pairs.add((rt, rc))
            edk = missions.offer_dedupe_key(r["title"] or "", r["company"] or "", r["location"] or r["city"] or "")
            if edk[0]:
                existing_keys.add(edk)
        cutoff_pub = (datetime.now() - timedelta(days=14)).strftime("%Y-%m-%d")
        fresh = []
        seen_fresh_keys = set()
        for url, offer in by_url.items():
            if url in existing:
                continue
            t_low = (offer.get("title") or "").strip().lower()
            c_low = (offer.get("company") or "").strip().lower()
            if t_low and c_low and (t_low, c_low) in existing_pairs:
                continue
            dk = missions.offer_dedupe_key(
                offer.get("title") or "",
                offer.get("company") or "",
                offer.get("location") or offer.get("city") or "",
            )
            if dk[0] and (dk in existing_keys or dk in seen_fresh_keys):
                continue
            pub_str = str(offer.get("published") or "")[:10]
            if len(pub_str) == 10 and pub_str < cutoff_pub:
                continue
            if dk[0]:
                seen_fresh_keys.add(dk)
            fresh.append(offer)
        return fresh
    finally:
        conn.close()


def _offers_first_seen_since(offers: list, since_ts: float) -> list:
    """Récupère les offres du scrape ajoutées en base depuis la dernière collecte automatique."""
    if not offers or since_ts <= 0 or not storage.db_exists(PROSPECTS_DB):
        return []

    by_url = {}
    for offer in offers:
        url = offer.get("url")
        if url and url not in by_url:
            by_url[url] = offer
    if not by_url:
        return []

    cutoff_pub = (datetime.now() - timedelta(days=14)).strftime("%Y-%m-%d")
    conn = get_db(PROSPECTS_DB)
    try:
        ensure_offers_table(conn)
        urls = list(by_url)
        first_seen_by_url = {}
        for start in range(0, len(urls), 500):
            batch = urls[start : start + 500]
            placeholders = ",".join("?" for _ in batch)
            rows = conn.execute(
                f"SELECT url, first_seen_at FROM offers WHERE url IN ({placeholders})",
                batch,
            ).fetchall()
            first_seen_by_url.update({row["url"]: row["first_seen_at"] for row in rows})

        fresh = []
        for url, offer in by_url.items():
            first_seen = first_seen_by_url.get(url)
            if not first_seen:
                continue
            try:
                first_seen_ts = datetime.fromisoformat(str(first_seen)).timestamp()
            except (TypeError, ValueError, OverflowError):
                continue
            if first_seen_ts <= since_ts:
                continue
            published = str(offer.get("published") or "")[:10]
            if len(published) == 10 and published < cutoff_pub:
                continue
            fresh.append(offer)
        return fresh
    finally:
        conn.close()


_filter_new_offers_by_active_alerts_python = push_alerts.filter_offers_python
_filter_new_offers_by_active_alerts = push_alerts.filter_new_offers_by_active_alerts


def update_offer(url: str, status: str = None, notes: str = None) -> bool:
    """Met à jour le statut ou les notes d'une offre enregistrée."""
    if not storage.db_exists(PROSPECTS_DB) or not url:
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
RESULT_LIMIT = int(os.getenv("WEB_RESULT_LIMIT", "0"))
CACHE_SECONDS = int(os.getenv("WEB_CACHE_SECONDS", "1800"))
_cache: dict = {}
_cache_lock = threading.Lock()


def run_search(
    types: list,
    city: str,
    remote: bool,
    force: bool = False,
    include_new_offers: bool = False,
    enrich_from_storage: bool = True,
) -> dict:
    key = (tuple(sorted(types)), city.lower(), remote)
    if not force:
        with _cache_lock:
            cached = _cache.get(key)
            if cached and time.time() - cached["at"] < CACHE_SECONDS:
                return {**cached["result"], "cached": True}

    started = time.time()
    offers, errors = [], []
    pool = ThreadPoolExecutor(max_workers=min(len(types), 8))
    futures = {kind: pool.submit(SEARCH_TYPES[kind], city, remote) for kind in types}
    search_timeout = 360.0 if force else 240.0
    try:
        from concurrent.futures import wait as _futures_wait
        done, not_done = _futures_wait(futures.values(), timeout=search_timeout)
        for kind, future in futures.items():
            if future in done:
                try:
                    offers.extend(asdict(offer) for offer in future.result())
                except Exception as error:  # une recherche en échec ne doit pas masquer les autres
                    errors.append(f"{kind} : {error}")
            else:
                future.cancel()
                errors.append(f"{kind} : timeout >{int(search_timeout)}s")
    finally:
        pool.shutdown(wait=False, cancel_futures=True)

    new_count = 0
    new_offers = []
    if offers:
        try:
            if include_new_offers:
                new_offers = _new_offers_before_storage(offers)
            new_count = store_offers(offers)
            if enrich_from_storage:
                # Enrichit les offres renvoyées avec leur statut, first_seen_at et notes stockés
                stored_map = {row["url"]: row for row in get_stored_offers(limit=len(offers) * 3)}
                for o in offers:
                    u = o.get("url")
                    if u and u in stored_map:
                        o["status"] = stored_map[u].get("status", "nouveau")
                        o["notes"] = stored_map[u].get("notes", "")
                        o["first_seen_at"] = stored_map[u].get("first_seen_at", "")
                        o["last_seen_at"] = stored_map[u].get("last_seen_at", "")
                        if include_new_offers:
                            o["prospect_match"] = stored_map[u].get("prospect_match")
        except Exception as error:
            errors.append(f"stockage : {error}")

    result = {
        "offers": offers,
        "errors": errors,
        "seconds": round(time.time() - started),
        "cached": False,
        "new_count": new_count,
    }
    if include_new_offers:
        result["new_offers"] = new_offers
    with _cache_lock:
        now_ts = time.time()
        expired_keys = [k for k, v in _cache.items() if now_ts - v["at"] >= CACHE_SECONDS]
        for ek in expired_keys:
            _cache.pop(ek, None)
        while len(_cache) >= 12:
            oldest_k = next(iter(_cache))
            _cache.pop(oldest_k, None)
        _cache[key] = {
            "at": now_ts,
            "result": {key: value for key, value in result.items() if key != "new_offers"},
        }
    return result


_CONFIG_CACHE = None


def config_payload() -> dict:
    global _CONFIG_CACHE
    if _CONFIG_CACHE is None:
        _CONFIG_CACHE = {
            "city": recherche.DEFAULT_CITY,
            "metiers": [{"nom": m.nom, "recherches": list(m.recherches)} for m in recherche.METIERS],
            "types": list(SEARCH_TYPES),
            "has_prospects": storage.db_exists(PROSPECTS_DB),
            "has_network": storage.db_exists(NETWORK_DB),
        }
    return _CONFIG_CACHE


def get_all_network_contacts() -> list:
    if not storage.db_exists(NETWORK_DB):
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
    limit: int = 5000,
) -> list:
    if not storage.db_exists(PROSPECTS_DB):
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
        geo_clause, geo_params = build_geo_condition(loc, radius, is_prospect=True, conn=conn)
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

        offers_by_domain: dict = {}
        offers_by_brand: dict = {}
        try:
            for o_row in conn.execute("SELECT company, title, url, source, score, contract, remote, rate, summary FROM offers WHERE status NOT IN ('expiré', 'rejeté')").fetchall():
                o_comp, o_title, o_url, o_src, o_sc, o_ct, o_rm, o_rt, o_sm = o_row
                o_summary = {
                    "title": o_title,
                    "url": o_url,
                    "company": o_comp,
                    "source": o_src,
                    "score": o_sc,
                    "contract": o_ct or "",
                    "remote": o_rm or "",
                    "rate": o_rt or "",
                    "summary": o_sm or "",
                }
                o_brand = normalize_brand(o_comp)
                o_dom = extract_domain_root(o_url)
                if o_dom and len(o_dom) >= 3 and o_dom not in offers_by_domain:
                    offers_by_domain[o_dom] = o_summary
                if o_brand and len(o_brand) >= 3 and o_brand not in offers_by_brand:
                    offers_by_brand[o_brand] = o_summary
        except Exception:
            pass

        results = []
        for r in rows:
            p = dict(r)
            p_brand = normalize_brand(p.get("name", ""))
            p_dom = extract_domain_root(p.get("website", ""))
            active_offer = None
            if p_dom and len(p_dom) >= 3:
                active_offer = offers_by_domain.get(p_dom) or offers_by_brand.get(p_dom)
            if not active_offer and p_brand and len(p_brand) >= 3:
                active_offer = offers_by_brand.get(p_brand) or offers_by_domain.get(p_brand)
            raw_locs = p.get("locations")
            if isinstance(raw_locs, str):
                try:
                    p["locations"] = json.loads(raw_locs) if raw_locs.strip().startswith("[") else []
                except Exception:
                    p["locations"] = []
            elif not isinstance(raw_locs, list):
                p["locations"] = []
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
    if not storage.db_exists(PROSPECTS_DB):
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
    if not storage.db_exists(PROSPECTS_DB):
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
    if not storage.db_exists(NETWORK_DB):
        return []
    conn = get_db(NETWORK_DB)
    try:
        clauses, params = [], []
        # Filtrage géographique cohérent avec le rayon
        geo_clause, geo_params = build_geo_condition(loc, radius, is_prospect=False, conn=conn)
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
    if not storage.db_exists(NETWORK_DB):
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
_RESPONSE_CACHE: dict[str, tuple[int, bytes, bool, int]] = {}
_RESPONSE_CACHE_LOCK = threading.Lock()
_DB_VERSION = 1


def _bump_db_version():
    global _DB_VERSION
    with _RESPONSE_CACHE_LOCK:
        _DB_VERSION += 1
        _RESPONSE_CACHE.clear()
_COMPANY_DOMAIN_FILE = storage.DATA_DIR / "company_domains.json"
_IGNORED_LOGO_HOSTS = {
    "linkedin.com", "indeed.com", "indeed.fr", "hellowork.com", "francetravail.fr",
    "pole-emploi.fr", "glassdoor.com", "glassdoor.fr", "welcometothejungle.com",
    "malt.fr", "malt.com", "free-work.com", "meteojob.com", "apec.fr", "cadremploi.fr",
}


def _load_known_company_domains() -> dict[str, str]:
    cfg = Path(__file__).resolve().parent / "config" / "company_domains.json"
    try:
        data = json.loads(cfg.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            return {str(k).strip().lower(): str(v).strip().lower() for k, v in data.items() if k and v}
    except Exception:
        pass
    return {}


_KNOWN_COMPANY_DOMAINS = _load_known_company_domains()


def _resolve_company_domain(company_name: str) -> str:
    """Résout le domaine web probable d'une entreprise avec cache disque."""
    key = re.sub(r"\s+", " ", (company_name or "").strip().lower())
    if not key or key in ("entreprise", "confidentiel", "anonyme", "non précisé", "client final", "—", "-"):
        return ""
    if key in _KNOWN_COMPANY_DOMAINS:
        return _KNOWN_COMPANY_DOMAINS[key]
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
        conn = get_db(PROSPECTS_DB)
        try:
            row = conn.execute(
                "SELECT website FROM prospects WHERE lower(name) = ? AND website IS NOT NULL AND website != '' LIMIT 1",
                (key,),
            ).fetchone()
            if row and row["website"]:
                parsed = urlparse(row["website"] if "://" in row["website"] else f"https://{row['website']}")
                host = (parsed.netloc or "").lower().removeprefix("www.")
                if host and not any(host == h or host.endswith("." + h) for h in _IGNORED_LOGO_HOSTS):
                    domain = host
        finally:
            conn.close()
    except Exception:
        pass

    if not domain:
        try:
            req = urllib.request.Request(
                f"https://autocomplete.clearbit.com/v1/companies/suggest?query={quote(company_name.strip())}",
                headers={"User-Agent": "Mozilla/5.0"},
            )
            with urllib.request.urlopen(req, timeout=3) as resp:
                items = json.loads(resp.read().decode("utf-8"))
                q_tokens = {t for t in re.findall(r"[a-z0-9]{3,}", key)}
                fr_match = ""
                fallback_match = ""
                for item in items or []:
                    d = (item.get("domain") or "").strip().lower()
                    item_name = re.sub(r"\s+", " ", (item.get("name") or "").strip().lower())
                    if not d or any(d == h or d.endswith("." + h) for h in _IGNORED_LOGO_HOSTS):
                        continue
                    item_tokens = {t for t in re.findall(r"[a-z0-9]{3,}", item_name)}
                    if q_tokens and item_tokens and not (q_tokens & item_tokens) and key not in item_name:
                        continue
                    if d.endswith(".fr") and not fr_match:
                        fr_match = d
                    elif not fallback_match:
                        fallback_match = d
                domain = fr_match or fallback_match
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
    def _send_cors_headers(self):
        cors_origin = os.getenv("CORS_ORIGIN", "*")
        self.send_header("Access-Control-Allow-Origin", cors_origin)
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def do_OPTIONS(self):
        self.send_response(204)
        self._send_cors_headers()
        self.end_headers()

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
        elif url.path == "/api/sources/health":
            self._json({"sources": missions.get_sources_health()})
        elif url.path == "/api/sources/audit":
            import source_auditor
            src = params.get("source", "").strip()
            city = params.get("city", "Nice").strip() or "Nice"
            if src:
                res = source_auditor.audit_all_sources(
                    city=city,
                    source_filter=[s.strip() for s in src.split(",") if s.strip()],
                )
                self._json(res)
            elif params.get("db") == "1":
                self._json(source_auditor.audit_database_by_source(PROSPECTS_DB, city=city))
            else:
                self._json(source_auditor.load_last_audit_report())
        elif url.path == "/api/company-logo":
            name = params.get("name", "").strip()
            domain = _resolve_company_domain(name) if name else ""
            if domain:
                self.send_response(302)
                self.send_header("Location", f"https://unavatar.io/{quote(domain)}?fallback=false")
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
        elif url.path == "/api/company":
            cname = params.get("name", "").strip()
            csiren = params.get("siren", "").strip()
            if not cname and not csiren:
                self._json({"error": "name ou siren requis"}, 400)
                return
            self._cached_json(
                f"company:{cname.lower()}:{csiren}",
                lambda: get_company_detail(cname, csiren),
            )
        elif url.path == "/api/offers/detail":
            import offer_enrichment
            offer_id = int(params.get("id") or 0) if str(params.get("id") or "").isdigit() else 0
            offer_url = params.get("url", "").strip()
            if (not offer_id and not offer_url) or not storage.db_exists(PROSPECTS_DB):
                self._json({"error": "id ou url requis"}, 400)
                return
            conn = get_db(PROSPECTS_DB)
            try:
                ensure_offers_table(conn)
                row = (
                    conn.execute("SELECT * FROM offers WHERE id = ?", (offer_id,)).fetchone()
                    if offer_id > 0
                    else conn.execute("SELECT * FROM offers WHERE url = ?", (offer_url,)).fetchone()
                )
                if not row:
                    self._json({"error": "Offre introuvable"}, 404)
                    return
                o = dict(row)
                offer_url = o.get("url") or offer_url
                expired = o.get("status") == "expiré"
                current_snippet = (o.get("details_snippet") or "").strip()
                last_seen_raw = str(o.get("last_seen_at") or "").strip()
                needs_freshness_check = False
                if not expired and o.get("details_fetched"):
                    try:
                        needs_freshness_check = (
                            not last_seen_raw
                            or (datetime.now() - datetime.fromisoformat(last_seen_raw.replace("Z", ""))).total_seconds() > 86400
                        )
                    except Exception:
                        needs_freshness_check = True
                extra = None
                if not expired and (not o.get("details_fetched") or needs_freshness_check):
                    extra = missions.fetch_offer_details(offer_url, o.get("title") or "")
                    if extra.get("expired"):
                        expired = True
                        o["status"] = "expiré"
                        o["score"] = 0
                        conn.execute("UPDATE offers SET status = 'expiré', score = 0 WHERE url = ?", (offer_url,))
                        conn.commit()
                        _bump_db_version()
                    elif extra and needs_freshness_check and o.get("details_fetched"):
                        now_ts = datetime.now().isoformat(timespec="seconds")
                        o["last_seen_at"] = now_ts
                        conn.execute("UPDATE offers SET last_seen_at = ? WHERE url = ?", (now_ts, offer_url))
                        conn.commit()
                if not expired and o.get("details_fetched") and not (o.get("education") or "").strip() and current_snippet:
                    req_backfill = offer_enrichment.extract_requirements({"title": o.get("title") or "", "details": current_snippet})
                    if req_backfill.get("education"):
                        o["education"] = req_backfill["education"]
                        conn.execute("UPDATE offers SET education = ? WHERE url = ?", (o["education"], offer_url))
                        conn.commit()
                        _bump_db_version()
                if not expired and not o.get("details_fetched") and extra:
                        if extra.get("details_snippet") and len(extra["details_snippet"]) > len(current_snippet):
                            o["details_snippet"] = extra["details_snippet"]
                        if extra.get("details_snippet"):
                            o["details_fetched"] = 1
                        for k in ("education", "certifications", "experience_req", "skills_req", "rate", "logo_url"):
                            val = extra.get(k)
                            if isinstance(val, dict):
                                val = val.get("experience") or val.get("libelle") or val.get("name") or ""
                            val_str = str(val).strip() if val is not None else ""
                            cur_val = str(o.get(k) or "").strip()
                            if val_str and (not cur_val or cur_val == "[object Object]"):
                                o[k] = val_str
                        if extra.get("contract") and extra["contract"] != (o.get("contract") or ""):
                            o["contract"] = extra["contract"]
                        cur_loc = str(o.get("location") or "").strip()
                        new_loc = str(extra.get("location") or "").strip()
                        if new_loc and re.search(r"\d", new_loc) and (not re.search(r"\d", cur_loc) or len(new_loc) > len(cur_loc)):
                            o["location"] = new_loc
                        cur_comp = (o.get("company") or "").strip()
                        if extra.get("company") and (
                            not cur_comp
                            or re.fullmatch(r"\d{2,3}|2[AB]", cur_comp, re.I)
                            or company_sync.is_intermediary_company(cur_comp)
                            or offer_enrichment._SOURCE_OR_INTERMEDIARY_RE.search(cur_comp)
                        ):
                            o["company"] = extra["company"]
                        conn.execute(
                            """UPDATE offers SET
                                company = CASE WHEN ? != '' THEN ? ELSE company END,
                                location = CASE WHEN ? != '' THEN ? ELSE location END,
                                contract = CASE WHEN ? != '' THEN ? ELSE contract END,
                                details_snippet = CASE WHEN LENGTH(COALESCE(details_snippet, '')) < LENGTH(?) THEN ? ELSE details_snippet END,
                                details_fetched = CASE WHEN ? != '' THEN 1 ELSE details_fetched END,
                                education = COALESCE(NULLIF(education, ''), ?),
                                certifications = COALESCE(NULLIF(certifications, ''), ?),
                                experience_req = COALESCE(NULLIF(experience_req, ''), ?),
                                skills_req = COALESCE(NULLIF(skills_req, ''), ?),
                                rate = COALESCE(NULLIF(rate, ''), ?),
                                offer_flags = CASE WHEN ? != '' THEN ? ELSE offer_flags END
                               WHERE url = ?""",
                            (
                                o.get("company") or "",
                                o.get("company") or "",
                                new_loc if (new_loc and o.get("location") == new_loc) else "",
                                new_loc if (new_loc and o.get("location") == new_loc) else "",
                                extra.get("contract") or "",
                                extra.get("contract") or "",
                                o.get("details_snippet") or "",
                                o.get("details_snippet") or "",
                                extra.get("details_snippet") or "",
                                o.get("education") or "",
                                o.get("certifications") or "",
                                o.get("experience_req") or "",
                                o.get("skills_req") or "",
                                o.get("rate") or "",
                                o.get("logo_url") or "",
                                _compute_offer_flags_json(o),
                                offer_url,
                            ),
                        )
                        conn.commit()
                        _bump_db_version()
                if not expired:
                    import geo as _geo_mod
                    cur_loc_str = str(o.get("location") or "").strip()
                    if not _geo_mod.has_street_address(cur_loc_str) or o.get("latitude") is None or o.get("longitude") is None:
                        deduced = _geo_mod.deduce_certain_address(
                            o.get("company") or "",
                            cur_loc_str or (o.get("city") or ""),
                        )
                        if deduced and deduced.get("address"):
                            upd_loc = deduced["address"] if not _geo_mod.has_street_address(cur_loc_str) else cur_loc_str
                            upd_lat = o.get("latitude") if o.get("latitude") is not None else deduced.get("latitude")
                            upd_lon = o.get("longitude") if o.get("longitude") is not None else deduced.get("longitude")
                            if upd_loc != cur_loc_str or upd_lat != o.get("latitude") or upd_lon != o.get("longitude"):
                                o["location"] = upd_loc
                                o["latitude"] = upd_lat
                                o["longitude"] = upd_lon
                                conn.execute(
                                    "UPDATE offers SET location = ?, latitude = ?, longitude = ? WHERE url = ?",
                                    (upd_loc, upd_lat, upd_lon, offer_url),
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
                limit = int(params.get("limit", "3500"))
            except ValueError:
                limit = 3500
            try:
                offset = max(0, int(params.get("offset", "0")))
            except ValueError:
                offset = 0
            def _build_offers():
                stored = get_stored_offers(q=q, contract=contract, remote=remote, status=status, metier=metier, min_score=min_score, limit=limit, offset=offset)
                counts = {"nouveau": 0, "sauvegardé": 0, "postulé": 0, "archivé": 0, "expiré": 0}
                if storage.db_exists(PROSPECTS_DB):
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
                f"offers:{q}:{contract}:{remote}:{status}:{metier}:{min_score}:{limit}:{offset}",
                _build_offers,
            )
        elif url.path == "/api/company-aliases":
            aliases = {}
            if storage.db_exists(PROSPECTS_DB):
                c = get_db(PROSPECTS_DB)
                try:
                    ensure_offers_table(c)
                    for r in c.execute("SELECT alias_key, canonical_key FROM learned_company_aliases").fetchall():
                        if r[0] and r[1]:
                            aliases[r[0]] = r[1]
                except Exception:
                    pass
                finally:
                    c.close()
            self._json({"aliases": aliases})
        elif url.path == "/api/recommendations":
            self._json(recommendations.get_recommendations())
        elif url.path == "/api/settings":
            self._json(recommendations.get_user_settings())
        elif url.path == "/api/viewed":
            urls = []
            if storage.db_exists(PROSPECTS_DB):
                c = get_db(PROSPECTS_DB)
                try:
                    uid = users.resolve_user_id(c, self.headers, params)
                    urls = users.get_user_viewed_urls(c, uid)
                    if not urls and uid == 1:
                        c.execute("CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)")
                        row = c.execute("SELECT value FROM app_state WHERE key = 'viewed_offers'").fetchone()
                        if row and row[0]:
                            parsed = json.loads(row[0])
                            if isinstance(parsed, list):
                                urls = [u for u in parsed if isinstance(u, str) and u]
                except Exception:
                    pass
                finally:
                    c.close()
            self._json({"urls": urls})
        elif url.path == "/api/users":
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"users": []})
                return
            c = get_db(PROSPECTS_DB)
            try:
                include_inactive = str(params.get("include_inactive") or "").lower() in ("1", "true")
                self._json({"users": users.list_users(c, include_inactive=include_inactive)})
            finally:
                c.close()
        elif url.path == "/api/users/alerts":
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"alerts": []})
                return
            c = get_db(PROSPECTS_DB)
            try:
                uid = users.resolve_user_id(c, self.headers, params)
                self._json({"user_id": uid, "alerts": users.get_user_alerts(c, uid)})
            finally:
                c.close()
        elif url.path == "/api/users/offer-states":
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"states": {}})
                return
            c = get_db(PROSPECTS_DB)
            try:
                uid = users.resolve_user_id(c, self.headers, params)
                self._json({"user_id": uid, "states": users.get_user_offer_states(c, uid)})
            finally:
                c.close()
        elif url.path == "/api/push/public-key":
            try:
                self._json({"publicKey": web_push.get_public_key()})
            except Exception as exc:
                self._json({"error": f"Impossible de préparer les notifications push : {exc}"}, 500)
        elif url.path == "/api/social/apify/quota":
            from sources import apify_social
            try:
                self._json(apify_social.get_apify_quota())
            except Exception as exc:
                self._json({"configured": bool(os.getenv("APIFY_TOKEN")), "error": str(exc)}, 400)
        elif url.path == "/api/social/search":
            from sources import apify_social
            q = params.get("q", "")
            platform = params.get("platform", "")
            city = params.get("city", "")
            hits = apify_social.search_stored_social_offers(query=q, platform=platform, city=city)
            self._json({"total": len(hits), "offers": hits})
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
        if url.path == "/api/admin/sync":
            self._handle_admin_sync(length)
            return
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
            if storage.db_exists(PROSPECTS_DB):
                c = get_db(PROSPECTS_DB)
                try:
                    uid = users.resolve_user_id(c, self.headers, data)
                    users.set_user_offer_status(
                        c, uid, offer_url,
                        str(data.get("status") or "nouveau"),
                        notes=data.get("notes"),
                    )
                finally:
                    c.close()
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/viewed":
            incoming = data.get("urls") if isinstance(data.get("urls"), list) else ([data.get("url")] if isinstance(data.get("url"), str) else [])
            incoming = [u for u in incoming if isinstance(u, str) and u]
            viewed_flag = bool(data.get("viewed", True))
            merged = []
            if storage.db_exists(PROSPECTS_DB):
                c = get_db(PROSPECTS_DB)
                try:
                    uid = users.resolve_user_id(c, self.headers, data)
                    merged = users.mark_user_offers_viewed(c, uid, incoming, viewed=viewed_flag)
                    if uid == 1 and viewed_flag:
                        c.execute("CREATE TABLE IF NOT EXISTS app_state (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT)")
                        row = c.execute("SELECT value FROM app_state WHERE key = 'viewed_offers'").fetchone()
                        current = json.loads(row[0]) if row and row[0] else []
                        if not isinstance(current, list):
                            current = []
                        merged_legacy = list(dict.fromkeys([*[u for u in current if isinstance(u, str) and u], *incoming]))[-5000:]
                        c.execute(
                            "INSERT INTO app_state (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
                            ("viewed_offers", json.dumps(merged_legacy, ensure_ascii=False), datetime.now().isoformat(timespec="seconds")),
                        )
                        c.commit()
                finally:
                    c.close()
            self._json({"ok": True, "urls": merged})
        elif url.path == "/api/offers/dismiss":
            url_str = data.get("url")
            if not url_str:
                self._json({"error": "url requise"}, 400)
                return
            title = data.get("title", "")
            company = data.get("company", "")
            category = data.get("category", "")
            keyword = data.get("keyword", "")
            reason = str(data.get("reason") or "")
            reason_detail = str(data.get("reason_detail") or "")
            ok = recommendations.dismiss_offer(
                url_str,
                title=title,
                company=company,
                category=category,
                keyword=keyword,
                block_company=bool(data.get("block_company", False)),
                reason=reason,
                reason_detail=reason_detail,
            )
            if storage.db_exists(PROSPECTS_DB):
                c = get_db(PROSPECTS_DB)
                try:
                    uid = users.resolve_user_id(c, self.headers, data)
                    users.set_user_offer_status(
                        c, uid, url_str, "rejeté",
                        dismissed_reason=reason, dismissed_detail=reason_detail,
                    )
                finally:
                    c.close()
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/offers/merge":
            keep_url = str(data.get("keep_url") or "").strip()
            drop_url = str(data.get("drop_url") or "").strip()
            if not keep_url or not drop_url or keep_url == drop_url:
                self._json({"error": "keep_url et drop_url distincts requis"}, 400)
                return
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"error": "Base indisponible"}, 500)
                return
            import unicodedata
            def _norm_alias_key(raw_comp: str) -> str:
                s = unicodedata.normalize("NFKD", str(raw_comp or "")).encode("ascii", "ignore").decode("ascii").lower()
                s = re.sub(r"\b(?:sasu?|sarl|eurl|sa|sci|snc|gie|inc|ltd|corp|group|groupe|france|recrutement)\b", " ", s)
                return re.sub(r"[^a-z0-9]+", "", s)
            c = get_db(PROSPECTS_DB)
            learned_alias = None
            try:
                ensure_offers_table(c)
                keep_row = c.execute("SELECT url, title, company, notes, details_snippet, rate, location FROM offers WHERE url = ?", (keep_url,)).fetchone()
                drop_row = c.execute("SELECT url, title, company, notes, details_snippet, rate, location FROM offers WHERE url = ?", (drop_url,)).fetchone()
                now_iso = datetime.now().isoformat(timespec="seconds")
                keep_comp = (keep_row["company"] if keep_row else str(data.get("keep_company") or "")).strip()
                drop_comp = (drop_row["company"] if drop_row else str(data.get("drop_company") or "")).strip()
                keep_title = (keep_row["title"] if keep_row else str(data.get("keep_title") or "")).strip()
                drop_title = (drop_row["title"] if drop_row else str(data.get("drop_title") or "")).strip()
                c.execute(
                    """
                    INSERT INTO offer_merges (keep_url, drop_url, keep_company, drop_company, keep_title, drop_title, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(drop_url) DO UPDATE SET
                        keep_url = excluded.keep_url,
                        keep_company = excluded.keep_company,
                        drop_company = excluded.drop_company,
                        keep_title = excluded.keep_title,
                        drop_title = excluded.drop_title,
                        created_at = excluded.created_at
                    """,
                    (keep_url, drop_url, keep_comp, drop_comp, keep_title, drop_title, now_iso),
                )
                if keep_row and drop_row:
                    merged_notes = "\n".join(x for x in [(keep_row["notes"] or "").strip(), (drop_row["notes"] or "").strip()] if x)
                    merged_snippet = keep_row["details_snippet"] or drop_row["details_snippet"] or ""
                    merged_rate = keep_row["rate"] or drop_row["rate"] or ""
                    merged_loc = keep_row["location"] if len(keep_row["location"] or "") >= len(drop_row["location"] or "") else drop_row["location"]
                    c.execute(
                        "UPDATE offers SET notes = ?, details_snippet = ?, rate = ?, location = ? WHERE url = ?",
                        (merged_notes, merged_snippet, merged_rate, merged_loc, keep_url),
                    )
                c.execute("UPDATE offers SET status = 'rejeté' WHERE url = ?", (drop_url,))
                alias_k = _norm_alias_key(drop_comp)
                canon_k = _norm_alias_key(keep_comp)
                should_learn = bool(data.get("learn_alias")) or (
                    len(alias_k) >= 3
                    and len(canon_k) >= 3
                    and alias_k != canon_k
                    and (alias_k in canon_k or canon_k in alias_k)
                )
                if should_learn and len(alias_k) >= 3 and len(canon_k) >= 3 and alias_k != canon_k:
                    c.execute(
                        """
                        INSERT INTO learned_company_aliases (alias_key, canonical_key, alias_raw, canonical_raw, created_at)
                        VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT(alias_key) DO UPDATE SET
                            canonical_key = excluded.canonical_key,
                            alias_raw = excluded.alias_raw,
                            canonical_raw = excluded.canonical_raw,
                            created_at = excluded.created_at
                        """,
                        (alias_k, canon_k, drop_comp, keep_comp, now_iso),
                    )
                    learned_alias = {"alias": alias_k, "canonical": canon_k}
                c.commit()
            finally:
                c.close()
            _bump_db_version()
            self._json({"ok": True, "learned_alias": learned_alias})
        elif url.path == "/api/sources/audit":
            import source_auditor
            city = str(data.get("city") or "Nice").strip() or "Nice"
            raw_sources = data.get("sources")
            source_filter = (
                [str(s).strip() for s in raw_sources if str(s).strip()]
                if isinstance(raw_sources, list)
                else ([str(data.get("source")).strip()] if data.get("source") else None)
            )
            report = source_auditor.audit_all_sources(
                city=city,
                source_filter=source_filter,
                repair=bool(data.get("repair")),
                auto_fix_code=bool(data.get("auto_fix_code")),
                db_path=PROSPECTS_DB,
            )
            if data.get("repair"):
                _bump_db_version()
            self._json(report)
        elif url.path == "/api/recommendations/restore":
            url_str = data.get("url")
            ok = recommendations.restore_offer(url_str)
            if url_str and storage.db_exists(PROSPECTS_DB):
                c = get_db(PROSPECTS_DB)
                try:
                    uid = users.resolve_user_id(c, self.headers, data)
                    users.set_user_offer_status(c, uid, url_str, "nouveau")
                finally:
                    c.close()
            _bump_db_version()
            self._json({"ok": ok})
        elif url.path == "/api/users":
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"error": "Base indisponible"}, 500)
                return
            c = get_db(PROSPECTS_DB)
            try:
                user_obj = users.upsert_user(
                    c,
                    email=str(data.get("email") or ""),
                    name=str(data.get("name") or ""),
                    profile=data.get("profile") if isinstance(data.get("profile"), dict) else None,
                    notifications=data.get("notifications") if isinstance(data.get("notifications"), dict) else None,
                )
                self._json({"ok": True, "user": user_obj})
            except ValueError as exc:
                self._json({"error": str(exc)}, 400)
            finally:
                c.close()
        elif url.path == "/api/users/update":
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"error": "Base indisponible"}, 500)
                return
            c = get_db(PROSPECTS_DB)
            try:
                uid = int(data.get("id") or users.resolve_user_id(c, self.headers, data))
                user_obj = users.update_user(
                    c, uid,
                    email=data.get("email"),
                    name=data.get("name"),
                    active=data.get("active"),
                    profile=data.get("profile") if isinstance(data.get("profile"), dict) else None,
                    notifications=data.get("notifications") if isinstance(data.get("notifications"), dict) else None,
                )
                if not user_obj:
                    self._json({"error": "Utilisateur introuvable"}, 404)
                    return
                self._json({"ok": True, "user": user_obj})
            finally:
                c.close()
        elif url.path == "/api/users/alerts":
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"error": "Base indisponible"}, 500)
                return
            c = get_db(PROSPECTS_DB)
            try:
                uid = users.resolve_user_id(c, self.headers, data)
                saved = users.save_user_alerts(c, uid, data.get("alerts") or [])
                self._json({"ok": True, "user_id": uid, "alerts": saved})
            finally:
                c.close()
        elif url.path == "/api/users/offer-states":
            if not storage.db_exists(PROSPECTS_DB):
                self._json({"error": "Base indisponible"}, 500)
                return
            c = get_db(PROSPECTS_DB)
            try:
                uid = users.resolve_user_id(c, self.headers, data)
                if data.get("viewed") is not None and data.get("url"):
                    users.mark_user_offers_viewed(c, uid, [str(data["url"])], viewed=bool(data["viewed"]))
                if data.get("status") and data.get("url"):
                    users.set_user_offer_status(c, uid, str(data["url"]), str(data["status"]), notes=data.get("notes"))
                self._json({"ok": True, "user_id": uid, "states": users.get_user_offer_states(c, uid)})
            finally:
                c.close()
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
        elif url.path == "/api/push/subscribe":
            try:
                web_push.save_subscription(data)
                self._json({"ok": True})
            except ValueError as exc:
                self._json({"error": str(exc)}, 400)
            except Exception as exc:
                self._json({"error": f"Impossible d'enregistrer l'abonnement push : {exc}"}, 500)
        elif url.path == "/api/push/unsubscribe":
            try:
                removed = web_push.remove_subscription(data.get("endpoint"))
                self._json({"ok": True, "removed": removed})
            except ValueError as exc:
                self._json({"error": str(exc)}, 400)
            except Exception as exc:
                self._json({"error": f"Impossible de supprimer l'abonnement push : {exc}"}, 500)
        elif url.path == "/api/push/test":
            if not (recommendations.get_user_settings().get("notifications") or {}).get("push_enabled"):
                self._json({"error": "Activez et enregistrez d'abord les notifications push."}, 409)
                return
            try:
                result = web_push.send_notification({
                    "title": "Notification push de test",
                    "body": "Les notifications push de Radar fonctionnent.",
                    "icon": "./favicon.svg",
                    "badge": "./favicon.svg",
                    "tag": "radar-push-test",
                    "data": {"url": os.getenv("SITE_URL", "./")},
                })
                if result["sent"] == 0:
                    self._json({
                        "error": "Aucun abonnement push n'a reçu la notification.",
                        **result,
                    }, 502 if result["failed"] else 409)
                    return
                self._json(result)
            except Exception as exc:
                self._json({"error": f"Échec de l'envoi push : {exc}"}, 502)
        elif url.path == "/api/email/test":
            notifs = recommendations.get_user_settings().get("notifications") or {}
            recipient = str(data.get("email_to") or notifs.get("email_to") or "").strip()
            if not recipient or "@" not in recipient:
                self._json({"error": "Renseignez d'abord une adresse e-mail valide."}, 409)
                return
            if not email_alerts.mailer_configured():
                self._json({"error": "EMAIL_API_KEY et EMAIL_FROM non configurés."}, 503)
                return
            result = email_alerts.send_email(
                to=recipient,
                subject="Prospections · E-mail de test",
                html_body="<p>Les alertes par e-mail de <strong>Prospections</strong> fonctionnent.</p>",
                text_body="Les alertes par e-mail de Prospections fonctionnent.",
            )
            if not result.get("sent"):
                self._json({"error": result.get("error", "Échec d'envoi e-mail.")}, 502)
                return
            self._json(result)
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
        elif url.path == "/api/social/apify/import":
            from sources import apify_social

            platform = str(data.get("platform") or "instagram")
            city = str(data.get("city") or "Nice")
            query = str(data.get("query") or "")
            dry_run = bool(data.get("dry_run", False))
            try:
                limit = int(data.get("limit", 15))
            except (TypeError, ValueError):
                limit = 15
            try:
                newer_than_days = int(data.get("days", 14))
            except (TypeError, ValueError):
                newer_than_days = 14
            try:
                if isinstance(data.get("items"), list):
                    raw_items = data["items"]
                elif data.get("dataset_id"):
                    raw_items = apify_social.fetch_apify_dataset(str(data["dataset_id"]), limit=limit)
                else:
                    hashtags = data.get("hashtags") if isinstance(data.get("hashtags"), list) else None
                    accounts = data.get("accounts") if isinstance(data.get("accounts"), list) else None
                    queries = data.get("queries") if isinstance(data.get("queries"), list) else None
                    raw_items = apify_social.run_apify_actor(
                        platform=platform,
                        hashtags=hashtags,
                        accounts=accounts,
                        queries=queries,
                        limit=limit,
                        newer_than_days=newer_than_days,
                    )
                parsed = apify_social.parse_apify_items(raw_items, platform=platform, default_city=city)
                if query:
                    parsed = apify_social.search_social_offers(parsed, query=query)
                res = apify_social.score_and_store_social_offers(parsed, dry_run=dry_run)
                self._json({
                    "ok": True,
                    "raw_count": len(raw_items),
                    "matched": res["matched"],
                    "stored": res["stored"],
                    "offers": res["offers"],
                })
            except Exception as exc:
                self._json({"error": str(exc)}, 400)
        else:
            self._send(404, b"introuvable", "text/plain; charset=utf-8")

    def _handle_admin_sync(self, length: int):
        expected_token = os.getenv("SYNC_TOKEN", "").strip()
        if not expected_token:
            self._json({"error": "SYNC_TOKEN non configuré"}, 403)
            return
        auth_header = (self.headers.get("Authorization") or "").strip()
        provided_token = auth_header[7:].strip() if auth_header.startswith("Bearer ") else ""
        if not provided_token or not hmac.compare_digest(provided_token, expected_token):
            self._json({"error": "Non autorisé"}, 401)
            return
        if length <= 0 or length > 100 * 1024 * 1024:
            self._json({"error": "Taille d'archive invalide"}, 400 if length <= 0 else 413)
            return

        allowed_targets = {
            "prospects.db": PROSPECTS_DB,
            "network.db": NETWORK_DB,
            "data/company_domains.json": storage.DATA_DIR / "company_domains.json",
            "data/last_auto_scrape.json": storage.DATA_DIR / "last_auto_scrape.json",
            "data/recommendations.json": storage.DATA_DIR / "recommendations.json",
            "data/scraping_quota.json": storage.DATA_DIR / "scraping_quota.json",
            "data/user_settings.json": storage.DATA_DIR / "user_settings.json",
        }
        synced: list[str] = []
        storage.DATA_DIR.mkdir(parents=True, exist_ok=True)
        tmp_archive_path = ""
        try:
            with tempfile.NamedTemporaryFile(delete=False, suffix=".tar.gz", dir=storage.DATA_DIR) as tmp_arc:
                tmp_archive_path = tmp_arc.name
                remaining = length
                while remaining > 0:
                    chunk = self.rfile.read(min(65536, remaining))
                    if not chunk:
                        break
                    tmp_arc.write(chunk)
                    remaining -= len(chunk)
            if remaining > 0:
                self._json({"error": "Flux d'archive incomplet"}, 400)
                return

            with tarfile.open(tmp_archive_path, mode="r:gz") as tar:
                for member in tar.getmembers():
                    if not member.isfile():
                        continue
                    rel_name = member.name.lstrip("./").replace("\\", "/")
                    target = allowed_targets.get(rel_name)
                    if target is None:
                        continue
                    src = tar.extractfile(member)
                    if src is None:
                        continue
                    target.parent.mkdir(parents=True, exist_ok=True)
                    tmp_target = target.with_suffix(target.suffix + ".tmp")
                    with src, open(tmp_target, "wb") as dst:
                        shutil.copyfileobj(src, dst, 65536)
                    os.replace(tmp_target, target)
                    synced.append(rel_name)
        except Exception as exc:
            self._json({"error": f"Archive invalide : {exc}"}, 400)
            return
        finally:
            if tmp_archive_path:
                try:
                    os.unlink(tmp_archive_path)
                except OSError:
                    pass

        if "data/company_domains.json" in synced:
            with _COMPANY_DOMAIN_LOCK:
                _COMPANY_DOMAIN_CACHE.clear()
        _bump_db_version()
        self._json({"ok": True, "synced": synced})

    def _cached_json(self, cache_key: str, builder_fn):
        import gc
        with _RESPONSE_CACHE_LOCK:
            ver = _DB_VERSION
            entry = _RESPONSE_CACHE.get(cache_key)
        etag = f'"{ver}"'
        if (self.headers.get("If-None-Match") or "").strip() == etag and entry and entry[0] == ver:
            self.send_response(304)
            self.send_header("ETag", etag)
            self.send_header("Cache-Control", "no-cache")
            self._send_cors_headers()
            self.end_headers()
            return
        if not entry or entry[0] != ver:
            raw = json.dumps(builder_fn(), ensure_ascii=False).encode("utf-8")
            is_large = len(raw) > 1024
            gz = gzip.compress(raw, compresslevel=4) if is_large else raw
            raw_len = len(raw)
            if is_large:
                del raw
            with _RESPONSE_CACHE_LOCK:
                if _DB_VERSION == ver:
                    if len(_RESPONSE_CACHE) >= 8:
                        _RESPONSE_CACHE.clear()
                        gc.collect()
                    _RESPONSE_CACHE[cache_key] = (ver, gz, is_large, raw_len)
        else:
            _, gz, is_large, raw_len = entry

        accept_enc = (self.headers.get("Accept-Encoding") or "").lower()
        use_gzip = "gzip" in accept_enc and is_large
        payload = gz if use_gzip else (gzip.decompress(gz) if is_large else gz)
        self.send_response(200)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        if use_gzip:
            self.send_header("Content-Encoding", "gzip")
            self.send_header("Vary", "Accept-Encoding")
        self.send_header("ETag", etag)
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Content-Length", str(len(payload)))
        self._send_cors_headers()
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
        self._send_cors_headers()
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


AUTO_SCRAPE_INTERVAL_SECONDS = 3 * 60 * 60
AUTO_SCRAPE_MONTHLY_LIMIT = 186


def _auto_scrape_due(last_run_ts: float, now: float) -> bool:
    return now - last_run_ts >= AUTO_SCRAPE_INTERVAL_SECONDS


def _deduplicate_offers_in_db(conn) -> int:
    """Fusionne et supprime les offres en doublon dans la base (même poste/entreprise ou alias)."""
    import unicodedata

    noise = {
        "sas", "sasu", "sarl", "sa", "eurl", "group", "groupe", "holding", "france",
        "europe", "azur", "paris", "nice", "sophia", "lyon", "sud", "est", "ouest",
        "nord", "cote", "d", "de", "la", "le", "les", "l", "the",
    }
    opaque = {
        "hellowork", "indeed", "glassdoor", "meteojob", "francetravail", "poleemploi",
        "linkedin", "welcometothejungle", "wttj", "apec", "cadremploi", "regionsjob",
        "regionjob", "monster", "keljob", "talent", "jooble", "adzuna", "optioncarriere",
        "directemploi", "ideuzo",
    }

    def norm(s: str) -> str:
        return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode("ascii").lower()

    def is_opaque(comp: str) -> bool:
        low = norm(comp)
        if not low.strip() or re.search(r"confidentiel|non communique|entreprise anonyme", low):
            return True
        compact = re.sub(r"[^a-z0-9]", "", low)
        return not compact or compact in opaque

    def parts(title: str, comp: str, loc: str, city: str):
        tk = norm(title)
        tk = re.sub(r"^(?:[a-z]{2}\s*[-–/]\s*){1,3}", "", tk)
        tk = re.sub(r"\(\s*(?:h/f|f/h|h-f|f-h|m/f|f/m|h/f/x|f/h/x)\s*\)|\b(?:h/f|f/h|h-f|f-h|m/f|f/m|h/f/x|f/h/x)\b", " ", tk)
        tk = re.sub(r"\((?:e|es|s|se|te|le|ere|rice|ne|ve)\)|[·.](?:e\.?s?|rice|se|te|ne|ve)\b", "", tk)
        tk = re.sub(r"\b([a-z]{4,})([a-z]*)\s*/\s*\1[a-z]*\b", r"\1\2", tk)
        tk = re.sub(r"\b(?:cdi|cdd|interim|freelance|stage|alternance|urgent|nouveau)\b", " ", tk)
        tk = re.sub(r"\b(?:en|de|du|des|la|le|les|l|d|au|aux)\b", " ", tk)
        tk = re.sub(r"\b([a-z]{3,})s\b", r"\1", tk)
        tk = re.sub(r"[^a-z0-9]+", "", tk)[:60]
        loc_words = [w for w in re.findall(r"[a-z]+", norm(loc or city)) if w not in ("france", "cedex")]
        lk = loc_words[0] if loc_words else ""
        cw = ""
        if not is_opaque(comp):
            nc = norm(comp)
            if re.search(r"\b(?:cooperative\s+u|u\s+commercants?|systeme\s+u|super\s+u|hyper\s+u|u\s+express|u\s+logistique)\b", nc):
                cw = "systemeu"
            elif re.search(r"\b(?:armonia|mahola)\b", nc):
                cw = "armonia"
            elif re.search(r"\b(?:campanile|louvre\s+hotels?|kyriad|premiere\s+classe|golden\s+tulip)\b", nc):
                cw = "campanile"
            else:
                words = [w for w in re.findall(r"[a-z0-9]+", nc) if w not in noise]
                if len(words) >= 2 and len(words[0]) == 1:
                    words = words[1:]
                cw = re.sub(r"^accorhotels?$", "accor", words[0] if words else "")
        return tk, cw, lk

    def sig_words(summ: str, snip: str) -> set[str]:
        return set(re.findall(r"[a-z]{5,}", norm(f"{summ} {snip[:1200]}"))[:80])

    def same_comp_or_text(a, ca: str, b, cb: str, tk_len: int = 0) -> bool:
        if ca and cb and len(ca) >= 4 and len(cb) >= 4 and (ca.startswith(cb) or cb.startswith(ca)):
            return True
        if tk_len >= 42:
            return True
        wa = sig_words(a["summary"], a["details_snippet"])
        wb = sig_words(b["summary"], b["details_snippet"])
        if len(wa) < 6 or len(wb) < 6:
            return False
        inter = len(wa & wb)
        union = len(wa) + len(wb) - inter
        return union > 0 and (inter / union) >= 0.6

    def explicit_contract(item) -> str:
        c = (item.get("contract") or "").strip().lower()
        if c:
            return c
        m = re.search(r"\b(cdi|cdd|interim|freelance|stage|alternance)\b", norm(item.get("title") or ""))
        return m.group(1) if m else ""

    def contracts_conflict(a, b) -> bool:
        ca, cb = explicit_contract(a), explicit_contract(b)
        return bool(ca and cb and ca != cb)

    table_cols = {r[1] for r in conn.execute("PRAGMA table_info(offers)").fetchall()}
    has_contract_col = "contract" in table_cols
    has_source_col = "source" in table_cols
    contract_sel = ", contract" if has_contract_col else ""
    source_sel = ", source" if has_source_col else ""
    rows = conn.execute(
        f"""
        SELECT id, title, company, location, city, rate, score, summary, details_snippet{source_sel},
               status, notes, education, certifications, experience_req, skills_req, first_seen_at{contract_sel}
        FROM offers
        WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté')
        """
    ).fetchall()
    if len(rows) < 2:
        return 0

    cols = [
        "id", "title", "company", "location", "city", "rate", "score", "summary", "details_snippet",
    ] + (["source"] if has_source_col else []) + [
        "status", "notes", "education", "certifications", "experience_req", "skills_req", "first_seen_at",
    ] + (["contract"] if has_contract_col else [])
    items = [{c: (r[i] if r[i] is not None else (0 if c == "score" else "")) for i, c in enumerate(cols)} for r in rows]

    def source_bonus(src: str) -> int:
        s = (src or "").lower()
        if "site carrière" in s or s.startswith("carrière") or "france travail" in s or "welcome to the jungle" in s:
            return 600
        if "hellowork" in s or "meteojob" in s or "apec" in s or "linkedin" in s:
            return 250
        return 0

    def richness(o) -> int:
        return (
            (10000 if (o["status"] and o["status"] != "nouveau") else 0)
            + source_bonus(o.get("source", ""))
            + (500 if not is_opaque(o["company"]) else 0)
            + len(o["details_snippet"] or "")
            + len(o["summary"] or "")
            + (50 if o["rate"] else 0)
            + int(o["score"] or 0)
        )

    by_key = {}
    by_title_loc = {}
    kept = []
    dirty_ids = set()
    delete_ids = []

    for o in items:
        tk, cw, lk = parts(o["title"], o["company"], o["location"], o["city"])
        dk = f"{tk}::{cw}" if (tk and cw) else (f"{tk}::loc:{lk}" if tk else "")
        tlk = f"{tk}::loc:{lk}" if tk else ""

        prev_idx = None
        if dk and dk in by_key:
            for c_idx in by_key[dk]:
                if not contracts_conflict(o, kept[c_idx]):
                    prev_idx = c_idx
                    break
        if prev_idx is None and tlk and tlk in by_title_loc:
            for c_idx in by_title_loc[tlk]:
                cand = kept[c_idx]
                if contracts_conflict(o, cand):
                    continue
                _, cand_cw, _ = parts(cand["title"], cand["company"], cand["location"], cand["city"])
                if not cw or is_opaque(cand["company"]) or (lk and same_comp_or_text(o, cw, cand, cand_cw, len(tk))):
                    prev_idx = c_idx
                    break

        if prev_idx is not None:
            ex = kept[prev_idx]
            winner, loser = (o, ex) if richness(o) > richness(ex) else (ex, o)
            delete_ids.append((loser["id"],))
            if is_opaque(winner["company"]) and not is_opaque(loser["company"]):
                winner["company"] = loser["company"]
            for field in ("location", "rate", "education", "certifications", "experience_req", "skills_req", "notes"):
                if not winner[field] and loser[field]:
                    winner[field] = loser[field]
            if len(loser["summary"] or "") > len(winner["summary"] or ""):
                winner["summary"] = loser["summary"]
            if len(loser["details_snippet"] or "") > len(winner["details_snippet"] or ""):
                winner["details_snippet"] = loser["details_snippet"]
            winner["score"] = max(int(winner["score"] or 0), int(loser["score"] or 0))
            if loser["first_seen_at"] and (not winner["first_seen_at"] or loser["first_seen_at"] < winner["first_seen_at"]):
                winner["first_seen_at"] = loser["first_seen_at"]
            kept[prev_idx] = winner
            dirty_ids.add(winner["id"])
            if dk and prev_idx not in by_key.get(dk, []):
                by_key.setdefault(dk, []).append(prev_idx)
            continue

        idx = len(kept)
        if dk:
            by_key.setdefault(dk, []).append(idx)
        if tlk:
            by_title_loc.setdefault(tlk, []).append(idx)
        kept.append(o)

    if not delete_ids:
        return 0

    updates = [
        (
            o["company"], o["location"], o["rate"], o["score"], o["summary"],
            o["details_snippet"], o["notes"], o["education"], o["certifications"],
            o["experience_req"], o["skills_req"], o["first_seen_at"], o["id"],
        )
        for o in kept
        if o["id"] in dirty_ids
    ]
    if updates:
        conn.executemany(
            """
            UPDATE offers SET
                company = ?, location = ?, rate = ?, score = ?, summary = ?,
                details_snippet = ?, notes = ?, education = ?, certifications = ?,
                experience_req = ?, skills_req = ?, first_seen_at = ?
            WHERE id = ?
            """,
            updates,
        )
    conn.executemany("DELETE FROM offers WHERE id = ?", delete_ids)
    conn.commit()
    return len(delete_ids)


def _run_post_collect() -> None:
    """Exécute l'expiration, le nettoyage, la synchro et l'enrichissement entreprises après collecte."""
    import offer_enrichment
    try:
        expired_favorites: List[dict] = []
        expired_count = expire_stale_offers(max_batch=0, max_seconds=210, expired_favorites_out=expired_favorites)
        if expired_count > 0:
            print(f"Expiration automatique : {expired_count} offre(s) marquée(s) comme expirée(s).")
        if expired_favorites:
            _notify_expired_favorites(expired_favorites)
    except Exception as exc:
        print(f"Erreur d'expiration automatique des offres : {exc}")

    try:
        if storage.db_exists(PROSPECTS_DB):
            from sources.http import detect_contract as _detect_contract
            _rx_t = re.compile(r"\b(freelance|ind[eé]pendant|auto[- ]?entrepreneur|micro[- ]?entreprise|portage|franchis[eé]|agent\s*commercial|mandataire|vdi|apporteur)\b", re.I)
            _rx_b = re.compile(r"\b(freelance|(?<!travail\s)(?<!esprit\s)ind[eé]pendant|auto[- ]?entrepreneur|micro[- ]?entreprise|portage\s*salarial|franchis[eé]|mandataire\s*immobilier|vdi)\b", re.I)
            _conn = get_db(PROSPECTS_DB)
            try:
                _rows = _conn.execute(
                    """
                    SELECT id, title, details_snippet
                    FROM offers
                    WHERE status NOT IN ('expiré','rejeté')
                      AND LOWER(COALESCE(contract,'')) = 'freelance'
                      AND (source IN ('HelloWork','France Travail','Indeed','Glassdoor','Site Carrière') OR source LIKE 'Carrière%')
                    """
                ).fetchall()
                _updates = []
                for _r in _rows:
                    _oid, _title, _snip = _r[0], _r[1] or "", _r[2] or ""
                    if not _rx_t.search(_title) and not _rx_b.search(_snip):
                        _nc = _detect_contract(_title, "", "cdi")
                        if _nc != "freelance":
                            _updates.append((_nc, _oid))
                if _updates:
                    _conn.executemany("UPDATE offers SET contract = ? WHERE id = ?", _updates)
                    _conn.commit()
                    _bump_db_version()
                    print(f"Nettoyage contrats freelance erronés : {len(_updates)} offre(s) corrigée(s).")
                from sources.regional_boards import _boulangerie_loc_matches_city as _blm
                _eb_rows = _conn.execute(
                    "SELECT id, location, city, title FROM offers WHERE source = 'EmploiBoulangerie'"
                ).fetchall()
                _eb_del = []
                for _eb in _eb_rows:
                    _oid = _eb[0]
                    _loc = (_eb[1] or "").strip()
                    _title = (_eb[3] or "").strip()
                    if not any(_blm(_loc or _title, _c) for _c in ("Nice", "Toulon", "Saintes")):
                        _eb_del.append((_oid,))
                if _eb_del:
                    _conn.executemany("DELETE FROM offers WHERE id = ?", _eb_del)
                    _conn.commit()
                    _bump_db_version()
                    print(f"Nettoyage EmploiBoulangerie hors villes cibles : {len(_eb_del)} supprimée(s).")
                _conn.execute(
                    """
                    DELETE FROM offers
                    WHERE source = 'Hosco'
                      AND (
                            title LIKE 'Emplois %'
                         OR url LIKE '%/fr/emplois/a/%'
                         OR url LIKE '%/fr/emplois/chez/%'
                         OR details_snippet LIKE '%Emplacements%Département%'
                      )
                    """
                )
                _conn.commit()
                _dedup_removed = _deduplicate_offers_in_db(_conn)
                if _dedup_removed > 0:
                    _bump_db_version()
                    print(f"Déduplication base en ligne : {_dedup_removed} doublon(s) fusionné(s)/supprimé(s).")
            finally:
                _conn.close()
    except Exception as exc:
        print(f"Erreur nettoyage contrats freelance : {exc}")

    try:
        added_companies = company_sync.sync_companies_from_offers(PROSPECTS_DB, max_lookups=None, max_workers=4, max_seconds=240.0)
        refreshed_companies = company_sync.refresh_incomplete_prospects(PROSPECTS_DB, max_lookups=60, max_workers=2)
        geocoded_companies = company_sync.geocode_missing_prospects(PROSPECTS_DB, max_lookups=100)
        geocoded_offers = company_sync.geocode_missing_offers(PROSPECTS_DB, max_lookups=1000)
        if added_companies > 0 or refreshed_companies > 0 or geocoded_companies > 0 or geocoded_offers > 0:
            _bump_db_version()
    except Exception as exc:
        print(f"Erreur de synchronisation des entreprises : {exc}")
    try:
        from sources.osm_enrichment import enrich_prospects_from_osm
        osm_res = enrich_prospects_from_osm(PROSPECTS_DB, cooldown_hours=24)
        if osm_res.get("enriched"):
            print(f"Enrichissement OSM Overpass (06) : {osm_res['enriched']} prospect(s) complété(s) ({osm_res.get('details')}).")
            _bump_db_version()
    except Exception as exc:
        print(f"Erreur enrichissement OSM : {exc}")
    try:
        from sources.http import normalize_rate
        conn = storage.connect(PROSPECTS_DB)
        try:
            cand_rows = conn.execute(
                """
                SELECT id, url, title, company, location, rate, education, experience_req, certifications, skills_req, details_snippet, published, contract
                FROM offers
                WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté')
                  AND (
                        COALESCE(details_snippet, '') = ''
                     OR (source = 'France Travail' AND (COALESCE(rate, '') = '' OR COALESCE(experience_req, '') = '' OR COALESCE(company, '') = ''))
                     OR (source = 'HelloWork' AND (COALESCE(location, '') = '' OR length(location) > 65 OR lower(location) LIKE '%ajouter l%offre%'))
                  )
                ORDER BY CASE WHEN source = 'France Travail' THEN 0 ELSE 1 END, score DESC, first_seen_at DESC
                LIMIT 2000
                """
            ).fetchall()
        finally:
            conn.close()
        if cand_rows:
            deadline = time.monotonic() + 60
            def _enrich_row(r):
                if time.monotonic() >= deadline:
                    return None
                oid, url, title, comp, loc, rate, edu, exp_req, certs, skills, snip, pub, cur_contract = r
                res = offer_enrichment.fetch_offer_details(url, title or "")
                return (r, res) if res else None
            with ThreadPoolExecutor(max_workers=8) as pool:
                enriched_items = [x for x in pool.map(_enrich_row, cand_rows) if x]
            det_updates = []
            exp_ids = []
            for r, res in enriched_items:
                oid, url, title, comp, loc, rate, edu, exp_req, certs, skills, snip, pub, cur_contract = r
                if res.get("expired"):
                    exp_ids.append((oid,))
                    continue
                new_snip = (res.get("details_snippet") or "").strip()
                if len(new_snip) <= len((snip or "").strip()):
                    new_snip = snip or ""
                new_comp = comp or ""
                if (not new_comp.strip() or re.search(r"confidentiel|non\s*communiqu|anonyme|france\s+travail", new_comp, re.I)) and res.get("company"):
                    new_comp = res["company"]
                raw_rate = res.get("rate") or ""
                new_rate = rate or ""
                if not new_rate.strip() and raw_rate:
                    new_rate = normalize_rate(raw_rate, new_snip) or raw_rate[:60]
                new_edu = edu or res.get("education") or ""
                new_exp = exp_req or res.get("experience_req") or ""
                new_certs = certs or res.get("certifications") or ""
                new_skills = skills or res.get("skills_req") or ""
                new_loc = loc or ""
                if res.get("location") and (
                    not new_loc.strip()
                    or len(new_loc) > 65
                    or "ajouter l" in new_loc.lower()
                    or (not re.search(r"\d", new_loc) and re.search(r"\d", res["location"]))
                ):
                    new_loc = res["location"]
                new_pub = pub or res.get("published") or ""
                new_contract = cur_contract or ""
                if new_snip:
                    detected_c = missions.detect_contract(title or "", new_snip, new_contract or "cdi")
                    if detected_c and detected_c != new_contract and (detected_c != "cdi" or not new_contract):
                        new_contract = detected_c
                if (new_snip != (snip or "") or new_comp != (comp or "") or new_loc != (loc or "") or new_rate != (rate or "")
                        or new_edu != (edu or "") or new_exp != (exp_req or "") or new_certs != (certs or "")
                        or new_skills != (skills or "") or new_pub != (pub or "") or new_contract != (cur_contract or "")):
                    det_updates.append((new_snip, new_comp, new_loc, new_rate, new_edu, new_exp, new_certs, new_skills, new_pub, new_contract, oid))
            if det_updates or exp_ids:
                conn = storage.connect(PROSPECTS_DB)
                try:
                    if det_updates:
                        conn.executemany(
                            """
                            UPDATE offers
                               SET details_snippet = ?, company = ?, location = ?, rate = ?, education = ?,
                                   experience_req = ?, certifications = ?, skills_req = ?, published = ?,
                                   contract = ?
                             WHERE id = ?
                            """,
                            det_updates,
                        )
                    if exp_ids:
                        conn.executemany("UPDATE offers SET status = 'expiré', score = 0 WHERE id = ?", exp_ids)
                    conn.commit()
                    _bump_db_version()
                    print(f"Enrichissement fiches incomplètes : {len(det_updates)} mise(s) à jour, {len(exp_ids)} expirée(s).")
                finally:
                    conn.close()
    except Exception as exc:
        print(f"Erreur enrichissement fiches incomplètes : {exc}")
    try:
        from sources.http import extract_rate_from_text, normalize_rate
        conn = storage.connect(PROSPECTS_DB)
        try:
            rows = conn.execute(
                """
                SELECT id, title, company, summary, details_snippet, rate, education, experience_req, certifications, skills_req, offer_flags, contract
                FROM offers
                WHERE COALESCE(status, 'nouveau') NOT IN ('expiré', 'rejeté')
                """
            ).fetchall()
            batch_updates = []
            cnt_rate = cnt_comp = cnt_edu = cnt_exp = cnt_certs = cnt_skills = cnt_flags = 0
            for oid, title, company, summary, snip, rate, edu, exp_req, certs, skills_req, old_flags, cur_contract in rows:
                title, company, summary, snip, rate, edu, exp_req, certs, skills_req, cur_contract = (
                    title or "", company or "", summary or "", snip or "", rate or "", edu or "", exp_req or "", certs or "", skills_req or "", cur_contract or ""
                )
                orig = (title, rate, company, edu, exp_req, certs, skills_req, old_flags or "", cur_contract)
                clean_title = re.sub(r"\s*[-–|]+\s*$", "", title).strip()
                if clean_title and clean_title != title:
                    title = clean_title
                rich_text = f"{title} {summary} {snip[:4500]}".strip()
                new_rate = normalize_rate(rate, f"{summary} {snip[:1500]}") if rate.strip() else ""
                if not new_rate and rich_text:
                    new_rate = extract_rate_from_text(rich_text)
                if new_rate != rate and (new_rate or rate == "0 k€/an"):
                    cnt_rate += 1
                    rate = new_rate
                if not company.strip() or re.search(r"confidentiel|non\s*communiqu[eé]|anonyme|^(?:france\s+travail|hellowork|indeed|meteojob|linkedin|talent\.com|404works)$", company.strip(), re.I):
                    new_comp = offer_enrichment._extract_client_company_from_text(rich_text)
                    if new_comp and new_comp.lower() != company.lower():
                        cnt_comp += 1
                        company = new_comp
                else:
                    cleaned_comp = re.sub(
                        r"(?:\s*[-–]\s*|\s+)(?:H\s*/\s*F(?:\s*/\s*X)?|F\s*/\s*H(?:\s*/\s*X)?|H\s*/\s*F\s*/\s*NB)\s*[-–]?\s*$",
                        "",
                        company.strip(),
                        flags=re.I,
                    ).strip(" -–")
                    if cleaned_comp and cleaned_comp != company:
                        cnt_comp += 1
                        company = cleaned_comp
                if snip or summary or title:
                    reqs = offer_enrichment.extract_requirements({"title": title, "details": f"{summary}\n{snip}".strip()})
                    if reqs.get("education") and not edu:
                        cnt_edu += 1
                        edu = reqs["education"]
                    if reqs.get("experience_req") and (not exp_req or exp_req == "Junior / Débutant accepté"):
                        cnt_exp += 1
                        exp_req = reqs["experience_req"]
                    if reqs.get("certifications") and not certs:
                        cnt_certs += 1
                        certs = reqs["certifications"]
                    if reqs.get("skills_req") and not skills_req:
                        cnt_skills += 1
                        skills_req = reqs["skills_req"]
                old_logo = ""
                if old_flags:
                    try:
                        old_logo = json.loads(old_flags).get("logo") or ""
                    except Exception:
                        pass
                new_flags = _compute_offer_flags_json(
                    {
                        "title": title,
                        "company": company,
                        "summary": summary,
                        "details_snippet": snip,
                        "rate": rate,
                        "experience_req": exp_req,
                        "certifications": certs,
                        "logo_url": old_logo,
                    }
                )
                if new_flags != (old_flags or ""):
                    cnt_flags += 1
                if cur_contract in ("", "cdi") and (summary or snip):
                    det_c = missions.detect_contract(title, f"{summary} {snip[:2000]}", cur_contract or "cdi")
                    if det_c and det_c != cur_contract and det_c != "cdi":
                        cur_contract = det_c
                if (title, rate, company, edu, exp_req, certs, skills_req, new_flags, cur_contract) != orig:
                    batch_updates.append((title, rate, company, edu, exp_req, certs, skills_req, new_flags, cur_contract, oid))
            for i in range(0, len(batch_updates), 500):
                conn.executemany(
                    """
                    UPDATE offers
                       SET title = ?, rate = ?, company = ?, education = ?, experience_req = ?,
                           certifications = ?, skills_req = ?, offer_flags = ?, contract = ?
                     WHERE id = ?
                    """,
                    batch_updates[i : i + 500],
                )
            if batch_updates:
                conn.commit()
                _bump_db_version()
                print(
                    f"Normalisation offres : {cnt_rate} salaire(s), {cnt_comp} entreprise(s), "
                    f"{cnt_edu} formation(s), {cnt_exp} expérience(s), {cnt_certs} cert(s), {cnt_flags} drapeau(x) mis à jour."
                )
        finally:
            conn.close()
    except Exception as exc:
        print(f"Erreur normalisation offres : {exc}")

    try:
        from sources.france_travail_apis import enrich_offers_romeo, sync_bonne_boite_prospects
        romeo_updated = enrich_offers_romeo(PROSPECTS_DB, max_titles=2000)
        lbb_added = sync_bonne_boite_prospects(PROSPECTS_DB)
        if romeo_updated or lbb_added:
            print(f"France Travail APIs : {romeo_updated} intitulé(s) classés via ROMEO, {lbb_added} entreprise(s) La Bonne Boite.")
            _bump_db_version()
    except Exception as exc:
        print(f"Erreur APIs France Travail (ROMEO/LBB) : {exc}")

    try:
        profile_updates = company_profiles.enrich_missing_companies(
            PROSPECTS_DB, max_companies=200, max_workers=8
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
        print(f"Erreur d'enrichissement des entreprises : {exc}")


def _run_auto_scrape(force: bool = False, cities_override: Optional[List[str]] = None, run_post: bool = True) -> dict:
    if not force:
        try:
            from zoneinfo import ZoneInfo
            paris_hour = datetime.now(ZoneInfo("Europe/Paris")).hour
        except Exception:
            paris_hour = datetime.now().hour
        if 1 <= paris_hour < 7:
            return {"skipped": True, "offers_processed": 0}
    state_file = storage.DATA_DIR / "last_auto_scrape.json"
    cities = [c.strip() for c in (cities_override or ["Nice", "Toulon", "Saintes"]) if c.strip()]
    now = time.time()
    previous_run_ts = 0.0
    if state_file.exists():
        try:
            data = json.loads(state_file.read_text(encoding="utf-8"))
            previous_run_ts = float(data.get("last_run_ts", 0))
            if not force and not _auto_scrape_due(previous_run_ts, now):
                return {"skipped": True, "offers_processed": 0}
        except (OSError, ValueError, TypeError) as exc:
            print(f"Impossible de lire l'état de la collecte automatique : {exc}")

    total_offers = 0
    new_offers_by_url = {}
    scraped_offers_by_url = {}
    for city in cities:
        quota_key = f"daily_scrape_{city.lower()}"
        if not quota_guard.can_scrape(quota_key, monthly_limit=AUTO_SCRAPE_MONTHLY_LIMIT):
            print(f"Quota mensuel atteint pour {city}, recherche ignorée.")
            continue
        try:
            result = run_search(
                ["freelance", "cdi", "cdd", "local"],
                city,
                False,
                force=True,
                include_new_offers=True,
                enrich_from_storage=False,
            )
            quota_guard.record_request(quota_key)
            total_offers += len(result.get("offers") or [])
            for offer in result.get("offers") or []:
                if offer.get("url"):
                    scraped_offers_by_url.setdefault(offer["url"], offer)
            for offer in result.get("new_offers") or []:
                if offer.get("url"):
                    new_offers_by_url[offer["url"]] = offer
            if result.get("errors"):
                print(f"Erreurs de recherche pour {city} : {'; '.join(result['errors'])}")
        except Exception as exc:
            print(f"Erreur de récupération des annonces pour {city} : {exc}")

    for offer in _offers_first_seen_since(list(scraped_offers_by_url.values()), previous_run_ts):
        new_offers_by_url.setdefault(offer["url"], offer)

    if run_post:
        _run_post_collect()

    try:
        settings = recommendations.get_user_settings()
    except Exception as exc:
        print(f"Impossible de lire les paramètres utilisateur : {exc}")
        settings = {}
    alerts = [a for a in (settings.get("alerts") or []) if a.get("enabled")]
    user_profile = settings.get("profile") or {}
    notification_settings = settings.get("notifications") or {}
    push_enabled = bool(notification_settings.get("push_enabled"))
    email_enabled = bool(notification_settings.get("email_enabled"))
    email_to = str(notification_settings.get("email_to") or "").strip()

    if push_enabled or (email_enabled and email_to):
        try:
            matching_new_offers = _filter_new_offers_by_active_alerts(
                list(new_offers_by_url.values()),
                alerts,
                profile=user_profile,
            )
        except Exception as exc:
            matching_new_offers = []
            print(f"Impossible de filtrer les offres selon les alertes actives : {exc}")
        if matching_new_offers:
            try:
                import offer_enrichment
                recheck_needed = False
                for mo in matching_new_offers[:15]:
                    if mo.get("url") and len(str(mo.get("details_snippet") or "")) < 120:
                        extra = offer_enrichment.fetch_offer_details(
                            mo["url"],
                            mo.get("title") or "",
                            headers={"User-Agent": app.USER_AGENT},
                        )
                        if isinstance(extra, dict):
                            if extra.get("expired"):
                                mo["status"] = "expiré"
                                recheck_needed = True
                                continue
                            for fk in ("details_snippet", "education", "certifications", "experience_req", "skills_req", "contract", "location", "rate"):
                                if extra.get(fk) and not mo.get(fk):
                                    mo[fk] = extra[fk]
                            recheck_needed = True
                if recheck_needed:
                    matching_new_offers = [
                        mo for mo in _filter_new_offers_by_active_alerts(
                            matching_new_offers,
                            alerts,
                            profile=user_profile,
                        )
                        if mo.get("status") != "expiré"
                    ]
            except Exception:
                pass
        if matching_new_offers:
            if push_enabled:
                try:
                    push_result = web_push.send_notification({
                        "title": "Nouvelles annonces récupérées",
                        "body": (
                            f"{len(matching_new_offers)} nouvelle(s) annonce(s) "
                            "sont disponibles dans Radar."
                        ),
                        "icon": "./favicon.svg",
                        "badge": "./favicon.svg",
                        "tag": "radar-new-offers",
                        "data": {"url": os.getenv("SITE_URL", "./")},
                    })
                    print(
                        "Notifications push : "
                        f"{push_result['sent']} envoyée(s), "
                        f"{push_result['expired']} abonnement(s) expiré(s), "
                        f"{push_result['failed']} échec(s)."
                    )
                    for error in push_result.get("errors", []):
                        print(f"Échec d'envoi push : {error}")
                except Exception as exc:
                    print(f"Échec d'envoi push : {exc}")
            if email_enabled and email_to:
                try:
                    missing_id_urls = [u for u, obj in new_offers_by_url.items() if not obj.get("id")]
                    if missing_id_urls and storage.db_exists(PROSPECTS_DB):
                        id_conn = storage.connect(PROSPECTS_DB)
                        try:
                            for i in range(0, len(missing_id_urls), 200):
                                chunk = missing_id_urls[i : i + 200]
                                ph = ",".join("?" for _ in chunk)
                                for row_id, row_url in id_conn.execute(f"SELECT id, url FROM offers WHERE url IN ({ph})", chunk):
                                    if row_url in new_offers_by_url:
                                        new_offers_by_url[row_url]["id"] = row_id
                        finally:
                            id_conn.close()
                    alert_groups = push_alerts.group_new_offers_by_alert(
                        list(new_offers_by_url.values()),
                        alerts,
                        profile=user_profile,
                    )
                    if not alert_groups:
                        alert_groups = [("Vos alertes", matching_new_offers)]
                    for alert_label, group_offers in alert_groups:
                        mail_result = email_alerts.send_new_offers_email(
                            email_to,
                            group_offers,
                            alert_name=alert_label,
                        )
                        if mail_result.get("sent"):
                            print(f"Alerte e-mail envoyée à {email_to} pour « {alert_label} » ({len(group_offers)} offre(s)).")
                        else:
                            print(f"Alerte e-mail non envoyée : {mail_result.get('error')}")
                except Exception as exc:
                    print(f"Échec d'envoi e-mail : {exc}")
        else:
            print("Aucune nouvelle annonce ne correspond aux alertes actives.")

    state_file.parent.mkdir(parents=True, exist_ok=True)
    completed_at = datetime.now().astimezone()
    state_file.write_text(
        json.dumps({
            "last_run_ts": completed_at.timestamp(),
            "last_run_iso": completed_at.isoformat(timespec="seconds"),
            "cities": cities,
            "active_alerts": len(alerts),
            "offers_processed": total_offers,
        }, indent=2),
        encoding="utf-8",
    )
    print(f"Récupération terminée : {total_offers} annonces traitées dans {len(cities)} villes.")
    return {"skipped": False, "offers_processed": total_offers}


def _daily_scrape_loop():
    """Récupère automatiquement les nouvelles annonces environ deux fois par jour."""
    time.sleep(90)  # Laisse le serveur passer le healthcheck Render et servir les premières requêtes avant de scraper
    while True:
        try:
            _run_auto_scrape()
        except Exception as exc:
            print(f"Erreur de la collecte automatique : {exc}")
        time.sleep(3600)


class _FastHTTPServer(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 64


def create_fastapi_app():
    """Construit l'application FastAPI (ASGI + GZip + CORS) au-dessus des routes de Handler."""
    try:
        from email.message import Message
        import io
        from fastapi import FastAPI, Request, Response
        from fastapi.middleware.cors import CORSMiddleware
        from fastapi.middleware.gzip import GZipMiddleware
        from starlette.concurrency import run_in_threadpool
    except ImportError:
        return None

    app = FastAPI(title="Prospections Radar", docs_url=None, redoc_url=None)
    app.add_middleware(GZipMiddleware, minimum_size=512)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[os.getenv("CORS_ORIGIN", "*")],
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type", "Authorization"],
    )

    class _ASGIAdapter(Handler):
        def __init__(self, method: str, full_path: str, headers_in: dict, body: bytes, client: tuple):
            self.request_version = "HTTP/1.1"
            self.command = method
            self.path = full_path
            self.client_address = client
            msg = Message()
            for k, v in headers_in.items():
                # GZipMiddleware gère la compression côté ASGI pour éviter un double gzip
                if k.lower() in ("accept-encoding", "host", "connection"):
                    continue
                msg[k] = v
            if body and "content-length" not in {k.lower() for k in headers_in}:
                msg["Content-Length"] = str(len(body))
            self.headers = msg
            self.rfile = io.BytesIO(body)
            self.wfile = io.BytesIO()
            self._status = 200
            self._resp_headers: list[tuple[str, str]] = []

        def send_response(self, code, message=None):
            self._status = int(code)

        def send_header(self, keyword, value):
            if keyword.lower() not in ("server", "date", "content-length", "content-encoding"):
                self._resp_headers.append((keyword, str(value)))

        def end_headers(self):
            pass

        def log_message(self, format, *args):
            pass

    def _run_sync_handler(method: str, full_path: str, headers_in: dict, body: bytes, client: tuple):
        adapter = _ASGIAdapter(method, full_path, headers_in, body, client)
        fn = getattr(adapter, f"do_{method}", None)
        if fn is None:
            return 405, {}, b"Method Not Allowed"
        fn()
        resp_headers = {k: v for k, v in adapter._resp_headers}
        return adapter._status, resp_headers, adapter.wfile.getvalue()

    @app.api_route("/{full_path:path}", methods=["GET", "POST", "OPTIONS"])
    async def _proxy(request: Request, full_path: str = ""):
        import hashlib
        q = request.url.query
        target_path = f"/{full_path}" + (f"?{q}" if q else "")
        body = await request.body()
        client = (request.client.host if request.client else "127.0.0.1", request.client.port if request.client else 0)
        status, resp_headers, content = await run_in_threadpool(
            _run_sync_handler,
            request.method,
            target_path,
            dict(request.headers),
            body,
            client,
        )
        if request.method == "GET" and status == 200 and request.url.path in ("/api/offers", "/api/prospects"):
            etag = f'W/"v{_DB_VERSION}-{hashlib.blake2b(content, digest_size=8).hexdigest()}"'
            resp_headers["ETag"] = etag
            resp_headers.setdefault("Cache-Control", "no-cache")
            if request.headers.get("if-none-match") == etag:
                return Response(status_code=304, headers=resp_headers)
        return Response(content=content, status_code=status, headers=resp_headers)

    return app


fastapi_app = create_fastapi_app()


def main():
    try:
        from dotenv import load_dotenv
        load_dotenv()
    except Exception:
        pass
    parser = argparse.ArgumentParser(description="Interface locale de recherche d'offres")
    parser.add_argument("--host", type=str, default=os.getenv("WEB_HOST", "0.0.0.0"), help="Adresse d'écoute (0.0.0.0 pour accès réseau local / mobile)")
    parser.add_argument("--port", type=int, default=int(os.getenv("PORT") or os.getenv("WEB_PORT") or "8765"))
    parser.add_argument("--no-browser", action="store_true", help="Ne pas ouvrir le navigateur")
    parser.add_argument("--auto-scrape-once", action="store_true", help="Récupérer les annonces puis quitter")
    parser.add_argument("--city", type=str, default="", help="Limiter --auto-scrape-once à une ville précise")
    parser.add_argument("--skip-post", action="store_true", help="Ignorer expiration/synchro entreprises après --auto-scrape-once")
    parser.add_argument("--fast", action="store_true", help="Mode rapide : uniquement les sources cœur et top 20 sites carrières")
    parser.add_argument("--finalize-only", action="store_true", help="Exécuter uniquement expiration, nettoyage et synchro entreprises")
    args = parser.parse_args()

    if args.fast:
        os.environ["SCRAPE_MODE"] = "fast"

    if args.finalize_only:
        _run_post_collect()
        return

    if args.auto_scrape_once:
        cities_override = [args.city.strip()] if args.city.strip() else None
        _run_auto_scrape(force=True, cities_override=cities_override, run_post=not args.skip_post)
        return

    lan_ip = get_local_ip()
    local_url = f"http://localhost:{args.port}"
    mobile_url = f"http://{lan_ip}:{args.port}"

    print(f"\n=======================================================")
    print(f"🚀 Cockpit démarré avec succès (FastAPI / Uvicorn) !")
    print(f"💻 Accès PC / Local       : {local_url}")
    print(f"📱 Accès Mobile (même Wi-Fi) : {mobile_url}")
    print(f"=======================================================\n")

    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, [local_url]).start()
    if os.getenv("DISABLE_DAILY_SCRAPE", "").strip().lower() not in ("1", "true", "yes"):
        threading.Thread(target=_daily_scrape_loop, daemon=True).start()
    try:
        if fastapi_app is not None:
            import uvicorn
            uvicorn.run(fastapi_app, host=args.host, port=args.port, log_level="warning")
        else:
            server = _FastHTTPServer((args.host, args.port), Handler)
            server.serve_forever()
    except KeyboardInterrupt:
        print("\nArrêt.")


if __name__ == "__main__":
    main()
