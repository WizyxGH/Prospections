"""Utilitaires HTTP (session keep-alive par thread, client async httpx et parser C selectolax) et helpers partagés."""
import asyncio
import concurrent.futures
import html
import re
import threading
from typing import Dict, Iterable, Optional, Tuple
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import requests
from urllib3.util.retry import Retry

from app import USER_AGENT

try:
    import httpx as _httpx
except ImportError:  # pragma: no cover
    _httpx = None

try:
    from selectolax.lexbor import LexborHTMLParser as _SelectolaxHTMLParser
except ImportError:  # pragma: no cover
    _SelectolaxHTMLParser = None

HEADERS = {"User-Agent": USER_AGENT, "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8"}
OFFER_DETAILS_MAX_CHARS = 2000
OFFER_SNIPPET_MAX_CHARS = 6000
_TRACKING_QUERY_KEYS = {
    "fbclid",
    "gclid",
    "dclid",
    "gbraid",
    "wbraid",
    "msclkid",
    "mc_cid",
    "mc_eid",
    "yclid",
}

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
ALTERNANCE_RE = re.compile(r"\b(?:alternance|alternant|alternante|apprentissage(?!\s+(?:des?\s+langues?|d['’]une\s+langue|linguistique|rapide|continu))|apprenti|apprentie|contrat\s*pro|professionnalisation)\b", re.I)
INTERIM_RE = re.compile(r"\b(?:int[ée]rim(?:aire)?|mission\s*temporaire|travail\s*temporaire)\b", re.I)
CDD_RE = re.compile(r"\b(?:cdd|durée\s*déterminée|duree\s*determinee|contrat\s+saisonnier|emploi\s+saisonnier|saisonnier(?:e)?)\b", re.I)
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
    if element is None:
        return ""
    if hasattr(element, "text") and not hasattr(element, "stripped_strings"):
        return re.sub(r"\s+", " ", element.text(separator=" ", strip=False) or "").strip()
    return " ".join(element.stripped_strings)


def clean_offer_url(url: str) -> str:
    """Supprime les paramètres de suivi courants sans toucher aux paramètres fonctionnels."""
    raw_url = (url or "").strip()
    if not raw_url:
        return ""
    parsed = urlsplit(raw_url)
    query = [
        (key, value)
        for key, value in parse_qsl(parsed.query, keep_blank_values=True)
        if not key.lower().startswith("utm_") and key.lower() not in _TRACKING_QUERY_KEYS
    ]
    return urlunsplit(parsed._replace(query=urlencode(query, doseq=True)))


def parse_html_fast(html_text: str):
    """Parse HTML avec selectolax (C / lexbor) si disponible, sinon BeautifulSoup."""
    if _SelectolaxHTMLParser is not None:
        return _SelectolaxHTMLParser(html_text or "")
    from bs4 import BeautifulSoup
    return BeautifulSoup(html_text or "", "html.parser")


async def async_fetch_many(
    urls: Iterable[str],
    *,
    concurrency: int = 24,
    timeout: float = 15.0,
    headers: Optional[dict] = None,
) -> Dict[str, Tuple[int, str, str]]:
    """Télécharge en parallèle une liste d'URLs via asyncio + httpx. Retourne {url: (status, final_url, text)}."""
    url_list = [u for u in dict.fromkeys(urls) if u]
    if not url_list:
        return {}
    if _httpx is None:
        out: Dict[str, Tuple[int, str, str]] = {}
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(12, max(1, concurrency))) as pool:
            futs = {pool.submit(_get, u, headers=headers or HEADERS): u for u in url_list}
            for fut, u in futs.items():
                resp = fut.result()
                if resp is not None:
                    out[u] = (resp.status_code, str(resp.url or u), resp.text or "")
        return out

    sem = asyncio.Semaphore(max(1, concurrency))
    req_headers = headers or HEADERS
    limits = _httpx.Limits(max_connections=max(8, concurrency), max_keepalive_connections=max(8, concurrency))
    results: Dict[str, Tuple[int, str, str]] = {}

    async with _httpx.AsyncClient(
        headers=req_headers,
        timeout=timeout,
        follow_redirects=True,
        limits=limits,
    ) as client:
        async def _fetch_one(u: str):
            async with sem:
                try:
                    r = await client.get(u)
                    results[u] = (r.status_code, str(r.url or u), r.text or "")
                except Exception:
                    pass

        await asyncio.gather(*(_fetch_one(u) for u in url_list))
    return results


