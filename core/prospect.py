"""Prospection de clients pour des missions freelance UI/UX.

1. Liste des entreprises ciblées (API publique Recherche d'entreprises, sans clé)
2. Recherche de leur site web et extraction des contacts (email, téléphone, LinkedIn)
3. Score de pertinence pour une mission freelance UI/UX
4. Sauvegarde SQLite + export CSV

Exemples :
    python prospect.py --max 100 --export prospects.csv
    python prospect.py --departements 06,83,13 --max 200
"""
import argparse
import csv
import io
import os
import re
import socket
import sqlite3
import time
import unicodedata
from concurrent.futures import ThreadPoolExecutor, TimeoutError, as_completed
from datetime import date, datetime
from pathlib import Path
from typing import List, Optional, Tuple

import requests
from bs4 import BeautifulSoup
from dotenv import load_dotenv

import followup
from app import USER_AGENT
from icp import POINTS, SCORE_CEILING, SCORING, SECTORS, SIZES
import storage
from missions import company_group

load_dotenv()

API_URL = "https://recherche-entreprises.api.gouv.fr/search"
DB_PATH = storage.PROSPECTS_DB

# SECTORS et SIZES viennent de config/icp.yaml (importés ci-dessus) : c'est le seul endroit
# où l'ICP est décrit.

LEGAL_FORMS = {
    "sas", "sasu", "sarl", "eurl", "sa", "sci", "snc", "selarl", "scop", "sc",
    "societe", "ste", "et", "cie", "groupe", "france", "the", "le", "la", "les", "de", "des", "du",
}
DECISION_MAKERS = ("président", "gérant", "directeur général", "directeur", "fondateur")
PARKING_MARKERS = (
    "domain is for sale", "domaine est à vendre", "ce domaine", "buy this domain",
    "parked", "sedo", "godaddy", "domain name", "nom de domaine", "coming soon",
)
EMAIL_BLACKLIST = ("example", "sentry", "wixpress", "domain.com", "email.com", ".png", ".jpg", ".webp", ".svg")

# Quantificateurs bornés : sans borne, une longue suite de caractères (image en base64) bloque le regex
EMAIL_RE = re.compile(
    r"[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63}){0,3}"
    r"\.(?:fr|com|net|org|io|eu|co|biz|info|pro|agency|studio|tech|app|mc)\b",
    re.I,
)
PHONE_RE = re.compile(r"(?:\+33\s?|0)[1-9](?:[\s.-]?\d{2}){4}")
YEAR_RE = re.compile(r"(?:©|&copy;|copyright)\s*(?:\d{4}\s*[-–]\s*)?(\d{4})", re.I)


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9 ]+", " ", text.lower()).strip()


def name_variants(company: dict) -> List[str]:
    """Noms utilisables pour deviner le domaine (nom commercial, enseigne, sigle, raison sociale)."""
    siege = company.get("siege") or {}
    raw = [
        siege.get("nom_commercial"),
        *(siege.get("liste_enseignes") or []),
        company.get("sigle"),
        re.sub(r"\(.*?\)", "", company.get("nom_raison_sociale") or company.get("nom_complet") or ""),
    ]
    variants = []
    for name in raw:
        if not name:
            continue
        words = [w for w in normalize(name).split() if w not in LEGAL_FORMS]
        if words and words not in variants:
            variants.append(words)
    return [" ".join(w) for w in variants]


def domain_candidates(company: dict) -> List[str]:
    candidates = []
    for name in name_variants(company)[:2]:
        words = name.split()
        slugs = ["".join(words)] + (["-".join(words)] if len(words) > 1 else [])
        for slug in slugs:
            if len(slug) < 3 or len(slug) > 30:
                continue
            for tld in ("fr", "com"):
                url = f"https://www.{slug}.{tld}"
                if url not in candidates:
                    candidates.append(url)
    return candidates


MAX_PAGE_BYTES = 1_500_000
PAGE_DEADLINE = 10  # secondes au total par page, même si le serveur envoie au compte-gouttes


_dns_pool = ThreadPoolExecutor(max_workers=16)


def domain_exists(url: str) -> bool:
    """Résolution DNS limitée à 3 s (le timeout de requests ne couvre pas le DNS)."""
    host = requests.utils.urlparse(url).hostname
    try:
        _dns_pool.submit(socket.getaddrinfo, host, 443).result(timeout=3)
        return True
    except (TimeoutError, OSError):
        return False


