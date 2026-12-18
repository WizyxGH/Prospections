import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from sources.jobintree import jobintree_search


HTML = """
<article class="card card-offer no-card-link col-sm-12">
  <h3 class="card-offer-title">
    <a href="https://www.jobintree.com/emplois/12345.html">Designer Produit H/F</a>
  </h3>
  <div class="card-offer-company-name">Studio Exemple</div>
  <ul>
    <li class="card-offer-chip card-offer-chip--location">
      <span class="card-offer-city">Nice</span>
      <span class="card-offer-department">06</span>
    </li>
    <li class="card-offer-chip">CDD</li>
    <li class="card-offer-chip card-offer-chip--remote">
      <span class="card-offer-remote-label">Télétravail</span>
    </li>
  </ul>
  <time datetime="2026-12-18"></time>
</article>
"""


class JobintreeSourceTests(unittest.TestCase):
    @patch("sources.jobintree._get")
    def test_parse_card(self, mock_get):
        mock_get.return_value = SimpleNamespace(text=HTML)

        offers = jobintree_search("cdd", "Nice", ["designer"], max_pages=1)

        self.assertEqual(len(offers), 1)
        self.assertEqual(mock_get.call_args.kwargs["params"]["l"], "06000")
        offer = offers[0]
        self.assertEqual(offer["source"], "Jobintree")
        self.assertEqual(offer["title"], "Designer Produit H/F")
        self.assertEqual(offer["company"], "Studio Exemple")
        self.assertEqual(offer["location"], "Nice (06)")
        self.assertEqual(offer["contract"], "cdd")
        self.assertEqual(offer["remote"], "full")
        self.assertEqual(offer["published"], "2026-12-18")


if __name__ == "__main__":
    unittest.main()
