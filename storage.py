"""Shared paths for local data and Render's persistent disk."""
import os
import shutil
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
_configured_data_dir = os.getenv("PROSPECTIONS_DATA_DIR")
DATA_DIR = Path(_configured_data_dir).expanduser() if _configured_data_dir else BASE_DIR / "data"

PROSPECTS_DB = Path(os.getenv(
    "PROSPECTS_DB_PATH",
    DATA_DIR / "prospects.db" if _configured_data_dir else BASE_DIR / "prospects.db",
))
NETWORK_DB = Path(os.getenv(
    "NETWORK_DB_PATH",
    DATA_DIR / "network.db" if _configured_data_dir else BASE_DIR / "network.db",
))


def _copy_if_missing(source: Path, target: Path) -> None:
    if source.is_file() and not target.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(source, target)


if _configured_data_dir:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    _copy_if_missing(BASE_DIR / "prospects.db", PROSPECTS_DB)
    _copy_if_missing(BASE_DIR / "network.db", NETWORK_DB)
    for filename in (
        "company_domains.json",
        "last_auto_scrape.json",
        "recommendations.json",
        "scraping_quota.json",
        "user_settings.json",
    ):
        _copy_if_missing(BASE_DIR / "data" / filename, DATA_DIR / filename)
