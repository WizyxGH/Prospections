"""Tests du tri des offres par métier et par lieu (config/recherche.yaml + missions.py).

Lancement : .venv/Scripts/python.exe test_recherche.py
"""
import unittest

import missions
import recherche


def offer(title, location="Nice", remote="", details="", source="Indeed"):
    mission = missions._mission(title, "https://exemple.fr", source, location=location, remote=remote)
    mission["details"] = details
    return mission


def metier_of(title, scope="principale"):
    found = recherche.match(title, scope)
    return found.nom if found else None


class MetierTest(unittest.TestCase):
    def test_metiers_du_profil(self):
        self.assertEqual(metier_of("UX/UI Designer H/F"), "UI/UX design")
        self.assertEqual(metier_of("Product Designer"), "UI/UX design")
        self.assertEqual(metier_of("Copywriter freelance"), "Copywriting / UX writing")
        self.assertEqual(metier_of("UX Writer"), "Copywriting / UX writing")
        self.assertEqual(metier_of("Social Media Manager"), "Stratégie social media")
        self.assertEqual(metier_of("Chargé de stratégie réseaux sociaux"), "Stratégie social media")
        self.assertEqual(metier_of("Rédacteur web SEO"), "Rédaction")
        self.assertEqual(metier_of("Web Designer"), "UI/UX design (intitulé large)")

    def test_le_metier_le_plus_prioritaire_gagne(self):
        # « designer » et « ux ui » : c'est bien le métier à 30 points, pas l'intitulé large
        self.assertEqual(metier_of("Designer UX UI"), "UI/UX design")

    def test_metiers_ecartes(self):
        for title in ("Product Owner", "Graphiste print", "Motion designer", "FPGA Design Engineer",
                      "Développeur React", "Rédacteur en chef", "Comptable"):
            self.assertIsNone(metier_of(title), title)

    def test_contrats_et_seniorite_exclus(self):
        for title in ("Alternance UX designer", "Stage community manager", "Lead Product Designer",
                      "Head of Design", "CDD rédacteur web"):
            self.assertIsNone(metier_of(title), title)

    def test_community_manager_n_est_pas_un_poste_d_encadrement(self):
        self.assertEqual(metier_of("Community Manager"), "Stratégie social media")

    def test_vente_seulement_en_recherche_locale(self):
        self.assertIsNone(metier_of("Vendeur en boutique", "principale"))
        self.assertEqual(metier_of("Vendeur en boutique", "locale"), "Vente")

    def test_vente_hors_metiers_de_bouche(self):
        for title in ("Boucher vendeur H/F", "Vendeuse en boulangerie", "Vendeur pièces auto"):
            self.assertIsNone(metier_of(title, "locale"), title)

    def test_requetes_sans_doublon(self):
        queries = recherche.queries("principale")
        self.assertEqual(len(queries), len(set(queries)))
        self.assertNotIn("vendeur", queries)

    def test_score_poste_suit_la_config(self):
        mission = offer("Copywriter", remote="full")
        self.assertTrue(missions.is_relevant(mission))
        senior = offer("Copywriter senior", remote="full")
        missions.is_relevant(senior)
        self.assertGreater(missions.score_mission(mission, "Nice"), missions.score_mission(senior, "Nice"))


class LieuTest(unittest.TestCase):
    def test_nice_sur_place_hybride_ou_remote(self):
        self.assertTrue(missions.is_reachable(offer("x", "06000 Nice"), "Nice"))
        self.assertTrue(missions.is_reachable(offer("x", "Sophia Antipolis", remote="partial"), "Nice"))
        self.assertTrue(missions.is_reachable(offer("x", "Paris", remote="full"), "Nice"))

    def test_hors_zone_sur_place_ou_hybride_classique_ecarte(self):
        self.assertFalse(missions.is_reachable(offer("x", "Paris (75)"), "Nice"))
        self.assertFalse(missions.is_reachable(offer("x", "Lyon", remote="partial", details="2 jours de télétravail"), "Nice"))

    def test_hors_zone_presence_legere_acceptee(self):
        light = offer("x", "Paris", remote="partial", details="présence 2 jours par mois")
        self.assertTrue(missions.is_reachable(light, "Nice"))

    def test_communes_voisines(self):
        for place in ("Antibes", "Cannes (06)", "Villeneuve-Loubet", "Monaco"):
            self.assertTrue(missions.is_local(offer("x", place), "Nice"), place)
        self.assertFalse(missions.is_local(offer("x", "Marseille"), "Nice"))


class ConfigTest(unittest.TestCase):
    def test_motif_invalide_refuse_avec_message(self):
        with self.assertRaises(SystemExit) as error:
            recherche._compile(["(non fermé"], "test")
        self.assertIn("motif invalide", str(error.exception))

    def test_metier_desactive_ignore(self):
        names = [m.nom for m in recherche.METIERS]
        self.assertNotIn("Product Owner", names)

    def test_compact_local_queries(self):
        fast_qs = missions._compact_local_queries(True)
        full_qs = missions._compact_local_queries(False)
        self.assertEqual(fast_qs[0], "")
        self.assertEqual(full_qs[0], "")
        self.assertEqual(len(fast_qs), len(set(fast_qs)))
        self.assertEqual(len(full_qs), len(set(full_qs)))
        self.assertLessEqual(len(fast_qs), 15)
        self.assertLess(len(fast_qs), len(full_qs))
        for metier in recherche.metiers("locale"):
            if metier.requetes:
                self.assertIn(metier.requetes[0], fast_qs)
                self.assertIn(metier.requetes[0], full_qs)


if __name__ == "__main__":
    unittest.main(verbosity=2)