def fetch_many_sync(
    urls: Iterable[str],
    *,
    concurrency: int = 24,
    timeout: float = 15.0,
    headers: Optional[dict] = None,
) -> Dict[str, Tuple[int, str, str]]:
    """Exécute async_fetch_many depuis un contexte synchrone ou déjà dans une boucle asyncio."""
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(async_fetch_many(urls, concurrency=concurrency, timeout=timeout, headers=headers))
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(
            lambda: asyncio.run(async_fetch_many(urls, concurrency=concurrency, timeout=timeout, headers=headers))
        ).result()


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
    combined_no_cdi_evo = re.sub(
        r"\b(?:possibilit[eé]\s+d['’]?(?:un\s+)?cdi|[eé]volutif\s+(?:vers|en)\s+(?:un\s+)?cdi|embauche\s+(?:en\s+|vers\s+)?cdi|d[eé]boucher\s+sur\s+(?:un\s+)?cdi)\b",
        " ",
        combined,
    )
    if re.search(r"\b(?:onestaff|brigad|staffme|badakan)\b", combined):
        return "independant"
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
    if re.search(r"\b(?:cdi|contrat\s+[àa]\s+dur[eé]e\s+ind[eé]termin[eé]e|dur[eé]e\s*ind[eé]termin[eé]e)\b", combined_no_cdi_evo):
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


_ZERO_RATE_RE = re.compile(
    r"^(?:0(?:\s*k)?\s*(?:€|eur|euros?)|non\s+communiqu[eé]|selon\s+profil|à\s+n[eé]gocier)$",
    re.I,
)
_RATE_CONTEXT_SKIP_RE = re.compile(
    r"\b(?:capital|chiffre\s+d['’]?affaires|\bca\b|ticket\s+restaurant|panier\s+repas|ch[eè]que\s+cadeau|indemnit[eé]\s+kilom[eé]trique|apport\s+personnel|caution|amende)\b",
    re.I,
)


def _fmt_fr_amount(raw_num: str) -> str:
    cleaned = re.sub(r"[\s\u202f\u00a0]", "", raw_num or "").replace(",", ".")
    try:
        val = float(cleaned)
    except ValueError:
        return ""
    if val <= 0:
        return ""
    if abs(val - round(val)) < 0.005:
        n_str = str(int(round(val)))
        return re.sub(r"(?<=\d)(?=(\d{3})+$)", " ", n_str)
    s = f"{val:.2f}"
    int_p, dec_p = s.split(".")
    int_p = re.sub(r"(?<=\d)(?=(\d{3})+$)", " ", int_p)
    return f"{int_p},{dec_p}"


def normalize_rate(raw: str, context_text: str = "") -> str:
    """Normalise une rémunération en français (€, /mois, /an, /h, /jour, brut/net, fourchette)."""
    s0 = re.sub(r"[\u202f\u00a0\s]+", " ", str(raw or "")).strip()
    if not s0 or _ZERO_RATE_RE.match(s0):
        return ""

    s = re.sub(r"\b(?:euros?|eur)\b|€uros?", "€", s0, flags=re.I)
    s = re.sub(r"\s*€\s*", " € ", s)
    s = re.sub(r"\s+", " ", s).strip()

    bn_m = re.search(r"\b(brut|net)\b", s, re.I)
    if not bn_m and context_text:
        bn_m = re.search(
            r"(?:salaire|r[eé]mun[eé]ration|€)[^.\n]{0,40}\b(brut|net)\b|\b(brut|net)\b[^.\n]{0,25}(?:par\s+(?:an|mois|heure|jour)|/\s*(?:an|mois|h|j))",
            context_text,
            re.I,
        )
    bn = (bn_m.group(1) or bn_m.group(bn_m.lastindex or 1)).lower() if bn_m else ""
    s_clean = re.sub(r"\b(?:brut|net)\b", " ", s, flags=re.I)
    s_clean = re.sub(r"\s+", " ", s_clean).strip()

    is_from = bool(re.match(r"^(?:[àa]\s+partir\s+de|d[eè]s)\b", s_clean, re.I))
    period_src = f"{s_clean} {context_text[:200]}" if context_text and not re.search(r"(?:/|\bpar\b|\bannuel|\bmensuel|\bhoraire|\btjm\b)", s_clean, re.I) else s_clean
    period = ""
    if re.search(r"(?:/\s*an\b|\bpar\s+an\b|\bannuel(?:le)?s?\b|\bk\s*€\s*/\s*an\b|\bsur\s+1[23](?:[.,]5)?\s+mois\b)", period_src, re.I):
        period = "/an"
    elif re.search(r"(?:/\s*mois\b|\bpar\s+mois\b|\bmensuel(?:le)?s?\b)", period_src, re.I):
        period = "/mois"
    elif re.search(r"(?:/\s*h(?:eure)?\b|\bpar\s+heure\b|\bde\s+l['’]?heure\b|\bhoraires?\b)", period_src, re.I):
        period = "/h"
    elif re.search(r"(?:/\s*j(?:our)?\b|\bpar\s+jour\b|\bjournalier(?:e|s|es)?\b|\btjm\b)", period_src, re.I):
        period = "/jour"

    has_tjm = bool(re.search(r"\btjm\b", s_clean, re.I))
    prefix = "TJM " if has_tjm else ""

    range_m = re.search(
        r"(\d[\d\s.,]{0,10})\s*(k)?\s*(?:€)?\s*(?:[–\-/]|à|a|et)\s*(\d[\d\s.,]{0,10})\s*(?:(k)\s*(?:€|/)|€)",
        s_clean,
        re.I,
    )
    if range_m:
        is_k = bool(range_m.group(2) or range_m.group(4))
        a = _fmt_fr_amount(range_m.group(1))
        b = _fmt_fr_amount(range_m.group(3))
        if not a and not b:
            return ""
        unit = "k€" if is_k else "€"
        amt = a if (a and (not b or a == b)) else f"{a}–{b}"
        tail = f" {bn}" if bn else ""
        return f"{prefix}{amt} {unit}{tail}{period}".strip()

    single_m = re.search(r"(\d[\d\s.,]{0,10})\s*(?:(k)\s*(?:€|/)|€)", s_clean, re.I)
    if single_m:
        is_k = bool(single_m.group(2))
        a = _fmt_fr_amount(single_m.group(1))
        if not a:
            return ""
        unit = "k€" if is_k else "€"
        tail = f" {bn}" if bn else ""
        from_prefix = "À partir de " if is_from and not has_tjm else ""
        return f"{prefix}{from_prefix}{a} {unit}{tail}{period}".strip()

    return "" if _ZERO_RATE_RE.match(s) else s


