"""Données communes des villes utilisées par les sources d'offres."""
from typing import TypedDict


class CityMetadata(TypedDict, total=False):
    france_travail_code: str
    jobintree_postal_code: str
    interim_coordinates: tuple[str, str]


CITY_DATA: dict[str, CityMetadata] = {
    "nice": {
        "france_travail_code": "06088",
        "jobintree_postal_code": "06000",
        "interim_coordinates": ("43.7102", "7.2620"),
    },
    "toulon": {
        "france_travail_code": "83137",
        "jobintree_postal_code": "83000",
        "interim_coordinates": ("43.1242", "5.9280"),
    },
    "pons": {
        "france_travail_code": "17283",
        "interim_coordinates": ("45.5786", "-0.5481"),
    },
    "saintes": {
        "france_travail_code": "17415",
        "jobintree_postal_code": "17100",
        "interim_coordinates": ("45.7460", "-0.6317"),
    },
    "cognac": {"france_travail_code": "16102"},
    "paris": {"france_travail_code": "75056"},
    "lyon": {"france_travail_code": "69123"},
    "marseille": {"france_travail_code": "13055"},
    "bordeaux": {"france_travail_code": "33063"},
    "toulouse": {"france_travail_code": "31555"},
    "nantes": {"france_travail_code": "44109"},
    "cannes": {"jobintree_postal_code": "06400"},
    "antibes": {"jobintree_postal_code": "06600"},
    "grasse": {"jobintree_postal_code": "06130"},
    "menton": {"jobintree_postal_code": "06500"},
    "cagnes-sur-mer": {"jobintree_postal_code": "06800"},
    "valbonne": {"jobintree_postal_code": "06560"},
    "biot": {"jobintree_postal_code": "06410"},
    "mougins": {"jobintree_postal_code": "06250"},
    "mandelieu-la-napoule": {"jobintree_postal_code": "06210"},
    "vence": {"jobintree_postal_code": "06140"},
    "hyeres": {"jobintree_postal_code": "83400"},
    "frejus": {"jobintree_postal_code": "83600"},
}

FRANCE_TRAVAIL_CITY_CODES = {
    city: data["france_travail_code"]
    for city, data in CITY_DATA.items()
    if "france_travail_code" in data
}

JOBINTREE_POSTAL_CODES = {
    city: data["jobintree_postal_code"]
    for city, data in CITY_DATA.items()
    if "jobintree_postal_code" in data
}

CITY_DEPARTMENT_TERMS = {
    "nice": ("nice", "sophia", "valbonne", "cannes", "antibes", "cagnes", "grasse", "menton"),
    "toulon": ("toulon", "hyeres", "seyne", "frejus"),
    "saintes": ("pons", "saintes", "rochelle"),
}
