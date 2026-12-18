import importlib
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from sources.http import clean_offer_url

offres_travail_module = importlib.import_module("sources.offres_travail")


SITEMAP = b"""<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>https://offres-travail.com/emploi/assistant-manager-cdd-nice/nice/12345</loc>
    <lastmod>2026-12-18T10:00:00+01:00</lastmod>
  </url>
  <url>
    <loc>https://offres-travail.com/emploi/developpeur-cdi-paris/paris/12346</loc>
    <lastmod>2026-12-18</lastmod>
  </url>
</urlset>
"""


class OffresTravailSourceTests(unittest.TestCase):
    def setUp(self):
        offres_travail_module._cache_fetched_at = 0.0
        offres_travail_module._cache_offers = []

    @patch("sources.offres_travail._get")
    def test_reads_recent_sitemap_and_filters_contract(self, mock_get):
        mock_get.return_value = SimpleNamespace(content=SITEMAP)

        offers = offres_travail_module.offres_travail("cdd", "Nice")

        self.assertEqual(len(offers), 1)
        self.assertEqual(offers[0]["source"], "Offres-Travail.com")
        self.assertEqual(offers[0]["contract"], "cdd")
        self.assertEqual(offers[0]["location"], "Nice")
        self.assertEqual(offers[0]["published"], "2026-12-18")
        mock_get.assert_called_once_with("https://offres-travail.com/sitemap-offres-recentes.xml")

    def test_fetches_sitemap_when_monotonic_clock_is_below_cache_ttl(self):
        response = SimpleNamespace(content=SITEMAP)
        with patch.object(offres_travail_module.time, "monotonic", return_value=30):
            with patch.object(offres_travail_module, "_get", return_value=response) as mock_get:
                offers = offres_travail_module.offres_travail("cdd", "Nice")

        self.assertEqual(len(offers), 1)
        mock_get.assert_called_once_with("https://offres-travail.com/sitemap-offres-recentes.xml")

    @patch("sources.offres_travail._get")
    def test_uses_cached_sitemap_for_following_contract_search(self, mock_get):
        mock_get.return_value = SimpleNamespace(content=SITEMAP)

        offres_travail_module.offres_travail("cdd", "Nice")
        offers = offres_travail_module.offres_travail("cdi", "Nice")

        self.assertEqual([offer["contract"] for offer in offers], ["cdi"])
        mock_get.assert_called_once()

    def test_offer_url_drops_tracking_but_preserves_functional_query(self):
        url = (
            "https://offres-travail.com/emploi/example/nice/12345"
            "?offer_id=42&utm_source=google_jobs_apply&FBCLID=abc#details"
        )

        self.assertEqual(
            clean_offer_url(url),
            "https://offres-travail.com/emploi/example/nice/12345?offer_id=42#details",
        )


if __name__ == "__main__":
    unittest.main()
