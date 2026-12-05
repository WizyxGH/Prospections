"""Utilitaires HTTP (session keep-alive par thread) et helpers partagés des scrapers."""
import html
import re
import threading
from typing import Optional

import requests
from urllib3.util.retry import Retry

from app import USER_AGENT

HEADERS = {"User-Agent": USER_AGENT, "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8"}

_THREAD_LOCAL = threading.local()

YEARS_RE = re.compile(
    r"(\d{1,2})\s*(?:[-–à]\s*\d{1,2}\s*)?\+?\s*(?:an(?:\(s\)|s)?|ann[eé]es?|years?|yrs)(?=\s|$|[.,;:/-])"
    r"(?=[^.]{0,40}(?:expérience|experience|minimum|en design|in design|as a))",
    re.I,
)
_EXP_BEFORE_YEARS_RE = re.compile(
    r"exp[eé]rience[^.\n]{0,35}?(\d{1,2})\s*(?:[-–à]\s*\d{1,2}\s*)?\+?\s*(?:an(?:\(s\)|s)?|ann[eé]es?|years?|yrs)(?=\s|$|[.,;:/-])",
    re.I,
)

STAGE_LYCEE_RE = re.compile(r"\b(?:stage\s+(?:de\s+)?lyc[eé]e|stage\s+d['’]observation|lyc[eé]en(?:ne)?)\b", re.I)
STAGE_RE = re.compile(r"\b(?:stages?|stagiaires?|internship|intern)\b", re.I)
ALTERNANCE_RE = re.compile(r"\b(?:alternance|alternant|alternante|apprentissage|apprenti|apprentie|contrat\s*pro|professionnalisation)\b", re.I)
INTERIM_RE = re.compile(r"\b(?:int[ée]rim(?:aire)?|mission\s*temporaire|travail\s*temporaire)\b", re.I)
CDD_RE = re.compile(r"\b(?:cdd|durée\s*déterminée|duree\s*determinee)\b", re.I)
FRANCHISE_RE = re.compile(r"\b(?:franchis[eé]s?|franchise|devenir\s+franchis[eé]|ouvrir\s+(?:votre|son)\s+agence)\b", re.I)
ASSOCIE_RE = re.compile(r"\bassoci[eé](?:e|\(e\))?\b(?!\s*(?:au|à\s+la|aux)\s+)", re.I)
FONCTIONNAIRE_RE = re.compile(r"\bfonctionnaire\b|(?:titulaire|agent|attach[eé]|concours)\s+(?:de\s+la\s+)?fonction\s+publique\b", re.I)
SERVICE_CIVIQUE_RE = re.compile(r"\b(?:service\s+civique|volontariat\s+(?:en\s+)?service\s+civique|volontaire\s+service\s+civique)\b", re.I)
BENEVOLAT_RE = re.compile(r"\b(?:b[eé]n[eé]volat|b[eé]n[eé]vole|mission\s+b[eé]n[eé]vole)\b", re.I)
INDEPENDANT_RE = re.compile(
    r"\b(?:(?<!travail\s)(?<!esprit\s)ind[eé]pendant(?:e|s)?|auto[- ]?entrepreneur|micro[- ]?entreprise|"
    r"mandataire(?!\s+judiciaire)|agent\s*commercial|vdi|apporteur\s*d['’]affaires|"
    r"profession\s+lib[eé]rale|emploi\s+non\s+salari[eé]|"
    r"(?:statut|collaborat(?:eur|rice)|remplacement|exercice)\s+lib[eé]ral(?:e)?)\b",
    re.I,
)
FREELANCE_STRICT_RE = re.compile(r"\b(?:freelance|sous[- ]?traitance|portage\s*salarial)\b", re.I)
FREELANCE_RE = re.compile(
    r"\b(?:freelance|ind[eé]pendant|auto[- ]?entrepreneur|micro[- ]?entreprise|sous[- ]?traitance|"
    r"portage\s*salarial|franchis[eé]|agent\s*commercial|mandataire\s+immobilier|vdi|apporteur\s*d['’]affaires)\b",
    re.I,
)


def _http_session() -> requests.Session:
    """Session HTTP réutilisée par thread (keep-alive + pool TLS)."""
    sess = getattr(_THREAD_LOCAL, "session", None)
    if sess is None:
        sess = requests.Session()
        retry = Retry(
            total=2,
            backoff_factor=0.5,
            status_forcelist=(429, 500, 502, 503, 504),
            allowed_methods=frozenset({"GET", "POST"}),
            raise_on_status=False,
        )
        adapter = requests.adapters.HTTPAdapter(pool_connections=20, pool_maxsize=20, max_retries=retry)
        sess.mount("https://", adapter)
        sess.mount("http://", adapter)
        _THREAD_LOCAL.session = sess
    return sess


def ensure_response_encoding(response):
    """Évite le repli ISO-8859-1 de requests quand le serveur HTML omet charset=utf-8."""
    if response is None:
        return response
    headers = getattr(response, "headers", None) or {}
    ctype = str(headers.get("Content-Type") or headers.get("content-type") or "").lower()
    enc = (getattr(response, "encoding", None) or "").lower()
    if "charset=" not in ctype and (not enc or enc in ("iso-8859-1", "latin-1", "ascii")):
        apparent = getattr(response, "apparent_encoding", None)
        try:
            response.encoding = apparent or "utf-8"
        except Exception:
            pass
    return response


def _get(url: str, **kwargs) -> Optional[requests.Response]:
    try:
        response = _http_session().get(url, headers=kwargs.pop("headers", HEADERS), timeout=15, **kwargs)
        response.raise_for_status()
        return ensure_response_encoding(response)
    except requests.RequestException:
        return None


