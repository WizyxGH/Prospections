import unittest

from sources.apify_social import (
    build_low_cost_actor_input,
    parse_apify_items,
    parse_social_post,
    score_and_store_social_offers,
    search_social_offers,
)


class ApifySocialTests(unittest.TestCase):
    def test_instagram_hiring_post_extracted(self):
        item = {
            "shortCode": "Cx123Abc",
            "caption": (
                "🔥 On recrute un(e) vendeur(se) en CDI temps plein pour notre boutique de Nice !\n"
                "Envoyez votre CV à recrutement@boutiquenice.fr #recrutementnice #nice06"
            ),
            "ownerUsername": "boutiquenice",
            "ownerFullName": "Boutique Nice Centre",
            "locationName": "Nice, France",
            "timestamp": "2026-12-01T10:15:00.000Z",
        }
        offer = parse_social_post(item, platform="instagram")
        self.assertIsNotNone(offer)
        assert offer is not None
        self.assertEqual(offer["source"], "Instagram")
        self.assertEqual(offer["contract"], "cdi")
        self.assertEqual(offer["company"], "Boutique Nice Centre")
        self.assertEqual(offer["city"], "Nice")
        self.assertEqual(offer["published"], "2026-12-01")
        self.assertEqual(offer["url"], "https://www.instagram.com/p/Cx123Abc/")
        self.assertIn("recrutement@boutiquenice.fr", offer["details_snippet"])

    def test_tiktok_and_twitter_hiring_posts(self):
        tt_item = {
            "id": "740000111222",
            "text": "Nous recrutons un barista en CDD sur Nice Port ! Candidature en DM",
            "authorMeta": {"name": "cafeduport", "nickName": "Café du Port"},
            "createTimeISO": "2026-12-02T09:00:00Z",
        }
        tt_offer = parse_social_post(tt_item, platform="tiktok")
        self.assertIsNotNone(tt_offer)
        assert tt_offer is not None
        self.assertEqual(tt_offer["source"], "TikTok")
        self.assertEqual(tt_offer["contract"], "cdd")
        self.assertEqual(tt_offer["url"], "https://www.tiktok.com/@cafeduport/video/740000111222")

        x_item = {
            "id": "188888888",
            "full_text": "Poste à pourvoir : serveur(se) CDI 35h à Antibes !",
            "author": {"userName": "bistrot06", "name": "Le Bistrot 06"},
            "createdAt": "2026-12-03T12:00:00Z",
        }
        x_offer = parse_social_post(x_item, platform="x")
        self.assertIsNotNone(x_offer)
        assert x_offer is not None
        self.assertEqual(x_offer["source"], "X (Twitter)")
        self.assertEqual(x_offer["city"], "Antibes")
        self.assertEqual(x_offer["url"], "https://x.com/bistrot06/status/188888888")

    def test_filters_candidate_and_lifestyle_posts(self):
        candidate = {
            "shortCode": "Cand1",
            "caption": "Je cherche un emploi de vendeur sur Nice disponible immédiatement #nice06",
            "ownerUsername": "jean06",
        }
        lifestyle = {
            "shortCode": "Life1",
            "caption": "Magnifique coucher de soleil sur la Promenade des Anglais ! #nice06 #cotedazur",
            "ownerUsername": "nicevibes",
        }
        self.assertIsNone(parse_social_post(candidate, platform="instagram"))
        self.assertIsNone(parse_social_post(lifestyle, platform="instagram"))

        kooc_bao = {
            "id": "7712999888777",
            "text": "Kooc Bao Nice recrute ! Rejoignez notre équipe en salle ou en cuisine",
            "authorMeta": {"name": "koocbaonice", "nickName": "Kooc Bao Nice"},
        }
        kb_offer = parse_social_post(kooc_bao, platform="tiktok")
        self.assertIsNotNone(kb_offer)
        assert kb_offer is not None
        self.assertEqual(kb_offer["city"], "Nice")

    def test_search_and_dry_run_scoring(self):
        items = [
            {
                "shortCode": "A1",
                "caption": "On recrute un(e) barista sur Nice !",
                "ownerUsername": "coffee06",
            },
            {
                "shortCode": "A2",
                "caption": "Nous recrutons un(e) esthéticienne sur Cannes !",
                "ownerUsername": "spa06",
            },
        ]
        parsed = parse_apify_items(items, platform="instagram", default_city="Nice")
        self.assertEqual(len(parsed), 2)
        barista_hits = search_social_offers(parsed, query="barista", city="nice")
        self.assertEqual(len(barista_hits), 1)
        self.assertEqual(barista_hits[0]["company"], "coffee06")
        self.assertEqual(barista_hits[0]["social_handle"], "@coffee06")

        res = score_and_store_social_offers(barista_hits, dry_run=True)
        self.assertEqual(res["matched"], 1)
        self.assertEqual(res["stored"], 0)
        self.assertIn("score", res["offers"][0])

    def test_low_cost_actor_inputs(self):
        plat_ig, ig = build_low_cost_actor_input("instagram", limit=15, newer_than_days=7)
        self.assertEqual(plat_ig, "instagram")
        self.assertEqual(ig["resultsLimit"], 15)
        self.assertEqual(ig["onlyPostsNewerThan"], "7 days")
        self.assertLessEqual(len(ig["hashtags"]), 3)

        plat_tt, tt = build_low_cost_actor_input("tiktok", limit=12)
        self.assertEqual(plat_tt, "tiktok")
        self.assertEqual(tt["resultsPerPage"], 12)
        self.assertFalse(tt["shouldDownloadVideos"])
        self.assertFalse(tt["shouldDownloadCovers"])

        _, tt_q = build_low_cost_actor_input("tiktok", queries=["on recrute nice"], limit=10)
        self.assertEqual(tt_q["searchQueries"], ["on recrute nice"])
        self.assertNotIn("hashtags", tt_q)

    def test_auto_local_social_jobs_respects_disabled_flag(self):
        import os
        from sources.apify_social import auto_local_social_jobs

        prev = os.environ.get("APIFY_AUTO_COLLECT")
        prev_tok = os.environ.get("APIFY_TOKEN")
        try:
            os.environ["APIFY_AUTO_COLLECT"] = "0"
            self.assertEqual(auto_local_social_jobs("Nice"), [])
            os.environ["APIFY_AUTO_COLLECT"] = "1"
            os.environ["APIFY_TOKEN"] = "dummy"
            self.assertEqual(auto_local_social_jobs("Toulon"), [])
        finally:
            if prev is None:
                os.environ.pop("APIFY_AUTO_COLLECT", None)
            else:
                os.environ["APIFY_AUTO_COLLECT"] = prev
            if prev_tok is None:
                os.environ.pop("APIFY_TOKEN", None)
            else:
                os.environ["APIFY_TOKEN"] = prev_tok


if __name__ == "__main__":
    unittest.main()
