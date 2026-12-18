"""Tests pour l'interface web locale (web.py) et ses endpoints."""
import json
import sqlite3
import tempfile
import unittest
from datetime import date, timedelta
from pathlib import Path
from unittest.mock import patch

import geo
import web
import web_push


class WebLogicTest(unittest.TestCase):
    def setUp(self):
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test_prospects.db"
        
        # Initialise une base de test
        conn = sqlite3.connect(self.db_path)
        conn.execute("""
            CREATE TABLE prospects (
                siren TEXT PRIMARY KEY,
                name TEXT,
                score INTEGER,
                sector TEXT,
                city TEXT,
                status TEXT DEFAULT 'à contacter',
                notes TEXT DEFAULT '',
                relances INTEGER DEFAULT 0,
                next_action_at TEXT DEFAULT NULL,
                updated_at TEXT DEFAULT NULL
            )
        """)
        conn.execute("""
            INSERT INTO prospects (siren, name, score, sector, city, status)
            VALUES ('123456789', 'Acme Studio', 80, 'Agence de design', 'Nice', 'à contacter')
        """)
        conn.commit()
        conn.close()

    def tearDown(self):
        self.tmp_dir.cleanup()

    def test_get_prospects(self):
        with patch.object(web, "PROSPECTS_DB", self.db_path):
            prospects = web.get_prospects()
            self.assertEqual(len(prospects), 1)
            self.assertEqual(prospects[0]["name"], "Acme Studio")
            self.assertEqual(prospects[0]["score"], 80)
            self.assertIsNone(prospects[0].get("active_offer"))

    def test_get_prospects_matches_active_offer(self):
        with patch.object(web, "PROSPECTS_DB", self.db_path):
            sample_offer = [{
                "title": "Lead UI Designer",
                "url": "https://example.com/job/acme",
                "source": "LinkedIn",
                "company": "Acme Studio",
                "location": "Nice",
                "remote": "partial",
                "rate": "600 €",
                "score": 95,
                "contract": "freelance",
                "metier": "UI/UX design",
            }]
            web.store_offers(sample_offer)
            prospects = web.get_prospects()
            self.assertEqual(len(prospects), 1)
            self.assertIsNotNone(prospects[0]["active_offer"])
            self.assertEqual(prospects[0]["active_offer"]["title"], "Lead UI Designer")
            self.assertEqual(prospects[0]["active_offer"]["url"], "https://example.com/job/acme")

    def test_update_prospect_status_and_notes(self):
        with patch.object(web, "PROSPECTS_DB", self.db_path):
            ok = web.update_prospect("123456789", status="rendez-vous", notes="Contact téléphonique positif")
            self.assertTrue(ok)
            
            prospects = web.get_prospects()
            self.assertEqual(prospects[0]["status"], "rendez-vous")
            self.assertEqual(prospects[0]["notes"], "Contact téléphonique positif")

    def test_prospect_mark_sent(self):
        with patch.object(web, "PROSPECTS_DB", self.db_path):
            res = web.prospect_mark_sent("123456789")
            self.assertNotIn("error", res)
            self.assertEqual(res["status"], "email envoyé")
            self.assertEqual(res["relances"], 1)
            
            expected_date = (date.today() + timedelta(days=4)).isoformat()
            self.assertEqual(res["next_action_at"], expected_date)

    def test_config_payload(self):
        payload = web.config_payload()
        self.assertIn("city", payload)
        self.assertIn("metiers", payload)
        self.assertIn("types", payload)

    def test_auto_scrape_runs_twice_daily(self):
        last_run = 100000.0
        interval = web.AUTO_SCRAPE_INTERVAL_SECONDS
        self.assertFalse(web._auto_scrape_due(last_run, last_run + interval - 1))
        self.assertTrue(web._auto_scrape_due(last_run, last_run + interval))

    def test_new_offers_before_storage_only_returns_unseen_urls(self):
        sample_offers = [
            {"url": "https://example.com/job/new", "title": "New role"},
            {"url": "https://example.com/job/new", "title": "Duplicate result"},
        ]
        with patch.object(web, "PROSPECTS_DB", self.db_path):
            unseen = web._new_offers_before_storage(sample_offers)
            self.assertEqual(len(unseen), 1)
            self.assertEqual(unseen[0]["title"], "New role")

            web.store_offers(sample_offers)
            self.assertEqual(web._new_offers_before_storage(sample_offers), [])

    def test_auto_alert_candidates_include_offers_first_seen_since_last_run(self):
        recent = {"url": "https://example.com/job/recent", "title": "Recent role"}
        old = {"url": "https://example.com/job/old", "title": "Old role"}
        since_ts = (web.datetime.now() - web.timedelta(hours=1)).timestamp()
        with patch.object(web, "PROSPECTS_DB", self.db_path):
            web.store_offers([recent, old])
            conn = web.get_db(self.db_path)
            try:
                conn.execute(
                    "UPDATE offers SET first_seen_at = ? WHERE url = ?",
                    ((web.datetime.now() - web.timedelta(minutes=30)).isoformat(timespec="seconds"), recent["url"]),
                )
                conn.execute(
                    "UPDATE offers SET first_seen_at = ? WHERE url = ?",
                    ((web.datetime.now() - web.timedelta(hours=2)).isoformat(timespec="seconds"), old["url"]),
                )
                conn.commit()
            finally:
                conn.close()

            candidates = web._offers_first_seen_since([recent, old], since_ts)

        self.assertEqual(candidates, [recent])

    def test_push_alert_filter_reuses_enabled_alert_criteria(self):
        matching = {
            "url": "https://example.com/job/designer",
            "title": "Product Designer",
            "company": "Acme",
            "location": "Nice",
            "contract": "freelance",
            "score": 90,
        }
        offers = [
            matching,
            {**matching, "url": "https://example.com/job/developer", "title": "Developer"},
            {**matching, "url": "https://example.com/job/paris", "location": "Paris"},
        ]
        alert = {
            "id": "designer-nice",
            "name": "Designer Nice",
            "query": "designer",
            "city": "Nice",
            "radius": "exact",
            "contracts": ["freelance"],
            "min_score": 80,
            "frequency": "instant",
            "enabled": True,
        }

        self.assertEqual(
            web._filter_new_offers_by_active_alerts(offers, [alert]),
            [matching],
        )
        self.assertEqual(
            web._filter_new_offers_by_active_alerts(offers, [{**alert, "enabled": False}]),
            [],
        )
        self.assertEqual(
            web._filter_new_offers_by_active_alerts_python(offers, [alert]),
            [matching],
        )

    def test_company_sync_registers_geo_sql_function(self):
        db_path = Path(self.tmp_dir.name) / "company_sync.db"
        conn = sqlite3.connect(db_path)
        conn.execute("""
            CREATE TABLE prospects (
                siren TEXT PRIMARY KEY, name TEXT, score INTEGER, sector TEXT, naf TEXT,
                size TEXT, size_code TEXT, city TEXT, departement TEXT, address TEXT,
                created TEXT, age_years INTEGER, decision_makers TEXT, status TEXT,
                updated_at TEXT
            )
        """)
        geo.register_geo_functions(conn)
        conn.execute("CREATE INDEX idx_prospects_geo_city ON prospects(geo_normalize(city))")
        conn.execute("""
            CREATE TABLE offers (
                company TEXT, location TEXT, city TEXT, score INTEGER, status TEXT
            )
        """)
        conn.execute(
            "INSERT INTO offers VALUES ('Acme Labs', 'Nice', 'Nice', 90, 'nouveau')"
        )
        conn.commit()
        conn.close()
        company = {
            "siren": "123456789",
            "name": "Acme Labs",
            "score": 55,
            "sector": "Tech",
            "naf": "6201Z",
            "size": "10–19 sal.",
            "size_code": "11",
            "city": "Nice",
            "departement": "06",
            "address": "Nice",
            "created": "2020-01-01",
            "age_years": 6,
            "decision_makers": "—",
            "status": "à contacter",
        }

        with patch.object(web.company_sync, "lookup_company_insee", return_value=company):
            self.assertEqual(web.company_sync.sync_companies_from_offers(db_path), 1)

    def test_web_push_subscription_storage_and_vapid_key(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with (
                patch.object(web_push, "PRIVATE_KEY_FILE", Path(temp_dir) / "private.pem"),
                patch.object(web_push, "SUBSCRIPTIONS_FILE", Path(temp_dir) / "subscriptions.json"),
            ):
                subscription = {
                    "endpoint": "https://fcm.googleapis.com/fcm/send/test",
                    "keys": {"p256dh": "public-key", "auth": "auth-secret"},
                }
                web_push.save_subscription(subscription)
                public_key = web_push.get_public_key()
                self.assertEqual(web_push.get_public_key(), public_key)
                self.assertEqual(len(public_key), 87)

                with patch("pywebpush.webpush") as send_push:
                    result = web_push.send_notification({"title": "Test"})
                self.assertEqual(result["sent"], 1)
                send_push.assert_called_once()

                self.assertTrue(web_push.remove_subscription(subscription["endpoint"]))
                self.assertFalse(web_push.remove_subscription(subscription["endpoint"]))

    def test_web_push_rejects_untrusted_endpoint(self):
        with self.assertRaises(ValueError):
            web_push.save_subscription({
                "endpoint": "https://example.com/push",
                "keys": {"p256dh": "public-key", "auth": "auth-secret"},
            })

    def test_offers_storage_and_update(self):
        with patch.object(web, "PROSPECTS_DB", self.db_path):
            sample_offers = [
                {
                    "title": "Product Designer UI/UX",
                    "url": "https://example.com/job/1",
                    "source": "Free-Work",
                    "company": "Klanik",
                    "location": "Sophia Antipolis",
                    "remote": "partial",
                    "rate": "TJM 500 €",
                    "score": 90,
                    "contract": "freelance",
                    "metier": "UI/UX design",
                },
                {
                    "title": "Community Manager / Social Media",
                    "url": "https://example.com/job/2",
                    "source": "Indeed",
                    "company": "Agence Azur",
                    "location": "Nice",
                    "remote": "full",
                    "rate": "38 k€/an",
                    "score": 85,
                    "contract": "cdi",
                    "metier": "Stratégie social media",
                }
            ]
            saved = web.store_offers(sample_offers)
            self.assertEqual(saved, 2)

            # Lecture sans filtre
            stored = web.get_stored_offers()
            self.assertEqual(len(stored), 2)
            self.assertEqual(stored[0]["company"], "Klanik")
            self.assertEqual(stored[0]["status"], "nouveau")

            # Filtre par contrat
            freelances = web.get_stored_offers(contract="freelance")
            self.assertEqual(len(freelances), 1)
            self.assertEqual(freelances[0]["company"], "Klanik")

            # Filtre par métier (enrichi en ROME Communication (E1103) au stockage)
            socials = web.get_stored_offers(metier="Communication")
            self.assertEqual(len(socials), 1)
            self.assertEqual(socials[0]["company"], "Agence Azur")

            # Mise à jour du statut et notes
            ok = web.update_offer("https://example.com/job/1", status="postulé", notes="Candidature envoyée au BM")
            self.assertTrue(ok)

            updated = web.get_stored_offers(status="postulé")
            self.assertEqual(len(updated), 1)
            self.assertEqual(updated[0]["notes"], "Candidature envoyée au BM")

            # Upsert préserve le statut
            web.store_offers([sample_offers[0]])
            preserved = web.get_stored_offers(status="postulé")
            self.assertEqual(len(preserved), 1)
            self.assertEqual(preserved[0]["status"], "postulé")
            self.assertEqual(preserved[0]["notes"], "Candidature envoyée au BM")

    def test_extract_requirements_and_quota_guard(self):
        import missions
        import scraper_guard

        reqs = missions.extract_requirements({
            "title": "Product Designer Senior H/F",
            "details": "Master design, Figma, Design System, Anglais courant, Permis B obligatoire, CQP ASA.",
            "required_years": 5,
        })
        self.assertIn("Master", reqs["education"])
        self.assertIn("CQP ASA", reqs["certifications"])
        self.assertIn("Permis B", reqs["certifications"])
        self.assertEqual(reqs["experience_req"], "5+ ans d'exp.")
        self.assertIn("Figma", reqs["skills_req"])

        self.assertEqual(
            missions.extract_requirements({"title": "Chargé de com", "details": "Expérience exigée : 2 an(s) minimum"})["experience_req"],
            "2+ ans d'exp.",
        )
        pl_reqs = missions.extract_requirements({
            "title": "Chauffeur SPL H/F",
            "details": "Permis CE obligatoire, FIMO/FCO à jour, véhiculé.",
        })
        self.assertIn("Permis CE", pl_reqs["certifications"])
        self.assertIn("FIMO / FCO", pl_reqs["certifications"])
        self.assertNotIn("Permis B", pl_reqs["certifications"])
        self.assertEqual(
            missions.extract_requirements({"title": "Designer", "details": "Vous justifiez de 3 à 5 ans d'expérience"})["experience_req"],
            "3–5 ans d'exp.",
        )
        self.assertEqual(
            missions.extract_requirements({"title": "Vendeur", "details": "Débutant accepté, formation assurée"})["experience_req"],
            "Débutant accepté",
        )

        quota_path = Path(self.tmp_dir.name) / "quota.json"
        guard = scraper_guard.ScrapingQuotaGuard(quota_path=quota_path)
        self.assertTrue(guard.can_scrape("daily_nice", monthly_limit=2))
        guard.record_request("daily_nice")
        guard.record_request("daily_nice")
        self.assertFalse(guard.can_scrape("daily_nice", monthly_limit=2))

    def test_rescore_offers_from_profile(self):
        import recommendations

        with patch.object(web, "PROSPECTS_DB", self.db_path), patch.object(recommendations, "PROSPECTS_DB", self.db_path), patch.object(web, "_COMPANY_DOMAIN_FILE", self.db_path.parent / "domains.json"):
            web.store_offers([
                {
                    "title": "Designer UI/UX",
                    "url": "https://example.com/job/profile-1",
                    "source": "Indeed",
                    "company": "TestCorp",
                    "location": "Nice",
                    "score": 60,
                    "contract": "cdi",
                    "education": "Bac+5 / Master",
                    "certifications": "Permis B",
                    "skills_req": "Figma, Anglais",
                }
            ])
            updated = recommendations.rescore_offers_from_profile({
                "education_level": "bac_5",
                "diplomas": [],
                "licenses": ["Permis B"],
                "languages": ["Français", "Anglais"],
                "skills": ["Figma"],
                "certifications": [],
                "has_portfolio": True,
                "excluded_keywords": [],
            })
            self.assertEqual(updated, 1)
            offers = web.get_stored_offers()
            self.assertGreater(offers[0]["score"], 60)

    def test_glassdoor_enrichment_and_cloudflare_guard(self):
        import missions
        import offer_enrichment

        sample_html = (
            '{"listingId":123456,"payPeriod":"YEARLY","ageInDays":2,'
            '"descriptionSnippet":"<p>Poste UI/UX Designer avec Figma et Anglais.</p>",'
            '"attributes":[{"key":"C1","value":"CDI"},{"key":"C2","value":"Figma"}]}'
        )
        meta = missions._extract_glassdoor_meta(sample_html)
        self.assertIn("123456", meta)
        self.assertIn("Figma", meta["123456"]["description"])

        mission = missions._glassdoor_mission({
            "title": "UI/UX Designer H/F",
            "url": "https://www.glassdoor.fr/job-listing/test.htm?jl=123456",
            "company": "Studio",
            "location": "Nice",
            "salary": "40 k €",
            "age": "2j",
            "text": "Studio Nice 40 k €",
            "attrs": [],
            "pay_period": "YEARLY",
            "age_days": 2,
            "description": "Conception UI/UX avec Figma et Design System.",
        }, "cdi")
        self.assertIn("Figma", mission["details_snippet"])
        self.assertIn("Figma", mission["skills_req"])

        class _CfSession:
            def get(self, *args, **kwargs):
                class _Resp:
                    status_code = 200
                    ok = True
                    text = "<!doctype html><html><head><title>Security | Glassdoor</title></head><body>Just a moment...</body></html>"
                return _Resp()

        self.assertEqual(
            offer_enrichment.fetch_offer_details("https://www.glassdoor.fr/job-listing/x.htm", session=_CfSession()),
            {},
        )

    def test_turso_http_adapter_and_local_fallback(self):
        import os
        import sqlite3
        from unittest import mock
        import storage

        with tempfile.TemporaryDirectory() as tmp:
            local_db = Path(tmp) / "test.db"
            with mock.patch.dict(os.environ, {"TURSO_DATABASE_URL": "", "TURSO_AUTH_TOKEN": ""}):
                self.assertFalse(storage.is_turso_enabled())
                conn = storage.connect(local_db)
                self.assertIsInstance(conn, sqlite3.Connection)
                conn.close()

            with mock.patch.dict(os.environ, {
                "TURSO_DATABASE_URL": "libsql://demo-org.turso.io",
                "TURSO_AUTH_TOKEN": "tok-123",
            }):
                self.assertTrue(storage.is_turso_enabled())
                conn = storage.connect(local_db)
                self.assertIsInstance(conn, storage.TursoConnection)
                conn.row_factory = sqlite3.Row

                with mock.patch.object(storage, "_turso_session") as sess_mock:
                    resp = mock.MagicMock()
                    resp.ok = True
                    resp.json.return_value = {
                        "results": [
                            {
                                "type": "ok",
                                "response": {
                                    "type": "execute",
                                    "result": {
                                        "cols": [{"name": "id"}, {"name": "title"}],
                                        "rows": [[{"type": "integer", "value": "42"}, {"type": "text", "value": "Designer"}]],
                                        "affected_row_count": 0,
                                        "last_insert_rowid": None,
                                    },
                                },
                            },
                            {"type": "ok", "response": {"type": "close"}},
                        ]
                    }
                    sess_mock.return_value.post.return_value = resp
                    row = conn.execute("SELECT id, title FROM offers WHERE id = ?", (42,)).fetchone()
                    self.assertEqual(row["id"], 42)
                    self.assertEqual(row["title"], "Designer")
                    self.assertEqual(dict(row), {"id": 42, "title": "Designer"})

    def test_source_isolation_and_health_tracking(self):
        import missions

        def broken_source(_kind, _city):
            raise RuntimeError("boom 503")

        def ok_source(_kind, _city):
            return [missions._mission("Product Designer H/F", "https://example.com/pd-1", "TestSrc", company="Acme", location="Nice", remote="full")]

        with tempfile.TemporaryDirectory() as tmp:
            import scraper_guard
            old_data_dir = missions.storage.DATA_DIR
            old_guard = missions.source_health_guard
            missions.storage.DATA_DIR = Path(tmp)
            missions.source_health_guard = scraper_guard.SourceHealthGuard(health_file=Path(tmp) / "source_health.json")
            missions._SOURCES_HEALTH.clear()
            try:
                old_sources = missions.SOURCES
                missions.SOURCES = [broken_source, ok_source]
                try:
                    offers = missions.search_missions("cdi", "Nice")
                finally:
                    missions.SOURCES = old_sources
                self.assertEqual(len(offers), 1)
                health = missions.get_sources_health()
                self.assertEqual(health["broken_source"]["status"], "error")
                self.assertIn("boom 503", health["broken_source"]["error"])
                self.assertEqual(health["ok_source"]["status"], "ok")
                self.assertEqual(health["ok_source"]["offers_count"], 1)
            finally:
                missions.storage.DATA_DIR = old_data_dir
                missions.source_health_guard = old_guard

    def test_hellowork_jsonld_and_indeed_taxonomy_enrichment(self):
        import missions
        import offer_enrichment

        ld = {
            "@context": "https://schema.org",
            "@type": "JobPosting",
            "description": "<p>Missions principales du poste de Product Designer sur notre plateforme SaaS.</p>",
            "qualifications": "<p>Master design, Figma maîtrisé.</p>",
            "skills": ["Figma", "Design System", "UX Research"],
            "experienceRequirements": {"@type": "OccupationalExperienceRequirements", "monthsOfExperience": 24},
        }
        html_doc = f'<html><head><script type="application/ld+json">{json.dumps(ld)}</script></head><body></body></html>'

        class _HwSession:
            def get(self, *args, **kwargs):
                class _Resp:
                    status_code = 200
                    ok = True
                    text = html_doc
                return _Resp()

        res = offer_enrichment.fetch_offer_details("https://www.hellowork.com/fr-fr/emplois/999.html", title="Product Designer", session=_HwSession())
        self.assertIn("Profil recherché", res["details_snippet"])
        self.assertIn("Figma", res["skills_req"])
        self.assertEqual(res["experience_req"], "2+ ans d'exp.")

        indeed_m = missions._indeed_mission({
            "displayTitle": "Chauffeur SPL H/F",
            "jobkey": "abc123",
            "company": "Transports Sud",
            "formattedLocation": "Nice",
            "snippet": "Livraisons régionales.",
            "taxonomyAttributes": [{"attributes": [{"label": "Permis CE"}]}],
            "benefits": ["Mutuelle"],
            "urgentlyHiring": True,
            "companyRating": 4.2,
            "companyReviewCount": 18,
        }, "cdi")
        self.assertIn("Permis CE", indeed_m["certifications"])
        self.assertIn("Recrutement urgent", indeed_m["details_snippet"])
        self.assertIn("4.2/5", indeed_m["details_snippet"])

        mj_m = missions._meteojob_mission({
            "title": "Graphiste Print & Web H/F",
            "url": {"jobOffer": "/fr/offre/123"},
            "company": {"name": "Studio Sud"},
            "locations": [{"name": "Nice"}],
            "contractTypes": ["CDI"],
            "description": "<p>Création de supports visuels et maquettes.</p>",
            "profileDescription": "<p>Master design, permis B souhaité.</p>",
            "skills": ["PHOTOSHOP", "ILLUSTRATOR"],
            "drivingLicence": True,
        }, "cdi")
        self.assertIn("Création de supports visuels", mj_m["details_snippet"])
        self.assertIn("Photoshop", mj_m["skills_req"])
        self.assertIn("Permis B", mj_m["certifications"])

    def test_expired_offer_detection(self):
        import offer_enrichment
        class _Resp:
            def __init__(self, status_code=200, url="", text=""):
                self.status_code = status_code
                self.ok = 200 <= status_code < 400
                self.url = url
                self.text = text
                self.headers = {"Content-Type": "text/html; charset=utf-8"}

        class _Sess:
            def __init__(self, resp):
                self._resp = resp

            def get(self, *_args, **_kwargs):
                return self._resp

        # 1. Redirection HelloWork vers page de recherche -> expiré
        r1 = offer_enrichment.fetch_offer_details(
            "https://www.hellowork.com/fr-fr/emplois/123.html",
            session=_Sess(_Resp(200, "https://www.hellowork.com/fr-fr/emploi/recherche.html", "<html></html>")),
        )
        self.assertTrue(r1.get("expired"))

        # 2. JSON-LD validThrough dépassé -> expiré
        html_vt = '<html><head><script type="application/ld+json">{"@type":"JobPosting","validThrough":"2020-01-01","description":"Longue description valide de plus de cent vingt caractères pour tester la détection de date expirée sur la fiche."}</script></head><body><main>Offre</main></body></html>'
        r2 = offer_enrichment.fetch_offer_details(
            "https://www.hellowork.com/fr-fr/emplois/456.html",
            session=_Sess(_Resp(200, "https://www.hellowork.com/fr-fr/emplois/456.html", html_vt)),
        )
        self.assertTrue(r2.get("expired"))

        # 3. Bannière DOM "Cette offre a expiré" même si JSON-LD a une description >= 120 chars
        html_banner = '<html><head><script type="application/ld+json">{"@type":"JobPosting","description":"Longue description valide de plus de cent vingt caractères toujours présente dans le script JSON-LD de la page."}</script></head><body><main><div class="alert">Cette offre a expiré</div></main></body></html>'
        r3 = offer_enrichment.fetch_offer_details(
            "https://www.hellowork.com/fr-fr/emplois/789.html",
            session=_Sess(_Resp(200, "https://www.hellowork.com/fr-fr/emplois/789.html", html_banner)),
        )
        self.assertTrue(r3.get("expired"))

    def test_aggregators_and_new_ats_sources(self):
        import os
        from unittest.mock import patch
        from sources import aggregators, career_sites

        class _JsonResp:
            def __init__(self, payload):
                self._payload = payload

            def json(self):
                return self._payload

        with patch.dict(os.environ, {"ADZUNA_APP_ID": "id1", "ADZUNA_APP_KEY": "key1", "SERPAPI_API_KEY": "serp1", "JOOBLE_API_KEY": ""}):
            with patch.object(
                aggregators,
                "_get",
                side_effect=[
                    _JsonResp({"results": [{"title": "UI/UX Designer H/F", "redirect_url": "https://adzuna/1", "company": {"display_name": "Acme"}, "location": {"display_name": "Nice"}, "description": "CDI Figma", "salary_min": 40000, "salary_max": 45000, "created": "2026-12-01T10:00:00Z"}]}),
                    _JsonResp({"results": []}),
                    _JsonResp({"jobs_results": [{"title": "Product Designer", "company_name": "Beta", "location": "Nice", "via": "via Glassdoor", "description": "Design System", "apply_options": [{"link": "https://glassdoor/2"}], "detected_extensions": {"work_from_home": True, "salary": "45k"}}]}),
                ],
            ):
                jobs = aggregators.aggregator_jobs("local", "Nice")
                self.assertEqual(len(jobs), 2)
                self.assertEqual(jobs[0]["source"], "Adzuna")
                self.assertEqual(jobs[1]["source"], "Google Jobs (Glassdoor)")
                self.assertEqual(jobs[1]["remote"], "full")

        with patch.object(
            career_sites,
            "_post_json",
            return_value=_JsonResp({"results": [{"title": "Dev Python", "shortcode": "ABC1", "location": {"city": "Nice"}, "workplace": "hybrid", "type": "Full-time", "published": "2026-12-01"}]}),
        ):
            wk = career_sites._fetch_workable("acme", "Acme", "Nice", "local")
            self.assertEqual(len(wk), 1)
            self.assertEqual(wk[0]["source"], "Carrière (Workable)")
            self.assertEqual(wk[0]["remote"], "partial")

        with patch.object(
            career_sites,
            "_get",
            side_effect=[
                _JsonResp({"jobs": [{"title": "Data Analyst", "jobUrl": "https://jobs.ashbyhq.com/acme/1", "location": "Nice", "employmentType": "FullTime", "isRemote": True, "publishedAt": "2026-12-01", "descriptionPlain": "SQL"}]}),
                _JsonResp({"offers": [{"title": "QA Engineer", "careers_url": "https://acme.recruitee.com/o/qa", "city": "Nice", "remote": False, "hybrid": True, "published_at": "2026-12-01", "description": "<p>Tests</p>"}]}),
            ],
        ):
            ash = career_sites._fetch_ashby("acme", "Acme", "Nice", "local")
            rec = career_sites._fetch_recruitee("acme", "Acme", "Nice", "local")
            self.assertEqual(ash[0]["source"], "Carrière (Ashby)")
            self.assertEqual(rec[0]["source"], "Carrière (Recruitee)")

    def test_mall_portals_and_benefits_extraction(self):
        from unittest.mock import patch
        import offer_enrichment
        from sources import regional_boards

        req = offer_enrichment.extract_requirements(
            {"title": "Préparateur CACES 3 H/F", "details": "Figma, Python, Tickets restaurant, mutuelle, 13e mois, travail de nuit, CACES R489."}
        )
        self.assertIn("Figma", req["skills_req"])
        self.assertIn("Python", req["skills_req"])
        self.assertNotIn("Tickets restaurant", req["skills_req"])
        self.assertIn("CACES R489", req["certifications"])

        html_mall = '<html><body><a href="/recrutement/wycon_adjointe_vendeuse">14 août 2026 - CDD Adjointe-Vendeuse 25H/35H(H/F)</a></body></html>'

        class _R:
            text = html_mall

        with patch.object(regional_boards, "_get", return_value=_R()):
            ne = regional_boards.nice_etoile("local", "Nice")
            self.assertEqual(len(ne), 1)
            self.assertEqual(ne[0]["source"], "Nice Étoile")
            self.assertEqual(ne[0]["company"], "Wycon")
            self.assertEqual(ne[0]["contract"], "cdd")


if __name__ == "__main__":
    unittest.main()

