import unittest

from core.text import fold_ascii


class TextUtilsTests(unittest.TestCase):
    def test_fold_ascii_removes_diacritics_and_lowercases(self):
        self.assertEqual(fold_ascii("École Côte d'Azur"), "ecole cote d'azur")


if __name__ == "__main__":
    unittest.main()
