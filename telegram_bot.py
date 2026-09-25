import hashlib
import html
import io
import json
import os
import sqlite3
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

import requests
import telebot
from dotenv import load_dotenv

import prospect
from app import search_for_type
from missions import search_local_jobs

load_dotenv()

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
    conn = sqlite3.connect(DB_PATH)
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


def format_results(results, city: str, kind: str) -> str:
    if not results:
        return (
            f"<b>Aucune offre {html.escape(kind.upper())}</b> détectée pour "
            f"<b>{html.escape(city)}</b>.\n\n"
            "Essaie une autre ville ou un autre mot-clé."
        )

    section_titles = {
        "freelance": "Missions freelance UI/UX",
        "cdi": "CDI UI/UX",
        "local": "Postes locaux (vente / influence)",
    }
    blocks = []
    current_section, index = None, 0
    for offer in results:
        if offer.offer_type != current_section:
            current_section, index = offer.offer_type, 0
            blocks.append(
                f"<b>{html.escape(section_titles.get(current_section, current_section.upper()))}</b> · {html.escape(city)}"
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


def run_search(kind: str, city: str, limit: int, save: bool = True):
    if kind not in JOB_KINDS:
        raise ValueError("Type invalide. Utilise freelance, cdi, local ou both.")

    results = []
    if kind in {"cdi", "both"}:
        cdi_results = search_for_type("cdi", city, limit)
        if save:
            save_offers(cdi_results, "cdi", city)
        results.extend(cdi_results)
    if kind in {"cdi", "local", "both"}:
        # CDI locaux hors design (vente, influence / social media), sur site accepté
        local_results = search_local_jobs(city, limit)
        if save:
            save_offers(local_results, "local", city)
        results.extend(local_results)
    if kind in {"freelance", "both"}:
        freelance_results = search_for_type("freelance", city, limit)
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


def notify_searching(message):
    bot.send_chat_action(message.chat.id, "typing")
    bot.reply_to(message, "🔎 Recherche en cours (environ 1 minute)...")


if bot:
    @bot.message_handler(commands=["posts"])
    def handle_posts(message):
        bot.reply_to(message, linkedin_posts_links(), parse_mode="HTML", disable_web_page_preview=True)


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
            "- /jobs : missions freelance UI/UX (full remote ou autour de Nice)\n"
            "- /jobs Nice cdi : CDI UI/UX + postes locaux vente / influence\n"
            "- /jobs Nice local : seulement les postes locaux vente / influence\n"
            "- /jobs Nice both : tout\n"
            "- /prospects : entreprises à démarcher dans le 06, avec contacts et messages\n"
            "- /prospects 06,83 10 · /prospects france\n"
            "- /posts : posts LinkedIn récents de gens qui cherchent un designer\n"
            "- /history Nice freelance · /last Nice freelance\n"
            "- /help"
        )
        bot.reply_to(message, help_text)


    @bot.message_handler(commands=["cdi", "freelance"])
    def handle_legacy_kind(message):
        command = message.text.split()[0][1:].lower()
        args = message.text.split()[1:]

        city = args[0] if len(args) > 0 else "Nice"
        limit = int(args[1]) if len(args) > 1 and args[1].isdigit() else DEFAULT_LIMIT
        notify_searching(message)
        results = run_search(command, city, limit)
        bot.reply_to(message, format_results(results, city, command), parse_mode="HTML", disable_web_page_preview=True)


    @bot.message_handler(commands=["jobs"])
    def handle_jobs(message):
        args = message.text.split()
        city = args[1] if len(args) > 1 else "Nice"
        kind = args[2].lower() if len(args) > 2 else "freelance"
        limit = int(args[3]) if len(args) > 3 and args[3].isdigit() else DEFAULT_LIMIT

        if kind not in JOB_KINDS:
            bot.reply_to(message, "Type invalide. Utilise : freelance, cdi, local ou both.")
            return

        notify_searching(message)
        results = run_search(kind, city, limit)
        bot.reply_to(message, format_results(results, city, kind), parse_mode="HTML", disable_web_page_preview=True)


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
