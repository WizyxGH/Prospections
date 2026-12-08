"""Module de contrôle de quota de scraping et déduplication stricte des annonces.

- Empêche tout dépassement de quota mensuel par source ou domaine
- Assure une déduplication normalisée sans doublons entre agrégateurs
"""

from __future__ import annotations
import hashlib
import json
import re
import sqlite3
import threading
import time
import unicodedata
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional, Dict, Any

import storage

QUOTA_FILE = storage.DATA_DIR / "scraping_quota.json"


def normalize_text(text: str) -> str:
    """Nettoie et normalise une chaîne (minuscules, sans accents, sans bruit H/F ou ponctuation)."""
    if not text:
        return ""
    # Enlève les accents
    nfkd = unicodedata.normalize("NFKD", text)
    clean = "".join(c for c in nfkd if not unicodedata.combining(c)).lower()
    # Enlève (H/F), (F/H), H/F, F/H
    clean = re.sub(r"[\(\[\{]?(?:h\s*/\s*f|f\s*/\s*h)[\)\]\}]?", "", clean)
    # Enlève ponctuation et espaces superflus
    clean = re.sub(r"[^a-z0-9]", " ", clean)
    return " ".join(clean.split())


def compute_offer_fingerprint(title: str, company: str, location: str, contract: str = "") -> str:
    """Génère une empreinte unique (hash SHA256) pour dédupliquer une offre à travers toutes les plateformes.
    
    Ex: 'Product Designer (H/F)' chez 'Acme' à 'Nice' sur Indeed et sur France Travail
    auront rigoureusement la même empreinte.
    """
    norm_title = normalize_text(title)
    norm_comp = normalize_text(company)
    norm_loc = normalize_text(location)
    
    # Pour le lieu : simplifier 'nice 06' ou 'nice cedex' en 'nice'
    if "nice" in norm_loc:
        norm_loc = "nice"
    
    raw_key = f"{norm_title}|{norm_comp}|{norm_loc}"
    return hashlib.sha256(raw_key.encode("utf-8")).hexdigest()[:16]


class ScrapingQuotaGuard:
    """Surveille et plafonne les requêtes de scraping pour ne JAMAIS dépasser les quotas mensuels."""

    def __init__(self, quota_path: Path = QUOTA_FILE):
        self.quota_path = quota_path
        self._lock = threading.Lock()
        self._ensure_quota_file()

    def _ensure_quota_file(self):
        if not self.quota_path.parent.exists():
            self.quota_path.parent.mkdir(parents=True, exist_ok=True)
        if not self.quota_path.exists():
            self._save({"current_month": datetime.now(timezone.utc).strftime("%Y-%m"), "usage": {}})

    def _load(self) -> Dict[str, Any]:
        try:
            with open(self.quota_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            # Reset si nouveau mois
            current_month = datetime.now(timezone.utc).strftime("%Y-%m")
            if data.get("current_month") != current_month:
                data = {"current_month": current_month, "usage": {}}
                self._save(data)
            return data
        except Exception:
            return {"current_month": datetime.now(timezone.utc).strftime("%Y-%m"), "usage": {}}

    def _save(self, data: Dict[str, Any]):
        try:
            tmp = self.quota_path.with_suffix(".json.tmp")
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=2, ensure_ascii=False)
            tmp.replace(self.quota_path)
        except Exception:
            pass

    def can_scrape(self, source_id: str, monthly_limit: int = 50) -> bool:
        """Vérifie si la source a encore du quota ce mois-ci."""
        with self._lock:
            data = self._load()
            usage = data.get("usage", {}).get(source_id, 0)
            return usage < monthly_limit

    def record_request(self, source_id: str):
        """Incrémente le compteur d'utilisation mensuel."""
        with self._lock:
            data = self._load()
            if "usage" not in data:
                data["usage"] = {}
            data["usage"][source_id] = data["usage"].get(source_id, 0) + 1
            self._save(data)

    def get_remaining_quota(self, source_id: str, monthly_limit: int = 50) -> int:
        data = self._load()
        usage = data.get("usage", {}).get(source_id, 0)
        return max(0, monthly_limit - usage)


quota_guard = ScrapingQuotaGuard()


SOURCE_HEALTH_FILE = storage.DATA_DIR / "source_health.json"


