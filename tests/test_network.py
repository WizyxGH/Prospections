"""Tests du tri du réseau LinkedIn (network.py).

Lancement : .venv/Scripts/python.exe -m pytest test_network.py   (ou le fichier directement)
"""
import tempfile
import unittest
from datetime import date
from pathlib import Path

import network


def contact(**overrides):
    base = {
        "name": "Alice Moreau", "first_name": "Alice", "url": "https://linkedin.com/in/alice",
        "company": "NiceTech", "title": "Directrice Marketing", "connected_on": "2018-06-01",
    }
    base.update(overrides)
    return base


def stats(messages=0, comments=0, reactions=0):
    return {"messages": messages, "comments": comments, "reactions": reactions, "last": None}


class ScoringTest(unittest.TestCase):
    def test_decideur_company_cible_donne_un_score_eleve(self):
        score = network.score_contact(contact(), stats())["score"]
        self.assertGreaterEqual(score, 50)

    def test_stagiaire_est_ecarte(self):
        scored = network.score_contact(contact(title="Stagiaire marketing"), stats())
        self.assertLess(scored["score"], network.score_contact(contact(title="Designer UX"), stats())["score"])

    def test_marque_agglutinante_detectee(self):
        # « tech » est collé au nom : la détection doit rester en sous-chaîne pour les entreprises
        self.assertFalse(network.score_company("NiceTech")["is_agency"])
        self.assertTrue(network.score_company("NiceTech")["needs_design"])

    def test_agence_reconnue(self):
        self.assertTrue(network.score_company("Agence Bleu Ciel")["is_agency"])

    def test_comptable_ne_prend_pas_une_agence(self):
        result = network.score_company("Cabinet comptable Dupont")
        self.assertFalse(result["is_agency"])
        self.assertFalse(result["needs_design"])

    def test_titre_court_ne_matche_pas_un_mot_au_hasard(self):
        # « ui » ne doit pas matcher « bruit », « guide », « build »
        self.assertFalse(network.has("responsable bruit et guides", "ui"))
        self.assertTrue(network.has("designer ui", "ui"))
        self.assertTrue(network.has("responsable produit", "responsable"))

    def test_titre_reellement_lu_et_non_remplace_par_le_nom(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp)
            (archive / "Connections.csv").write_text(
                "First Name,Last Name,URL,Company,Title,Connected On\n"
                "Alice,Moreau,https://linkedin.com/in/alice,NiceTech,Directrice Marketing,2018-06-01\n",
                encoding="utf-8",
            )
            loaded = network.load_connections(archive)
            self.assertEqual(loaded[0]["title"], "Directrice Marketing")


class SegmentTest(unittest.TestCase):
    def test_relation_existante(self):
        scored = network.score_contact(contact(), stats(messages=2))
        self.assertEqual(network.segment_of(scored, stats(messages=2)), network.RELANCE)

    def test_pair_sans_potentiel_client_demande_des_recommandations(self):
        scored = network.score_contact(
            contact(title="Illustrateur freelance", company="Atelier perso", connected_on="2026-01-05"), stats()
        )
        self.assertEqual(network.segment_of(scored, stats()), network.RECO)

    def test_decideur_sans_signal_entreprise_en_veille(self):
        scored = network.score_contact(
            contact(title="Directeur General", company="Cabinet comptable Dupont", connected_on="2026-01-05"), stats()
        )
        self.assertEqual(network.segment_of(scored, stats()), network.VEILLE)


class MessageTest(unittest.TestCase):
    def test_message_sous_300_caracteres_et_non_coupe(self):
        for segment in (network.RELANCE, network.RECO):
            message = network.build_message(contact(), segment)["linkedin_message"]
            self.assertLessEqual(len(message), 300)
            self.assertFalse(message.endswith("…"), "message tronqué : le texte doit finir sur une phrase")

    def test_raccourcissement_sur_frontiere_de_mot(self):
        self.assertEqual(network.fit("un " * 200, 300)[-1], "…")
        self.assertTrue(network.fit("Phrase une. Phrase deux.", 300).endswith("."))

    def test_message_adapte_au_segment(self):
        relance = network.build_message(contact(), network.RELANCE)["linkedin_message"]
        reco = network.build_message(contact(), network.RECO)["linkedin_message"]
        self.assertNotEqual(relance, reco)


class ImportTest(unittest.TestCase):
    def test_interactions_ignore_mes_propres_lignes(self):
        from unittest.mock import patch
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp)
            (archive / "Messages.csv").write_text(
                "Sender Name,Recipient,Date,Message\nFlorian,Bruno Petit,2024-04-05 10:12,Bonjour\n",
                encoding="utf-8",
            )
            with patch.object(network, "my_names", return_value={"florian"}):
                stats_index = network.interaction_index(archive)
            self.assertEqual(network.normalize("Bruno Petit"), list(stats_index)[0])
            self.assertEqual(stats_index["bruno petit"]["messages"], 1)

    def test_archives_sans_fichiers_optionnels(self):
        with tempfile.TemporaryDirectory() as tmp:
            archive = Path(tmp)
            (archive / "Connections.csv").write_text(
                "First Name,Last Name,URL,Company,Title,Connected On\n"
                "Alice,Moreau,https://linkedin.com/in/alice,NiceTech,Directrice Marketing,2018-06-01\n",
                encoding="utf-8",
            )
            # Évite d'écrire le profil de test dans network.db
            network.DB_PATH = archive / "test_network.db"
            try:
                contacts = network.run(archive, min_score=0, enrich_companies=0, workers=2)
                self.assertEqual(len(contacts), 1)
                self.assertEqual(contacts[0]["company"], "NiceTech")
            finally:
                network.DB_PATH = Path("network.db")

    def test_archive_vide_donne_une_erreur_claire(self):
        with tempfile.TemporaryDirectory() as tmp:
            with self.assertRaises(SystemExit):
                network.run(Path(tmp), min_score=0, enrich_companies=0, workers=2)


