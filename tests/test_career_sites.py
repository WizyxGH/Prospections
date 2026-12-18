import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from sources.career_sites import _enrich_career_site_offers


class CareerSiteEnrichmentTests(unittest.TestCase):
    @patch("core.offer_enrichment.fetch_offer_details")
    def test_enrichment_preserves_existing_fields_and_adds_details(self, fetch_details):
        fetch_details.return_value = {
            "details_snippet": "Full description",
            "rate": "3000 €/mois",
            "education": "Master",
            "contract": "cdi",
            "location": "Nice",
        }
        offer = {
            "url": "https://example.com/job/1",
            "title": "Consultant",
            "details_snippet": "Short card",
            "rate": "2500 €/mois",
        }

        result = _enrich_career_site_offers([offer], "cdi")

        self.assertEqual(len(result), 1)
        self.assertEqual(result[0]["details_snippet"], "Full description")
        self.assertEqual(result[0]["details"], "full description")
        self.assertEqual(result[0]["rate"], "2500 €/mois")
        self.assertEqual(result[0]["education"], "Master")
        self.assertEqual(result[0]["location"], "Nice")
        self.assertEqual(result[0]["details_fetched"], 1)

    @patch("core.offer_enrichment.fetch_offer_details")
    def test_enrichment_drops_expired_or_mismatched_offers(self, fetch_details):
        fetch_details.side_effect = [
            {"expired": True},
            {"contract": "cdi"},
        ]
        offers = [
            {"url": "https://example.com/job/expired", "title": "Old role"},
            {"url": "https://example.com/job/wrong-contract", "title": "Other role"},
        ]

        self.assertEqual(_enrich_career_site_offers(offers, "cdd"), [])


if __name__ == "__main__":
    unittest.main()
