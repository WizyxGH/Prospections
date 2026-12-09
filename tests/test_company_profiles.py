"""Tests de la recherche et de la mise à jour des coordonnées d'entreprise."""
import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import company_profiles


class CompanyProfilesTest(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "prospects.db"
        conn = sqlite3.connect(self.db_path)
        try:
            conn.execute(
                """
                CREATE TABLE prospects (
                    siren TEXT PRIMARY KEY, name TEXT, score INTEGER,
                    website TEXT DEFAULT '', linkedin TEXT DEFAULT ''
                )
                """
            )
            conn.executemany(
                "INSERT INTO prospects (siren, name, score, website, linkedin) VALUES (?, ?, ?, ?, ?)",
                [
                    ("111", "Acme Studio", 80, "", ""),
                    ("222", "Existing Company", 70, "https://existing.example", ""),
                ],
            )
            conn.commit()
        finally:
            conn.close()

    def tearDown(self):
        self.tmp_dir.cleanup()

    @patch.object(company_profiles, "_verify_company_website", return_value=True)
    @patch.object(company_profiles, "_search_results")
    def test_search_selects_company_website_and_linkedin(self, search, _verify):
        search.side_effect = [
            [
                ("https://acme-studio.fr", "Acme Studio - site officiel"),
                ("https://linkedin.com/company/acme-studio/", "Acme Studio"),
            ],
            [
                ("https://www.linkedin.com/company/acme-studio/", "Acme Studio | LinkedIn"),
            ],
        ]
        result = company_profiles.find_company_profiles("Acme Studio")
        self.assertEqual(result["website"], "https://acme-studio.fr")
        self.assertEqual(result["linkedin"], "https://www.linkedin.com/company/acme-studio/")

    @patch.object(company_profiles, "find_company_profiles")
    def test_enrichment_preserves_existing_values_and_skips_recent_attempts(self, find_profiles):
        find_profiles.return_value = {
            "website": "https://new-site.example",
            "linkedin": "https://www.linkedin.com/company/existing-company/",
            "had_error": False,
        }
        result = company_profiles.enrich_missing_companies(self.db_path, max_companies=10)
        self.assertEqual(result, {"attempted": 2, "websites_added": 1, "linkedin_added": 2})
        conn = sqlite3.connect(self.db_path)
        try:
            rows = conn.execute(
                "SELECT siren, website, linkedin FROM prospects ORDER BY siren"
            ).fetchall()
        finally:
            conn.close()
        self.assertEqual(rows[0][1], "https://new-site.example")
        self.assertEqual(rows[1][1], "https://existing.example")

        find_profiles.reset_mock()
        again = company_profiles.enrich_missing_companies(self.db_path, max_companies=10)
        self.assertEqual(again["attempted"], 0)
        find_profiles.assert_not_called()


if __name__ == "__main__":
    unittest.main()
