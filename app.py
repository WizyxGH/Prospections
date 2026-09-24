import argparse
import csv
import json
import re
import sys
import time
from dataclasses import dataclass, asdict
from datetime import datetime
from pathlib import Path
from typing import List, Optional


USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/126.0.0.0 Safari/537.36"
)


@dataclass
class Offer:
    title: str
    url: str
    source: str
    summary: str
    offer_type: str
    city: str
    score: int
    searched_at: str

    def to_row(self):
        return asdict(self)


def get_demo_offers(city: str, offer_type: str) -> List[dict]:
    examples = [
        {
            "title": "UI/UX Designer - Expérience utilisateur produit",
            "url": "https://example.com/demo/uiux-nice-cdi",
            "summary": "Mission design produit en CDI à Nice, Figma, design system, collaboration produit.",
            "source": "Demo dataset",
        },
        {
            "title": "Product Designer H/F - SaaS B2B",
            "url": "https://example.com/demo/product-designer-nice-cdi",
            "summary": "Poste UX/UI pour SaaS, prototypes, tests utilisateurs, design system.",
            "source": "Demo dataset",
        },
        {
            "title": "UX/UI Designer freelance - mission 3 mois",
            "url": "https://example.com/demo/freelance-nice-ux",
            "summary": "Mission freelance mobile/web pour refonte UX, architecture, wireframes et prototypes.",
            "source": "Demo dataset",
        },
        {
            "title": "UI Designer indépendant - interface e-commerce",
            "url": "https://example.com/demo/ui-designer-nice-freelance",
            "summary": "Freelance sur interface e-commerce, design system, A/B testing, amélioration conversion.",
            "source": "Demo dataset",
        },
    ]

    if offer_type == "cdi":
        filtered = [item for item in examples if "freelance" not in item["title"].lower()]
    elif offer_type == "freelance":
        filtered = [item for item in examples if "freelance" in item["title"].lower() or "indépendant" in item["title"].lower()]
    else:
        filtered = examples

    return filtered[:5]


def score_offer(title: str, summary: str, city: str, offer_type: str) -> int:
    text = f"{title} {summary}".lower()
    score = 0
    keywords = [
        "ui", "ux", "interface", "product designer", "product design", "design system",
        "wireframe", "prototype", "figma", "user experience", "design d'interaction",
        "webdesign", "mobile design"
    ]
    for keyword in keywords:
        if keyword in text:
            score += 2

    if city.lower() in text.lower() or "alpes-maritimes" in text.lower():
        score += 3
    if offer_type == "freelance":
        if any(word in text for word in ["freelance", "mission", "indépendant", "consultant", "consultante"]):
            score += 4
    else:
        if any(word in text for word in ["cdi", "emploi", "stage", "alternance", "poste", "full time"]):
            score += 4

    return score


def dedupe_offers(results: List[dict], city: str, offer_type: str) -> List[Offer]:
    unique: dict[str, Offer] = {}

    for item in results:
        title = re.sub(r"\s+", " ", item.get("title", "").strip())
        url = item.get("url", "").strip()
        summary = re.sub(r"\s+", " ", item.get("summary", "").strip())
        if not title or not url:
            continue

        key = url.lower()
        if key in unique:
            continue

        offer_score = score_offer(title, summary, city, offer_type)
        unique[key] = Offer(
            title=title,
            url=url,
            source=item.get("source", "Web"),
            summary=summary[:220],
            offer_type=offer_type,
            city=city,
            score=offer_score,
            searched_at=datetime.now().isoformat(timespec="seconds"),
        )

    return sorted(unique.values(), key=lambda o: o.score, reverse=True)


def search_for_type(offer_type: str, city: str, limit: int = 15, demo: bool = False) -> List[Offer]:
    all_results: List[dict] = []

    if demo:
        all_results = get_demo_offers(city, offer_type)
    else:
        from missions import search_missions

        return search_missions(offer_type, city, limit)

    offers = dedupe_offers(all_results, city, offer_type)
    return offers[:limit]


def export_csv(offers: List[Offer], file_path: str):
    path = Path(file_path)
    fieldnames = ["title", "url", "source", "summary", "offer_type", "city", "score", "searched_at"]
    with path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=fieldnames)
        writer.writeheader()
        for offer in offers:
            writer.writerow(offer.to_row())
    print(f"\nExport CSV : {path.resolve()}")


def print_results(offers: List[Offer], title: str):
    print(f"\n=== {title} ===")
    if not offers:
        print("Aucune opportunité détectée sur cette passe. Essaie avec une ville voisine ou change les mots-clés.")
        return

    for index, offer in enumerate(offers, start=1):
        print(f"\n{index}. [{offer.source}] score={offer.score}")
        print(f"   {offer.title}")
        print(f"   {offer.url}")
        if offer.summary:
            print(f"   {offer.summary}")


def run_watch(args):
    while True:
        results = []
        if args.type in ("cdi", "both"):
            results.extend(search_for_type("cdi", args.city, args.limit))
        if args.type in ("freelance", "both"):
            results.extend(search_for_type("freelance", args.city, args.limit))

        if args.export:
            export_csv(results, args.export)
        else:
            print_results(results, f"Résultats {args.city} - {args.type}")

        print(f"\nProchaine vérification dans {args.interval} secondes...")
        time.sleep(args.interval)


def main():
    parser = argparse.ArgumentParser(description="Recherche des offres UI/UX Designer autour de Nice")
    parser.add_argument("--type", choices=["cdi", "freelance", "both"], default="both")
    parser.add_argument("--city", default="Nice")
    parser.add_argument("--limit", type=int, default=15)
    parser.add_argument("--export", help="Chemin du fichier CSV exporté")
    parser.add_argument("--watch", action="store_true", help="Relance la recherche automatiquement")
    parser.add_argument("--interval", type=int, default=1800, help="Intervalle de surveillance en secondes")
    parser.add_argument("--demo", action="store_true", help="Utilise un jeu de données de démonstration pour valider le flux sans dépendre des sites publics")
    args = parser.parse_args()

    if args.watch:
        run_watch(args)
        return

    results = []
    if args.type in ("cdi", "both"):
        cdi_results = search_for_type("cdi", args.city, args.limit, demo=args.demo)
        print_results(cdi_results, f"Offres CDI UI/UX autour de {args.city}")
        results.extend(cdi_results)

    if args.type in ("freelance", "both"):
        freelance_results = search_for_type("freelance", args.city, args.limit, demo=args.demo)
        print_results(freelance_results, f"Missions freelance UI/UX autour de {args.city}")
        results.extend(freelance_results)

    if args.export:
        export_csv(results, args.export)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nArrêt manuel du programme.")
        sys.exit(0)
