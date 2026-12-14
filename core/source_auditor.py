"""Système de vérification des sources, contrôle de pertinence des données et réparation quasi-automatique.

Trois piliers :
1. Vérification : exécute chaque source enregistrée (globale ou locale) sous timeout,
   capture les tracebacks exacts et classe les pannes (code_error, timeout, http_blocked, empty, degraded, ok).
2. Pertinence & qualité : note chaque jeu d'offres (0-100) sur la complétude des champs
   (titre, URL, lieu, entreprise, contrat, description), les doublons, le hors-zone et la pertinence métier.
3. Réparation quasi-automatique :
   - Réinitialise le cooldown des sources rétablies dans SourceHealthGuard.
   - Nettoie et répare les offres en base SQLite (contrats mal classés, titres poubelles, doublons, hors-zone).
   - Diagnostique les erreurs Python (ex. NameError d'import manquant) et peut appliquer des correctifs sûrs
     avec sauvegarde (.bak), validation syntaxique AST et rollback automatique en cas d'échec.
"""

from __future__ import annotations

import ast
import json
import re
import sqlite3
import time
import traceback
from concurrent.futures import ThreadPoolExecutor, wait as _futures_wait
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import urlparse

import requests

import storage
from scraper_guard import compute_offer_fingerprint, source_health_guard
from sources.http import HEADERS, detect_contract

AUDIT_REPORT_FILE = storage.DATA_DIR / "source_audit_report.json"

_VALID_CONTRACTS = {"cdi", "cdd", "freelance", "stage", "alternance", "interim"}

_GARBAGE_TITLE_RE = re.compile(
    r"^(?:voir l['’]offre|offres? d['’]emploi|emplois?\s+.*|accueil|connexion|inscription|"
    r"en savoir plus|postuler|rechercher|toutes les offres|mentions l[ée]gales)$",
    re.I,
)

# Imports sûrs de la stdlib pouvant être réparés automatiquement sur NameError
_SAFE_STDLIB_IMPORTS: Dict[str, str] = {
    "quote": "from urllib.parse import quote",
    "unquote": "from urllib.parse import unquote",
    "urljoin": "from urllib.parse import urljoin",
    "urlparse": "from urllib.parse import urlparse",
    "urlencode": "from urllib.parse import urlencode",
    "re": "import re",
    "json": "import json",
    "html": "import html",
    "time": "import time",
    "os": "import os",
    "unicodedata": "import unicodedata",
    "datetime": "from datetime import datetime",
    "timedelta": "from datetime import timedelta",
    "timezone": "from datetime import timezone",
}


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _is_valid_http_url(url: str) -> bool:
    if not url or not isinstance(url, str):
        return False
    try:
        parsed = urlparse(url.strip())
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except Exception:
        return False


def _load_source_urls_from_yaml() -> Dict[str, str]:
    """Charge les URLs déclarées dans config/sources.yaml si PyYAML est disponible."""
    cfg_path = Path(__file__).resolve().parent.parent / "config" / "sources.yaml"
    if not cfg_path.is_file():
        return {}
    try:
        import yaml  # type: ignore

        raw = yaml.safe_load(cfg_path.read_text(encoding="utf-8")) or {}
        mapping: Dict[str, str] = {}
        for entries in raw.values():
            if not isinstance(entries, list):
                continue
            for item in entries:
                if isinstance(item, dict) and item.get("id"):
                    mapping[str(item["id"]).lower()] = str(item.get("search_url") or item.get("url") or "")
        return mapping
    except Exception:
        return {}


