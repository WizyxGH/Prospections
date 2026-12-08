import hashlib
import html
import io
import json
import os
import sqlite3
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

_CORE_DIR = str(Path(__file__).resolve().parent / "core")
if _CORE_DIR not in sys.path:
    sys.path.insert(0, _CORE_DIR)

import requests
import telebot
from dotenv import load_dotenv

import followup
import prospect
import network
import storage
from app import search_for_type
from missions import search_local_jobs

load_dotenv()

# Les deux flux de relance partagent la même mécanique (followup.py) ; seuls le tableau
# NocoDB, les statuts et le libellé diffèrent.
SCOPE_LABELS = {"reseau": "réseau LinkedIn", "prospects": "prospects à froid"}
SCOPE_COMMANDS = {"reseau": "reseau", "prospects": "prospects"}
SCOPE_MODULES = {"reseau": network, "prospects": prospect}
SCOPE_SETUP = {
    "reseau": "NOCODB_TOKEN et NOCODB_NETWORK_TABLE_ID",
    "prospects": "NOCODB_TOKEN et NOCODB_TABLE_ID",
}

TOKEN = os.getenv("TELEGRAM_BOT_TOKEN")
DB_PATH = Path(os.getenv("JOB_DB_PATH", "jobs.db"))
DEFAULT_LIMIT = int(os.getenv("DEFAULT_LIMIT", "5"))
# Base hébergée : Postgres (ex. Neon) ou Turso si défini, sinon SQLite local
DATABASE_URL = os.getenv("DATABASE_URL")
TURSO_DATABASE_URL = os.getenv("TURSO_DATABASE_URL")
TURSO_AUTH_TOKEN = os.getenv("TURSO_AUTH_TOKEN")
# URL publique du service : active le mode webhook (Render la fournit automatiquement)
WEBHOOK_URL = os.getenv("WEBHOOK_URL") or os.getenv("RENDER_EXTERNAL_URL")
PORT = int(os.getenv("PORT", "8080"))
# Dossier où le bot range les fichiers de l'archive LinkedIn envoyés depuis le téléphone
ARCHIVE_DIR = Path(os.getenv("NETWORK_ARCHIVE_DIR", "linkedin_archive"))
JOB_KINDS = {"freelance", "cdi", "local", "both"}

bot = telebot.TeleBot(TOKEN) if TOKEN else None


class _PgConnection:
    """Enveloppe psycopg pour garder l'API sqlite3 (placeholders ?, execute direct)."""

    def __init__(self, url):
        import psycopg
        from psycopg.rows import dict_row

        self._conn = psycopg.connect(url, row_factory=dict_row)

    def execute(self, sql, params=()):
        return self._conn.execute(sql.replace("?", "%s"), params)

    def commit(self):
        self._conn.commit()

    def close(self):
        self._conn.close()


class _TursoResult:
    def __init__(self, rows):
        self._rows = rows

    def fetchall(self):
        return self._rows


class _TursoConnection:
    """Accès à Turso via son API HTTP, avec la même interface que sqlite3."""

    def __init__(self, url, auth_token):
        self._endpoint = url.replace("libsql://", "https://", 1).rstrip("/") + "/v2/pipeline"
        self._headers = {"Authorization": f"Bearer {auth_token}"}

    @staticmethod
    def _encode(value):
        if value is None:
            return {"type": "null"}
        if isinstance(value, bool) or isinstance(value, int):
            return {"type": "integer", "value": str(int(value))}
        if isinstance(value, float):
            return {"type": "float", "value": value}
        return {"type": "text", "value": str(value)}

    @staticmethod
    def _decode(cell):
        if cell["type"] == "null":
            return None
        if cell["type"] == "integer":
            return int(cell["value"])
        return cell["value"]

    def execute(self, sql, params=()):
        body = {
            "requests": [
                {"type": "execute", "stmt": {"sql": sql, "args": [self._encode(v) for v in params]}},
                {"type": "close"},
            ]
        }
        response = requests.post(self._endpoint, json=body, headers=self._headers, timeout=15)
        response.raise_for_status()
        outcome = response.json()["results"][0]
        if outcome["type"] != "ok":
            raise RuntimeError(f"Erreur Turso : {outcome.get('error')}")
        result = outcome["response"]["result"]
        names = [col["name"] for col in result["cols"]]
        rows = [{name: self._decode(cell) for name, cell in zip(names, row)} for row in result["rows"]]
        return _TursoResult(rows)

    def commit(self):
        pass

    def close(self):
        pass


