import sys
import unittest
from pathlib import Path

CORE_DIR = str(Path(__file__).resolve().parent.parent / "core")
if CORE_DIR not in sys.path:
    sys.path.insert(0, CORE_DIR)

from core.company_sync import _company_group_alias_key
from core.text import fold_ascii


class TextUtilsTests(unittest.TestCase):
    def test_fold_ascii_removes_diacritics_and_lowercases(self):
        self.assertEqual(fold_ascii("École Côte d'Azur"), "ecole cote d'azur")

    def test_company_group_alias_key_removes_shared_legal_suffixes(self):
        folded = fold_ascii("Groupe Élan France")
        self.assertEqual(_company_group_alias_key(folded), "elan")


if __name__ == "__main__":
    unittest.main()