def discover_sources() -> List[Dict[str, Any]]:
    """Découvre toutes les sources enregistrées dans missions.py (SOURCES + _LOCAL_SOURCE_SPECS)."""
    import missions

    yaml_urls = _load_source_urls_from_yaml()
    specs: List[Dict[str, Any]] = []
    seen_keys = set()

    for fn in getattr(missions, "SOURCES", []):
        name = getattr(fn, "__name__", "source")
        key = f"global:{name}"
        if key in seen_keys:
            continue
        seen_keys.add(key)
        norm_id = name.replace("_", "").lower()
        specs.append({
            "key": key,
            "health_name": name,
            "name": name,
            "scope": "global",
            "tier": 1,
            "probe_url": yaml_urls.get(name.lower()) or yaml_urls.get(norm_id, ""),
            "runner": lambda city, f=fn: f("cdi", city) or [],
        })

    for name, fn, tier, _supports_query in getattr(missions, "_LOCAL_SOURCE_SPECS", []):
        health_name = f"local:{name}"
        key = health_name
        if key in seen_keys:
            continue
        seen_keys.add(key)
        norm_id = name.replace("_", "").lower()
        specs.append({
            "key": key,
            "health_name": health_name,
            "name": name,
            "scope": "local",
            "tier": tier,
            "probe_url": yaml_urls.get(name.lower()) or yaml_urls.get(norm_id, ""),
            "runner": lambda city, f=fn: f("", city, False) or [],
        })

    return specs


def evaluate_offers_quality(
    offers: List[Dict[str, Any]],
    city: str = "Nice",
    source_name: str = "",
) -> Dict[str, Any]:
    """Évalue la qualité structurelle et la pertinence métier/géographique d'une liste d'offres."""
    import missions

    total = len(offers)
    if total == 0:
        return {
            "source": source_name,
            "total": 0,
            "valid_count": 0,
            "invalid_count": 0,
            "quality_score": 0,
            "relevance_score": 0,
            "metrics": {},
            "issues": [],
        }

    checks = {
        "valid_title": 0,
        "valid_url": 0,
        "valid_location": 0,
        "has_company": 0,
        "has_details": 0,
        "valid_contract": 0,
        "not_abroad": 0,
        "city_match": 0,
        "not_duplicate": 0,
    }
    seen_urls = set()
    seen_fps = set()
    issues: List[Dict[str, str]] = []
    valid_count = 0
    check_city = bool(city and city.strip().lower() not in ("france", "toute la france", "all"))

    for offer in offers:
        title = str(offer.get("title") or "").strip()
        url = str(offer.get("url") or "").strip()
        loc = str(offer.get("location") or "").strip()
        company = str(offer.get("company") or "").strip()
        contract = str(offer.get("contract") or "").strip().lower()
        details = str(offer.get("details_snippet") or offer.get("details") or "").strip()

        ok_title = len(title) >= 4 and not _GARBAGE_TITLE_RE.match(title)
        ok_url = _is_valid_http_url(url)
        ok_loc = bool(loc) and (not check_city or loc.lower() != "france")
        ok_comp = bool(company)
        ok_details = len(details) >= 20
        ok_contract = contract in _VALID_CONTRACTS
        ok_not_abroad = not missions.is_abroad({
            "source": offer.get("source") or source_name or "",
            "title": title,
            "location": loc,
            "company": company,
            "remote": offer.get("remote") or "",
            "details": details,
            "url": url,
        })
        ok_city = True
        if check_city:
            ok_city = missions.is_local(offer, city) or (city.lower() in loc.lower())

        fp = compute_offer_fingerprint(title, company, loc, contract)
        is_dup = (ok_url and url in seen_urls) or (fp in seen_fps)
        if ok_url:
            seen_urls.add(url)
        seen_fps.add(fp)

        checks["valid_title"] += int(ok_title)
        checks["valid_url"] += int(ok_url)
        checks["valid_location"] += int(ok_loc)
        checks["has_company"] += int(ok_comp)
        checks["has_details"] += int(ok_details)
        checks["valid_contract"] += int(ok_contract)
        checks["not_abroad"] += int(ok_not_abroad)
        checks["city_match"] += int(ok_city)
        checks["not_duplicate"] += int(not is_dup)

        row_valid = ok_title and ok_url and ok_not_abroad and (not is_dup)
        if row_valid:
            valid_count += 1
        elif len(issues) < 10:
            reasons = []
            if not ok_title:
                reasons.append("titre_invalide")
            if not ok_url:
                reasons.append("url_invalide")
            if not ok_not_abroad:
                reasons.append("hors_france")
            if is_dup:
                reasons.append("doublon")
            issues.append({"title": title[:80], "url": url[:120], "location": loc[:40], "reasons": ",".join(reasons)})

        if row_valid and not ok_city and len(issues) < 10:
            issues.append({"title": title[:80], "url": url[:120], "location": loc[:40], "reasons": "hors_ville_cible"})

    pct = {k: round(100.0 * v / total, 1) for k, v in checks.items()}
    quality_score = round(
        pct["valid_title"] * 0.25
        + pct["valid_url"] * 0.25
        + pct["valid_location"] * 0.15
        + pct["has_company"] * 0.10
        + pct["has_details"] * 0.10
        + pct["valid_contract"] * 0.15
    )
    relevance_score = round(
        pct["not_abroad"] * 0.40
        + pct["city_match"] * 0.40
        + pct["not_duplicate"] * 0.20
    )
    return {
        "source": source_name,
        "total": total,
        "valid_count": valid_count,
        "invalid_count": total - valid_count,
        "quality_score": min(100, max(0, quality_score)),
        "relevance_score": min(100, max(0, relevance_score)),
        "metrics": pct,
        "issues": issues,
    }