def get_db_connection():
    if DATABASE_URL:
        return _PgConnection(DATABASE_URL)
    if TURSO_DATABASE_URL:
        return _TursoConnection(TURSO_DATABASE_URL, TURSO_AUTH_TOKEN)
    conn = storage.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db():
    id_column = "SERIAL PRIMARY KEY" if DATABASE_URL else "INTEGER PRIMARY KEY AUTOINCREMENT"
    conn = get_db_connection()
    conn.execute(
        f"""
        CREATE TABLE IF NOT EXISTS offers (
            id {id_column},
            title TEXT,
            url TEXT,
            source TEXT,
            summary TEXT,
            kind TEXT,
            city TEXT,
            score INTEGER,
            searched_at TEXT,
            payload TEXT
        )
        """
    )
    conn.commit()
    conn.close()


def save_offers(offers, kind: str, city: str):
    conn = get_db_connection()
    for offer in offers:
        conn.execute(
            """
            INSERT INTO offers (title, url, source, summary, kind, city, score, searched_at, payload)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                offer.title,
                offer.url,
                offer.source,
                offer.summary,
                kind,
                city,
                offer.score,
                offer.searched_at,
                json.dumps({
                    "title": offer.title,
                    "url": offer.url,
                    "source": offer.source,
                    "summary": offer.summary,
                    "kind": kind,
                    "city": city,
                    "score": offer.score,
                }, ensure_ascii=False),
            ),
        )
    conn.commit()
    conn.close()


def format_results(results, city: str, kind: str, full_remote_only: bool = False) -> str:
    location_label = "Full remote · France" if full_remote_only else city
    if not results:
        return (
            f"<b>Aucune offre {html.escape(kind.upper())}</b> détectée"
            f" <b>{html.escape(location_label)}</b>.\n\n"
            "Essaie une autre ville ou un autre mot-clé."
        )

    section_titles = {
        "freelance": "Missions freelance UI/UX",
        "cdi": "CDI UI/UX full remote" if full_remote_only else "CDI UI/UX",
        "local": "Postes locaux (vente / influence)",
    }
    blocks = []
    current_section, index = None, 0
    for offer in results:
        if offer.offer_type != current_section:
            current_section, index = offer.offer_type, 0
            blocks.append(
                f"<b>{html.escape(section_titles.get(current_section, current_section.upper()))}</b>"
                f" · {html.escape(location_label)}"
            )
        index += 1
        title = html.escape(offer.title, quote=False)
        url = html.escape(offer.url, quote=True)
        source = html.escape(offer.source, quote=False)
        summary = html.escape(offer.summary or "Pas de résumé disponible.", quote=False)
        blocks.append(
            f"<b>{index}. {title}</b>\n"
            f"<a href=\"{url}\">Voir l'offre</a>\n"
            f"<i>{source} · score {offer.score}/100</i>\n"
            f"{summary}"
        )

    message = blocks[0]
    for block in blocks[1:]:
        candidate = f"{message}\n\n{block}"
        if len(candidate) > 3900:
            message += "\n\n<i>Résultats supplémentaires non affichés.</i>"
            break
        message = candidate
    return message


def run_search(kind: str, city: str, limit: int, save: bool = True, full_remote_only: bool = False):
    if kind not in JOB_KINDS:
        raise ValueError("Type invalide. Utilise freelance, cdi, local ou both.")

    results = []
    if kind in {"cdi", "both"}:
        cdi_results = search_for_type("cdi", city, limit, full_remote_only=full_remote_only)
        if save:
            save_offers(cdi_results, "cdi", city)
        results.extend(cdi_results)
    if kind in {"cdi", "local", "both"} and not full_remote_only:
        # CDI locaux hors design (vente, influence / social media) — pas pertinent en full remote
        local_results = search_local_jobs(city, limit)
        if save:
            save_offers(local_results, "local", city)
        results.extend(local_results)
    if kind in {"freelance", "both"}:
        freelance_results = search_for_type("freelance", city, limit, full_remote_only=full_remote_only)
        if save:
            save_offers(freelance_results, "freelance", city)
        results.extend(freelance_results)
    return results


# Recherches de posts LinkedIn : personnes qui cherchent un designer (connexion LinkedIn requise pour les voir)
POST_SEARCHES = [
    ("Cherche UX/UI freelance", '"UX" "freelance" (recherche OR cherche OR besoin)'),
    ("Cherche product designer", '"product designer" freelance (recherche OR cherche OR mission)'),
    ("Mission design à pourvoir", '"mission" ("UI designer" OR "UX designer" OR "designer UI/UX")'),
    ("Besoin d'un designer", '("besoin d\'un" OR "cherchons un" OR "recrutons un") ("UX" OR "UI" OR "product designer") freelance'),
]


def linkedin_posts_links() -> str:
    lines = ["<b>Posts LinkedIn récents</b> (triés par date, ouvre-les connecté à LinkedIn)"]
    for label, query in POST_SEARCHES:
        for period, period_label in (("past-24h", "24 h"), ("past-week", "7 jours")):
            url = (
                "https://www.linkedin.com/search/results/content/?keywords=" + quote(query)
                + f"&datePosted=%22{period}%22&sortBy=%22date_posted%22"
            )
            lines.append(f"• <a href=\"{html.escape(url, quote=True)}\">{html.escape(label)} · {period_label}</a>")
    lines.append(
        "\nAstuce : les posts avec peu de commentaires sont ceux où tu as le plus de chances d'être vu. "
        "Réponds en commentaire et en message privé."
    )
    return "\n".join(lines)


def format_prospects(prospects, zone: str) -> str:
    if not prospects:
        return f"Aucun prospect trouvé pour {html.escape(zone)}."
    blocks = [f"<b>Meilleurs prospects</b> · {html.escape(zone)}"]
    for index, p in enumerate(prospects, start=1):
        contact = p["emails"] or p["phones"] or p["website"] or "pas de contact trouvé"
        lines = [
            f"<b>{index}. {html.escape(p['name'])}</b> · score {p['score']}/100",
            f"<i>{html.escape(p['sector'])} · {html.escape(p['size'])} · {html.escape(p['city'])}</i>",
        ]
        if p["decision_makers"]:
            lines.append(html.escape(p["decision_makers"]))
        lines.append(html.escape(contact))
        if p["website"] and p["website"] not in contact:
            lines.append(html.escape(p["website"]))
        lines.append(f"« {html.escape(p['icebreaker'], quote=False)} »")
        blocks.append("\n".join(lines))
    message = blocks[0]
    for block in blocks[1:]:
        if len(message) + len(block) > 3900:
            break
        message += "\n\n" + block
    return message


SEGMENT_LABELS = {
    network.RELANCE: "à relancer",
    network.RECO: "à demander une recommandation",
    network.VEILLE: "en veille (pas d'action)",
}


def format_network(contacts, count: int) -> str:
    if not contacts:
        return (
            "Aucun contact au-dessus du seuil. Passe un seuil plus bas :\n"
            "<code>/reseau 10 25</code> (10 contacts, score minimum 25)."
        )
    counts = {segment: sum(1 for c in contacts if c["segment"] == segment)
              for segment in (network.RELANCE, network.RECO, network.VEILLE)}
    blocks = [
        "<b>Réseau LinkedIn</b>\n"
        + " · ".join(f"{SEGMENT_LABELS[segment]} : {counts[segment]}" for segment in SEGMENT_LABELS)
    ]
    for index, contact in enumerate(contacts[:count], start=1):
        lines = [f"<b>{index}. {html.escape(contact['name'])}</b> · {html.escape(contact['segment'])} · "
                 f"score {contact['score']}/100"]
        detail = " · ".join(part for part in (contact["title"], contact["company"]) if part)
        if detail:
            lines.append(f"<i>{html.escape(detail)}</i>")
        if contact["linkedin_url"]:
            lines.append(f"<a href=\"{html.escape(contact['linkedin_url'], quote=True)}\">Voir sur LinkedIn</a>")
        lines.append(f"<i>{html.escape(contact['why'], quote=False)}</i>")
        lines.append(f"« {html.escape(contact['linkedin_message'], quote=False)} »")
        blocks.append("\n".join(lines))
    message = blocks[0]
    for block in blocks[1:]:
        if len(message) + len(block) > 3900:
            message += "\n\n<i>Suite dans le CSV.</i>"
            break
        message += "\n\n" + block
    return message


def format_followups(due, count: int, scope: str) -> str:
    """Ce qu'il faut écrire aujourd'hui, dans l'ordre, avec le message à copier.

    `scope` vaut « reseau » ou « prospects » : seul le libellé de l'étape change.
    """
    if not due:
        return {
            "reseau": "Rien à relancer aujourd'hui. Lance <b>/reseau</b> si tu n'as pas encore de contacts triés.",
            "prospects": "Rien à relancer aujourd'hui. Lance <b>/prospects</b> pour trouver de nouvelles cibles.",
        }[scope]
    overdue = sum(1 for row in due if row["overdue"])
    header = [f"<b>Relances du jour · {SCOPE_LABELS[scope]}</b>"]
    if overdue:
        header.append(f"<i>{overdue} en retard</i>")
    blocks = ["\n".join(header)]
    for index, row in enumerate(due[:count], start=1):
        label = followup.label(row, scope)
        late = f" · en retard de {row['days_late']} j" if row["overdue"] else ""
        who = row.get("name") or row.get("website") or ""
        block = (f"<b>{index}. {html.escape(who)}</b> · {label}{late}\n"
                 f"« {html.escape(row['message'], quote=False)} »")
        if row.get("linkedin_url"):
            block += f"\n<a href=\"{html.escape(row['linkedin_url'], quote=True)}\">Ouvrir la conversation</a>"
        elif row.get("website"):
            block += f"\n<a href=\"{html.escape(row['website'], quote=True)}\">Ouvrir le site</a>"
        blocks.append(block)
    message = blocks[0]
    for block in blocks[1:]:
        if len(message) + len(block) > 3900:
            message += "\n\n<i>Suite au prochain appel, ou passe un nombre plus petit.</i>"
            break
        message += "\n\n" + block
    message += (f"\n\nQuand tu as envoyé les {min(count, len(due))} premiers : <code>/envoye "
                f"{SCOPE_COMMANDS[scope]} {min(count, len(due))}</code>")
    return message


def notify_searching(message):
    bot.send_chat_action(message.chat.id, "typing")
    bot.reply_to(message, "🔎 Recherche en cours (environ 1 minute)...")


if bot:
    @bot.message_handler(commands=["posts"])
    def handle_posts(message):
        bot.reply_to(message, linkedin_posts_links(), parse_mode="HTML", disable_web_page_preview=True)


    @bot.message_handler(commands=["reseau", "network"])
    def handle_network(message):
        args = message.text.split()[1:]
        count = int(args[0]) if args and args[0].isdigit() else 8
        min_score = int(args[1]) if len(args) > 1 and args[1].isdigit() else 40

        if not (ARCHIVE_DIR / "Connections.csv").exists():
            bot.reply_to(
                message.chat.id,
                "Aucun fichier de connexion reçu.\n\n"
                "Envoie-moi <b>Connections.csv</b> (extrait de l'archive LinkedIn : Paramètres → Données → "
                "« Obtenir une archive »), puis relance /reseau.\n"
                "Ajoute Messages.csv et Comments.csv si tu les as : les interactions réelles remontent le score.",
                parse_mode="HTML",
            )
            return

        bot.send_chat_action(message.chat.id, "typing")
        bot.reply_to(message, "🔎 Analyse de ton réseau LinkedIn...")
        try:
            found = network.run(ARCHIVE_DIR, min_score=min_score, enrich_companies=25, workers=12)
        except (SystemExit, requests.RequestException) as error:
            bot.reply_to(message.chat.id, f"Échec de l'analyse : {error}")
            return
        bot.reply_to(message, format_network(found, count), parse_mode="HTML", disable_web_page_preview=True)

        csv_file = io.BytesIO(network.csv_text(found).encode("utf-8-sig"))
        csv_file.name = "reseau_linkedin.csv"
        bot.send_document(
            message.chat.id, csv_file,
            caption=f"{len(found)} contacts triés, avec le segment d'action et le message prêt à copier.",
        )
        if network.NOCODB_TOKEN:
            try:
                added = network.sync_nocodb(found)
                message_text = (f"{added} contacts ajoutés au tableau « Réseau »." if added >= 0
                                else "Tableau « Réseau » indisponible : importe le CSV dans NocoDB.")
            except requests.RequestException as error:
                message_text = f"NocoDB indisponible : {error}"
            bot.send_message(message.chat.id, message_text)


    @bot.message_handler(content_types=["document"])
    def handle_archive_file(message):
        """Reçoit les CSV de l'archive LinkedIn envoyés depuis le téléphone."""
        document = message.document
        name = Path(document.file_name or "").name
        if not name.lower().endswith(".csv"):
            return  # on laisse les autres pièces jointes de côté
        try:
            ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
            downloaded = bot.download_file(document.file_id)
            target = ARCHIVE_DIR / name
            with open(target, "wb") as handle:
                handle.write(downloaded)
        except (OSError, requests.RequestException) as error:
            bot.reply_to(message.chat.id, f"Fichier non enregistré : {error}")
            return
        bot.reply_to(
            message.chat.id,
            f"Reçu : {html.escape(name)}.\nLance <b>/reseau</b> pour trier le réseau.",
            parse_mode="HTML",
        )


    @bot.message_handler(commands=["relances", "relance"])
    def handle_followups(message):
        args = message.text.split()[1:]
        scope = args[0] if args and args[0] in SCOPE_MODULES else "reseau"
        rest = args[1:] if args and args[0] in SCOPE_MODULES else args
        count = int(rest[0]) if rest and rest[0].isdigit() else 6
        module = SCOPE_MODULES[scope]

        if not module.nocodb_enabled():
            bot.reply_to(message, f"Relances indisponibles : renseigne {SCOPE_SETUP[scope]}.")
            return
        if not module.followups_ready():
            bot.reply_to(
                message.chat.id,
                f"NocoDB ne répond pas pour le tableau « {SCOPE_LABELS[scope]} ». "
                "Vérifie le jeton et les droits sur la table, puis relance.",
                parse_mode="HTML",
            )
            return
        try:
            due = module.due_followups()
        except requests.RequestException as error:
            bot.reply_to(message.chat.id, f"NocoDB indisponible : {error}")
            return
        bot.reply_to(message, format_followups(due, count, scope), parse_mode="HTML", disable_web_page_preview=True)

    @bot.message_handler(commands=["envoye"])
    def handle_mark_sent(message):
        """L'utilisateur confirme avoir réellement écrit : le script programme la relance suivante."""
        args = message.text.split()[1:]
        scope = args[0] if args and args[0] in SCOPE_MODULES else "reseau"
        rest = args[1:] if args and args[0] in SCOPE_MODULES else args
        count = int(rest[0]) if rest and rest[0].isdigit() else 1
        module = SCOPE_MODULES[scope]
        if not module.nocodb_enabled() or not module.followups_ready():
            bot.reply_to(message, "Relances indisponibles (voir /relances).")
            return
        try:
            due = module.due_followups()
            if not due:
                bot.reply_to(message.chat.id, "Rien à relancer : aucun message en attente.")
                return
            updated = module.mark_sent(due, count)
        except requests.RequestException as error:
            bot.reply_to(message.chat.id, f"NocoDB indisponible : {error}")
            return
        bot.reply_to(
            message,
            f"{len(updated)} {SCOPE_LABELS[scope]} marqué(s) « message envoyé ». "
            f"Prochaine relance dans {followup.next_steps_text(scope)}.",
        )


    @bot.message_handler(commands=["prospects"])
    def handle_prospects(message):
        args = message.text.split()[1:]
        zone = args[0].lower() if args else "06"
        count = int(args[1]) if len(args) > 1 and args[1].isdigit() else 5
        departements = [] if zone == "france" else [d.strip() for d in zone.split(",") if d.strip()]

        bot.send_chat_action(message.chat.id, "typing")
        bot.reply_to(message, "🔎 Prospection en cours : entreprises, sites et contacts (environ 1 minute)...")
        found = prospect.run(departements, list(prospect.SECTORS), max(30, count), workers=24)
        bot.reply_to(message, format_prospects(found[:count], zone), parse_mode="HTML", disable_web_page_preview=True)

        csv_file = io.BytesIO(prospect.csv_text(found).encode("utf-8-sig"))
        csv_file.name = f"prospects_{zone.replace(',', '-')}.csv"
        bot.send_document(
            message.chat.id, csv_file,
            caption=f"{len(found)} prospects avec contacts, accroche, email, relances J+4 / J+10 et message LinkedIn.",
        )
        if prospect.nocodb_enabled():
            try:
                bot.send_message(message.chat.id, f"NocoDB : {prospect.sync_nocodb(found)} nouveaux prospects ajoutés.")
            except requests.RequestException as error:
                bot.send_message(message.chat.id, f"NocoDB indisponible : {error}")


    @bot.message_handler(commands=["start", "help"])
    def handle_help(message):
        help_text = (
            "Bienvenue. Commandes disponibles :\n"
            "Commandes disponibles :\n\n"
            "<b>/jobs [type] [localisation] [nombre]</b>\n"
            "  type        : <code>freelance</code> | <code>cdi</code> | <code>both</code> | <code>local</code>  (défaut : freelance)\n"
            "  localisation: nom de ville  OU  <code>remote</code> pour full remote France (défaut : Nice)\n"
            "  Exemples :\n"
            "  · <code>/jobs</code>                  → freelance autour de Nice\n"
            "  · <code>/jobs cdi</code>               → CDI autour de Nice\n"
            "  · <code>/jobs cdi remote</code>        → CDI full remote, France entière\n"
            "  · <code>/jobs freelance remote</code>  → freelance full remote\n"
            "  · <code>/jobs both remote</code>       → tout en full remote\n"
            "  · <code>/jobs local</code>             → postes locaux vente / influence\n\n"
            "- /prospects : entreprises à démarcher dans le 06, avec contacts et messages\n"
            "- /prospects 06,83 10 · /prospects france\n"
            "- /posts : posts LinkedIn récents de gens qui cherchent un designer\n"
            "- /reseau : tri de ton réseau LinkedIn, avec le message à envoyer\n"
            "- /reseau 8 25 : 8 contacts affichés, score minimum 25\n"
            "  (envoie d'abord Connections.csv de l'archive LinkedIn au bot)\n"
            "- /relances : relances du réseau LinkedIn (par défaut)\n"
            "- /relances prospects : relances des entreprises à froid\n"
            "- /relances prospects 6 : 6 relances à envoyer aujourd'hui\n"
            "- /envoye 5 : j'ai écrit aux 5 premiers du réseau, programme la relance\n"
            "- /envoye prospects 5 : même chose pour les prospects à froid\n"
            "- /history Nice cdi · /last Nice freelance\n"
            "- /help"
        )
        bot.reply_to(message, help_text, parse_mode="HTML")


    @bot.message_handler(commands=["cdi", "freelance"])
    def handle_legacy_kind(message):
        command = message.text.split()[0][1:].lower()
        args = message.text.split()[1:]

        city = args[0] if len(args) > 0 and not args[0].isdigit() else "Nice"
        limit = int(args[1]) if len(args) > 1 and args[1].isdigit() else DEFAULT_LIMIT
        notify_searching(message)
        results = run_search(command, city, limit)
        bot.reply_to(message, format_results(results, city, command), parse_mode="HTML", disable_web_page_preview=True)


    @bot.message_handler(commands=["jobs"])
    def handle_jobs(message):
        """Syntaxe : /jobs [type] [localisation] [nombre]

        type        : freelance | cdi | both | local  (défaut : freelance)
        localisation: nom de ville OU « remote » pour full remote France (défaut : Nice)
        nombre      : nombre max d'offres (défaut : DEFAULT_LIMIT)

        Exemples :
          /jobs                      → freelance autour de Nice
          /jobs cdi                  → CDI autour de Nice
          /jobs cdi remote           → CDI full remote, France entière
          /jobs freelance remote     → missions freelance full remote
          /jobs both remote          → tout en full remote
          /jobs cdi Nice             → CDI autour de Nice
          /jobs local                → postes locaux vente / influence autour de Nice
        """
        # Analyse des arguments : /jobs [type] [localisation] [nombre]
        args = message.text.split()[1:]  # on ignore la commande elle-même

        kind = "freelance"
        city = "Nice"
        limit = DEFAULT_LIMIT
        full_remote_only = False

        for arg in args:
            low = arg.lower()
            if low in JOB_KINDS:
                kind = low
            elif low == "remote":
                full_remote_only = True
            elif arg.isdigit():
                limit = int(arg)
            else:
                city = arg.capitalize()  # nom de ville, ex. "Nice", "Paris"

        if kind not in JOB_KINDS:
            bot.reply_to(
                message,
                "Type invalide. Utilise : <code>freelance</code>, <code>cdi</code>, <code>both</code> ou <code>local</code>.\n\n"
                "Exemple : <code>/jobs cdi remote</code>",
                parse_mode="HTML",
            )
            return

        if kind == "local" and full_remote_only:
            bot.reply_to(message, "Les postes locaux sont sur site : le mode <code>remote</code> ne s'applique pas.", parse_mode="HTML")
            return

        notify_searching(message)
        results = run_search(kind, city, limit, full_remote_only=full_remote_only)
        bot.reply_to(
            message,
            format_results(results, city, kind, full_remote_only=full_remote_only),
            parse_mode="HTML",
            disable_web_page_preview=True,
        )


    @bot.message_handler(commands=["history"])
    def handle_history(message):
        args = message.text.split()
        if len(args) < 2:
            bot.reply_to(message, "Usage: /history Nice cdi")
            return

        city = args[1]
        kind = args[2] if len(args) > 2 else "both"

        conn = get_db_connection()
        rows = conn.execute(
            "SELECT title, url, source, summary, score FROM offers WHERE city = ? AND kind = ? ORDER BY id DESC LIMIT 5",
            (city, kind),
        ).fetchall()
        conn.close()

        if not rows:
            bot.reply_to(message, f"Aucun historique pour {city} / {kind}.")
            return

        lines = [f"Historique {kind.upper()} - {city} :"]
        for row in rows:
            lines.append(f"- {row['title']}\n  {row['url']}\n  score {row['score']}")
        bot.reply_to(message, "\n\n".join(lines)[:4000])


    @bot.message_handler(commands=["last"])
    def handle_last(message):
        args = message.text.split()
        city = args[1] if len(args) > 1 else "Nice"
        kind = args[2] if len(args) > 2 else "both"

        conn = get_db_connection()
        rows = conn.execute(
            "SELECT title, url, source, summary, score FROM offers WHERE city = ? AND kind IN (?, 'both') ORDER BY id DESC LIMIT 5",
            (city, kind),
        ).fetchall()
        conn.close()

        if not rows:
            bot.reply_to(message, f"Aucun résultat récent pour {city} / {kind}.")
            return

        text = [f"Derniers résultats pour {city} :"]
        for row in rows:
            text.append(f"- {row['title']}\n  {row['url']}\n  score {row['score']}")
        bot.reply_to(message, "\n\n".join(text)[:4000])


    @bot.message_handler(func=lambda message: True)
    def handle_default(message):
        text = message.text.strip().lower()
        if "cdi" in text or "emploi" in text:
            city = text.split()[0] if text.split() else "Nice"
            notify_searching(message)
            offers = search_for_type("cdi", city, DEFAULT_LIMIT)
            save_offers(offers, "cdi", city)
            bot.reply_to(message, format_results(offers, city, "cdi"), parse_mode="HTML", disable_web_page_preview=True)
        elif "freelance" in text or "mission" in text:
            city = text.split()[0] if text.split() else "Nice"
            notify_searching(message)
            offers = search_for_type("freelance", city, DEFAULT_LIMIT)
            save_offers(offers, "freelance", city)
            bot.reply_to(message, format_results(offers, city, "freelance"), parse_mode="HTML", disable_web_page_preview=True)
        else:
            bot.reply_to(message, "Essaie /help pour voir les commandes.")


class WebhookHandler(BaseHTTPRequestHandler):
    secret = ""

    def do_GET(self):
        # Health check de l'hébergeur
        self._reply(200, b"ok")

    def do_HEAD(self):
        self._reply(200, b"")

    def do_POST(self):
        if self.headers.get("X-Telegram-Bot-Api-Secret-Token") != self.secret:
            self._reply(403, b"forbidden")
            return
        length = int(self.headers.get("Content-Length", 0))
        update = telebot.types.Update.de_json(self.rfile.read(length).decode("utf-8"))
        # Le bot est threadé : les handlers tournent en arrière-plan, on répond tout de suite à Telegram
        bot.process_new_updates([update])
        self._reply(200, b"ok")

    def _reply(self, status, body):
        self.send_response(status)
        self.send_header("Content-Type", "text/plain")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def run_webhook():
    WebhookHandler.secret = hashlib.sha256(TOKEN.encode()).hexdigest()[:32]
    bot.remove_webhook()
    bot.set_webhook(url=f"{WEBHOOK_URL.rstrip('/')}/webhook", secret_token=WebhookHandler.secret)
    print(f"Bot Telegram démarré en webhook sur le port {PORT}...")
    ThreadingHTTPServer(("0.0.0.0", PORT), WebhookHandler).serve_forever()


def wait_for_telegram(delay: int = 15):
    """Attend que Telegram soit joignable (ex. réseau pas encore prêt à l'ouverture de session)."""
    while True:
        try:
            bot.remove_webhook()
            return
        except requests.exceptions.ConnectionError:
            print(f"Telegram injoignable, nouvel essai dans {delay} s...", flush=True)
            time.sleep(delay)


def main():
    if not TOKEN:
        raise SystemExit("Variable d'environnement TELEGRAM_BOT_TOKEN manquante. Exemple: set TELEGRAM_BOT_TOKEN=your_token")

    init_db()
    if WEBHOOK_URL:
        run_webhook()
    else:
        wait_for_telegram()
        print("Bot Telegram démarré...")
        bot.infinity_polling()


if __name__ == "__main__":
    main()
