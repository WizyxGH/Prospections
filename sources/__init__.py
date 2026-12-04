"""Modules dédiés par source d'offres d'emploi."""
from sources.browser_portals import browser_portals
from sources.france_travail import france_travail
from sources.france_travail_apis import enrich_offers_romeo, fetch_bonne_boite, predict_rome_batch, sync_bonne_boite_prospects
from sources.jobspy_source import jobspy_local, jobspy_search
from sources.linkedin import linkedin_local, linkedin_search
from sources.regional_boards import (
    aeroport_nice,
    aladom_jobs,
    armonia_evenementiel,
    bluewater_yachting,
    crit_job,
    edrh_sud,
    emploi_boulangerie,
    extracadabra,
    fashionjobs_jobs,
    hosco,
    nice_metropole,
    planetanim_jobs,
    profilculture,
    sportyjob,
    talent_com,
)
from sources.wttj import welcome_to_the_jungle

__all__ = [
    "aeroport_nice",
    "aladom_jobs",
    "armonia_evenementiel",
    "bluewater_yachting",
    "browser_portals",
    "crit_job",
    "edrh_sud",
    "emploi_boulangerie",
    "enrich_offers_romeo",
    "extracadabra",
    "fashionjobs_jobs",
    "fetch_bonne_boite",
    "france_travail",
    "hosco",
    "jobspy_local",
    "jobspy_search",
    "linkedin_local",
    "linkedin_search",
    "nice_metropole",
    "planetanim_jobs",
    "predict_rome_batch",
    "profilculture",
    "sportyjob",
    "sync_bonne_boite_prospects",
    "talent_com",
    "welcome_to_the_jungle",
]