def fetch_page(url: str) -> Optional[requests.Response]:
    if not domain_exists(url):
        return None
    try:
        response = requests.get(
            url, headers={"User-Agent": USER_AGENT}, timeout=(3, 6), allow_redirects=True, stream=True
        )
        if response.status_code != 200 or "text/html" not in response.headers.get("Content-Type", ""):
            response.close()
            return None
        started, chunks, size = time.monotonic(), [], 0
        for chunk in response.iter_content(65536):
            chunks.append(chunk)
            size += len(chunk)
            if size > MAX_PAGE_BYTES or time.monotonic() - started > PAGE_DEADLINE:
                break
        response.close()
        response._content = b"".join(chunks)
        return response
    except requests.RequestException:
        return None


def belongs_to(company: dict, full_text: str) -> bool:
    """Le site est-il bien celui de l'entreprise ? Les mentions légales doivent citer SIREN ou adresse."""
    siege = company.get("siege") or {}
    digits = re.sub(r"\D", "", full_text)
    if company.get("siren") and company["siren"] in digits:
        return True
    text = normalize(full_text)
    postal_code = siege.get("code_postal") or ""
    city = normalize(siege.get("libelle_commune") or "")
    return bool(postal_code and postal_code in full_text) or bool(city and len(city) > 3 and city in text)


def find_website(company: dict) -> Optional[Tuple[requests.Response, str]]:
    """Renvoie la page d'accueil et le HTML accueil + mentions légales / contact."""
    names = [n.replace(" ", "") for n in name_variants(company)]
    for url in domain_candidates(company):
        response = fetch_page(url)
        if not response:
            continue
        text = normalize(response.text[:200000])
        if any(marker in text for marker in map(normalize, PARKING_MARKERS)) and len(text) < 20000:
            continue
        if not any(name in text.replace(" ", "") for name in names):
            continue
        soup = BeautifulSoup(response.text, "html.parser")
        full_html = response.text + " " + contact_pages_html(response, soup)
        if belongs_to(company, BeautifulSoup(full_html, "html.parser").get_text(" ")):
            return response, full_html
    return None


CONTACT_PAGES = ("mentions-legales", "mentions_legales", "contact", "nous-contacter", "legal", "a-propos", "about", "recrutement")


def _decode_cf_emails(raw_html: str) -> List[str]:
    """Décode les adresses protégées par Cloudflare Email Protection (data-cfemail)."""
    out: List[str] = []
    for hex_str in re.findall(r'data-cfemail=["\']([0-9a-fA-F]{6,})["\']', raw_html or ""):
        try:
            key = int(hex_str[:2], 16)
            decoded = "".join(chr(int(hex_str[i:i + 2], 16) ^ key) for i in range(2, len(hex_str), 2))
            if "@" in decoded:
                out.append(decoded.lower())
        except Exception:
            pass
    return out


def contact_pages_html(response: requests.Response, soup: BeautifulSoup) -> str:
    """Récupère les pages mentions légales / contact liées depuis l'accueil (même domaine, 4 max)."""
    site_host = (requests.utils.urlparse(response.url).hostname or "").lower().removeprefix("www.")
    links = []
    for anchor in soup.select("a[href]"):
        href = anchor["href"].strip()
        txt = anchor.get_text(" ", strip=True).lower()
        if any(page in href.lower() for page in CONTACT_PAGES) or any(
            k in txt for k in ("contact", "mentions légales", "mentions legales", "à propos", "a propos")
        ):
            url = requests.compat.urljoin(response.url, href)
            parsed = requests.utils.urlparse(url)
            host = (parsed.hostname or "").lower().removeprefix("www.")
            if (
                url.startswith("http")
                and host == site_host
                and not re.search(r"\.(?:png|jpe?g|gif|svg|webp|pdf|zip|css|js)$", parsed.path, re.I)
                and url not in links
            ):
                links.append(url)
    for fallback_path in ("/contact", "/mentions-legales"):
        fb = requests.compat.urljoin(response.url, fallback_path)
        if fb not in links and len(links) < 4:
            links.append(fb)
    pages = [fetch_page(url) for url in links[:4]]
    return " ".join(page.text for page in pages if page)


EMAIL_SKIP = ("dpo", "rgpd", "gdpr", "legal", "juridique", "privacy", "billing", "factur", "compta",
              "noreply", "no-reply", "mediateur", "abuse", "webmaster", "cnil")
EMAIL_PREFERRED = ("recrutement", "rh", "candidature", "candidatures", "carriere", "carrieres", "jobs", "job", "talent", "hr",
                   "contact", "hello", "bonjour", "info", "commercial", "business", "partenariat", "direction", "accueil")


