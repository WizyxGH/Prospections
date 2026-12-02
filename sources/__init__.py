"""Modules dédiés par source d'offres d'emploi."""
from sources.browser_portals import browser_portals
from sources.france_travail import france_travail
from sources.jobspy_source import jobspy_local, jobspy_search
from sources.linkedin import linkedin_local, linkedin_search
from sources.regional_boards import (
    aeroport_nice,
    armonia_evenementiel,
    bluewater_yachting,
    crit_job,
    edrh_sud,
    emploi_boulangerie,
    extracadabra,
    hosco,
    nice_metropole,
    profilculture,
    sportyjob,
    talent_com,
)
from sources.wttj import welcome_to_the_jungle

__all__ = [
    "aeroport_nice",
    "armonia_evenementiel",
    "bluewater_yachting",
    "browser_portals",
    "crit_job",
    "edrh_sud",
    "emploi_boulangerie",
    "extracadabra",
    "france_travail",
    "hosco",
    "jobspy_local",
    "jobspy_search",
    "linkedin_local",
    "linkedin_search",
    "nice_metropole",
    "profilculture",
    "sportyjob",
    "talent_com",
    "welcome_to_the_jungle",
]
