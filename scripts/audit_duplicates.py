"""Détecte les doublons potentiels d'offres ayant le même titre et la même ville sous deux noms d'entreprise différents."""
from __future__ import annotations

import re
import sys
import unicodedata
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import storage  # noqa: E402


def _norm(s: str) -> str:
    return unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode("ascii").lower()


def _title_key(title: str) -> str:
    t = _norm(title)
    t = re.sub(r"\(\s*(?:h/f|f/h|h-f|f-h|m/f|f/m)\s*\)|\b(?:h/f|f/h|h-f|f-h|m/f|f/m)\b", " ", t)
    t = re.sub(r"\b(?:cdi|cdd|interim|freelance|stage|alternance)\b", " ", t)
    t = re.sub(r"[^a-z0-9]+", "", t)
    return t[:60]


def _loc_key(loc: str, city: str) -> str:
    words = [w for w in re.findall(r"[a-z]+", _norm(loc or city)) if w not in ("france", "cedex")]
    return words[0] if words else ""


def main() -> None:
    conn = storage.connect(storage.PROSPECTS_DB)
    rows = conn.execute(
        "SELECT title, company, location, city, source, summary FROM offers WHERE status NOT IN ('expiré','rejeté')"
    ).fetchall()
    buckets = defaultdict(list)
    for title, comp, loc, city, src, summ in rows:
        tk = _title_key(title or "")
        lk = _loc_key(loc or "", city or "")
        c = (comp or "").strip()
        if tk and lk and c:
            buckets[(tk, lk)].append((title, c, src, summ or ""))

    suspects = []
    for (tk, lk), items in buckets.items():
        comps = sorted({c for _, c, _, _ in items})
        if len(comps) > 1:
            suspects.append((len(items), lk, items[0][0], comps))

    suspects.sort(reverse=True)
    print(f"Groupes (titre + ville) avec noms d'entreprise distincts : {len(suspects)}")
    for cnt, lk, title, comps in suspects[:30]:
        print(f"  [{cnt}x | {lk}] {title} -> {', '.join(comps)}")


if __name__ == "__main__":
    main()
