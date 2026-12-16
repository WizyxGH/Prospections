import sqlite3
import unittest
from unittest.mock import patch

from geo import build_geo_condition, detect_hub


CITY_COORDINATES = {
    "nice": (43.7034, 7.2663),
    "antibes": (43.5804, 7.1251),
    "cannes": (43.5528, 7.0174),
    "valbonne": (43.6419, 7.0084),
}


def geocode_city(city):
    return CITY_COORDINATES.get(city)


class TestGeo(unittest.TestCase):
    def setUp(self):
        self.conn = sqlite3.connect(":memory:")
        self.conn.execute("CREATE TABLE prospects (city TEXT, address TEXT)")
        self.conn.executemany(
            "INSERT INTO prospects (city, address) VALUES (?, ?)",
            [("Nice", ""), ("Antibes", ""), ("Cannes", "")],
        )

    def tearDown(self):
        self.conn.close()

    def test_detect_hub(self):
        self.assertEqual(detect_hub("Nice"), "nice")
        self.assertEqual(detect_hub("06000"), "nice")
        self.assertEqual(detect_hub("Sophia Antipolis"), "sophia")
        self.assertEqual(detect_hub("Antibes"), "sophia")
        self.assertEqual(detect_hub("Cannes"), "cannes")
        self.assertEqual(detect_hub("Paris"), "")

    def test_build_geo_condition_all(self):
        sql, params = build_geo_condition("Nice", "all", conn=self.conn)
        self.assertEqual(sql, "")
        self.assertEqual(params, [])

    @patch("geo._geocode_city", side_effect=geocode_city)
    def test_exact_radius_matches_only_the_same_city_center(self, _geocode):
        sql, params = build_geo_condition("Nice", "exact", conn=self.conn)
        cities = {
            row[0]
            for row in self.conn.execute(
                f"SELECT city FROM prospects WHERE {sql}", params
            )
        }
        self.assertEqual(cities, {"Nice"})
        self.assertEqual(
            self.conn.execute("SELECT COUNT(*) FROM geo_city_rtree").fetchone()[0],
            3,
        )

    @patch("geo._geocode_city", side_effect=geocode_city)
    def test_radius_uses_exact_distance_after_rtree_bounds(self, _geocode):
        sql, params = build_geo_condition("Nice", "25", conn=self.conn)
        cities = {
            row[0]
            for row in self.conn.execute(
                f"SELECT city FROM prospects WHERE {sql}", params
            )
        }
        self.assertEqual(cities, {"Nice", "Antibes"})

    @patch("geo._geocode_city", side_effect=geocode_city)
    def test_city_filter_uses_the_normalized_city_index(self, _geocode):
        self.conn.executemany(
            "INSERT INTO prospects (city) VALUES (?)",
            [("Nice",)] * 10000,
        )
        sql, params = build_geo_condition("Nice", "25", conn=self.conn)
        plan = self.conn.execute(
            f"EXPLAIN QUERY PLAN SELECT city FROM prospects WHERE {sql}",
            params,
        ).fetchall()
        self.assertTrue(
            any("idx_prospects_geo_city" in row[3] for row in plan),
            plan,
        )

    @patch("geo._geocode_city", side_effect=geocode_city)
    def test_geocoding_results_are_cached(self, geocode):
        build_geo_condition("Nice", "10", conn=self.conn)
        geocode.reset_mock()
        build_geo_condition("Nice", "10", conn=self.conn)
        geocode.assert_not_called()

    @patch("geo._geocode_city", side_effect=geocode_city)
    def test_sophia_antipolis_uses_valbonne_commune_center(self, _geocode):
        self.conn.execute("INSERT INTO prospects (city) VALUES ('Sophia Antipolis')")
        sql, params = build_geo_condition(
            "Sophia Antipolis", "exact", conn=self.conn
        )
        cities = {
            row[0]
            for row in self.conn.execute(
                f"SELECT city FROM prospects WHERE {sql}", params
            )
        }
        self.assertEqual(cities, {"Sophia Antipolis"})

    def test_unknown_radius_is_rejected(self):
        with self.assertRaises(ValueError):
            build_geo_condition("Nice", "999", conn=self.conn)


class CertainAddressTests(unittest.TestCase):
    def setUp(self):
        from core import geo
        geo._CERTAIN_ADDR_CACHE.clear()

    def test_insee_unique_establishment_returns_address(self):
        from core import geo
        fake_insee = [{
            "nom_complet": "BANANA MOON",
            "matching_etablissements": [{
                "etat_administratif": "A",
                "libelle_commune": "NICE",
                "adresse": "12 RUE MASSENA 06000 NICE",
                "latitude": "43.6975",
                "longitude": "7.2692",
            }],
        }]
        with patch("core.company_sync._fetch_insee_results", return_value=fake_insee):
            res = geo.deduce_certain_address("Banana Moon", "06000 Nice")
        self.assertIsNotNone(res)
        self.assertEqual(res["address"], "12 RUE MASSENA 06000 NICE")
        self.assertEqual(res["source"], "insee")
        self.assertAlmostEqual(res["latitude"], 43.6975)

    def test_insee_multiple_establishments_returns_none(self):
        from core import geo
        fake_insee = [{
            "nom_complet": "BOULANGERIE TEST",
            "matching_etablissements": [
                {"etat_administratif": "A", "libelle_commune": "NICE", "adresse": "10 AVENUE JEAN MEDECIN 06000 NICE"},
                {"etat_administratif": "A", "libelle_commune": "NICE", "adresse": "45 RUE DE FRANCE 06000 NICE"},
            ],
        }]
        with patch("core.company_sync._fetch_insee_results", return_value=fake_insee), \
             patch("core.geo._osm_single_city_address", return_value=None):
            res = geo.deduce_certain_address("Boulangerie Test", "Nice")
        self.assertIsNone(res)

    def test_generic_or_intermediary_company_skipped(self):
        from core import geo
        self.assertIsNone(geo.deduce_certain_address("Non précisé", "Nice"))
        self.assertIsNone(geo.deduce_certain_address("Randstad", "Nice"))

    def test_normalize_french_address_reorders_trailing_number(self):
        from core import geo
        self.assertEqual(geo.normalize_french_address("Avenue Félix Faure 8, 06000 Nice"), "8 Avenue Félix Faure, 06000 Nice")
        self.assertEqual(geo.normalize_french_address("Rue Deudon 2, Nice"), "2 Rue Deudon, Nice")
        self.assertEqual(geo.normalize_french_address("Place du 8 Mai 1945, Nice"), "Place du 8 Mai 1945, Nice")
        self.assertEqual(geo.normalize_french_address("12 Avenue Jean Médecin, 06000 Nice"), "12 Avenue Jean Médecin, 06000 Nice")


if __name__ == "__main__":
    unittest.main()
