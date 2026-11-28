"""Gestion de la géolocalisation et des rayons de recherche (Côte d'Azur / PACA / France).

Permet de convertir une recherche (ville + rayon) en clauses SQL optimisées
pour SQLite sans nécessiter d'extension spatiale SpatiaLite.
"""
from typing import List, Tuple

# Pôles géographiques et communes par rayon (en kilomètres réels autour du centre)
GEO_HUBS = {
    "nice": {
        "exact": ["nice", "06000", "06100", "06200", "06300"],
        "10": [
            "nice", "saint laurent", "saint-laurent", "cagnes", "villefranche",
            "beaulieu", "eze", "la gaude", "gaude", "saint-jeannet", "saint jeannet",
            "trinite", "carros", "06000", "06100", "06200", "06300"
        ],
        "25": [
            "nice", "saint laurent", "saint-laurent", "cagnes", "villeneuve-loubet",
            "villeneuve loubet", "antibes", "biot", "valbonne", "sophia", "vence",
            "vallauris", "mougins", "monaco", "carros", "trinite", "eze",
            "villefranche", "beaulieu", "la gaude", "gaude", "saint-jeannet", "saint jeannet",
            "cap-d-ail", "cap d ail", "beausoleil"
        ],
        "50": [
            "nice", "saint laurent", "saint-laurent", "cagnes", "villeneuve", "antibes",
            "biot", "valbonne", "sophia", "vence", "vallauris", "mougins", "cannes",
            "cannet", "mouans-sartoux", "mouans sartoux", "grasse", "peymeinade",
            "bar-sur-loup", "bar sur loup", "menton", "roquebrune", "mandelieu",
            "saint-cezaire", "saint cezaire", "monaco", "tourrettes", "pegomas", "06"
        ],
        "100": [
            "06", "83", "nice", "cannes", "antibes", "monaco", "toulon", "frejus",
            "draguignan", "saint-raphael", "hyeres", "var", "alpes-maritimes"
        ],
    },
    "sophia": {
        "exact": ["sophia", "valbonne", "biot"],
        "10": [
            "sophia", "valbonne", "biot", "antibes", "juan", "vallauris", "mougins",
            "cannes", "cannet", "villeneuve-loubet", "villeneuve loubet", "roquefort-les-pins",
            "mouans-sartoux", "mouans sartoux"
        ],
        "25": [
            "sophia", "valbonne", "biot", "antibes", "juan", "vallauris", "mougins",
            "cannes", "cannet", "villeneuve", "cagnes", "saint-laurent", "saint laurent",
            "grasse", "mandelieu", "vence", "nice", "la gaude", "gaude", "peymeinade", "bar-sur-loup"
        ],
        "50": [
            "06", "nice", "cannes", "antibes", "grasse", "monaco", "menton", "mandelieu", "frejus", "saint-raphael"
        ],
        "100": [
            "06", "83", "nice", "cannes", "antibes", "monaco", "toulon", "frejus", "draguignan", "saint-raphael"
        ],
    },
    "cannes": {
        "exact": ["cannes", "cannet", "mandelieu"],
        "10": ["cannes", "cannet", "mandelieu", "mougins", "vallauris", "antibes", "mouans-sartoux", "theoule"],
        "25": ["cannes", "mandelieu", "mougins", "vallauris", "antibes", "valbonne", "sophia", "biot", "grasse", "villeneuve", "cagnes", "saint-laurent", "peymeinade"],
        "50": ["06", "83", "nice", "monaco", "frejus", "saint-raphael", "menton"],
        "100": ["06", "83", "toulon", "nice", "draguignan"],
    },
    "pons": {
        "exact": ["pons", "17800"],
        "10": ["pons", "17800", "jazennes", "bougneau", "biron", "avilly", "marignac", "mosnac", "saint-leger", "saint léger", "fleac-sur-seugne"],
        "25": ["pons", "17800", "saintes", "17100", "cognac", "16100", "jonzac", "17500", "gemozac", "17260", "perignac", "archiac", "chateaubernard"],
        "50": ["pons", "17800", "saintes", "17100", "cognac", "16100", "jonzac", "17500", "royan", "17200", "angouleme", "angoulême", "16000", "rochefort", "17300", "barbezieux", "saujon", "saint-jean-d-angely"],
        "100": ["17", "16", "pons", "saintes", "cognac", "jonzac", "royan", "angouleme", "angoulême", "rochefort", "la rochelle", "17000", "niort", "bordeaux", "charente-maritime", "charente"],
    },
    "toulon": {
        "exact": ["toulon", "83000", "83100", "83200"],
        "10": ["toulon", "83000", "83100", "83200", "la seyne", "seyne-sur-mer", "la valette", "valette-du-var", "la garde", "ollioules", "six-fours", "le pradet", "le revest"],
        "25": ["toulon", "la seyne", "seyne-sur-mer", "la valette", "la garde", "ollioules", "six-fours", "le pradet", "hyeres", "hyères", "sanary", "bandol", "la crau", "sollies", "solliès", "cuers", "carqueiranne", "la farlede", "la farlède", "le beausset"],
        "50": ["toulon", "83", "hyeres", "hyères", "la seyne", "six-fours", "bandol", "sanary", "brignoles", "saint-cyr", "saint-maximin", "la ciotat", "aubagne", "var"],
        "100": ["83", "13", "06", "toulon", "hyeres", "hyères", "frejus", "fréjus", "saint-raphael", "draguignan", "marseille", "aix", "aubagne", "var"],
    },
}