def _classify_exception(exc: Exception, tb_str: str) -> Dict[str, Any]:
    """Classifie une exception Python et extrait le fichier/ligne fautif."""
    exc_type = type(exc).__name__
    exc_msg = str(exc)
    low = f"{exc_type} {exc_msg}".lower()

    file_path = ""
    line_no = 0
    tb = exc.__traceback__
    while tb is not None:
        if tb.tb_next is None:
            file_path = tb.tb_frame.f_code.co_filename
            line_no = tb.tb_lineno
        tb = tb.tb_next

    if "timeout" in low or isinstance(exc, TimeoutError):
        kind = "timeout"
    elif any(tok in low for tok in ("403", "429", "forbidden", "cloudflare", "captcha")):
        kind = "http_blocked"
    elif any(tok in low for tok in ("connection", "ssl", "dns", "nameresolution", "max retries")):
        kind = "network_error"
    elif isinstance(exc, (NameError, ImportError, AttributeError, KeyError, TypeError, re.error, SyntaxError)):
        kind = "code_error"
    else:
        kind = "runtime_error"

    repair_hint = ""
    auto_fixable = False
    missing_symbol = ""
    if isinstance(exc, NameError):
        m = re.search(r"name '([A-Za-z_][A-Za-z0-9_]*)' is not defined", exc_msg)
        if m:
            missing_symbol = m.group(1)
            if missing_symbol in _SAFE_STDLIB_IMPORTS and file_path:
                auto_fixable = True
                repair_hint = f"Ajouter `{_SAFE_STDLIB_IMPORTS[missing_symbol]}` dans {Path(file_path).name}"
            else:
                repair_hint = f"Symbole `{missing_symbol}` manquant à {Path(file_path).name}:{line_no}"
    elif kind == "http_blocked":
        repair_hint = "Blocage anti-bot/rate-limit détecté : augmenter le délai ou passer par curl_cffi/browser_portals"
    elif kind == "timeout":
        repair_hint = "Source trop lente : réduire le nombre de pages ou vérifier la latence réseau"

    return {
        "failure_kind": kind,
        "exc_type": exc_type,
        "exc_msg": exc_msg[:300],
        "file": file_path,
        "line": line_no,
        "auto_fixable": auto_fixable,
        "missing_symbol": missing_symbol,
        "repair_hint": repair_hint,
        "traceback": tb_str[-1200:],
    }


