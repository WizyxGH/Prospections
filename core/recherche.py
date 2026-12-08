"""Métiers recherchés et règles de pertinence des offres, lus depuis config/recherche.yaml.

Un seul endroit décrit « cette offre me correspond-elle, et combien » : le fichier de
configuration. Ce module le lit, vérifie qu'il est complet et que chaque motif est une
expression régulière valide, puis expose des structures prêtes à l'emploi.

Le fichier peut être déplacé avec la variable d'environnement RECHERCHE_CONFIG.
"""
import os
import re
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional, Pattern, Tuple

import yaml

CONFIG_PATH = Path(os.getenv("RECHERCHE_CONFIG", "config/recherche.yaml"))
SCOPES = ("principale", "locale")
_REQUIRED_TOP = ("profil", "lieu", "titres_trop_seniors", "ignorer_pour_seniorite", "contrats_exclus", "metiers")
_REQUIRED_LIEU = {"ville_par_defaut": None, "zone_nice": None, "dans_la_zone": ("sur_place", "hybride", "full_remote"),
                  "hors_zone": ("full_remote", "hybride_presence_legere")}
_REQUIRED_METIER = ("nom", "points", "requetes", "titres", "recherches")


@dataclass(frozen=True)
class Metier:
    nom: str
    points: int
    requetes: Tuple[str, ...]
    titres: Pattern
    exclure: Optional[Pattern]
    recherches: Tuple[str, ...]

    def matches(self, title: str) -> bool:
        return bool(self.titres.search(title)) and not (self.exclure and self.exclure.search(title))


def _compile(patterns: List[str], where: str) -> Optional[Pattern]:
    """Réunit une liste de motifs en une seule regex ; erreur explicite si un motif est invalide."""
    patterns = [str(p) for p in patterns or [] if str(p).strip()]
    for pattern in patterns:
        try:
            re.compile(pattern)
        except re.error as error:
            raise SystemExit(f"config/recherche.yaml — {where} : motif invalide « {pattern} » ({error})")
    return re.compile("|".join(f"(?:{p})" for p in patterns), re.I) if patterns else None


def _compile_required(patterns: List[str], where: str) -> Pattern:
    compiled = _compile(patterns, where)
    if compiled is None:
        raise SystemExit(f"config/recherche.yaml — {where} : il faut au moins un motif")
    return compiled


def load(path: Optional[Path] = None) -> dict:
    path = Path(path or CONFIG_PATH)
    if not path.exists():
        raise SystemExit(
            f"Configuration de recherche introuvable : {path.resolve()}\n"
            "Le fichier config/recherche.yaml décrit les métiers recherchés. "
            "Récupère-le depuis le dépôt ou renseigne RECHERCHE_CONFIG avec son chemin."
        )
    try:
        config = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError as error:
        raise SystemExit(f"Configuration de recherche illisible ({path}) : {error}")

    missing = [key for key in _REQUIRED_TOP if key not in config]
    if missing:
        raise SystemExit(f"config/recherche.yaml incomplet : il manque {', '.join(missing)}")
    if "experience_max_ans" not in (config["profil"] or {}):
        raise SystemExit("config/recherche.yaml incomplet — « profil » : il manque experience_max_ans")
    for key, subkeys in _REQUIRED_LIEU.items():
        if key not in (config["lieu"] or {}):
            raise SystemExit(f"config/recherche.yaml incomplet — « lieu » : il manque {key}")
        missing = [sub for sub in subkeys or () if sub not in (config["lieu"][key] or {})]
        if missing:
            raise SystemExit(f"config/recherche.yaml incomplet — « lieu.{key} » : il manque {', '.join(missing)}")
    for index, metier in enumerate(config["metiers"] or [], start=1):
        name = metier.get("nom", f"n°{index}")
        missing = [key for key in _REQUIRED_METIER if key not in metier]
        if missing:
            raise SystemExit(f"config/recherche.yaml — métier « {name} » : il manque {', '.join(missing)}")
        unknown = set(metier["recherches"]) - set(SCOPES)
        if unknown:
            raise SystemExit(
                f"config/recherche.yaml — métier « {name} » : recherches inconnues {sorted(unknown)} "
                f"(valeurs possibles : {', '.join(SCOPES)})"
            )
    return config


CONFIG = load()
PROFILE = CONFIG["profil"]
MAX_YEARS = int(PROFILE["experience_max_ans"])
FORMER_EMPLOYERS: List[str] = [str(name) for name in PROFILE.get("anciens_employeurs") or []]
SEARCH_PITCH = str(PROFILE.get("recherche_en_une_phrase") or "ma prochaine mission ou mon prochain poste")
PLACE = CONFIG["lieu"]
DEFAULT_CITY = str(PLACE["ville_par_defaut"])
NICE_AREA = tuple(str(term).lower() for term in PLACE["zone_nice"])
IN_AREA = {mode: bool(value) for mode, value in PLACE["dans_la_zone"].items()}
OUT_OF_AREA = {mode: bool(value) for mode, value in PLACE["hors_zone"].items()}
TOO_SENIOR_TITLES = tuple(str(word).lower() for word in CONFIG["titres_trop_seniors"])
SENIORITY_IGNORED = _compile([re.escape(str(p)) for p in CONFIG["ignorer_pour_seniorite"]], "ignorer_pour_seniorite")
CONTRACT_EXCLUDED = _compile(CONFIG["contrats_exclus"], "contrats_exclus")
TITLE_ADJUSTMENTS: List[Tuple[Pattern, int]] = [
    (_compile_required([entry["motif"]], "ajustements_titre"), int(entry["points"]))
    for entry in CONFIG.get("ajustements_titre") or []
]
METIERS: List[Metier] = [
    Metier(
        nom=str(entry["nom"]),
        points=int(entry["points"]),
        requetes=tuple(str(q) for q in entry["requetes"]),
        titres=_compile_required(entry["titres"], f"métier « {entry['nom']} » / titres"),
        exclure=_compile(entry.get("exclure") or [], f"métier « {entry['nom']} » / exclure"),
        recherches=tuple(entry["recherches"]),
    )
    for entry in CONFIG["metiers"] if entry.get("actif", True)
]


def metiers(scope: str) -> List[Metier]:
    return [metier for metier in METIERS if scope in metier.recherches]


def queries(scope: str) -> List[str]:
    """Mots-clés envoyés aux sites, sans doublons, dans l'ordre de priorité des métiers."""
    return list(dict.fromkeys(q for metier in metiers(scope) for q in metier.requetes))


def is_too_senior(title: str) -> bool:
    cleaned = SENIORITY_IGNORED.sub(" ", title) if SENIORITY_IGNORED else title
    return any(word in f" {cleaned.lower()} " for word in TOO_SENIOR_TITLES)


def match(title: str, scope: str) -> Optional[Metier]:
    """Premier métier (par priorité) dont le titre correspond, hors contrats exclus et postes trop seniors."""
    if CONTRACT_EXCLUDED and CONTRACT_EXCLUDED.search(title):
        return None
    if is_too_senior(title):
        return None
    return next((metier for metier in metiers(scope) if metier.matches(title)), None)


def title_adjustment(title: str) -> int:
    return sum(points for pattern, points in TITLE_ADJUSTMENTS if pattern.search(title))