class SourceHealthGuard:
    """Suit la santé, le rendement et le temps d'exécution des sources pour éviter les portails en panne."""

    def __init__(self, health_file: Path = SOURCE_HEALTH_FILE, failure_threshold: int = 3, base_cooldown_s: int = 6 * 3600):
        self.health_file = health_file
        self.failure_threshold = max(1, int(failure_threshold))
        self.base_cooldown_s = max(60, int(base_cooldown_s))
        self._lock = threading.Lock()
        self._cache: Optional[Dict[str, Any]] = None

    def _load(self) -> Dict[str, Any]:
        if self._cache is not None:
            return self._cache
        if self.health_file.exists():
            try:
                data = json.loads(self.health_file.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    self._cache = data
                    return self._cache
            except Exception:
                pass
        self._cache = {}
        return self._cache

    def _save(self, data: Dict[str, Any]) -> None:
        try:
            self.health_file.parent.mkdir(parents=True, exist_ok=True)
            tmp = self.health_file.with_suffix(".tmp")
            tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
            tmp.replace(self.health_file)
        except OSError:
            pass

    def should_skip(self, source_name: str, now: Optional[float] = None) -> bool:
        """Retourne True si la source est en cooldown suite à des erreurs répétées."""
        if not source_name:
            return False
        ts = time.time() if now is None else float(now)
        with self._lock:
            entry = self._load().get(source_name)
            if not isinstance(entry, dict):
                return False
            return float(entry.get("cooldown_until") or 0) > ts

    def record_result(
        self,
        source_name: str,
        count: int,
        duration_s: float,
        error: str = "",
        now: Optional[float] = None,
    ) -> Dict[str, Any]:
        """Met à jour les compteurs de santé/rendement d'une source et applique un cooldown si besoin."""
        ts = time.time() if now is None else float(now)
        iso = datetime.fromtimestamp(ts, tz=timezone.utc).isoformat(timespec="seconds")
        with self._lock:
            data = self._load()
            prev = data.get(source_name) if isinstance(data.get(source_name), dict) else {}
            runs = int(prev.get("runs") or 0) + 1
            prev_avg_dur = float(prev.get("avg_duration_s") or duration_s)
            avg_dur = round(prev_avg_dur * 0.7 + float(duration_s) * 0.3, 2) if runs > 1 else round(float(duration_s), 2)

            if error:
                failures = int(prev.get("consecutive_failures") or 0) + 1
                cooldown_until = float(prev.get("cooldown_until") or 0)
                if failures >= self.failure_threshold:
                    backoff = min(4, failures - self.failure_threshold + 1)
                    cooldown_until = ts + min(24 * 3600, self.base_cooldown_s * backoff)
                entry = {
                    **prev,
                    "name": source_name,
                    "status": "error",
                    "last_count": 0,
                    "last_duration_s": round(float(duration_s), 2),
                    "avg_duration_s": avg_dur,
                    "runs": runs,
                    "consecutive_failures": failures,
                    "consecutive_empty": int(prev.get("consecutive_empty") or 0),
                    "cooldown_until": cooldown_until,
                    "last_error": str(error)[:200],
                    "updated_at": iso,
                }
            else:
                runs_ok = int(prev.get("runs_ok") or 0) + 1
                total_offers = int(prev.get("total_offers") or 0) + max(0, int(count))
                avg_count = round(total_offers / runs_ok, 1)
                empty_streak = 0 if count > 0 else int(prev.get("consecutive_empty") or 0) + 1
                entry = {
                    **prev,
                    "name": source_name,
                    "status": "ok" if count > 0 else "empty",
                    "last_count": int(count),
                    "avg_count": avg_count,
                    "total_offers": total_offers,
                    "runs": runs,
                    "runs_ok": runs_ok,
                    "last_duration_s": round(float(duration_s), 2),
                    "avg_duration_s": avg_dur,
                    "consecutive_failures": 0,
                    "consecutive_empty": empty_streak,
                    "cooldown_until": 0.0,
                    "last_error": "",
                    "last_ok_at": iso if count > 0 else prev.get("last_ok_at", ""),
                    "updated_at": iso,
                }

            data[source_name] = entry
            self._save(data)
            return dict(entry)

    def priority_key(self, source_name: str, now: Optional[float] = None) -> tuple:
        """Clé de tri : sources actives, fiables, rentables et rapides en premier."""
        ts = time.time() if now is None else float(now)
        with self._lock:
            entry = self._load().get(source_name) or {}
        in_cooldown = 1 if float(entry.get("cooldown_until") or 0) > ts else 0
        failures = int(entry.get("consecutive_failures") or 0)
        avg_count = min(float(entry.get("avg_count") or 0), 50.0)
        avg_dur = float(entry.get("avg_duration_s") or 5.0)
        return (in_cooldown, failures, -avg_count, avg_dur)

    def get_snapshot(self) -> Dict[str, Any]:
        with self._lock:
            return {k: dict(v) for k, v in self._load().items()}


source_health_guard = SourceHealthGuard()