def probe_source_endpoint(url: str, timeout_s: float = 10.0) -> Dict[str, Any]:
    """Vérifie directement l'état HTTP d'une URL source et détecte les marqueurs de données structurées."""
    if not _is_valid_http_url(url):
        return {"url": url, "reachable": False, "reason": "url_absente_ou_invalide"}
    try:
        resp = requests.get(url, headers=HEADERS, timeout=timeout_s, allow_redirects=True)
        txt = resp.text or ""
        low = txt.lower()
        markers = {
            "has_json_ld": "application/ld+json" in low and "jobposting" in low,
            "has_next_data": "__next_data__" in low,
            "has_ssr_listings": "listings:" in txt,
            "has_captcha": any(k in low for k in ("captcha", "cf-browser-verification", "attention required! | cloudflare")),
        }
        return {
            "url": resp.url,
            "status_code": resp.status_code,
            "reachable": 200 <= resp.status_code < 400,
            "content_length": len(txt),
            "markers": markers,
        }
    except Exception as exc:
        return {"url": url, "reachable": False, "reason": str(exc)[:200]}


def audit_source(
    spec: Dict[str, Any],
    city: str = "Nice",
    timeout_s: float = 25.0,
    probe_on_empty: bool = True,
) -> Dict[str, Any]:
    """Audite une source (exécution bornée + évaluation pertinence + diagnostic panne)."""
    name = spec["health_name"]
    t0 = time.time()
    pool = ThreadPoolExecutor(max_workers=1)
    fut = pool.submit(spec["runner"], city)
    offers: List[Dict[str, Any]] = []
    diag: Optional[Dict[str, Any]] = None

    try:
        done, _not_done = _futures_wait([fut], timeout=timeout_s)
        if not done:
            fut.cancel()
            diag = {
                "failure_kind": "timeout",
                "exc_type": "TimeoutError",
                "exc_msg": f"Dépassement du délai de {int(timeout_s)}s",
                "auto_fixable": False,
                "repair_hint": "Vérifier la pagination ou la réactivité du site cible",
            }
        else:
            offers = fut.result() or []
    except Exception as exc:
        diag = _classify_exception(exc, traceback.format_exc())
    finally:
        pool.shutdown(wait=False, cancel_futures=True)

    duration_s = round(time.time() - t0, 2)

    if diag:
        source_health_guard.record_result(name, 0, duration_s, error=diag["exc_msg"])
        return {
            "key": spec["key"],
            "name": spec["name"],
            "health_name": name,
            "scope": spec["scope"],
            "status": diag["failure_kind"],
            "duration_s": duration_s,
            "offers_count": 0,
            "quality": evaluate_offers_quality([], city=city, source_name=name),
            "diagnosis": diag,
            "probe": probe_source_endpoint(spec.get("probe_url", "")) if probe_on_empty and spec.get("probe_url") else None,
        }

    quality = evaluate_offers_quality(offers, city=city, source_name=name)
    if len(offers) == 0:
        status = "empty"
        probe = probe_source_endpoint(spec.get("probe_url", "")) if probe_on_empty and spec.get("probe_url") else None
        hint = "0 offre retournée"
        if probe and probe.get("reachable") and probe.get("content_length", 0) > 5000:
            hint = "Le site répond (HTTP 200) mais le parseur ne extrait rien : possible changement de sélecteurs HTML/SSR"
        elif probe and probe.get("status_code") in (403, 429):
            hint = f"Site bloqué (HTTP {probe.get('status_code')})"
        source_health_guard.record_result(name, 0, duration_s, error="")
        return {
            "key": spec["key"],
            "name": spec["name"],
            "health_name": name,
            "scope": spec["scope"],
            "status": status,
            "duration_s": duration_s,
            "offers_count": 0,
            "quality": quality,
            "diagnosis": {"failure_kind": "empty", "repair_hint": hint, "auto_fixable": False},
            "probe": probe,
        }

    status = "ok" if (quality["quality_score"] >= 60 and quality["relevance_score"] >= 60) else "degraded"
    source_health_guard.record_result(name, len(offers), duration_s, error="")
    return {
        "key": spec["key"],
        "name": spec["name"],
        "health_name": name,
        "scope": spec["scope"],
        "status": status,
        "duration_s": duration_s,
        "offers_count": len(offers),
        "quality": quality,
        "diagnosis": None,
        "probe": None,
    }