class BotTest(unittest.TestCase):
    def test_format_echappe_le_html_et_ne_deborde_pas(self):
        import telegram_bot

        contacts = [{
            "name": "Tom & Jerry <b>", "first_name": "Tom", "title": "Lead <dev>", "company": "A&B",
            "linkedin_url": "https://linkedin.com/in/tom?a=1&b=2", "score": 70, "segment": network.RELANCE,
            "why": "« Titre » & signaux", "linkedin_message": "Bonjour Tom & bienvenue",
        } for _ in range(20)]
        text = telegram_bot.format_network(contacts, 20)
        self.assertNotIn("<b>Tom", text.replace("<b>1.", ""))  # pas de balise injectée par la donnée
        self.assertIn("&amp;", text)
        self.assertLess(len(text), 4000)

    def test_aucun_contact_message_dactionnable(self):
        import telegram_bot

        self.assertIn("/reseau", telegram_bot.format_network([], 5))


class FollowupTest(unittest.TestCase):
    """La mécanique J+4 puis J+10, sans toucher au réseau."""

    def rows(self):
        return [
            {"Id": 1, "name": "Alice", "status": "à contacter", "next_action_at": "", "relances": 0,
             "score": 80, "linkedin_message": "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 2, "name": "Bruno", "status": "message envoyé", "next_action_at": "2026-01-01",
             "relances": 0, "score": 60, "linkedin_message": "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 3, "name": "Chloe", "status": "message envoyé", "next_action_at": "2099-01-01",
             "relances": 0, "score": 90, "linkedin_message": "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 4, "name": "David", "status": "relance 1", "next_action_at": "2026-01-02",
             "relances": 1, "score": 70, "linkedin_message": "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 5, "name": "Emma", "status": "relance 2", "next_action_at": "",
             "relances": 2, "score": 50, "linkedin_message": "premier", "relance_1": "r1", "relance_2": "r2"},
            {"Id": 6, "name": "Farid", "status": "a répondu", "next_action_at": "",
             "relances": 0, "score": 95, "linkedin_message": "premier", "relance_1": "r1", "relance_2": "r2"},
        ]

    def test_les_relances_en_retard_passent_en_tete(self):
        due = network.due_followups(self.rows(), today=date(2026, 1, 10))
        self.assertEqual(due[0]["name"], "David")  # relance 1 arrivée à échéance
        self.assertEqual(due[0]["message"], "r2")

    def test_les_statuts_fermes_ne_sont_jamais_relances(self):
        names = {row["name"] for row in network.due_followups(self.rows(), today=date(2026, 1, 10))}
        self.assertNotIn("Emma", names)  # relance 2 envoyée : on arrête
        self.assertNotIn("Farid", names)  # il a répondu

    def test_une_relance_programmee_dans_le_futur_nest_pas_due(self):
        names = {row["name"] for row in network.due_followups(self.rows(), today=date(2026, 1, 10))}
        self.assertNotIn("Chloe", names)

    def test_premier_message_pour_un_contact_frais(self):
        due = {row["name"]: row for row in network.due_followups(self.rows(), today=date(2026, 1, 10))}
        self.assertEqual(due["Alice"]["message"], "premier")

    def test_jours_de_relance(self):
        self.assertEqual(network.FOLLOWUP_STEPS["à contacter"][1], 4)
        self.assertEqual(network.FOLLOWUP_STEPS["message envoyé"][1], 6)
        self.assertEqual(network.FOLLOWUP_STEPS["relance 1"][1], 0)  # dernière relance : plus de dates


class AncienCollegueTest(unittest.TestCase):
    """Les collègues encore chez un ancien employeur (config/recherche.yaml) passent en tête."""

    def test_reconnu_quelle_que_soit_la_graphie(self):
        for company in ("Kosmos Digital", "KOSMOS DIGITAL SAS", "kosmos digital"):
            self.assertEqual(network.is_former_colleague(company), "Kosmos Digital", company)
        self.assertIsNone(network.is_former_colleague("Kosmos Bank"))
        self.assertIsNone(network.is_former_colleague(""))

    def test_toujours_en_relance_avec_un_message_dedie(self):
        colleague = contact(company="Kosmos Digital", title="Développeuse", connected_on="2026-08-01")
        scored = network.score_contact(colleague, stats())
        self.assertEqual(network.segment_of(scored, stats()), network.RELANCE)
        message = network.build_message(colleague, network.RELANCE)["linkedin_message"]
        self.assertIn("Kosmos Digital", message)
        self.assertLessEqual(len(message), 300)
        self.assertFalse(message.endswith("…"))


if __name__ == "__main__":
    unittest.main(verbosity=2)