def rank_emails(emails: List[str], site_url: str) -> List[str]:
    host = (requests.utils.urlparse(site_url).hostname or "").removeprefix("www.")
    site_root = ".".join(host.split(".")[-2:])
    kept = []
    for email in emails:
        local, _, domain = email.partition("@")
        if not domain.endswith(site_root):
            continue  # adresse d'un autre site (médiateur, prestataire...)
        if any(word in local for word in EMAIL_SKIP) or re.fullmatch(r"[0-9a-f]{16,}", local):
            continue
        kept.append(email)
    return sorted(kept, key=lambda e: (not e.startswith(EMAIL_PREFERRED), e))


def analyze_website(response: requests.Response, html: str) -> dict:
    import html as html_lib
    soup = BeautifulSoup(response.text, "html.parser")
    decoded_html = html_lib.unescape(html or "")
    raw_emails = set(EMAIL_RE.findall(decoded_html)) | set(_decode_cf_emails(html))
    emails = sorted({
        re.sub(r"^(?:%20|u003e|x3e)+", "", e.lower()) for e in raw_emails
        if not any(bad in e.lower() for bad in EMAIL_BLACKLIST)
    })
    phones = sorted({re.sub(r"[\s.-]", "", p) for p in PHONE_RE.findall(BeautifulSoup(html, "html.parser").get_text(" "))})
    linkedin = next(
        (a["href"] for a in soup.select("a[href*='linkedin.com/company'], a[href*='linkedin.com/in/']")),
        "",
    )
    years = [int(y) for y in YEAR_RE.findall(html) if 1995 <= int(y) <= date.today().year]
    lowered = html.lower()
    cms = next(
        (name for marker, name in (
            ("wp-content", "WordPress"), ("wix.com", "Wix"), ("shopify", "Shopify"),
            ("webflow", "Webflow"), ("framer", "Framer"), ("squarespace", "Squarespace"),
            ("prestashop", "PrestaShop"), ("jimdo", "Jimdo"),
        ) if marker in lowered),
        "",
    )
    careers_keywords = (
        "carrieres", "carriere", "career", "careers", "recrutement", "recrutements",
        "jobs", "job", "rejoindre", "join-us", "emplois", "offres-emploi",
        "welcome-to-the-jungle", "welcometothejungle", "teamtailor", "lever.co", "greenhouse.io"
    )
    careers_url = ""
    for a in soup.select("a[href]"):
        href = a["href"].strip()
        text = a.get_text(" ", strip=True).lower()
        if any(k in href.lower() or k in text for k in careers_keywords):
            candidate = requests.compat.urljoin(response.url, href)
            if candidate.startswith("http") and not candidate.startswith("mailto:") and not candidate.startswith("tel:"):
                careers_url = candidate
                break

    if careers_url and careers_url != response.url:
        try:
            resp_host = (requests.utils.urlparse(response.url).hostname or "").removeprefix("www.")
            car_host = (requests.utils.urlparse(careers_url).hostname or "").removeprefix("www.")
            if resp_host and car_host.endswith(".".join(resp_host.split(".")[-2:])):
                car_html = fetch_page(careers_url)
                if car_html:
                    car_emails = set(EMAIL_RE.findall(html_lib.unescape(car_html))) | set(_decode_cf_emails(car_html))
                    emails = sorted(set(emails) | {
                        re.sub(r"^(?:%20|u003e|x3e)+", "", e.lower()) for e in car_emails
                        if not any(bad in e.lower() for bad in EMAIL_BLACKLIST)
                    })
        except Exception:
            pass

    return {
        "website": response.url,
        "careers_url": careers_url,
        "emails": ", ".join(rank_emails(emails, response.url)[:4]),
        "phones": ", ".join(phones[:2]),
        "linkedin": linkedin,
        "https": response.url.startswith("https://"),
        "mobile_ready": bool(soup.select_one("meta[name=viewport]")),
        "copyright_year": max(years) if years else None,
        "cms": cms,
        "site_title": (soup.title.get_text(strip=True) if soup.title else "")[:120],
    }