def apply_safe_code_repair(file_path: str, missing_symbol: str) -> Dict[str, Any]:
    """Répare un import stdlib manquant avec sauvegarde .bak et validation AST."""
    import_stmt = _SAFE_STDLIB_IMPORTS.get(missing_symbol)
    if not import_stmt:
        return {"applied": False, "reason": f"Symbole non éligible à l'auto-réparation: {missing_symbol}"}

    target = Path(file_path)
    if not target.is_file():
        return {"applied": False, "reason": f"Fichier introuvable: {file_path}"}

    original = target.read_text(encoding="utf-8")
    if import_stmt in original:
        return {"applied": False, "reason": "Import déjà présent"}

    lines = original.splitlines(keepends=True)
    insert_idx = 0
    for idx, line in enumerate(lines[:60]):
        stripped = line.strip()
        if stripped.startswith(("import ", "from ")):
            insert_idx = idx + 1

    new_lines = lines[:insert_idx] + [import_stmt + "\n"] + lines[insert_idx:]
    updated = "".join(new_lines)

    try:
        ast.parse(updated)
    except SyntaxError as exc:
        return {"applied": False, "reason": f"Validation AST échouée: {exc}"}

    backup = target.with_suffix(target.suffix + ".bak")
    backup.write_text(original, encoding="utf-8")
    try:
        target.write_text(updated, encoding="utf-8")
        return {
            "applied": True,
            "file": str(target),
            "backup": str(backup),
            "added_import": import_stmt,
        }
    except Exception as exc:
        target.write_text(original, encoding="utf-8")
        return {"applied": False, "reason": f"Écriture échouée, rollback effectué: {exc}"}


def repair_database_offers(db_path: Path, dry_run: bool = False) -> Dict[str, Any]:
    """Nettoie et répare les données incohérentes dans la table offers (contrats, titres invalides, hors-France, doublons)."""
    if not Path(db_path).is_file():
        return {"ok": False, "reason": "base_introuvable"}

    import missions

    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute(
            "SELECT id, source, title, url, company, location, contract, details_snippet FROM offers"
        ).fetchall()

        contract_updates: List[Tuple[str, int]] = []
        delete_ids: List[Tuple[int,]] = []
        seen_fps: Dict[str, int] = {}
        reasons_count = {"invalid_title_or_url": 0, "abroad": 0, "duplicate": 0, "contract_fixed": 0}

        for oid, source, title, url, company, loc, contract, snippet in rows:
            src = (source or "").strip()
            t = (title or "").strip()
            u = (url or "").strip()
            l = (loc or "").strip()
            c = (contract or "").strip().lower()
            s = (snippet or "").strip()

            if len(t) < 4 or _GARBAGE_TITLE_RE.match(t) or not _is_valid_http_url(u):
                delete_ids.append((oid,))
                reasons_count["invalid_title_or_url"] += 1
                continue

            if missions.is_abroad({"source": src, "title": t, "location": l, "company": company or "", "remote": "", "details": s, "url": u}):
                delete_ids.append((oid,))
                reasons_count["abroad"] += 1
                continue

            fp = compute_offer_fingerprint(t, company or "", l, c)
            if fp in seen_fps:
                delete_ids.append((oid,))
                reasons_count["duplicate"] += 1
                continue
            seen_fps[fp] = oid

            if c not in _VALID_CONTRACTS:
                fixed_contract = detect_contract(t, s, "cdi")
                if fixed_contract != c:
                    contract_updates.append((fixed_contract, oid))
                    reasons_count["contract_fixed"] += 1

        if not dry_run:
            if contract_updates:
                conn.executemany("UPDATE offers SET contract = ? WHERE id = ?", contract_updates)
            if delete_ids:
                conn.executemany("DELETE FROM offers WHERE id = ?", delete_ids)
            conn.commit()

        return {
            "ok": True,
            "dry_run": dry_run,
            "scanned": len(rows),
            "contracts_fixed": len(contract_updates),
            "deleted": len(delete_ids),
            "breakdown": reasons_count,
        }
    finally:
        conn.close()


