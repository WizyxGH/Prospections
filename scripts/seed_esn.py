"""Script d'insertion des contacts cibles ESN & conseil tech dans network.db."""
import sqlite3
from datetime import datetime
from pathlib import Path

DB_PATH = Path("network.db")

PROFILES = [
    {
        "linkedin_url": "https://www.linkedin.com/search/results/all/?keywords=Nad%C3%A8ge%20Carbonell%20Smile%20Sophia",
        "name": "Nadège Carbonell",
        "first_name": "Nadège",
        "company": "Smile Sophia (Smile / UX-Republic)",
        "title": "Directrice d'agence",
        "city": "Sophia Antipolis (Biot)",
        "score": 92,
        "segment": "relance",
        "why": "Directrice de Smile Sophia (groupe incluant UX-Republic) : forte demande de profils UI/UX et design systems pour les grands comptes locaux.",
        "linkedin_message": "Bonjour Nadège, je suis UI/UX designer basé à Nice (portfolio : https://wizyx.me). Je conçois des interfaces web/mobiles et design systems Figma. Si vous avez des besoins de renfort design pour vos clients à Sophia ou en remote, je serais ravi d'échanger !",
    },
    {
        "linkedin_url": "https://www.linkedin.com/search/results/all/?keywords=J%C3%A9r%C3%A9my%20Fontaine%20AViSTO%20Sophia",
        "name": "Jérémy Fontaine",
        "first_name": "Jérémy",
        "company": "AViSTO (Advans Group)",
        "title": "Responsable d'agence / BU Director",
        "city": "Sophia Antipolis (Vallauris)",
        "score": 88,
        "segment": "relance",
        "why": "Pilote le staffing et le business de l'antenne AViSTO Sophia : projets logiciels B2B et pôle UX/UI.",
        "linkedin_message": "Bonjour Jérémy, je suis designer UX/UI freelance (ouvert opportunités) à Nice (https://wizyx.me). J'interviens sur des logiciels et dashboards complexes B2B. Si vous cherchez des profils design pour vos équipes et clients sur Sophia, n'hésitez pas !",
    },
    {
        "linkedin_url": "https://www.linkedin.com/company/exalt-company/people/?facetGeoRegion=fr%3A5805",
        "name": "Business Manager / Recrutement",
        "first_name": "Équipe",
        "company": "eXalt Azur",
        "title": "Business Manager Product & Design",
        "city": "Sophia Antipolis (Biot)",
        "score": 90,
        "segment": "relance",
        "why": "Cabinet spécialisé Product Management et Product Design sur la Côte d'Azur (Coloft Biot / Arteparc).",
        "linkedin_message": "Bonjour, je suis Product & UI/UX designer basé à Nice (https://wizyx.me). Spécialisé en ergonomie d'interfaces et design systems Figma. Travaillant sur l'écosystème Azur, je serais ravi de vous accompagner sur vos prochains staffing produit !",
    },
    {
        "linkedin_url": "https://www.linkedin.com/company/extia/people/?facetGeoRegion=fr%3A5805",
        "name": "Responsable Business Unit / Staffing",
        "first_name": "Équipe",
        "company": "Extia Sophia Antipolis",
        "title": "Responsable d'agence & Staffing Agile",
        "city": "Sophia Antipolis (Valbonne)",
        "score": 85,
        "segment": "relance",
        "why": "ESN majeure sur Sophia Antipolis, missions en régie chez les éditeurs tech et télécoms locaux.",
        "linkedin_message": "Bonjour, je suis designer UI/UX à Nice (https://wizyx.me). J'accompagne les équipes tech sur la conception de parcours utilisateurs et maquettes prêtes à intégrer. Dispo pour vos appels d'offres et missions clients sur la région.",
    },
    {
        "linkedin_url": "https://www.linkedin.com/company/davidson-consulting/people/?facetGeoRegion=fr%3A5805",
        "name": "Manager Commercial & Recrutement",
        "first_name": "Équipe",
        "company": "Davidson Consulting PACA",
        "title": "Business Manager Digital & Tech",
        "city": "Sophia Antipolis (Valbonne)",
        "score": 82,
        "segment": "relance",
        "why": "Conseil tech & digital, interventions chez les acteurs tech de la région et à Monaco.",
        "linkedin_message": "Bonjour, je suis UI/UX designer sur la Côte d'Azur (https://wizyx.me). J'aide à concevoir des applications web/mobiles claires et robustes. Si vous avez des besoins de consultants design chez vos clients locaux, au plaisir d'échanger !",
    },
    {
        "linkedin_url": "https://www.linkedin.com/company/softeam/people/?facetGeoRegion=fr%3A5805",
        "name": "Ingénieur d'Affaires / Staffing",
        "first_name": "Équipe",
        "company": "Softeam (Groupe Docaposte)",
        "title": "Ingénieur d'affaires Digital & Grands Comptes",
        "city": "Sophia Antipolis",
        "score": 82,
        "segment": "relance",
        "why": "Projets d'intégration et d'ergonomie digitale pour grands comptes bancaires et industriels locaux.",
        "linkedin_message": "Bonjour, je suis UI/UX designer freelance (ouvert CDI) à Nice (https://wizyx.me). J'interviens sur la recherche UX, wireframing et maquettes Figma pour grands comptes. N'hésitez pas à garder mon profil pour vos prochains besoins.",
    },
]


def main():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("""
    CREATE TABLE IF NOT EXISTS network (
        linkedin_url TEXT PRIMARY KEY,
        name TEXT,
        first_name TEXT,
        company TEXT,
        title TEXT,
        degree TEXT DEFAULT '',
        connected_on TEXT DEFAULT '',
        siren TEXT DEFAULT '',
        naf TEXT DEFAULT '',
        city TEXT DEFAULT '',
        messages INTEGER DEFAULT 0,
        comments INTEGER DEFAULT 0,
        reactions INTEGER DEFAULT 0,
        last_interaction TEXT DEFAULT '',
        score INTEGER DEFAULT 0,
        segment TEXT DEFAULT 'relance',
        why TEXT DEFAULT '',
        linkedin_message TEXT DEFAULT '',
        referral_message TEXT DEFAULT '',
        referral_ask TEXT DEFAULT '',
        relance_1 TEXT DEFAULT '',
        relance_2 TEXT DEFAULT '',
        updated_at TEXT DEFAULT '',
        status TEXT DEFAULT 'à contacter',
        notes TEXT DEFAULT '',
        next_action_at TEXT DEFAULT NULL,
        relances INTEGER DEFAULT 0
    )
    """)

    now = datetime.now().isoformat()[:19]
    for p in PROFILES:
        conn.execute("""
        INSERT INTO network (linkedin_url, name, first_name, company, title, city, score, segment, why, linkedin_message, status, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'à contacter', ?)
        ON CONFLICT(linkedin_url) DO UPDATE SET
            name = excluded.name,
            company = excluded.company,
            title = excluded.title,
            city = excluded.city,
            score = excluded.score,
            why = excluded.why,
            linkedin_message = excluded.linkedin_message,
            updated_at = excluded.updated_at
        """, (p['linkedin_url'], p['name'], p['first_name'], p['company'], p['title'], p['city'], p['score'], p['segment'], p['why'], p['linkedin_message'], now))

    conn.commit()
    count = conn.execute("SELECT count(*) FROM network").fetchone()[0]
    print(f"Base network.db mise à jour : {count} contacts de décision ESN locaux enregistrés.")
    conn.close()


if __name__ == "__main__":
    main()

