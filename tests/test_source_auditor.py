"""Tests pour source_auditor, la réparation quasi-auto et le parseur EmploiBoulangerie."""

import sqlite3
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "core") not in sys.path:
    sys.path.insert(0, str(ROOT / "core"))

import source_auditor  # noqa: E402
from sources import regional_boards  # noqa: E402


class TestEmploiBoulangerie(unittest.TestCase):
    def test_ssr_parsing_nice_and_france(self):
        fake_html = (
            '<html><script>window.__DATA__={listings:[{'
            'slug:"patissier-h-f-123",title:"Pâtissier H/F",location:"Antibes",'
            'companyName:"Maison Paul",description:"CDI temps plein à Antibes en pâtisserie artisanale."'
            '},{'
            'slug:"boulanger-lyon-456",title:"Boulanger H/F",location:"Lyon",'
            'companyName:"Boulangerie Rhône",description:"CDI boulanger à Lyon."'
            '}]};</script></html>'
        )
        fake_resp = MagicMock()
        fake_resp.text = fake_html
        fake_resp.encoding = "utf-8"

        with patch("sources.regional_boards._get", return_value=fake_resp):
            nice_offers = regional_boards.emploi_boulangerie("local", "Nice")
            self.assertEqual(len(nice_offers), 1)
            self.assertEqual(nice_offers[0]["location"], "Antibes")
            self.assertEqual(nice_offers[0]["source"], "EmploiBoulangerie")

            france_offers = regional_boards.emploi_boulangerie("cdi", "France")
            self.assertEqual(len(france_offers), 2)


class TestSourceAuditor(unittest.TestCase):
    def test_evaluate_offers_quality_scores_and_issues(self):
        offers = [
            {
                "title": "Boulanger Pâtissier H/F",
                "url": "https://emploiboulangerie.fr/annonces/boulanger-1",
                "location": "Nice",
                "company": "Maison Nice",
                "contract": "cdi",
                "details_snippet": "Poste en CDI à Nice centre, horaire du matin.",
            },
            {
                "title": "Voir l'offre",
                "url": "not-a-url",
                "location": "Canada",
                "company": "",
                "contract": "unknown",
                "details_snippet": "court",
            },
        ]
        rep = source_auditor.evaluate_offers_quality(offers, city="Nice", source_name="test")
        self.assertEqual(rep["total"], 2)
        self.assertEqual(rep["valid_count"], 1)
        self.assertEqual(rep["invalid_count"], 1)
        self.assertLess(rep["quality_score"], 80)
        self.assertLess(rep["relevance_score"], 80)
        self.assertTrue(len(rep["issues"]) >= 1)

    def test_audit_source_classifies_statuses(self):
        good_offer = {
            "title": "Vendeur Boulangerie H/F",
            "url": "https://emploiboulangerie.fr/annonces/vendeur-1",
            "location": "Nice",
            "company": "Boulangerie Azur",
            "contract": "cdi",
            "details_snippet": "Accueil client et vente en boulangerie artisanale à Nice.",
        }
        spec_ok = {
            "key": "local:ok",
            "name": "ok_src",
            "health_name": "local:ok_src",
            "scope": "local",
            "probe_url": "",
            "runner": lambda _city: [good_offer],
        }
        with patch.object(source_auditor, "source_health_guard", MagicMock()):
            res_ok = source_auditor.audit_source(spec_ok, city="Nice", timeout_s=5.0, probe_on_empty=False)
            self.assertEqual(res_ok["status"], "ok")
            self.assertEqual(res_ok["offers_count"], 1)

            def broken_runner(_city):
                raise NameError("name 'quote' is not defined")

            spec_err = {
                "key": "local:broken",
                "name": "broken_src",
                "health_name": "local:broken_src",
                "scope": "local",
                "probe_url": "",
                "runner": broken_runner,
            }
            res_err = source_auditor.audit_source(spec_err, city="Nice", timeout_s=5.0, probe_on_empty=False)
            self.assertEqual(res_err["status"], "code_error")
            self.assertTrue(res_err["diagnosis"]["auto_fixable"])
            self.assertEqual(res_err["diagnosis"]["missing_symbol"], "quote")

            def slow_runner(_city):
                time.sleep(0.6)
                return []

            spec_to = {
                "key": "local:slow",
                "name": "slow_src",
                "health_name": "local:slow_src",
                "scope": "local",
                "probe_url": "",
                "runner": slow_runner,
            }
            res_to = source_auditor.audit_source(spec_to, city="Nice", timeout_s=0.1, probe_on_empty=False)
            self.assertEqual(res_to["status"], "timeout")

    def test_apply_safe_code_repair_adds_missing_import(self):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "sample.py"
            p.write_text("from urllib.parse import urljoin\n\ndef f(x):\n    return quote(x)\n", encoding="utf-8")
            fix = source_auditor.apply_safe_code_repair(str(p), "quote")
            self.assertTrue(fix["applied"])
            updated = p.read_text(encoding="utf-8")
            self.assertIn("from urllib.parse import quote", updated)
            self.assertTrue(Path(fix["backup"]).is_file())

    def test_repair_database_offers_cleans_and_fixes_contracts(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "test.db"
            conn = sqlite3.connect(str(db))
            conn.execute(
                "CREATE TABLE offers (id INTEGER PRIMARY KEY, source TEXT, title TEXT, url TEXT, company TEXT, location TEXT, contract TEXT, details_snippet TEXT)"
            )
            conn.executemany(
                "INSERT INTO offers (source, title, url, company, location, contract, details_snippet) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [
                    ("EmploiBoulangerie", "Boulanger H/F", "https://example.com/1", "Boulangerie A", "Nice", "", "CDI boulanger à Nice"),
                    ("EmploiBoulangerie", "Boulanger H/F", "https://example.com/2", "Boulangerie A", "Nice", "cdi", "Doublon"),
                    ("Test", "Voir l'offre", "https://example.com/3", "X", "Nice", "cdi", "Lien menu"),
                    ("Test", "Dev Python", "https://example.com/4", "Corp", "Montreal, Canada", "cdi", "Poste au Canada"),
                ],
            )
            conn.commit()
            conn.close()

            res = source_auditor.repair_database_offers(db, dry_run=False)
            self.assertTrue(res["ok"])
            self.assertEqual(res["contracts_fixed"], 1)
            self.assertEqual(res["deleted"], 3)

            conn = sqlite3.connect(str(db))
            remaining = conn.execute("SELECT title, contract FROM offers").fetchall()
            conn.close()
            self.assertEqual(remaining, [("Boulanger H/F", "cdi")])


if __name__ == "__main__":
    unittest.main()