def extract_rate_from_text(text: str) -> str:
    """Extrait la meilleure mention de rémunération depuis un texte d'annonce."""
    flat = re.sub(r"[\u202f\u00a0\s]+", " ", str(text or "")).strip()
    if not flat:
        return ""
    patterns = (
        r"(?:entre\s+|de\s+)?\d[\d\s.,]{0,10}\s*(?:k\s*)?(?:€|euros?|eur)?\s*(?:[–\-/]|à|a|et)\s*\d[\d\s.,]{0,10}\s*(?:k\s*(?:€|euros?|eur)?\s*(?:/|\s*(?:brut|net)\b)|(?:€|euros?|eur))(?:\s*(?:brut|net))?(?:\s*(?:/|\s*par\s*|\s*de\s*l['’]?|\s*sur\s*1[23]\s*)\s*(?:an|mois|jour|j|heure|h))?",
        r"(?:tjm\s*(?:de\s*)?)?\d[\d\s.,]{0,10}\s*(?:k\s*)?(?:€|euros?|eur)(?:\s*(?:brut|net))?(?:\s*(?:/|\s*par\s*|\s*de\s*l['’]?|\s*sur\s*1[23]\s*)\s*(?:an|mois|jour|j|heure|h))",
    )
    for pat in patterns:
        for m in re.finditer(pat, flat[:6000], re.I):
            start = max(0, m.start() - 45)
            pre = flat[start : m.start()]
            last_sep = max(pre.rfind("."), pre.rfind(";"), pre.rfind("\n"))
            if last_sep != -1:
                pre = pre[last_sep + 1 :]
            ctx = pre + flat[m.start() : min(len(flat), m.end() + 45)]
            if _RATE_CONTEXT_SKIP_RE.search(ctx):
                continue
            cand = normalize_rate(m.group(0), ctx)
            if cand:
                return cand
    return ""


def _mission(title, url, source, company="", location="", remote="", rate="", published=None, contract="") -> dict:
    t = re.sub(r"\s+", " ", html.unescape(title or "")).strip().rstrip(" -–|")
    detected_contract = detect_contract(t, "", contract)
    clean_rate = normalize_rate(rate) if rate else ""
    clean_comp = re.sub(r"\s+", " ", company or "").strip()
    if re.match(r"^(?:temps\s+(?:plein|partiel)(?:\s+(?:h\s*/\s*f|f\s*/\s*h))?\s*[-–]*|tp)$", clean_comp, re.I):
        clean_comp = ""
    from core.geo import normalize_french_address
    return {
        "title": t,
        "url": clean_offer_url(url),
        "source": source,
        "company": clean_comp,
        "location": normalize_french_address(re.sub(r"\s+", " ", location or "").strip()),
        "remote": remote,
        "rate": clean_rate,
        "published": published,
        "contract": detected_contract,
        "applicants": None,
        "required_years": None,
        "details": "",
    }


def _set_offer_text(
    offer: dict,
    details: str,
    snippet: Optional[str] = None,
    *,
    details_max_chars: int = OFFER_DETAILS_MAX_CHARS,
    snippet_max_chars: int = OFFER_SNIPPET_MAX_CHARS,
) -> None:
    offer["details"] = details[:details_max_chars]
    if snippet is not None:
        offer["details_snippet"] = snippet[:snippet_max_chars]
