"""Automatisation du réseau LinkedIn pour l'apport d'affaires.

LinkedIn n'expose aucune API permettant de lire tes contacts : on ne scrape pas
(contraire aux ToS, fragile, risque de bannissement). Le script consomme donc ton
archive officielle (LinkedIn -> Paramètres -> Données -> « Obtenir une archive »),
puis fait le travail manuel que tu ne ferais plus : enrichissement, scoring,
découpage en trois segments d'action, messages prêts à copier, et mise à jour
d'un tableau de suivi NocoDB.

Contenu attendu dans le dossier d'archive :
    Connections.csv  (obligatoire) — First Name, Last Name, URL, Company, Title, Connected On
    Comments.csv     (optionnel)  — Title, Author, Text, Date
    Reactions.csv    (optionnel)  — User, Reaction Type, Date
    Messages.csv     (optionnel)  — Sender, Recipient, Date, Message

Exemples :
    python network.py --archive linkedin_export
    python network.py --archive linkedin_export --enrich-companies 40 --export reseau.csv
    python network.py --archive linkedin_export --min-score 60 --print
"""
import argparse
import csv
import io
import os
import re
import sqlite3
import unicodedata
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Dict, List, Optional

import requests
from dotenv import load_dotenv

import followup
import recherche
from icp import FOLLOWUP_COLUMNS

load_dotenv()

DB_PATH = Path(os.getenv("NETWORK_DB_PATH", "network.db"))
API_URL = "https://recherche-entreprises.api.gouv.fr/search"
PROFILE_NAME = os.getenv("PROFILE_NAME", "")
PORTFOLIO_URL = os.getenv("PORTFOLIO_URL", "")

# --- Qui peut decidedesigner une mission ------------------------------------------------
# Poids : plus le titre engage une décision budget, plus il compte.
TITLE_SCORES = [
    (25, ("fondateur", "fondatrice", "ceo", "p-dg", "president", "presidente", "gerant", "gerante",
          "directeur general", "directrice generale", "owner", "co-founder")),
    (20, ("directeur", "directrice", "dg", "vp", "vice president", "vice-presidente", "head of", "responsable",
          "directeur marketing", "directeur produit", "directeur digital", "cmo", "cto", "cpo", "cio")),
    (15, ("product owner", "product manager", "responsable produit", "responsable marketing",
          "responsable communication", "responsable design", "ux", "ui designer", "designer",
          "webdesigner", "art director", "directeur artistique")),
    (8, ("chef de projet", "project manager", "consultant", "consultante", "business developer",
         "lead", "manager", "charge de communication")),
]
# Titres qui excluent la personne de la cible (on ne veut pas pocheter les étudiants)
TITLE_EXCLUDED = ("student", "etudiant", "étudiant", "apprenti", "alternant", "stagiaire", "intern",
                  "professeur", "teacher", "enseignant", "doctorant", "benevole", "bénévole", "retraite")

# Mots-clés du nom d'entreprise qui annoncent un besoin design. Pondérés comme les titres.
COMPANY_SIGNALS = [
    (25, ("saas", "software", "logiciel", "editeur", "éditeur", "startup", "scaleup", "tech", "digital",
          "app", "mobile", "web", "plateforme", "marketplace", "fintech", "ecommerce", "e-commerce",
          "agence", "agency", "studio", "design", "communication", "marketing", "media", "média",
          "collectivite", "collectivité", "mairie", "tourisme", "sante", "santé", "immobilier",
          "retail", "beauty", "mode", "sport", "education", "éducation", "formation")),
    (10, ("conseil", "consulting", "services", "expert", "groupe", "holding", "business", "industry")),
]
# Entreprise qui fait le même métier que nous : elle n'est pas cliente, elle est un relais.
# « com » seul ne suffit pas : il matcherait « comptable », « comme », etc. On exige le jeton entier.
COMPETITOR_SIGNALS = ("agence", "agency", "design", "studio", "freelance", "communication", "publicite", "branding")

# --- Segments d'action -----------------------------------------------------------------
RELANCE = "relance"              # relation existante, à réactiver
RECO = "recommandation"         # pair ou relais, à solliciter pour une introduction
VEILLE = "veille"               # pas d'action maintenant