def _post_json(url: str, payload, headers: Optional[dict] = None) -> Optional[requests.Response]:
    try:
        response = _http_session().post(url, json=payload, headers={**HEADERS, **(headers or {})}, timeout=15)
        response.raise_for_status()
        return response
    except requests.RequestException:
        return None


def _text(element) -> str:
    return " ".join(element.stripped_strings) if element else ""


def _required_years(text: str) -> Optional[int]:
    """Plus petite exigence d'expérience trouvée dans l'annonce ('5+ years', 'Expérience exigée de 5 An(s)')."""
    src = text or ""
    matches = YEARS_RE.findall(src) + _EXP_BEFORE_YEARS_RE.findall(src)
    years = [int(y) for y in matches if 1 <= int(y) <= 20]
    return min(years) if years else None


def detect_contract(title: str, text: str = "", default_contract: str = "") -> str:
    """Détecte avec précision le type de contrat (alternance, stage_lycee, stage, interim, cdd, franchise, associe, fonctionnaire, freelance, independant, cdi)."""
    title_l = (title or "").lower()
    # 1. Priorité au titre s'il nomme explicitement un contrat
    if ALTERNANCE_RE.search(title_l):
        return "alternance"
    if STAGE_LYCEE_RE.search(title_l):
        return "stage_lycee"
    if STAGE_RE.search(title_l):
        return "stage"
    if INTERIM_RE.search(title_l):
        return "interim"
    if CDD_RE.search(title_l):
        return "cdd"
    if FRANCHISE_RE.search(title_l):
        return "franchise"
    if ASSOCIE_RE.search(title_l):
        return "associe"
    if FONCTIONNAIRE_RE.search(title_l):
        return "fonctionnaire"
    if SERVICE_CIVIQUE_RE.search(title_l):
        return "service_civique"
    if BENEVOLAT_RE.search(title_l):
        return "benevolat"
    if FREELANCE_STRICT_RE.search(title_l):
        return "freelance"
    if INDEPENDANT_RE.search(title_l):
        return "independant"
    if re.search(r"\b(?:cdi|durée\s*indéterminée|duree\s*indeterminee)\b", title_l):
        return "cdi"

    # 2. Détection sur le texte / métadonnées (badges source)
    combined = f"{title} {text}".lower()
    if ALTERNANCE_RE.search(combined):
        return "alternance"
    if STAGE_LYCEE_RE.search(combined):
        return "stage_lycee"
    if STAGE_RE.search(combined):
        return "stage"
    if INTERIM_RE.search(combined):
        return "interim"
    if CDD_RE.search(combined):
        return "cdd"
    if FRANCHISE_RE.search(combined):
        return "franchise"
    if FONCTIONNAIRE_RE.search(combined):
        return "fonctionnaire"
    if SERVICE_CIVIQUE_RE.search(combined):
        return "service_civique"
    if BENEVOLAT_RE.search(combined):
        return "benevolat"
    if re.search(r"\b(?:cdi|contrat\s+[àa]\s+dur[eé]e\s+ind[eé]termin[eé]e|dur[eé]e\s*ind[eé]termin[eé]e)\b", combined):
        return "cdi"
    if FREELANCE_STRICT_RE.search(combined):
        return "freelance"
    if INDEPENDANT_RE.search(combined):
        return "independant"
    if ASSOCIE_RE.search(combined):
        return "associe"
    return default_contract or "cdi"


def contract_stability_delta(contract: str, text: str = "") -> int:
    """Ajuste le score selon la stabilité et la durée du contrat (+CDI/long terme, -court/temporaire)."""
    c = (contract or "").strip().lower()
    low = (text or "").lower()
    has_long_term = bool(
        re.search(r"\b(?:long(?:ue)?\s+terme|p[eé]renne|temps\s+plein|35h|39h|[eé]volutif|pr[eé][- ]?embauche|renouvelable)\b", low)
        or re.search(r"\b(?:[6-9]|1[0-9]|2[0-4])\s*mois\b|\b[12]\s*ans?\b", low)
    )
    has_short_term = bool(
        re.search(r"\b(?:saisonnier|saison|extra|vacation|ponctuel|remplacement\s+court|[1-3]\s*semaines?|[12]\s*mois)\b", low)
    )
    if c == "cdi":
        return 12 if re.search(r"\b(?:temps\s+plein|35h|39h|p[eé]renne|long(?:ue)?\s+terme|[eé]volutif)\b", low) else 10
    if c == "fonctionnaire":
        return 12
    if c in ("alternance", "associe"):
        return 4
    if c == "cdd":
        if has_long_term and not has_short_term:
            return 4
        return -4 if has_short_term else 0
    if c in ("freelance", "independant", "franchise"):
        return 4 if has_long_term else 0
    if c in ("interim", "stage", "stage_lycee"):
        return 0 if re.search(r"\b(?:pr[eé][- ]?embauche|[eé]volutif\s*(?:vers|en)?\s*cdi|embauche\s+[àa]\s+la\s+cl[eé])\b", low) else -6
    return 0


def _mission(title, url, source, company="", location="", remote="", rate="", published=None, contract="") -> dict:
    t = re.sub(r"\s+", " ", html.unescape(title or "")).strip()
    detected_contract = detect_contract(t, "", contract)
    return {
        "title": t,
        "url": url,
        "source": source,
        "company": re.sub(r"\s+", " ", company or "").strip(),
        "location": re.sub(r"\s+", " ", location or "").strip(),
        "remote": remote,
        "rate": rate,
        "published": published,
        "contract": detected_contract,
        "applicants": None,
        "required_years": None,
        "details": "",
    }
