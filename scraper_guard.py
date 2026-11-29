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