def detect_hub(loc_clean: str) -> str:
    """Détecte le pôle géographique correspondant à la saisie utilisateur."""
    clean = (loc_clean or "").strip().lower()
    if any(k in clean for k in ("nice", "06000", "06100", "06200", "06300")):
        return "nice"
    if any(k in clean for k in ("toulon", "83000", "83100", "83200", "hyeres", "hyères", "la seyne")):
        return "toulon"
    if any(k in clean for k in ("sophia", "valbonne", "biot", "antibes", "vallauris")):
        return "sophia"
    if any(k in clean for k in ("cannes", "mandelieu", "cannet")):
        return "cannes"
    if any(k in clean for k in ("pons", "17800", "saintes", "jonzac")):
        return "pons"
    if "83" in clean or "var" in clean:
        return "toulon"
    if "06" in clean or "paca" in clean:
        return "nice"
    return ""


def build_geo_condition(loc: str, radius: str, is_prospect: bool = True) -> Tuple[str, List[str]]:
    """Construit les clauses SQL et paramètres pour le filtrage géographique précis."""
    loc_clean = loc.strip().lower()
    if not loc_clean or radius == "all":
        return "", []

    hub = detect_hub(loc_clean)
    clauses = []
    params = []

    if hub and radius in GEO_HUBS[hub]:
        terms = GEO_HUBS[hub][radius]
        city_terms = [t for t in terms if t not in ("06", "83", "var", "alpes-maritimes")]

        sub_clauses = []
        for t in city_terms:
            sub_clauses.append("city LIKE ?")
            params.append(f"%{t}%")
            if is_prospect:
                sub_clauses.append("address LIKE ?")
                params.append(f"%{t}%")

        if "06" in terms:
            if is_prospect:
                sub_clauses.append("(departement = '06' OR departement LIKE '%06%')")
            else:
                sub_clauses.append("(city LIKE '%sophia%' OR city LIKE '%nice%' OR city LIKE '%06%')")

        if "83" in terms:
            if is_prospect:
                sub_clauses.append("(departement = '83' OR departement LIKE '%83%')")
            else:
                sub_clauses.append("(city LIKE '%toulon%' OR city LIKE '%83%')")

        if sub_clauses:
            clauses.append(f"({' OR '.join(sub_clauses)})")
    else:
        # Recherche textuelle standard si la ville est hors pôles définis (ex: Paris, Lyon)
        if is_prospect:
            clauses.append("(city LIKE ? OR departement LIKE ? OR address LIKE ?)")
            pat = f"%{loc_clean}%"
            params.extend([pat, pat, pat])
        else:
            clauses.append("city LIKE ?")
            params.append(f"%{loc_clean}%")

    sql = " AND ".join(clauses)
    return sql, params