def fetch_companies(departements: List[str], sectors: List[str], max_companies: int) -> List[dict]:
    companies = []
    geo = {"departement": ",".join(departements)} if departements else {}
    # On collecte ~2x plus d'entreprises que demandé, réparties entre les secteurs
    pages_per_sector = max(1, -(-max_companies * 2 // (len(sectors) * 25)))
    for naf in sectors:
        page = 1
        while True:
            params = {
                "activite_principale": naf,
                "tranche_effectif_salarie": ",".join(SIZES),
                "etat_administratif": "A",
                "per_page": 25,
                "page": page,
                **geo,
            }
            try:
                response = requests.get(API_URL, params=params, timeout=20)
                if response.status_code == 429:
                    time.sleep(2)
                    continue
                response.raise_for_status()
            except requests.RequestException as error:
                print(f"  API indisponible pour {naf} : {error}")
                break
            data = response.json()
            results = data.get("results", [])
            if departements:
                # On garde l'entreprise si son siège OU un de ses établissements actifs est dans la zone
                def in_zone(c):
                    if (c.get("siege") or {}).get("departement") in departements:
                        return True
                    for etab in c.get("matching_etablissements") or []:
                        cp = etab.get("code_postal") or ""
                        if any(cp.startswith(d) for d in departements):
                            return True
                    return False
                results = [c for c in results if in_zone(c)]
            companies.extend(results)
            if page >= min(data.get("total_pages", 0), pages_per_sector):
                break
            page += 1
            time.sleep(0.2)  # l'API limite à 7 requêtes/seconde
    return companies


def decision_makers(company: dict) -> str:
    people = []
    for person in company.get("dirigeants") or []:
        role = (person.get("qualite") or "").lower()
        if person.get("type_dirigeant") != "personne physique":
            continue
        if not any(title in role for title in DECISION_MAKERS):
            continue
        name = f"{(person.get('prenoms') or '').split(' ')[0].title()} {(person.get('nom') or '').title()}".strip()
        people.append(f"{name} ({person.get('qualite')})")
    return " ; ".join(people[:2])


def score_prospect(prospect: dict) -> int:
    """Score sur 100 : adéquation (secteur, taille, âge) + joignabilité + opportunité visible sur le site.

    Le barème entier vient de config/icp.yaml (section scoring_prospect).
    """
    score = SECTORS.get(prospect["naf"], ("", 0))[1] * SCORING["multiplicateur_secteur"]
    score += SIZES.get(prospect["size_code"], ("", 0))[1] * SCORING["multiplicateur_taille"]
    if prospect["age_years"] is not None and prospect["age_years"] <= POINTS["entreprise_recente_max_ans"]:
        score += POINTS["entreprise_recente"]  # jeune entreprise : produit en construction
    if prospect.get("careers_url") and ("/job/" in prospect.get("careers_url") or "/recrutement" in prospect.get("careers_url") or "/jobs" in prospect.get("careers_url")):
        score += POINTS.get("offre_en_cours", 10)  # signal fort : recrutement ou offre ouverte
    if prospect["emails"]:
        score += POINTS["email"]
    if prospect["phones"]:
        score += POINTS["telephone"]
    if prospect["decision_makers"]:
        score += POINTS["decideur"]
    if prospect["website"]:
        score += POINTS["site_web"]
        if not prospect["mobile_ready"]:
            score += POINTS["site_non_mobile"]  # site non adapté au mobile : refonte UX à proposer
        if not prospect["https"]:
            score += POINTS["site_non_https"]
        ancien = date.today().year - POINTS["copyright_ancien_ans"]
        if prospect["copyright_year"] and prospect["copyright_year"] <= ancien:
            score += POINTS["copyright_ancien"]  # site probablement pas mis à jour depuis longtemps
    return min(score, SCORE_CEILING)


def icebreaker(prospect: dict) -> str:
    """Accroche du premier message, basée sur ce qu'on a observé (à relire avant envoi)."""
    first_name = ""
    if prospect["decision_makers"]:
        first_name = prospect["decision_makers"].split(" ")[0]
    hello = f"Bonjour {first_name}," if first_name else "Bonjour,"
    name = display_name(prospect["name"])
    if prospect["website"] and not prospect["mobile_ready"]:
        hook = f"en visitant le site de {name}, j'ai remarqué qu'il n'est pas adapté au mobile, alors que c'est souvent plus de la moitié des visites."
    elif prospect["copyright_year"] and prospect["copyright_year"] <= date.today().year - 3:
        hook = f"le site de {name} semble ne pas avoir été retouché depuis {prospect['copyright_year']} : une refonte UX pourrait valoriser votre offre actuelle."
    elif prospect["naf"] in ("58.29C", "62.01Z", "63.12Z"):
        hook = f"{name} développe des produits numériques : je suis UI/UX designer freelance et j'aide les équipes produit à rendre leurs interfaces plus claires et plus simples à utiliser."
    elif prospect["naf"] in ("73.11Z", "74.10Z", "70.21Z"):
        hook = f"en tant qu'agence, vous avez peut-être des pics de charge sur des projets web ou appli : je suis UI/UX designer freelance et je peux renforcer votre équipe ponctuellement."
    elif prospect["naf"] in ("47.91A", "47.91B"):
        hook = f"pour un site e-commerce comme {name}, chaque point de friction dans le parcours d'achat coûte des ventes : c'est précisément ce que j'optimise en tant qu'UI/UX designer."
    else:
        hook = f"je suis UI/UX designer freelance et je travaille avec des entreprises comme {name} sur leurs interfaces web et mobiles."
    return f"{hello} {hook} Seriez-vous ouvert à un échange de 15 minutes ?"


PROFILE_NAME = os.getenv("PROFILE_NAME", "[Ton prénom]")
PORTFOLIO_URL = os.getenv("PORTFOLIO_URL", "")  # facultatif : la ligne portfolio est omise s'il est vide

# Proposition de valeur selon le secteur
VALUE_BY_SECTOR = {
    "product": "Concrètement, j'interviens sur des missions courtes : audit UX de l'existant, refonte d'un parcours clé "
               "(onboarding, tableau de bord…), design system Figma et maquettes prêtes à développer.",
    "agency": "Je peux prendre en charge la partie UX/UI d'un projet client de bout en bout (ateliers, wireframes, "
              "maquettes Figma, prototype) ou renforcer votre équipe sur un pic de charge, en marque blanche si besoin.",
    "ecommerce": "Je peux commencer par un audit du parcours d'achat (fiche produit, panier, paiement sur mobile) "
                 "avec des recommandations priorisées, puis maquetter les améliorations les plus rentables.",
    "default": "J'interviens sur des missions ciblées : audit UX, refonte d'interface web ou mobile, maquettes Figma "
               "et prototype testable.",
}
SECTOR_FAMILY = {
    "58.29C": "product", "62.01Z": "product", "63.12Z": "product", "63.11Z": "product", "72.19Z": "product",
    "62.02A": "product", "62.09Z": "product",
    "73.11Z": "agency", "74.10Z": "agency", "70.21Z": "agency",
    "47.91A": "ecommerce", "47.91B": "ecommerce",
}


def display_name(name: str) -> str:
    """Nom lisible dans un message : 'ALL YACHTING SAS (AYSAS)' -> 'All Yachting'."""
    name = re.sub(r"\s*\(.*?\)", "", name)
    words = [w for w in name.split() if w.lower().strip(".") not in ("sas", "sasu", "sarl", "eurl", "sa", "snc", "sci")]
    return " ".join(words).title() or name.title()


def message_sequence(prospect: dict) -> dict:
    """Séquence de prospection à froid : email, 2 relances, message LinkedIn. À relire avant envoi."""
    name = display_name(prospect["name"])
    first_name = prospect["decision_makers"].split(" ")[0] if prospect["decision_makers"] else ""
    hello = f"Bonjour {first_name}," if first_name else "Bonjour,"
    value = VALUE_BY_SECTOR[SECTOR_FAMILY.get(prospect["naf"], "default")]
    signature = f"{PROFILE_NAME}\nUI/UX designer freelance" + (f"\n{PORTFOLIO_URL}" if PORTFOLIO_URL else "")
    portfolio = f"Quelques projets sont visibles ici : {PORTFOLIO_URL}\n\n" if PORTFOLIO_URL else ""
    opening = prospect["icebreaker"].removesuffix(" Seriez-vous ouvert à un échange de 15 minutes ?")
    return {
        "email_subject": f"{name} × design UX/UI",
        "email_1": (
            f"{opening}\n\n{value}\n\n"
            f"{portfolio}"
            f"Seriez-vous ouvert à un échange de 15 minutes la semaine prochaine ?\n\n{signature}"
        ),
        "relance_1": (
            f"{hello}\n\nJe me permets de remonter mon message de la semaine dernière. "
            f"Si le sujet n'est pas prioritaire aujourd'hui, je peux vous envoyer 3 pistes d'amélioration concrètes "
            f"repérées sur votre interface, sans engagement.\n\n{signature}"
        ),
        "relance_2": (
            f"{hello}\n\nDernier message de ma part : je ne veux pas encombrer votre boîte. "
            f"Si un besoin en UX/UI se présente chez {name} dans les prochains mois, n'hésitez pas à revenir vers moi.\n\n"
            f"Belle continuation,\n{signature}"
        ),
        "linkedin_message": (
            f"{hello} je suis UI/UX designer freelance et je suis de près ce que fait {name}. "
            f"J'aide les équipes à rendre leurs interfaces plus simples à utiliser. Au plaisir d'échanger !"
        )[:300],
    }


def clean_name(company: dict) -> str:
    """'MY KEEPER (MY KEEPER)' -> 'MY KEEPER' ; garde le nom commercial entre parenthèses s'il diffère."""
    name = re.sub(r"(\([^)]*\))(\s*\1)+", r"\1", company.get("nom_complet") or "")
    match = re.match(r"^(.*?)\s*\((.*?)\)", name)
    if match and normalize(match.group(1)) == normalize(match.group(2)):
        return match.group(1)
    return re.sub(r"\s*\((?:I\.S\.|IS)\)\s*$", "", name)


def build_prospect(company: dict) -> dict:
    siege = company.get("siege") or {}
    naf = company.get("activite_principale") or ""
    created = company.get("date_creation")
    age = None
    if created:
        age = date.today().year - int(created[:4])
    prospect = {
        "siren": company.get("siren"),
        "name": clean_name(company),
        "naf": naf,
        "sector": SECTORS.get(naf, (naf, 0))[0],
        "size_code": company.get("tranche_effectif_salarie") or "",
        "size": SIZES.get(company.get("tranche_effectif_salarie") or "", ("inconnu", 0))[0],
        "city": siege.get("libelle_commune") or "",
        "departement": siege.get("departement") or "",
        "address": siege.get("adresse") or "",
        "created": created or "",
        "age_years": age,
        "decision_makers": decision_makers(company),
        "website": "", "emails": "", "phones": "", "linkedin": "",
        "https": False, "mobile_ready": False, "copyright_year": None, "cms": "", "site_title": "",
    }
    found = find_website(company)
    if found:
        prospect.update(analyze_website(*found))
    prospect["score"] = score_prospect(prospect)
    prospect["icebreaker"] = icebreaker(prospect)
    prospect.update(message_sequence(prospect))
    prospect["updated_at"] = datetime.now().isoformat(timespec="seconds")
    return prospect


COLUMNS = [
    "siren", "name", "score", "sector", "naf", "size", "size_code", "city", "departement", "address",
    "created", "age_years", "decision_makers", "website", "emails", "phones", "linkedin",
    "https", "mobile_ready", "copyright_year", "cms", "site_title", "icebreaker",
    "email_subject", "email_1", "relance_1", "relance_2", "linkedin_message", "updated_at",
]


def save_prospects(prospects: List[dict]):
    # next_action_at et relances sont ajoutées si la base a été créée avant : sans elles,
    # aucun prospect ne peut être relancé.
    followup.local_schema(DB_PATH, "prospects", "siren", COLUMNS)
    conn = storage.connect(DB_PATH)
    placeholders = ", ".join("?" for _ in COLUMNS)
    updates = ", ".join(f"{c} = excluded.{c}" for c in COLUMNS if c != "siren")
    conn.executemany(
        f"INSERT INTO prospects ({', '.join(COLUMNS)}) VALUES ({placeholders}) "
        f"ON CONFLICT (siren) DO UPDATE SET {updates}",
        [[p[c] for c in COLUMNS] for p in prospects],
    )
    conn.commit()
    conn.close()


def csv_text(prospects: List[dict]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=COLUMNS + ["status"], delimiter=";")
    writer.writeheader()
    writer.writerows({**{c: p[c] for c in COLUMNS}, "status": "à contacter"} for p in prospects)
    return buffer.getvalue()


def export_csv(prospects: List[dict], file_path: str):
    path = Path(file_path)
    # utf-8-sig : accents lisibles à l'ouverture dans Excel
    path.write_text(csv_text(prospects), encoding="utf-8-sig")
    print(f"Export CSV : {path.resolve()}")


# --- NocoDB (tableau de suivi, facultatif) -------------------------------------------------
NOCODB_URL = os.getenv("NOCODB_URL", "https://app.nocodb.com").rstrip("/")
NOCODB_TOKEN = os.getenv("NOCODB_TOKEN")
NOCODB_TABLE_ID = os.getenv("NOCODB_TABLE_ID")


def nocodb_enabled() -> bool:
    return bool(NOCODB_TOKEN and NOCODB_TABLE_ID)


def nocodb_records(fields: str):
    """Lit toutes les lignes de la table « Prospects », colonne par colonne."""
    endpoint = f"{NOCODB_URL}/api/v2/tables/{NOCODB_TABLE_ID}/records"
    headers = {"xc-token": NOCODB_TOKEN}
    rows, offset = [], 0
    while True:
        response = requests.get(
            endpoint, headers=headers, params={"fields": fields, "limit": 1000, "offset": offset}, timeout=20
        )
        response.raise_for_status()
        page = response.json()
        rows.extend(page.get("list", []))
        if page.get("pageInfo", {}).get("isLastPage", True):
            return endpoint, headers, rows
        offset += 1000


# --- Relances des prospects à froid ------------------------------------------------------------
# Même mécanique que le réseau (followup.py) : le tableau NocoDB fait foi, le script calcule
# ce qui est dû aujourd'hui. Le rythme et les statuts viennent de config/icp.yaml.
FOLLOWUP_FIELDS = ("Id,siren,name,sector,score,status,next_action_at,relances,"
                   "email_subject,email_1,relance_1,relance_2")
FOLLOWUP_STEPS = followup.STEPS_BY_SCOPE["prospects"]


def followups_ready() -> bool:
    """Vérifie les colonnes de pilotage et les crée si elles manquent (pas de manip manuelle dans NocoDB)."""
    if not nocodb_enabled():
        return False
    try:
        followup.nocodb_schema(
            NOCODB_URL, NOCODB_TOKEN, NOCODB_TABLE_ID,
            {name: followup.date_column(name) for name in followup.FOLLOWUP_COLUMNS},
        )
        return True
    except requests.RequestException:
        return False


def due_followups(rows: Optional[List[dict]] = None, today: Optional[date] = None) -> List[dict]:
    """Prospects à écrire aujourd'hui, avec le bon message (scope « prospects »).

    `rows` est optionnel et ignoré s'il est fourni : les lignes sont lues ici, comme pour
    le réseau, pour que les deux modules aient la même signature.
    """
    if rows is None:
        rows = nocodb_records(FOLLOWUP_FIELDS)[2]
    return followup.due(rows, "prospects", today)


def followup_label(row: dict) -> str:
    """Ce qu'on envoie maintenant, d'après le statut réel."""
    return followup.label(row, "prospects")


def mark_sent(rows: List[dict], count: int, today: Optional[date] = None) -> List[int]:
    """Marque `count` prospects comme écrits et programme la relance suivante (J+4 puis J+10)."""
    updated = []
    if rows:
        endpoint, headers, _ = nocodb_records("Id")
        for payload in followup.payloads(rows[:count], "prospects", today):
            requests.patch(endpoint, headers=headers, json=[payload], timeout=30).raise_for_status()
            updated.append(payload["Id"])
    return updated


def sync_nocodb(prospects: List[dict]) -> int:
    """Ajoute les nouveaux prospects (par SIREN) dans la table NocoDB. Les lignes existantes ne sont
    pas modifiées : le statut et les notes saisis à la main sont conservés. Renvoie le nombre ajouté."""
    endpoint = f"{NOCODB_URL}/api/v2/tables/{NOCODB_TABLE_ID}/records"
    headers = {"xc-token": NOCODB_TOKEN}
    known, offset = set(), 0
    while True:
        response = requests.get(
            endpoint, headers=headers, params={"fields": "siren", "limit": 1000, "offset": offset}, timeout=20
        )
        response.raise_for_status()
        page = response.json()
        known.update(str(row.get("siren")) for row in page.get("list", []))
        if page.get("pageInfo", {}).get("isLastPage", True):
            break
        offset += 1000

    def cell(name, value):
        if value is None or value == "":
            return None
        if name in ("https", "mobile_ready"):
            return "oui" if value else "non"  # SQLite les stocke en 0 / 1
        if name in ("score", "age_years", "copyright_year"):
            return int(value)
        return str(value)

    new_rows = [
        {**{c: cell(c, p[c]) for c in COLUMNS}, "status": "à contacter"}
        for p in prospects
        if str(p["siren"]) not in known
    ]
    for start in range(0, len(new_rows), 100):
        response = requests.post(endpoint, headers=headers, json=new_rows[start:start + 100], timeout=30)
        response.raise_for_status()
    return len(new_rows)


MESSAGE_COLUMNS = ["icebreaker", "email_subject", "email_1", "relance_1", "relance_2", "linkedin_message"]


def refresh_messages() -> List[dict]:
    """Régénère les messages des prospects déjà enregistrés (après un changement de signature ou de modèle),
    sans refaire la recherche. Met aussi à jour NocoDB, sans toucher au statut ni aux notes."""
    conn = storage.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    prospects = [dict(row) for row in conn.execute("SELECT * FROM prospects")]
    for p in prospects:
        p["icebreaker"] = icebreaker(p)
        p.update(message_sequence(p))
        conn.execute(
            f"UPDATE prospects SET {', '.join(f'{c} = ?' for c in MESSAGE_COLUMNS)} WHERE siren = ?",
            [p[c] for c in MESSAGE_COLUMNS] + [p["siren"]],
        )
    conn.commit()
    conn.close()
    print(f"{len(prospects)} séquences de messages régénérées")

    if nocodb_enabled():
        endpoint = f"{NOCODB_URL}/api/v2/tables/{NOCODB_TABLE_ID}/records"
        headers = {"xc-token": NOCODB_TOKEN}
        ids, offset = {}, 0
        while True:
            response = requests.get(
                endpoint, headers=headers, params={"fields": "Id,siren", "limit": 1000, "offset": offset}, timeout=20
            )
            response.raise_for_status()
            page = response.json()
            ids.update({str(row.get("siren")): row["Id"] for row in page.get("list", [])})
            if page.get("pageInfo", {}).get("isLastPage", True):
                break
            offset += 1000
        updates = [
            {"Id": ids[str(p["siren"])], **{c: p[c] for c in MESSAGE_COLUMNS}}
            for p in prospects if str(p["siren"]) in ids
        ]
        for start in range(0, len(updates), 100):
            requests.patch(endpoint, headers=headers, json=updates[start:start + 100], timeout=30).raise_for_status()
        print(f"NocoDB : {len(updates)} prospects mis à jour")
    return prospects


def one_per_group(prospects: List[dict]) -> List[dict]:
    """Garde un seul prospect par groupe (filiales, agences) : même site web, sinon même nom racine.
    La liste doit être triée par score décroissant : on garde la mieux notée."""
    kept, seen = [], set()
    for p in prospects:
        host = (requests.utils.urlparse(p["website"]).hostname or "").removeprefix("www.") if p["website"] else ""
        key = host or company_group(p["name"]) or p["siren"]
        if key not in seen:
            seen.add(key)
            kept.append(p)
    return kept


def run(departements: List[str], sectors: List[str], max_prospects: int, workers: int) -> List[dict]:
    zone = ", ".join(departements) if departements else "toute la France"
    print(f"1/3 Recherche des entreprises ({zone}, {len(sectors)} secteurs)...")
    companies = fetch_companies(departements, sectors, max_prospects)
    unique = list({c["siren"]: c for c in companies}.values())
    print(f"    {len(unique)} entreprises trouvées")

    print(f"2/3 Recherche des sites web et contacts ({workers} en parallèle)...")
    prospects = []
    pool = ThreadPoolExecutor(max_workers=workers)
    futures = [pool.submit(build_prospect, company) for company in unique]
    try:
        # Garde-fou : si plus rien n'avance pendant 60 s, on abandonne les entreprises restantes
        for done, future in enumerate(as_completed(futures, timeout=60 + len(futures)), start=1):
            prospects.append(future.result())
            if done % 10 == 0 or done == len(futures):
                print(f"    {done}/{len(futures)} entreprises analysées", flush=True)
    except TimeoutError:
        print(f"    {len(futures) - len(prospects)} entreprises abandonnées (sites trop lents)")
    pool.shutdown(wait=False, cancel_futures=True)

    prospects.sort(key=lambda p: p["score"], reverse=True)
    prospects = one_per_group(prospects)[:max_prospects]
    with_site = sum(1 for p in prospects if p["website"])
    with_email = sum(1 for p in prospects if p["emails"])
    print(f"3/3 {len(prospects)} prospects retenus : {with_site} avec site, {with_email} avec email")
    save_prospects(prospects)
    return prospects


def print_top(prospects: List[dict], count: int = 15):
    for p in prospects[:count]:
        contact = p["emails"] or p["phones"] or p["website"] or "pas de contact trouvé"
        print(f"[{p['score']:>3}/100] {p['name']} · {p['sector']} · {p['size']} · {p['city']}")
        if p["decision_makers"]:
            print(f"     {p['decision_makers']}")
        print(f"     {contact}")
        print(f"     « {p['icebreaker']} »")


def main():
    parser = argparse.ArgumentParser(description="Prospection de clients pour missions freelance UI/UX")
    parser.add_argument("--departements", default="", help="Ex. 06,83,13 (vide = toute la France)")
    parser.add_argument("--secteurs", default=",".join(SECTORS), help="Codes NAF séparés par des virgules")
    parser.add_argument("--max", type=int, default=100, help="Nombre de prospects à retenir")
    parser.add_argument("--workers", type=int, default=24, help="Sites analysés en parallèle")
    parser.add_argument("--export", help="Chemin du fichier CSV exporté")
    parser.add_argument(
        "--refresh-messages", action="store_true",
        help="Régénère les messages des prospects déjà trouvés (ex. après avoir changé PROFILE_NAME / PORTFOLIO_URL)",
    )
    args = parser.parse_args()

    if args.refresh_messages:
        refresh_messages()
        return

    departements = [d.strip() for d in args.departements.split(",") if d.strip()]
    sectors = [s.strip() for s in args.secteurs.split(",") if s.strip()]
    prospects = run(departements, sectors, args.max, args.workers)
    print()
    print_top(prospects)
    if args.export:
        export_csv(prospects, args.export)
    if nocodb_enabled():
        print(f"NocoDB : {sync_nocodb(prospects)} nouveaux prospects ajoutés")


if __name__ == "__main__":
    main()
