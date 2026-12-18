import importlib
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))


class _Response:
    ok = True
    status_code = 200

    def __init__(self, payload):
        self.payload = payload

    def json(self):
        return self.payload


class _Session:
    def __init__(self, payload):
        self.payload = payload
        self.calls = []

    def get(self, url, **kwargs):
        self.calls.append((url, kwargs))
        return _Response(self.payload)


class CityDataTests(unittest.TestCase):
    def test_france_travail_sources_use_the_shared_commune_code(self):
        france_travail = importlib.import_module("sources.france_travail")
        france_travail_apis = importlib.import_module("sources.france_travail_apis")

        offers_session = _Session({"resultats": []})
        with (
            patch.object(france_travail, "_ft_api_token", return_value="token"),
            patch.object(france_travail, "_http_session", return_value=offers_session),
        ):
            self.assertEqual(france_travail._ft_api_search("", "local", "Pons"), [])
        self.assertEqual(offers_session.calls[0][1]["params"]["commune"], "17283")

        companies_session = _Session({"items": []})
        with (
            patch.object(france_travail_apis, "_ft_oauth_token", return_value="token"),
            patch.object(france_travail_apis, "_http_session", return_value=companies_session),
        ):
            self.assertEqual(france_travail_apis.fetch_bonne_boite("Pons", jobs=("design",)), [])
        self.assertEqual(companies_session.calls[0][1]["params"]["citycode"], "17283")

    def test_aggregator_fallback_uses_configured_default_city(self):
        from core.recherche import DEFAULT_CITY
        from sources.aggregators import _normalize_city

        self.assertEqual(_normalize_city("France"), DEFAULT_CITY)
        self.assertEqual(_normalize_city(""), DEFAULT_CITY)

    def test_interim_sources_share_city_coordinates_and_department(self):
        from sources.interim import _interim_city_data

        self.assertEqual(_interim_city_data("Nice"), ("43.7102", "7.2620", "06"))
        self.assertIsNone(_interim_city_data("Paris"))

    def test_department_hints_resolve_to_shared_city_departments(self):
        from core.company_sync import _infer_departement

        self.assertEqual(_infer_departement("", "Cannes"), "06")
        self.assertEqual(_infer_departement("", "Frejus"), "83")
        self.assertEqual(_infer_departement("", "Pons"), "17")


if __name__ == "__main__":
    unittest.main()