NETWORK_STATUSES = [
    "à contacter", "message envoyé", "a répondu", "rendez-vous", "en cours", "pas maintenant", "pas intéressé",
]


def normalize(text: str) -> str:
    text = unicodedata.normalize("NFKD", (text or "")).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def title_key(row: Dict[str, str]) -> str:
    return first_column(row, "Title", "Position", "Job Title")


def first_column(row: Dict[str, str], *candidates: str) -> str:
    """Lit une colonne quelle que soit sa casse (les exports LinkedIn varient)."""
    lowered = {k.strip().lower(): v for k, v in row.items() if k}
    for candidate in candidates:
        value = lowered.get(candidate.lower())
        if value not in (None, ""):
            return value.strip()
    return ""


def read_csv_rows(path: Path) -> List[Dict[str, str]]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8-sig", errors="replace", newline="") as handle:
        return [row for row in csv.DictReader(handle) if any(row.values())]


def parse_date(value: str) -> Optional[date]:
    match = re.search(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", value or "")
    if not match:
        return None
    try:
        return date(*(int(part) for part in match.groups()))
    except ValueError:
        return None


def my_names() -> List[str]:
    """Noms possibles de l'utilisateur, pour reconnaître ses propres contributions."""
    names = {normalize(PROFILE_NAME)} if PROFILE_NAME else set()
    names.discard("")
    return [n for n in names if n]


def interaction_index(archive: Path) -> Dict[str, Dict[str, object]]:
    """Force des interactions par personne, à partir des exports optionnels.

    Clé = nom normalisé. Mesure : messages envoyés, commentaires, réactions, date du dernier échange.
    Les fichiers absents ou de colonnes inconnues sont simplement ignorés.
    """
    mine = my_names()
    stats: Dict[str, Dict[str, object]] = defaultdict(
        lambda: {"messages": 0, "comments": 0, "reactions": 0, "last": None}
    )

    def touch(key: str, field: str, when: Optional[date]):
        name = normalize(key)
        if not name or name in mine:
            return  # mes propres lignes ne comptent pas comme une interaction
        stats[name][field] += 1
        if when and (stats[name]["last"] is None or when > stats[name]["last"]):
            stats[name]["last"] = when

    for row in read_csv_rows(archive / "Messages.csv"):
        sender, recipient = first_column(row, "Sender Name", "Sender", "From"), first_column(row, "Recipient", "To")
        when = parse_date(first_column(row, "Date", "Date Sent", "Sent At"))
        if mine and normalize(sender) in mine:
            touch(recipient, "messages", when)
        elif mine and normalize(recipient) in mine:
            touch(sender, "messages", when)

    for row in read_csv_rows(archive / "Comments.csv"):
        author = first_column(row, "Author", "Author Name", "User")
        when = parse_date(first_column(row, "Date", "Created At"))
        touch(author, "comments", when)

    for row in read_csv_rows(archive / "Reactions.csv"):
        user = first_column(row, "User", "User Name", "Profile Name")
        when = parse_date(first_column(row, "Date", "Created At"))
        touch(user, "reactions", when)

    return {k: dict(v) for k, v in stats.items()}


def load_connections(archive: Path) -> List[Dict[str, str]]:
    rows = read_csv_rows(archive / "Connections.csv")
    connections = []
    for row in rows:
        first = first_column(row, "First Name", "first_name")
        last = first_column(row, "Last Name", "last_name")
        name = " ".join(part for part in (first, last) if part).strip() or first_column(row, "Name", "Full Name")
        url = first_column(row, "URL", "Profile URL", "LinkedIn URL")
        if not name and url:
            name = url.rstrip("/").split("/")[-1].replace("-", " ")
        if not name:
            continue
        connections.append({
            "name": name,
            "first_name": first or name.split(" ")[0],
            "url": url,
            "company": first_column(row, "Company", "Company Name"),
            "title": title_key(row),
            "connected_on": first_column(row, "Connected On", "Connected At"),
        })
    # Même personne en double (export réimporté) : on garde la ligne la plus informative.
    unique = {}
    for row in connections:
        key = row["url"].rstrip("/") if row["url"] else normalize(row["name"])
        previous = unique.get(key)
        if previous is None or len(row["company"]) > len(previous["company"]):
            unique[key] = row
    return list(unique.values())


def has(haystack: str, keyword: str) -> bool:
    """Correspondance par jeton : « ui » ne doit pas matcher « bruit », « designer » doit matcher.

    Les titres sont comparés sans accents ni ponctuation (voir normalize), donc un début de
    jeton suffit pour « ux », « cto », « gerant », et une sous-chaîne pour les expressions.
    """
    if " " in keyword:
        return keyword in haystack
    return any(token.startswith(keyword) for token in haystack.split())


def score_company(name: str) -> dict:
    """Note l'entreprise à partir de son nom seul.

    Deux signaux distincts : « besoin design » (secteur cible) et « relais » (agence, donc plutôt
    partenaire que client). Les confondre faisait passer un comptable pour une agence.
    """
    haystack = normalize(name)
    result = {"points": 0, "reasons": [], "is_agency": False, "needs_design": False}
    # Ici on matche en sous-chaîne : les marques collent les mots ("NiceTech", "WebAgency").
    for weight, keywords in COMPANY_SIGNALS:
        if any(keyword in haystack for keyword in keywords):
            result["points"] += weight
            result["needs_design"] = True
            result["reasons"].append(f"entreprise « {name} » dans un secteur à besoin design")
            break
    if any(keyword in haystack for keyword in COMPETITOR_SIGNALS):
        result["is_agency"] = True
        result["points"] += 15
        result["reasons"].append("plutôt une agence / un concurrent : bon relais pour des recommandations")
    return result


def is_former_colleague(company: str) -> Optional[str]:
    """Le contact travaille-t-il chez un ancien employeur (config/recherche.yaml, profil.anciens_employeurs) ?

    L'export LinkedIn ne donne que l'entreprise actuelle : on repère les collègues encore en poste,
    pas ceux qui sont partis ailleurs depuis.
    """
    current = normalize(company)
    if not current:
        return None
    return next((name for name in recherche.FORMER_EMPLOYERS
                 if normalize(name) and (normalize(name) in current or current in normalize(name))), None)


def score_contact(contact: Dict[str, str], stats: Dict[str, object]) -> Dict[str, object]:
    title = normalize(contact["title"])
    company = contact["company"]
    score, reasons = 0, []
    former = is_former_colleague(company)
    if former:
        score += 25
        reasons.append(f"ancien collègue chez {former} : contact chaud, il connaît ton travail")
    # Pair = profil design / communication / agence : relais naturel pour des recommandations.
    is_peer = any(has(title, keyword) for keyword in
                  ("designer", "design", "ux", "ui", "webdesigner", "graphiste", "illustrateur",
                   "directeur artistique", "art director", "motion", "3d", "communication", "developpeur"))
    is_agency = False

    if title and any(has(title, word) for word in TITLE_EXCLUDED):
        score -= 30
        reasons.append("profil étudiant / alternant : hors cible")

    title_points = next((weight for weight, keywords in TITLE_SCORES if any(has(title, k) for k in keywords)), 0)
    if title_points:
        score += title_points
        reasons.append(f"« {contact['title']} » : décision ou influence directe sur un budget design")
    elif is_peer:
        score += 10
        reasons.append(f"« {contact['title']} » : pair du design, relais pour des recommandations")

    company_score = score_company(contact["company"])
    score += company_score["points"]
    reasons.extend(company_score["reasons"])
    company_signal, is_agency = company_score["needs_design"], company_score["is_agency"]

    # Interaction réelle : c'est le cœur du « réseau », pas du froid.
    messages, comments, reactions = stats["messages"], stats["comments"], stats["reactions"]
    if messages:
        score += min(20, messages * 5)
        reasons.append(f"{messages} message(s) échangé(s) sur LinkedIn")
    if comments:
        score += min(10, comments * 2)
        reasons.append(f"{comments} commentaire(s) — relation vivante")
    if reactions:
        score += min(5, reactions)

    connected = parse_date(contact["connected_on"])
    if connected:
        years = (date.today() - connected).days / 365
        if years >= 2:
            score += 10
            reasons.append(f"connecté en {connected.year} ({int(years)} ans) : relation à réactiver")

    return {"score": max(0, min(score, 100)), "reasons": reasons, "connected_on": connected,
            "is_peer": is_peer, "is_agency": is_agency, "is_decider": title_points >= 15,
            "company_signal": company_signal, "is_former_colleague": bool(former)}


def segment_of(scored: Dict[str, object], stats: Dict[str, object]) -> str:
    """Une seule action par contact, pour ne pas harceler le réseau.

    relance         -> il y a déjà une relation, ou c'est un décideur d'une boîte cible : on le relance.
    recommandation  -> pair du design ou agence, à faible potentiel client : on lui demande des noms.
    veille          -> rien de solide : on garde la ligne, on ne contacte pas.
    """
    score = scored["score"]
    if scored.get("is_former_colleague"):
        return RELANCE  # ancien collègue : le contact le plus chaud, toujours en premier
    if stats["messages"] or stats["comments"] or score >= 50:
        return RELANCE
    if scored["is_decider"] and scored["company_signal"]:
        return RELANCE
    if scored["is_peer"] or scored["is_agency"]:
        return RECO
    return VEILLE


def enrich_company(contact: Dict[str, str]) -> Dict[str, object]:
    """Cherche l'entreprise dans l'API publique pour connaître son code NAF et sa taille."""
    found: Dict[str, object] = {}
    query = contact["company"].strip()
    if not query:
        return found
    try:
        response = requests.get(API_URL, params={"q": query, "per_page": 5, "etat_administratif": "A"}, timeout=15)
        response.raise_for_status()
        results = response.json().get("results", [])
    except (requests.RequestException, ValueError):
        return found
    haystack = normalize(query)
    for company in results:
        names = normalize(" ".join(filter(None, [
            company.get("nom_complet"), company.get("sigle"),
            (company.get("siege") or {}).get("nom_commercial"),
        ])))
        if haystack and haystack not in names and names not in haystack:
            continue
        siege = company.get("siege") or {}
        found = {
            "siren": company.get("siren"),
            "naf": company.get("activite_principale") or "",
            "size_code": company.get("tranche_effectif_salarie") or "",
            "city": siege.get("libelle_commune") or "",
        }
        break
    return found


def build_contact(contact: Dict[str, str], stats: Dict[str, object], enriched: Dict[str, object]) -> Dict[str, object]:
    scored = score_contact(contact, stats)
    reasons = list(scored["reasons"])
    naf, size_code = enriched.get("naf", ""), enriched.get("size_code", "")
    if naf:
        from prospect import SECTORS  # type: ignore  #-sector weights already encoded in COMPANY_SIGNALS
        if naf in SECTORS and SECTORS[naf][1] >= 3:
            reasons.append(f"code NAF {naf} ({SECTORS[naf][0]}) : besoin design récurrent")
    if size_code in ("01", "02", "03", "11", "12"):
        reasons.append("petite structure : pas de designer interne, budget accessible")
    last = stats["last"]
    return {
        "linkedin_url": contact["url"],
        "name": contact["name"],
        "first_name": contact["first_name"],
        "company": contact["company"],
        "title": contact["title"],
        "degree": "",  # renseigné à la main si besoin
        "connected_on": contact["connected_on"],
        "siren": enriched.get("siren", "") or "",
        "naf": naf,
        "city": enriched.get("city", "") or "",
        "messages": stats["messages"],
        "comments": stats["comments"],
        "reactions": stats["reactions"],
        "last_interaction": last.isoformat() if last else "",
        "score": scored["score"],
        "segment": segment_of(scored, stats),
        "why": " ; ".join(reasons) or "aucun signal fort : garde pour la veille",
        "linkedin_message": "", "referral_message": "", "referral_ask": "",
        "updated_at": datetime.now().isoformat(timespec="seconds"),
    }


def fit(text: str, limit: int = 300) -> str:
    """LinkedIn coupe un message privé au-delà de 300 caractères : on rogne sur une phrase entière."""
    text = " ".join(text.split())
    if len(text) <= limit:
        return text
    sentences = re.findall(r"[^.!?]*[.!?]", text)
    kept = ""
    for sentence in sentences:
        if len(kept) + len(sentence) > limit:
            break
        kept += sentence
    if kept:
        return kept.strip()
    return text[:limit].rsplit(" ", 1)[0] + "…"


def build_message(contact: Dict[str, str], segment: str) -> Dict[str, str]:
    """Un message prêt à copier, selon le segment : réactiver la relation ou demander une introduction."""
    first = contact["first_name"] or contact["name"].split(" ")[0]
    company = contact["company"]
    role = contact["title"]
    portfolio = f" ({PORTFOLIO_URL})" if PORTFOLIO_URL else ""
    context = f" chez {company}" if company else ""
    role_note = f" — je vois que tu es passé{(' ' + role) if role else ''}" if company else ""

    if is_former_colleague(company):
        body = (
            f"Bonjour {first}, comme tu l'as peut-être appris, je ne fais plus partie de {company}. "
            f"Je cherche {recherche.SEARCH_PITCH}{portfolio}. "
            f"Si tu entends parler de quelque chose autour de toi, je suis preneur !"
        )
    elif segment == RELANCE:
        body = (
            f"Bonjour {first}, ça fait un moment que je ne t'ai pas écrit{context}. "
            f"Je monte pas mal de missions UI/UX en ce moment{portfolio} : si un projet passe devant toi, "
            f"pense à moi. Et sinon, tu vas bien ?"
        )
    else:
        body = (
            f"Bonjour {first}{role_note}. Je suis freelance en UI/UX{portfolio} et je cherche des missions "
            f"d'audit UX et de refonte d'interface pour des équipes qui n'ont pas de designer en interne. "
            f"Si tu croises un projet qui colle dans les mois qui viennent, je prends le lead — tu penses à qui ?"
        )
    return {
        "linkedin_message": fit(body),
        "referral_message": fit(body),
        "referral_ask": fit(
            f"Bonjour {first}, petit service : je suis freelance en UI/UX{portfolio}. Si un client ou un collègue "
            f"a un besoin d'interface, aurais-tu 2 minutes pour m'en parler ?"
        ),
        # Relances : mêmes textes que la prospection à froid, pour ne pas avoir deux voix différentes.
        "relance_1": fit(
            f"Bonjour {first}, je me permets de remonter mon message. Si le sujet n'est pas prioritaire "
            f"aujourd'hui{context}, je peux vous envoyer 3 pistes d'amélioration repérées sur votre site, "
            f"sans engagement."
        ),
        "relance_2": fit(
            f"Bonjour {first}, dernier message de ma part : je ne veux pas encombrer votre boîte. "
            f"Si un besoin en UX/UI se présente dans les prochains mois, n'hésitez pas à revenir vers moi. "
            f"Belle continuation."
        ),
    }


NETWORK_COLUMNS = [
    "linkedin_url", "name", "first_name", "company", "title", "degree", "connected_on", "siren", "naf",
    "city", "messages", "comments", "reactions", "last_interaction", "score", "segment", "why",
    "linkedin_message", "referral_message", "referral_ask", "relance_1", "relance_2", "updated_at",
]
# FOLLOWUP_COLUMNS (colonnes de pilotage des relances) vient de config/icp.yaml.


def save_contacts(contacts: List[Dict[str, object]]):
    followup.local_schema(DB_PATH, "network", "linkedin_url", NETWORK_COLUMNS)
    conn = sqlite3.connect(DB_PATH)
    placeholders = ", ".join("?" for _ in NETWORK_COLUMNS)
    updates = ", ".join(f"{c} = excluded.{c}" for c in NETWORK_COLUMNS if c != "linkedin_url")
    conn.executemany(
        f"INSERT INTO network ({', '.join(NETWORK_COLUMNS)}) VALUES ({placeholders}) "
        f"ON CONFLICT (linkedin_url) DO UPDATE SET {updates}",
        [[c[column] for column in NETWORK_COLUMNS] for c in contacts],
    )
    conn.commit()
    conn.close()


def csv_text(contacts: List[Dict[str, object]]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=NETWORK_COLUMNS + ["status"], delimiter=";")
    writer.writeheader()
    writer.writerows({**{c: contact[c] for c in NETWORK_COLUMNS}, "status": "à contacter"} for contact in contacts)
    return buffer.getvalue()


def export_csv(contacts: List[Dict[str, object]], file_path: str):
    path = Path(file_path)
    path.write_text(csv_text(contacts), encoding="utf-8-sig")
    print(f"Export CSV : {path.resolve()}")


# --- NocoDB ------------------------------------------------------------------------------
NOCODB_URL = os.getenv("NOCODB_URL", "https://app.nocodb.com").rstrip("/")
NOCODB_TOKEN = os.getenv("NOCODB_TOKEN")
NOCODB_NETWORK_TABLE_ID = os.getenv("NOCODB_NETWORK_TABLE_ID")
LONG_TEXT = {"why", "linkedin_message", "referral_message", "referral_ask", "relance_1", "relance_2",
             "notes", "title", "company"}
NUMBERS = {"score", "messages", "comments", "reactions", "relances"}


def nocodb_enabled() -> bool:
    return bool(NOCODB_TOKEN and NOCODB_NETWORK_TABLE_ID)


def network_column(name: str) -> dict:
    if name == "status":
        return {"column_name": name, "title": name, "uidt": "SingleSelect",
                "colOptions": {"options": [{"title": status} for status in NETWORK_STATUSES]}}
    if name == "segment":
        return {"column_name": name, "title": name, "uidt": "SingleSelect",
                "colOptions": {"options": [{"title": title} for title in (RELANCE, RECO, VEILLE)]}}
    uidt = "LongText" if name in LONG_TEXT else "Number" if name in NUMBERS else "SingleLineText"
    if name == "next_action_at":
        uidt = "Date"
    return {"column_name": name, "title": name, "uidt": uidt}


def table_columns(table_id: str) -> set:
    """Colonnes réellement présentes dans la table NocoDB (pour ne jamais envoyer un champ inconnu)."""
    headers = {"xc-token": NOCODB_TOKEN}
    response = requests.get(f"{NOCODB_URL}/api/v2/meta/tables/{table_id}", headers=headers, timeout=30)
    if not response.ok:
        raise requests.RequestException(f"Table NocoDB illisible : {response.status_code}")
    return {column.get("title") for column in response.json().get("columns", []) if column.get("title")}


def create_nocodb_table() -> Optional[str]:
    """Crée la table « Réseau » si le jeton a les droits méta. Renvoie son identifiant."""
    base_id = os.getenv("NOCODB_BASE_ID")
    if not (NOCODB_TOKEN and base_id):
        return None
    headers = {"xc-token": NOCODB_TOKEN}
    response = requests.post(
        f"{NOCODB_URL}/api/v2/meta/bases/{base_id}/tables",
        headers=headers,
        json={"table_name": "network", "title": "Réseau",
              "columns": [network_column(name)
                          for name in NETWORK_COLUMNS + FOLLOWUP_COLUMNS + ["status", "notes"]]},
        timeout=30,
    )
    if not response.ok:
        return None
    table_id = response.json()["id"]
    from dotenv import set_key
    set_key(".env", "NOCODB_NETWORK_TABLE_ID", table_id)
    print(f"Table « Réseau » créée ({table_id}), identifiant enregistré dans .env")
    return table_id


def nocodb_records(table_id: str, fields: str):
    endpoint = f"{NOCODB_URL}/api/v2/tables/{table_id}/records"
    headers = {"xc-token": NOCODB_TOKEN}
    rows, offset = [], 0
    while True:
        response = requests.get(endpoint, headers=headers,
                                 params={"fields": fields, "limit": 1000, "offset": offset}, timeout=20)
        response.raise_for_status()
        page = response.json()
        rows.extend(page.get("list", []))
        if page.get("pageInfo", {}).get("isLastPage", True):
            return endpoint, headers, rows
        offset += 1000


def sync_nocodb(contacts: List[Dict[str, object]]) -> int:
    """Alimente le tableau de suivi : nouveau contact ajouté, existant mis à jour (hors statut / notes)."""
    table_id = NOCODB_NETWORK_TABLE_ID or create_nocodb_table()
    if not table_id:
        return -1  # jeton ou base absents : l'appelant affiche le CSV à la place

    endpoint, headers, rows = nocodb_records(table_id, "Id,linkedin_url")
    known = {str(row.get("linkedin_url")): row["Id"] for row in rows}
    # La table peut avoir été créée avant une version du script : on n'envoie que les champs présents.
    present = table_columns(table_id)
    columns = [c for c in NETWORK_COLUMNS if c in present] or NETWORK_COLUMNS

    def cell(name, value):
        if value in (None, ""):
            return None
        return int(value) if name in NUMBERS else str(value)

    new_rows = [
        {**{c: cell(c, contact[c]) for c in columns}, **({"status": "à contacter"} if "status" in present else {})}
        for contact in contacts if str(contact["linkedin_url"]) not in known
    ]
    updates = [
        {"Id": known[str(contact["linkedin_url"])], **{c: cell(c, contact[c]) for c in columns}}
        for contact in contacts if str(contact["linkedin_url"]) in known
    ]
    for start in range(0, len(new_rows), 100):
        requests.post(endpoint, headers=headers, json=new_rows[start:start + 100], timeout=30).raise_for_status()
    for start in range(0, len(updates), 100):
        requests.patch(endpoint, headers=headers, json=updates[start:start + 100], timeout=30).raise_for_status()
    return len(new_rows)


# --- Relances --------------------------------------------------------------------------------
# Toute la mécanique (échéance, tri, statut suivant) est dans followup.py, partagée avec les
# prospects à froid. Les colonnes, les statuts et le rythme viennent de config/icp.yaml.
FOLLOWUP_FIELDS = "Id,linkedin_url,name,first_name,segment,status,next_action_at,relances,score," \
                  "linkedin_message,relance_1,relance_2"
# Statut -> (colonne du message à envoyer, jours avant la prochaine relance), depuis la config.
FOLLOWUP_STEPS = {status: (step["colonne"], step["jours"])
                  for status, step in followup.STEPS_BY_SCOPE["reseau"].items()}
CLOSED_STATUSES = followup.CLOSED_STATUSES


def followups_ready() -> bool:
    """Vérifie les colonnes de pilotage et les crée si elles manquent (pas de manip manuelle dans NocoDB)."""
    if not nocodb_enabled():
        return False
    try:
        followup.nocodb_schema(
            NOCODB_URL, NOCODB_TOKEN, NOCODB_NETWORK_TABLE_ID,
            {name: followup.date_column(name) for name in FOLLOWUP_COLUMNS},
        )
        return True
    except requests.RequestException:
        return False


def followup_rows() -> List[Dict[str, object]]:
    """Toutes les lignes du tableau « Réseau » avec leurs colonnes de relance."""
    _, _, rows = nocodb_records(NOCODB_NETWORK_TABLE_ID, FOLLOWUP_FIELDS)
    return rows


def due_followups(rows: Optional[List[dict]] = None, today: Optional[date] = None) -> List[dict]:
    """Contacts à écrire aujourd'hui, avec le bon message (mécanique partagée, scope « reseau »)."""
    if rows is None:
        rows = followup_rows()
    return followup.due(rows, "reseau", today)


def followup_label(row: Dict[str, object]) -> str:
    """Ce qu'on envoie maintenant, d'après le statut réel — pas d'après un compteur qui peut mentir."""
    return followup.label(row, "reseau")


def mark_sent(rows: List[Dict[str, object]], count: int, today: Optional[date] = None) -> List[str]:
    """Marque `count` contacts comme écrits et programme la relance suivante (J+4 puis J+10).

    Renvoie les « Id » NocoDB mis à jour. L'utilisateur a réellement envoyé les messages : le script
    ne se contente pas de le croire, c'est sa commande qui l'affirme.
    """
    updated = []
    if rows:
        endpoint, headers, _ = nocodb_records(NOCODB_NETWORK_TABLE_ID, "Id")  # une seule requête, pas une par ligne
        for payload in followup.payloads(rows[:count], "reseau", today):
            requests.patch(endpoint, headers=headers, json=[payload], timeout=30).raise_for_status()
            updated.append(payload["Id"])
    return updated


def run(archive: Path, min_score: int, enrich_companies: int, workers: int) -> List[Dict[str, object]]:
    stats = interaction_index(archive)
    connections = load_connections(archive)
    if not connections:
        raise SystemExit(
            "Aucune connexion lue. Vérifie que Connections.csv est dans le dossier de l'archive.\n"
            "LinkedIn : Paramètres & confidentialité → Données → « Obtenir une archive » (5 à 10 jours)."
        )
    print(f"1/3 {len(connections)} contacts lus, {len(stats)} avec une interaction détectée")

    shortlist = sorted(connections, key=lambda c: score_contact(c, stats.get(normalize(c["name"]), _empty()))["score"],
                       reverse=True)
    to_enrich = shortlist[:enrich_companies] if enrich_companies else []
    enriched: Dict[str, Dict[str, object]] = {}
    if to_enrich:
        print(f"2/3 Enrichissement NAF / taille de {len(to_enrich)} entreprises ({workers} en parallèle)...")
        with ThreadPoolExecutor(max_workers=workers) as pool:
            for contact, result in zip(to_enrich, pool.map(enrich_company, to_enrich)):
                enriched[normalize(contact["name"])] = result
    else:
        print("2/3 Enrichissement des entreprises ignoré (--enrich-companies 0)")

    contacts = []
    for contact in connections:
        contact_stats = stats.get(normalize(contact["name"]), _empty())
        built = build_contact(contact, contact_stats, enriched.get(normalize(contact["name"]), {}))
        built.update(build_message(contact, built["segment"]))
        if built["score"] >= min_score:
            contacts.append(built)
    contacts.sort(key=lambda c: c["score"], reverse=True)
    print(f"3/3 {len(contacts)} contacts au-dessus de {min_score}/100")
    save_contacts(contacts)
    return contacts


def _empty() -> Dict[str, object]:
    return {"messages": 0, "comments": 0, "reactions": 0, "last": None}


def print_top(contacts: List[Dict[str, object]], count: int = 20):
    for contact in contacts[:count]:
        line = f"[{contact['score']:>3}/100] {contact['name']} · {contact['segment']}"
        detail = " · ".join(part for part in (contact["title"], contact["company"]) if part)
        print(f"{line}\n     {detail or 'sans poste connu'}")
        print(f"     {contact['why']}")
        print(f"     « {contact['linkedin_message']} »")


def main():
    parser = argparse.ArgumentParser(description="Automatise le tri et le suivi de ton réseau LinkedIn")
    parser.add_argument("--archive", default="linkedin_export", help="Dossier de l'archive LinkedIn")
    parser.add_argument("--min-score", type=int, default=40, help="Score minimum pour être retenu")
    parser.add_argument("--enrich-companies", type=int, default=25,
                        help="Nombre d'entreprises à vérifier dans l'API Recherche d'entreprises (0 = aucune)")
    parser.add_argument("--workers", type=int, default=12)
    parser.add_argument("--export", help="Chemin du fichier CSV exporté")
    parser.add_argument("--print", dest="do_print", action="store_true", help="Affiche le top des contacts")
    args = parser.parse_args()

    contacts = run(Path(args.archive), args.min_score, args.enrich_companies, args.workers)
    if args.do_print:
        print()
        print_top(contacts)
    else:
        for segment in (RELANCE, RECO, VEILLE):
            print(f"  {segment} : {sum(1 for c in contacts if c['segment'] == segment)}")
    if args.export:
        export_csv(contacts, args.export)
    if nocodb_enabled():
        print(f"NocoDB : {sync_nocodb(contacts)} nouveaux contacts ajoutés")
    elif NOCODB_TOKEN:
        print("NocoDB : table « Réseau » absente, export CSV à importer (voir README)")


if __name__ == "__main__":
    main()