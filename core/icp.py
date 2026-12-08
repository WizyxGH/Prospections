"""ICP et règles de priorisation, lus depuis config/icp.yaml.

Un seul endroit décrit « qui contacter, dans quel ordre, avec quel rythme » :
le fichier de configuration. Ce module se contente de le lire, de vérifier
qu'il est complet, et d'exposer des structures stables pour le reste du code.

Le fichier peut être déplacé avec la variable d'environnement ICP_CONFIG.
"""
import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import yaml

CONFIG_PATH = Path(os.getenv("ICP_CONFIG", "config/icp.yaml"))

_REQUIRED = {
    "offre": ("metier", "cible_geographique"),
    "scoring_prospect": ("plafond", "multiplicateur_secteur", "multiplicateur_taille", "points"),
    "relances": ("colonnes_pilotage", "reseau", "prospects", "statuts_fermes"),
}
_REQUIRED_POINTS = (
    "entreprise_recente_max_ans", "entreprise_recente", "email", "telephone", "decideur",
    "site_web", "site_non_mobile", "site_non_https", "copyright_ancien_ans", "copyright_ancien",
)
_REQUIRED_STEPS = ("premier", "relance_1", "relance_2")


def load(path: Optional[Path] = None) -> dict:
    """Charge la configuration et échoue explicitement si une clé attendue manque."""
    path = Path(path or CONFIG_PATH)
    if not path.exists():
        raise SystemExit(
            f"Configuration ICP introuvable : {path.resolve()}\n"
            "Le fichier config/icp.yaml est nécessaire au scoring et aux relances. "
            "Récupère-le depuis le dépôt ou renseigne ICP_CONFIG avec son chemin."
        )
    try:
        config = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    except yaml.YAMLError as error:
        raise SystemExit(f"Configuration ICP illisible ({path}) : {error}")

    for section, keys in _REQUIRED.items():
        missing = [key for key in keys if key not in (config.get(section) or {})]
        if missing:
            raise SystemExit(f"config/icp.yaml incomplet — « {section} » : il manque {', '.join(missing)}")
    missing = [key for key in _REQUIRED_POINTS if key not in config["scoring_prospect"]["points"]]
    if missing:
        raise SystemExit(f"config/icp.yaml incomplet — « scoring_prospect.points » : il manque {', '.join(missing)}")
    for scope in ("reseau", "prospects"):
        missing = [key for key in _REQUIRED_STEPS if key not in config["relances"][scope]]
        if missing:
            raise SystemExit(
                f"config/icp.yaml incomplet — « relances.{scope} » : il manque {', '.join(missing)}"
            )
    for naf in config.get("secteurs") or {}:
        if not {"libelle", "poids"} <= set(config["secteurs"][naf]):
            raise SystemExit(f"config/icp.yaml — secteur {naf} : il faut « libelle » et « poids »")
    for code in config.get("tailles") or {}:
        if not {"libelle", "points"} <= set(config["tailles"][code]):
            raise SystemExit(f"config/icp.yaml — taille {code} : il faut « libelle » et « points »")
    return config


CONFIG = load()

# Code NAF -> (libellé, poids), et tranche INSEE -> (libellé, points) : structures utilisées partout.
SECTORS: Dict[str, Tuple[str, int]] = {
    naf: (entry["libelle"], int(entry["poids"])) for naf, entry in (CONFIG.get("secteurs") or {}).items()
}
SIZES: Dict[str, Tuple[str, int]] = {
    code: (entry["libelle"], int(entry["points"])) for code, entry in (CONFIG.get("tailles") or {}).items()
}

SCORING = CONFIG["scoring_prospect"]
POINTS = SCORING["points"]
SCORE_CEILING = int(SCORING["plafond"])

# Les deux pipelines de relance partagent la même mécanique ; seuls le statut, la colonne
# de message et le libellé diffèrent entre le réseau et les prospects à froid.
FOLLOWUP_COLUMNS: List[str] = list(CONFIG["relances"]["colonnes_pilotage"])
CLOSED_STATUSES = tuple(CONFIG["relances"]["statuts_fermes"])


def followup_steps(scope: str) -> Dict[str, dict]:
    """Étapes de relance d'un scope ('reseau' ou 'prospects'), indexées par statut."""
    steps = CONFIG["relances"][scope]
    return {steps[key]["statut"]: {**steps[key], "etape": key} for key in _REQUIRED_STEPS}