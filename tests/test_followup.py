"""Tests du socle ICP et des relances partagées (icp.py, followup.py, prospect.py).

Lancement : .venv/Scripts/python.exe -m pytest test_followup.py   (ou le fichier directement)
"""
import sqlite3
import tempfile
import unittest
from datetime import date
from pathlib import Path

import followup
import icp
import prospect


class ConfigTest(unittest.TestCase):
    def test_la_config_centralise_secteurs_tailles_et_barème(self):
        self.assertIn("58.29C", icp.SECTORS)
        self.assertEqual(icp.SECTORS["58.29C"], ("Éditeur de logiciels", 5))
        self.assertEqual(icp.SIZES["12"], ("20-49 salariés", 3))
        self.assertEqual(icp.SCORE_CEILING, 100)
        self.assertEqual(icp.POINTS["email"], 15)

    def test_une_config_incomplete_est_refusee_nommement(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "icp.yaml"
            path.write_text("offre:\n  metier: x\n  cible_geographique: y\n", encoding="utf-8")
            with self.assertRaises(SystemExit) as caught:
                icp.load(path)
            self.assertIn("scoring_prospect", str(caught.exception))

    def test_une_config_absente_donne_un_message_actionnable(self):
        with self.assertRaises(SystemExit) as caught:
            icp.load(Path("chemin/qui/nexiste/pas.yaml"))
        self.assertIn("config/icp.yaml", str(caught.exception))


class ScoringTest(unittest.TestCase):
    """Le score doit rester celui d'avant la centralisation en config."""

    def base(self, **overrides):
        prospect_data = {
            "naf": "58.29C", "size_code": "12", "age_years": 3, "emails": "a@b.fr", "phones": "",
            "decision_makers": "Jean Durand (Président)", "website": "https://x.fr", "https": True,
            "mobile_ready": False, "copyright_year": 2019,
        }
        prospect_data.update(overrides)
        return prospect_data

    def test_score_maximal_atteignable(self):
        # secteur 5x6=30 + taille 3x5=15 + recente 10 + email 15 + tel 5 + decideur 5
        # + site 5 + non-mobile 10 + copyright 2019 (ancien de 3 ans) 5 = 100
        self.assertEqual(prospect.score_prospect(self.base(phones="0601020304")), 100)

    def test_non_mobile_pese_plus_que_le_telephone(self):
        with_mobile = prospect.score_prospect(self.base(mobile_ready=True))
        without_mobile = prospect.score_prospect(self.base(mobile_ready=False))
        self.assertEqual(without_mobile - with_mobile, icp.POINTS["site_non_mobile"])

    def test_un_sans_site_ne_marque_pas_les_points_site(self):
        scored = prospect.score_prospect(self.base(website=""))
        # secteur 30 + taille 15 + recente 10 + email 15 + decideur 5, ni téléphone ni points de site
        self.assertEqual(scored, 30 + 15 + 10 + 15 + 5)

    def test_un_copyright_recent_ne_bonus_pas(self):
        recent = date.today().year
        self.assertEqual(
            prospect.score_prospect(self.base(copyright_year=recent)),
            prospect.score_prospect(self.base(copyright_year=None)),
        )

    def test_le_score_est_borne_au_plafond_de_la_config(self):
        self.assertLessEqual(prospect.score_prospect(self.base()), icp.SCORE_CEILING)


class DueFollowupsTest(unittest.TestCase):
    def rows(self, scope="prospects"):
        first = "email_1" if scope == "prospects" else "linkedin_message"
        return [
            {"Id": 1, "name": "Alice", "status": "à contacter", "next_action_at": "", "relances": 0,
             "score": 80, first: "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 2, "name": "Bruno", "status": "email envoyé" if scope == "prospects" else "message envoyé",
             "next_action_at": "2026-01-01", "relances": 0, "score": 60, first: "premier",
             "relance_1": "r1", "relance_2": "r2"},
            {"Id": 3, "name": "Chloe", "status": "email envoyé" if scope == "prospects" else "message envoyé",
             "next_action_at": "2099-01-01", "relances": 0, "score": 90, first: "premier",
             "relance_1": "r1", "relance_2": "r2"},
            {"Id": 4, "name": "David", "status": "relance 1", "next_action_at": "2026-01-02", "relances": 1,
             "score": 70, first: "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 5, "name": "Emma", "status": "relance 2", "next_action_at": "", "relances": 2,
             "score": 50, first: "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 6, "name": "Farid", "status": "a répondu", "next_action_at": "", "relances": 0,
             "score": 95, first: "premier", "relance_1": "r1", "relance_2": "r2"},
        ]

    def test_les_prospects_suivent_la_meme_mecanique_que_le_reseau(self):
        for scope in ("reseau", "prospects"):
            with self.subTest(scope=scope):
                due = followup.due(self.rows(scope), scope, today=date(2026, 1, 10))
                self.assertEqual(due[0]["name"], "David")  # relance 1 échue, en tête
                self.assertEqual(due[0]["message"], "r2")
                names = {row["name"] for row in due}
                self.assertNotIn("Emma", names)  # 2e relance faite : on arrête
                self.assertNotIn("Farid", names)  # a répondu
                self.assertNotIn("Chloe", names)  # échéance future

    def test_premier_message_pour_un_prospect_frais(self):
        due = {row["name"]: row for row in followup.due(self.rows(), "prospects", today=date(2026, 1, 10))}
        self.assertEqual(due["Alice"]["message"], "premier")
        self.assertEqual(due["Alice"]["libelle"], "premier email")

    def test_un_prospect_frais_utilise_email_1_pas_le_message_linkedin(self):
        rows = [{"Id": 1, "name": "Alice", "status": "à contacter", "next_action_at": "", "relances": 0,
                 "score": 80, "email_1": "EMAIL", "linkedin_message": "LINKEDIN",
                 "relance_1": "r1", "relance_2": "r2"}]
        self.assertEqual(followup.due(rows, "prospects", today=date(2026, 1, 10))[0]["message"], "EMAIL")

    def test_les_jours_viennent_de_la_config(self):
        steps = icp.followup_steps("prospects")
        self.assertEqual(steps["à contacter"]["jours"], 4)
        self.assertEqual(steps["email envoyé"]["jours"], 6)
        self.assertEqual(steps["relance 1"]["jours"], 0)  # dernière relance : plus de date


class PayloadsTest(unittest.TestCase):
    def test_le_premier_envoi_programme_la_relance_a_j_plus_4(self):
        rows = [{"Id": 7, "status": "à contacter", "relances": 0}]
        payload = followup.payloads(rows, "prospects", today=date(2026, 1, 10))[0]
        self.assertEqual(payload["status"], "relance 1")
        self.assertEqual(payload["next_action_at"], "2026-01-14")
        self.assertEqual(payload["relances"], 1)

    def test_la_derniere_relance_ne_programme_rien(self):
        rows = [{"Id": 8, "status": "relance 1", "relances": 1}]
        payload = followup.payloads(rows, "prospects", today=date(2026, 1, 10))[0]
        self.assertEqual(payload["status"], "relance 2")
        self.assertEqual(payload["next_action_at"], "")

    def test_un_relances_vide_ou_illisible_ne_casse_rien(self):
        rows = [{"Id": 9, "status": "à contacter", "relances": ""}]
        self.assertEqual(followup.payloads(rows, "prospects", today=date(2026, 1, 10))[0]["relances"], 1)
        rows = [{"Id": 10, "status": "à contacter", "relances": "beaucoup"}]
        self.assertEqual(followup.payloads(rows, "prospects", today=date(2026, 1, 10))[0]["relances"], 1)


class LocalSchemaTest(unittest.TestCase):
    def test_les_colonnes_de_pilotage_sont_creees_et_migrees(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "t.db"
            conn = sqlite3.connect(db)
            # Table à l'ancienne version : sans next_action_at ni relances
            conn.execute("CREATE TABLE network (linkedin_url, name, PRIMARY KEY (linkedin_url))")
            conn.execute("INSERT INTO network VALUES ('https://x', 'Alice')")
            conn.commit()
            conn.close()

            followup.local_schema(db, "network", "linkedin_url", ["linkedin_url", "name", "score"])

            conn = sqlite3.connect(db)
            columns = {row[1] for row in conn.execute("PRAGMA table_info(network)")}
            kept = conn.execute("SELECT name FROM network").fetchone()[0]
            conn.close()
            self.assertLessEqual({"next_action_at", "relances", "status", "notes"}, columns)
            self.assertEqual(kept, "Alice")  # données intactes

    def test_la_table_des_prospects_gagne_les_colonnes_de_relance(self):
        with tempfile.TemporaryDirectory() as tmp:
            db = Path(tmp) / "p.db"
            followup.local_schema(db, "prospects", "siren", prospect.COLUMNS)
            conn = sqlite3.connect(db)
            columns = {row[1] for row in conn.execute("PRAGMA table_info(prospects)")}
            conn.close()
            self.assertLessEqual(set(icp.FOLLOWUP_COLUMNS) | {"status", "notes"}, columns)


class BotFormatTest(unittest.TestCase):
    def test_format_echappe_le_html_et_mentionne_le_scope(self):
        import telegram_bot

        rows = followup.due([{
            "Id": 1, "name": "Tom & <b>", "status": "à contacter", "next_action_at": "", "relances": 0,
            "score": 70, "email_1": "Bonjour & bienvenue", "relance_1": "r1", "relance_2": "r2",
        }], "prospects", today=date(2026, 1, 10))
        text = telegram_bot.format_followups(rows, 5, "prospects")
        self.assertIn("&amp;", text)
        self.assertNotIn("<b>Tom & <b>", text)
        self.assertIn("prospects à froid", text)
        self.assertIn("/envoye prospects 1", text)
        self.assertLess(len(text), 4000)

    def test_aucune_relance_propose_une_piste(self):
        import telegram_bot

        self.assertIn("/prospects", telegram_bot.format_followups([], 5, "prospects"))
        self.assertIn("/reseau", telegram_bot.format_followups([], 5, "reseau"))


if __name__ == "__main__":
    unittest.main(verbosity=2)