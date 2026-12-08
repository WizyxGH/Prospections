import argparse
import csv
import sys
import time
from dataclasses import dataclass, asdict, fields
from pathlib import Path
from typing import List, Optional

_CORE_DIR = str(Path(__file__).resolve().parent / "core")
if _CORE_DIR not in sys.path:
    sys.path.insert(0, _CORE_DIR)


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
    # Champs structurés pour filtrer (interface locale) ; facultatifs pour l'historique existant
    metier: str = ""
    company: str = ""
    location: str = ""
    remote: str = ""  # "full", "partial" ou "" (sur place / non précisé)
    rate: str = ""
    published: str = ""
    education: str = ""
    certifications: str = ""
    experience_req: str = ""
    skills_req: str = ""
    details_snippet: str = ""
    logo_url: str = ""
    latitude: Optional[float] = None
    longitude: Optional[float] = None

    def to_row(self):
        return asdict(self)


def search_for_type(offer_type: str, city: str, limit: int = 15, full_remote_only: bool = False) -> List[Offer]:
    # Import tardif : missions.py importe Offer et USER_AGENT depuis ce module
    from missions import search_missions

    return search_missions(offer_type, city, limit, full_remote_only=full_remote_only)


def export_csv(offers: List[Offer], file_path: str):
    path = Path(file_path)
    fieldnames = [field.name for field in fields(Offer)]  # suit la dataclass, sans liste à maintenir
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
        print(f"\n{index}. [{offer.source}] score={offer.score}/100")
        print(f"   {offer.title}")
        print(f"   {offer.url}")
        if offer.summary:
            print(f"   {offer.summary}")


def run_watch(args):
    full_remote_only = getattr(args, "remote", None) == "full"
    while True:
        results = []
        if args.type in ("cdi", "both"):
            results.extend(search_for_type("cdi", args.city, args.limit, full_remote_only))
        if args.type in ("freelance", "both"):
            results.extend(search_for_type("freelance", args.city, args.limit, full_remote_only))

        if args.export:
            export_csv(results, args.export)
        else:
            print_results(results, f"Résultats {args.city} - {args.type}")

        print(f"\nProchaine vérification dans {args.interval} secondes...")
        time.sleep(args.interval)


def main():
    parser = argparse.ArgumentParser(description="Recherche des offres UI/UX Designer (freelance ou CDI)")
    parser.add_argument("--type", choices=["cdi", "freelance", "both"], default="freelance")
    parser.add_argument("--city", default="Nice")
    parser.add_argument("--remote", choices=["full"], help="Filtrer uniquement les offres full remote (ex. --remote full)")
    parser.add_argument("--limit", type=int, default=15)
    parser.add_argument("--export", help="Chemin du fichier CSV exporté")
    parser.add_argument("--watch", action="store_true", help="Relance la recherche automatiquement")
    parser.add_argument("--interval", type=int, default=1800, help="Intervalle de surveillance en secondes")
    args = parser.parse_args()

    full_remote_only = args.remote == "full"

    if args.watch:
        run_watch(args)
        return

    results = []
    if args.type in ("cdi", "both"):
        cdi_results = search_for_type("cdi", args.city, args.limit, full_remote_only)
        label = "Offres CDI UI/UX full remote (France)" if full_remote_only else f"Offres CDI UI/UX autour de {args.city}"
        print_results(cdi_results, label)
        results.extend(cdi_results)

    if args.type in ("freelance", "both"):
        freelance_results = search_for_type("freelance", args.city, args.limit, full_remote_only)
        label = "Missions freelance UI/UX full remote (France)" if full_remote_only else f"Missions freelance UI/UX autour de {args.city}"
        print_results(freelance_results, label)
        results.extend(freelance_results)

    if args.export:
        export_csv(results, args.export)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\nArrêt manuel du programme.")
        sys.exit(0)
