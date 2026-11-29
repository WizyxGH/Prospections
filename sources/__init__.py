"""Modules dédiés par source d'offres d'emploi."""
from sources.france_travail import france_travail
from sources.regional_boards import edrh_sud, hosco, nice_metropole, talent_com
from sources.wttj import welcome_to_the_jungle

__all__ = [
    "edrh_sud",
    "france_travail",
    "hosco",
    "nice_metropole",
    "talent_com",
    "welcome_to_the_jungle",
]
