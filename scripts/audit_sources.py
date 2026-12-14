"""CLI d'audit des sources, vérification de pertinence et réparation quasi-automatique.

Exemples :
    python scripts/audit_sources.py --source emploi_boulangerie
    python scripts/audit_sources.py --all --city Nice --repair
    python scripts/audit_sources.py --all --repair --auto-fix-code
    python scripts/audit_sources.py --db-audit --city Nice
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / "core") not in sys.path:
    sys.path.insert(0, str(ROOT / "core"))

import source_auditor  # noqa: E402


def _print_summary(report: dict) -> None:
    s = report.get("summary") or {}
    print(
        f"Audit ({report.get('city', 'Nice')}) : "
        f"{s.get('total_sources', 0)} source(s) | "
        f"OK={s.get('ok', 0)} | Dégradées={s.get('degraded', 0)} | "
        f"Vides={s.get('empty', 0)} | Erreurs={s.get('errors', 0)} | "
        f"Offres={s.get('total_offers', 0)}"
    )
    print("-" * 88)
    for item in report.get("sources") or []:
        q = item.get("quality") or {}
        line = (
            f"{item['health_name']:32s} | {item['status']:13s} | "
            f"{item['offers_count']:4d} offres | {item['duration_s']:5.2f}s | "
            f"Qualité={q.get('quality_score', 0):3d}/100 Pertinence={q.get('relevance_score', 0):3d}/100"
        )
        print(line)
        diag = item.get("diagnosis") or {}
        if diag.get("repair_hint"):
            print(f"   -> {diag['repair_hint']}")
    if report.get("repairs"):
        print("-" * 88)
        print("Réparations effectuées :")
        for rep in report["repairs"]:
            print("  ", json.dumps(rep, ensure_ascii=False))


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit et réparation des sources Prospections")
    parser.add_argument("--source", default="", help="Source(s) à auditer, séparées par des virgules")
    parser.add_argument("--all", action="store_true", help="Auditer toutes les sources enregistrées")
    parser.add_argument("--city", default="Nice", help="Ville cible (défaut: Nice)")
    parser.add_argument("--timeout", type=float, default=25.0, help="Timeout par source en secondes")
    parser.add_argument("--repair", action="store_true", help="Activer la réparation auto (cooldowns + base SQLite)")
    parser.add_argument("--auto-fix-code", action="store_true", help="Appliquer les correctifs Python sûrs (imports manquants)")
    parser.add_argument("--db-audit", action="store_true", help="Auditer la pertinence des offres déjà en base")
    parser.add_argument("--db", default=str(ROOT / "prospects.db"), help="Chemin vers prospects.db")
    parser.add_argument("--json", action="store_true", help="Sortie JSON brute")
    args = parser.parse_args()

    if args.db_audit:
        res = source_auditor.audit_database_by_source(Path(args.db), city=args.city)
        if args.json:
            print(json.dumps(res, ensure_ascii=False, indent=2))
        else:
            print(f"Audit base ({res.get('total_offers', 0)} offres) :")
            for src, q in (res.get("sources") or {}).items():
                print(
                    f"  {src:28s} | {q['total']:5d} offres | "
                    f"Qualité={q['quality_score']:3d}/100 | Pertinence={q['relevance_score']:3d}/100 | "
                    f"Valides={q['valid_count']}"
                )
        return 0

    source_filter = [s.strip() for s in args.source.split(",") if s.strip()] if args.source else None
    if not source_filter and not args.all:
        parser.print_help()
        return 1

    report = source_auditor.audit_all_sources(
        city=args.city,
        source_filter=source_filter,
        timeout_s=args.timeout,
        repair=args.repair,
        auto_fix_code=args.auto_fix_code,
        db_path=Path(args.db),
    )
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        _print_summary(report)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