def audit_database_by_source(db_path: Path, city: str = "Nice") -> Dict[str, Any]:
    """Audite la qualité et pertinence des offres déjà stockées en base, groupées par source."""
    if not Path(db_path).is_file():
        return {"ok": False, "reason": "base_introuvable", "sources": {}}

    conn = sqlite3.connect(str(db_path))
    try:
        rows = conn.execute(
            "SELECT source, title, url, company, location, contract, details_snippet FROM offers"
        ).fetchall()
    finally:
        conn.close()

    by_source: Dict[str, List[Dict[str, Any]]] = {}
    for source, title, url, company, loc, contract, snippet in rows:
        key = source or "(inconnue)"
        by_source.setdefault(key, []).append({
            "source": key,
            "title": title or "",
            "url": url or "",
            "company": company or "",
            "location": loc or "",
            "contract": contract or "",
            "details_snippet": snippet or "",
        })

    report = {
        src: evaluate_offers_quality(items, city=city, source_name=src)
        for src, items in sorted(by_source.items())
    }
    return {"ok": True, "total_offers": len(rows), "sources": report}


def audit_all_sources(
    city: str = "Nice",
    source_filter: Optional[List[str]] = None,
    timeout_s: float = 25.0,
    max_workers: int = 8,
    repair: bool = False,
    auto_fix_code: bool = False,
    db_path: Optional[Path] = None,
) -> Dict[str, Any]:
    """Exécute la vérification complète des sources, calcule la pertinence et lance la réparation quasi-auto."""
    specs = discover_sources()
    if source_filter:
        wanted = {s.strip().lower() for s in source_filter if s.strip()}
        specs = [
            s for s in specs
            if s["name"].lower() in wanted or s["health_name"].lower() in wanted or s["key"].lower() in wanted
        ]

    results: List[Dict[str, Any]] = []
    with ThreadPoolExecutor(max_workers=max(1, min(max_workers, len(specs) or 1))) as pool:
        futs = [pool.submit(audit_source, spec, city, timeout_s) for spec in specs]
        for fut in futs:
            results.append(fut.result())

    repairs: List[Dict[str, Any]] = []
    if auto_fix_code:
        for res in list(results):
            diag = res.get("diagnosis") or {}
            if diag.get("auto_fixable") and diag.get("file") and diag.get("missing_symbol"):
                fix = apply_safe_code_repair(diag["file"], diag["missing_symbol"])
                repairs.append({"source": res["health_name"], "action": "code_repair", **fix})

    if repair:
        # Réinitialise le cooldown pour les sources saines et nettoie la base
        for res in results:
            if res["status"] in ("ok", "degraded") and res["offers_count"] > 0:
                source_health_guard.record_result(res["health_name"], res["offers_count"], res["duration_s"], error="")
        if db_path and Path(db_path).is_file():
            db_res = repair_database_offers(Path(db_path), dry_run=False)
            repairs.append({"source": "prospects.db", "action": "db_repair", **db_res})

    summary = {
        "total_sources": len(results),
        "ok": sum(1 for r in results if r["status"] == "ok"),
        "degraded": sum(1 for r in results if r["status"] == "degraded"),
        "empty": sum(1 for r in results if r["status"] == "empty"),
        "errors": sum(1 for r in results if r["status"] not in ("ok", "degraded", "empty")),
        "total_offers": sum(r["offers_count"] for r in results),
    }

    report = {
        "generated_at": _utc_now_iso(),
        "city": city,
        "summary": summary,
        "sources": results,
        "repairs": repairs,
    }
    try:
        AUDIT_REPORT_FILE.parent.mkdir(parents=True, exist_ok=True)
        AUDIT_REPORT_FILE.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError:
        pass
    return report


def load_last_audit_report() -> Dict[str, Any]:
    """Charge le dernier rapport d'audit enregistré."""
    if AUDIT_REPORT_FILE.is_file():
        try:
            data = json.loads(AUDIT_REPORT_FILE.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                return data
        except Exception:
            pass
    return {"generated_at": "", "summary": {}, "sources": [], "repairs": []}
