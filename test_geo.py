import unittest
from geo import detect_hub, build_geo_condition

class TestGeo(unittest.TestCase):
    def test_detect_hub(self):
        self.assertEqual(detect_hub("Nice"), "nice")
        self.assertEqual(detect_hub("06000"), "nice")
        self.assertEqual(detect_hub("Sophia Antipolis"), "sophia")
        self.assertEqual(detect_hub("Antibes"), "sophia")
        self.assertEqual(detect_hub("Cannes"), "cannes")
        self.assertEqual(detect_hub("Paris"), "")

    def test_build_geo_condition_all(self):
        sql, params = build_geo_condition("Nice", "all")
        self.assertEqual(sql, "")
        self.assertEqual(params, [])

    def test_build_geo_condition_exact(self):
        sql, params = build_geo_condition("Nice", "exact", is_prospect=True)
        self.assertTrue("city LIKE ?" in sql)
        self.assertTrue("address LIKE ?" in sql)
        self.assertTrue(len(params) > 0)

    def test_build_geo_condition_network(self):
        sql, params = build_geo_condition("Sophia", "exact", is_prospect=False)
        self.assertTrue("city LIKE ?" in sql)
        self.assertFalse("address LIKE ?" in sql)

if __name__ == "__main__":
    unittest.main()

