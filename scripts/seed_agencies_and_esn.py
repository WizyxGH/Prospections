"""Insertion de Shakebiz, Klanik et des agences/ESN clés de Nice / Sophia dans prospects.db et network.db."""
import sqlite3
from datetime import datetime
from pathlib import Path

PROSPECTS_DB = Path("prospects.db")
NETWORK_DB = Path("network.db")

KEY_PROSPECTS = [
    {
        "siren": "912250891",
        "name": "Shakebiz",
        "score": 92,
        "sector": "Agence de communication & marketing digital (Web, SEO, Social Media)",
        "naf": "73.11Z",
        "size": "3-9 salariés",
        "size_code": "02",
        "city": "Nice",
        "departement": "06",
        "address": "10 Rue des Jasmins, 06000 Nice",
        "created": "2022-03-31",
        "age_years": 3,
        "decision_makers": "Pascal Scrivani (Président) ; Rita Ferreira Dos Santos Lino (Directrice Générale)",
        "website": "https://shakebiz.fr",
        "careers_url": "https://shakebiz.fr/contact/",
        "emails": "contact@shakebiz.fr",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/shakebiz/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "Shakebiz | Agence Web, SEO & Marketing Digital à Nice",
        "icebreaker": "en visitant Shakebiz, j'ai vu votre dynamique sur les projets web et marketing digital : je suis UI/UX designer et créateur de contenu à Nice et je peux renforcer votre équipe sur vos pics de charge.",
        "email_subject": "Renfort UI/UX & Social Media freelance pour vos projets Shakebiz",
        "email_1": (
            "Bonjour Pascal, Rita,\n\n"
            "En visitant le site de Shakebiz, j'ai beaucoup aimé vos réalisations digitales et votre approche globale (web, SEO, réseaux sociaux).\n\n"
            "Je suis designer UI/UX et créateur de contenu basé à Nice. J'accompagne des agences et marques en renfort opérationnel immédiat : conception d'interfaces claires sur Figma, refontes de parcours clients, audits UX et création de templates visuels pour les réseaux sociaux.\n\n"
            "Avez-vous des besoins ponctuels ou des pics de production pour vos clients en ce moment ?\n\n"
            "Au plaisir d'échanger 10 minutes avec vous !"
        ),
        "relance_1": "Bonjour Pascal, je me permets de vous relancer suite à mon message. Seriez-vous disponible pour un court échange cette semaine ?",
        "relance_2": "Bonjour Pascal, dernière relance pour savoir si vous aviez des projets web ou design nécessitant un renfort.",
        "linkedin_message": "Bonjour Pascal, je suis UI/UX designer et créateur de contenu basé à Nice. Admiratif de la dynamique de Shakebiz, je serais ravi de me connecter et d'échanger si vous avez des besoins de renfort créatif.",
        "status": "à contacter",
        "is_esn": False,
        "notes": "Agence digitale niçoise en forte croissance. Cible idéale pour sous-traitance UI/UX et Social Media."
    },
    {
        "siren": "538743121",
        "name": "Klanik Sophia Antipolis",
        "score": 94,
        "is_esn": True,
        "sector": "Conseil en technologies, digital & pôle Product/UX",
        "naf": "62.02A",
        "size": "50-99 salariés",
        "size_code": "21",
        "city": "Sophia Antipolis (Biot)",
        "departement": "06",
        "address": "Arteparc Les Templiers, Route des Dolines, 06410 Biot",
        "created": "2011-12-15",
        "age_years": 13,
        "decision_makers": "Business Manager Digital PACA ; Direction d'agence",
        "website": "https://www.klanik.com",
        "careers_url": "https://www.klanik.com/carrieres/",
        "emails": "contact@klanik.com, recrutement@klanik.com",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/klanik/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "",
        "site_title": "KLANIK | Société de conseil en ingénierie et technologies",
        "icebreaker": "je suis UI/UX designer freelance basé dans le 06 et je collabore avec des ESN comme Klanik pour intervenir en renfort de staffing régie ou forfait sur les projets logiciels et digitaux de vos clients.",
        "email_subject": "Partenariat Staffing UI/UX Designer freelance - Côte d'Azur",
        "email_1": (
            "Bonjour,\n\n"
            "Designer UI/UX & Product senior basé à Nice / Sophia Antipolis, je collabore régulièrement avec des sociétés de conseil et ESN sur des missions de staffing chez leurs clients régionaux.\n\n"
            "Mes expertises couvrent la recherche utilisateur, la conception de dashboards SaaS complexes, le prototypage Figma et la mise en place de Design Systems robustes.\n\n"
            "Avez-vous actuellement des opportunités en régie ou forfait chez vos clients à Sophia Antipolis ou Monaco nécessitant une expertise design ?\n\n"
            "Ravi de vous transmettre mon book et d'échanger avec vos Business Managers."
        ),
        "relance_1": "Bonjour, je reviens vers vous concernant vos besoins de consultants UI/UX pour vos comptes Sophia Antipolis.",
        "relance_2": "Bonjour, je reste à votre disposition si de nouveaux appels d'offres ou missions démarrent chez Klanik.",
        "linkedin_message": "Bonjour, je suis Product & UI/UX designer à Nice (06). Dispo pour vos staffing et missions de renfort chez vos clients Sophia Antipolis et PACA. Ravi de nous connecter !",
        "status": "à contacter",
        "notes": "ESN majeure avec agence locale à l'Arteparc Biot. Practice Digital / UX très active."
    },
    {
        "siren": "833878200",
        "name": "eXalt Azur",
        "score": 96,
        "is_esn": True,
        "sector": "Conseil spécialisé Product Management & Product Design",
        "naf": "70.22Z",
        "size": "20-49 salariés",
        "size_code": "12",
        "city": "Sophia Antipolis (Biot)",
        "departement": "06",
        "address": "Coloft Arteparc, 06410 Biot",
        "created": "2017-11-20",
        "age_years": 7,
        "decision_makers": "Business Manager Product & Design",
        "website": "https://exalt-company.com",
        "careers_url": "https://exalt-company.com/carrieres",
        "emails": "contact@exalt-company.com",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/exalt-company/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Webflow",
        "site_title": "eXalt | Conseil en Product Management & Design",
        "icebreaker": "eXalt étant le cabinet de référence en Product Design sur la Côte d'Azur, je serais ravi d'échanger avec votre équipe pour vous accompagner sur vos missions de renfort produit.",
        "email_subject": "Profil Product & UI/UX Designer - Écosystème Azur",
        "email_1": (
            "Bonjour,\n\n"
            "Spécialiste Product Design & UI/UX basé sur la Côte d'Azur, je suis avec grand intérêt les interventions d'eXalt Azur auprès des acteurs tech de Sophia Antipolis.\n\n"
            "Je conçois des parcours utilisateurs optimisés, des maquettes haute fidélité sous Figma et des design systems qui accélèrent la vélocité des développeurs.\n\n"
            "Si vous recherchez des profils seniors pour étoffer votre communauté design ou renforcer une mission client, je serais ravi de vous présenter mon travail.\n\n"
            "Bien à vous,"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer pour convenir d'un court échange autour de vos opportunités design sur Sophia.",
        "relance_2": "Bonjour, je reste à l'écoute de vos besoins Product & UX Design chez eXalt.",
        "linkedin_message": "Bonjour, je suis Product & UI/UX designer basé à Nice. Travaillant sur l'écosystème Azur, je serais ravi de me connecter avec l'équipe eXalt !",
        "status": "à contacter",
        "notes": "Pure player Product & UX Design à Sophia Antipolis (Coloft Biot). Cible prioritaire."
    },
    {
        "siren": "484826136",
        "name": "La Haute Société",
        "score": 93,
        "is_esn": False,
        "sector": "Agence conseil en stratégie digitale & expérience utilisateur",
        "naf": "73.11Z",
        "size": "20-49 salariés",
        "size_code": "12",
        "city": "Sophia Antipolis",
        "departement": "06",
        "address": "Sophia Antipolis",
        "created": "2005-10-15",
        "age_years": 19,
        "decision_makers": "Christophe Menichetti (Directeur) ; Direction de création",
        "website": "https://lahautesociete.com",
        "careers_url": "https://lahautesociete.com/jobs/",
        "emails": "contact@lahautesociete.com",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/la-haute-societe/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "La Haute Société | Agence digitale & UX",
        "icebreaker": "La Haute Société conçoit des expériences digitales de référence : je suis designer UI/UX à Nice et je peux intervenir en renfort de sprint sur vos projets clients.",
        "email_subject": "Renfort UI/UX Designer freelance pour vos projets La Haute Société",
        "email_1": (
            "Bonjour,\n\n"
            "J'apprécie énormément le niveau d'exigence et la qualité UX des réalisations de La Haute Société.\n\n"
            "Designer UI/UX basé sur la Côte d'Azur, je peux prendre en charge des phases de wireframing, de prototypage interactif ou de déclinaisons de design systems sur Figma en marque blanche.\n\n"
            "Si vos équipes font face à un pic d'activité ou cherchent un talent externe réactif, je serais ravi d'échanger.\n\n"
            "Bien cordialement,"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer si un projet chez La Haute Société nécessite un renfort UX ponctuel.",
        "relance_2": "Bonjour, n'hésitez pas à garder mon profil sous le coude pour vos prochaines créations.",
        "linkedin_message": "Bonjour, admiratif du travail de La Haute Société, je serais ravi d'échanger avec vous si vous recherchez un renfort UI/UX freelance local !",
        "status": "à contacter",
        "notes": "Agence réputée en UX et stratégie produit digitale."
    },
    {
        "siren": "394164966",
        "name": "PRO BTP Groupe (Campus Cagnes-sur-Mer)",
        "score": 95,
        "is_esn": False,
        "sector": "Protection sociale, Mutuelle, Prévoyance & Plateforme digitale",
        "naf": "78.30Z",
        "size": "500+ salariés (Campus Méditerranée)",
        "size_code": "41",
        "city": "Cagnes-sur-Mer",
        "departement": "06",
        "address": "42 Boulevard Maréchal Juin, 06800 Cagnes-sur-Mer",
        "created": "1993-01-01",
        "age_years": 31,
        "decision_makers": "Direction Digitale & Parcours Clients ; Recrutement Tech",
        "website": "https://www.probtp.com",
        "careers_url": "https://recrute.probtp.com/home.html",
        "emails": "recrutement@probtp.com",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/pro-btp-groupe/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "",
        "site_title": "PRO BTP | La protection sociale du BTP",
        "icebreaker": "PRO BTP gérant des extranets et parcours adhérents à fort volume depuis son campus de Cagnes-sur-Mer, je serais ravi d'apporter mon expertise en ergonomie logicielle, accessibilité et design systems.",
        "email_subject": "Renfort UI/UX & Ergonomie d'interfaces - Parcours Adhérents PRO BTP",
        "email_1": (
            "Bonjour,\n\n"
            "Designer UI/UX & Product basé à Nice, j'accompagne les organisations sur la conception d'interfaces claires, intuitives et accessibles qui fluidifient les parcours utilisateurs complexes.\n\n"
            "Avec des millions d'adhérents accédant à vos portails santé, retraite et prévoyance depuis le web et l'application mobile PRO BTP, la lisibilité, l'accessibilité numérique et la cohérence des Design Systems sont des enjeux majeurs.\n\n"
            "Si vos équipes produit et digitales basées à Cagnes-sur-Mer ont des besoins de renfort opérationnel immédiat sur vos sprints Figma ou vos refontes de parcours, je serais ravi d'échanger avec votre Direction Digitale ou vos équipes de recrutement.\n\n"
            "Bien cordialement,"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer concernant vos chantiers de refonte UX ou vos besoins de renfort design sur Cagnes-sur-Mer.",
        "relance_2": "Bonjour, je reste à l'écoute de vos opportunités produit et ergonomie digitale chez PRO BTP.",
        "linkedin_message": "Bonjour, admiratif des chantiers de transformation digitale menés par PRO BTP depuis Cagnes-sur-Mer, je serais ravi de me connecter avec l'équipe produit & design !",
        "status": "à contacter",
        "notes": "Campus régional majeur à Cagnes-sur-Mer (Val Fleuri). Très gros employeur digital : simulateurs, espaces adhérents web et appli mobile."
    },
    {
        "siren": "527873400",
        "name": "SQUAD Conseil et Expertises",
        "score": 93,
        "is_esn": True,
        "sector": "Conseil tech, Cybersécurité, Cloud & Ingénierie logicielle",
        "naf": "62.02A",
        "size": "250-499 salariés (groupe)",
        "size_code": "31",
        "city": "Sophia Antipolis (Valbonne)",
        "departement": "06",
        "address": "Les Templiers, Route des Crêtes, 06560 Valbonne / Sophia",
        "created": "2011-01-01",
        "age_years": 13,
        "decision_makers": "Business Manager Digital & Staffing Sophia ; Direction d'agence",
        "website": "https://www.squad.fr",
        "careers_url": "https://www.squad.fr/carrieres/",
        "emails": "contact@squad.fr, recrutement@squad.fr",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/squad-conseil/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "SQUAD | Conseil et Expertises en Cybersécurité et Cloud",
        "icebreaker": "SQUAD étant né à Sophia Antipolis avec une force de frappe reconnue sur les projets tech, je serais ravi d'échanger avec vos équipes d'affaires pour intervenir en renfort UI/UX et conception produit.",
        "email_subject": "Partenariat Renfort UI/UX Designer freelance - Sophia Antipolis",
        "email_1": (
            "Bonjour,\n\n"
            "Designer UI/UX & Product senior basé à Nice, j'accompagne des cabinets de conseil et ESN sur des missions de renfort opérationnel pour leurs clients de Sophia Antipolis et de Monaco.\n\n"
            "Mes expertises couvrent l'audit d'ergonomie logicielle, la conception de dashboards complexes B2B, les parcours utilisateurs et les design systems sous Figma.\n\n"
            "Avez-vous des besoins ouverts en sous-traitance freelance ou régie chez vos clients grands comptes nécessitant une sensibilité design et produit ?\n\n"
            "Bien cordialement,"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer concernant d'éventuels besoins de compétences design pour vos comptes Sophia.",
        "relance_2": "Bonjour, je reste à l'écoute de vos opportunités de staffing chez SQUAD.",
        "linkedin_message": "Bonjour, je suis Product & UI/UX designer basé à Nice (06). Dispo pour vos staffing et missions de renfort chez vos clients Sophia Antipolis. Ravi de nous connecter !",
        "status": "à contacter",
        "notes": "Fondé à Sophia Antipolis (Les Templiers). Acteur majeur du conseil tech avec forte présence locale."
    },
    {
        "siren": "897754768",
        "name": "NYOU (Conseil & ESN Tech)",
        "score": 93,
        "is_esn": True,
        "sector": "Conseil en technologies, Cloud, DevOps & Ingénierie logicielle",
        "naf": "62.02A",
        "size": "20-49 salariés",
        "size_code": "12",
        "city": "Nice / Sophia Antipolis",
        "departement": "06",
        "address": "Nice & Sophia Antipolis",
        "created": "2021-04-01",
        "age_years": 4,
        "decision_makers": "Direction & Business Managers Staffing",
        "website": "https://nyou.tech",
        "careers_url": "https://nyou.tech/carrieres",
        "emails": "contact@nyou.tech",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/nyou-tech/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "",
        "site_title": "NYOU | Cabinet de conseil en technologies",
        "icebreaker": "NYOU accompagnant des clients sur des projets tech & cloud agiles, je serais ravi d'apporter mon expertise en conception d'interfaces et Design Systems en sous-traitance freelance.",
        "email_subject": "Partenariat Staffing & Renfort UI/UX Designer freelance",
        "email_1": (
            "Bonjour,\n\n"
            "Designer UI/UX & Product senior basé à Nice, j'accompagne des cabinets de conseil et ESN sur des missions de renfort opérationnel pour leurs clients régionaux.\n\n"
            "Mes expertises couvrent la conception d'outils métiers complexes, le prototypage rapide Figma et la mise en place de Design Systems robustes.\n\n"
            "Avez-vous actuellement des opportunités en régie ou forfait chez vos clients nécessitant une sensibilité UX/UI ?\n\n"
            "Ravi d'échanger avec vos équipes d'affaires."
        ),
        "relance_1": "Bonjour, je me permets de vous relancer concernant d'éventuels besoins de staffing design.",
        "relance_2": "Bonjour, je reste à l'écoute de vos opportunités de renfort chez NYOU.",
        "linkedin_message": "Bonjour, je suis Product & UI/UX designer basé dans le 06. Dispo pour vos staffing et renforts chez vos clients. Ravi de nous connecter !",
        "status": "à contacter",
        "notes": "ESN & conseil tech en forte dynamique sur le Cloud, la Tech et les architectures logicielles."
    },
    {
        "siren": "330703844",
        "name": "Capgemini (Sophia Antipolis)",
        "score": 95,
        "sector": "ESN Leader mondial & Grands Comptes Régionaux",
        "naf": "62.02A",
        "size": "500+ salariés (Agence Sophia)",
        "size_code": "41",
        "city": "Sophia Antipolis (Biot)",
        "departement": "06",
        "address": "Green Side, 400 Avenue Roumanille, 06410 Biot",
        "created": "1984-01-01",
        "age_years": 41,
        "decision_makers": "Practice Manager Digital / UX & Staffing Grands Comptes",
        "website": "https://www.capgemini.com/fr-fr/",
        "careers_url": "https://www.capgemini.com/fr-fr/carrieres/",
        "emails": "recrutement.fr@capgemini.com",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/capgemini/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "",
        "site_title": "Capgemini | Get the future you want",
        "icebreaker": "Capgemini pilotant des chantiers majeurs d'ergonomie et de portails métiers sur Sophia Antipolis, je serais ravi d'intervenir en renfort de staffing freelance (régie/forfait).",
        "email_subject": "Sous-traitance Freelance UI/UX & Design Systems - Comptes Sophia Antipolis",
        "email_1": (
            "Bonjour,\n\n"
            "Designer UI/UX & Product senior basé à Nice / Sophia Antipolis, j'interviens en sous-traitance auprès d'ESN sur des missions régie/forfait chez leurs clients grands comptes.\n\n"
            "Spécialisé dans les applications métiers à forte complexité, les dashboards analytiques et les Design Systems Figma partagés avec les développeurs, je suis disponible pour des renforts opérationnels immédiats.\n\n"
            "Avez-vous des besoins ouverts sur vos comptes Sophia Antipolis ou Monaco ?\n\n"
            "Bien cordialement,"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer concernant vos staffing UI/UX sur Sophia.",
        "relance_2": "Bonjour, je reste à disposition de vos équipes de staffing.",
        "linkedin_message": "Bonjour, je suis UI/UX designer basé à Nice (06). Disponible pour des missions de renfort ou sous-traitance sur vos comptes Sophia Antipolis. Ravi de nous connecter !",
        "status": "à contacter",
        "notes": "Plus grosse ESN du technopôle Sophia Antipolis (Green Side Biot). Comptes clés : Amadeus, télécoms, secteur public."
    },
    {
        "siren": "326820065",
        "name": "Sopra Steria (Sophia Antipolis)",
        "score": 94,
        "sector": "ESN Majeure, Transformation Digitale & Pôle Conseil",
        "naf": "62.02A",
        "size": "500+ salariés (Pôle Sophia)",
        "size_code": "41",
        "city": "Sophia Antipolis (Valbonne)",
        "departement": "06",
        "address": "Les Bouillides, 400 Route des Lucioles, 06560 Valbonne",
        "created": "1968-01-01",
        "age_years": 57,
        "decision_makers": "Responsable Agence Sophia Antipolis & Business Managers",
        "website": "https://www.soprasteria.fr",
        "careers_url": "https://www.soprasteria.fr/carrieres",
        "emails": "contact.fr@soprasteria.com",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/soprasteria/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "",
        "site_title": "Sopra Steria | The world is how we shape it",
        "icebreaker": "Sopra Steria développant des plateformes critiques à Sophia Antipolis, je serais ravi d'échanger pour intervenir en renfort ergonomie et design d'interaction.",
        "email_subject": "Profil UI/UX Designer freelance - Renfort Projets Sophia Antipolis",
        "email_1": (
            "Bonjour,\n\n"
            "Spécialiste de la conception d'interfaces logicielles et du Product Design basé dans le 06, je collabore avec les ESN régionales sur des missions d'assistance technique ou de forfait.\n\n"
            "Je conçois des architectures de l'information ergonomiques, des parcours utilisateurs optimisés et des bibliothèques de composants Figma conformes aux exigences dev.\n\n"
            "Avez-vous des missions ou des appels d'offres en cours chez vos clients nécessitant une compétence UI/UX confirmée ?\n\n"
            "Au plaisir d'échanger."
        ),
        "relance_1": "Bonjour, je reviens vers vous concernant vos besoins d'experts UI/UX à Sophia.",
        "relance_2": "Bonjour, n'hésitez pas si un besoin de staffing se présente.",
        "linkedin_message": "Bonjour, je suis UI/UX designer freelance à Nice / Sophia. Disponible pour vos renforts de staffing. Ravi de nous connecter !",
        "status": "à contacter",
        "notes": "Acteur historique de Sophia Antipolis (Les Lucioles). Fortes synergies sur les projets d'envergure régionale."
    },
    {
        "siren": "385365713",
        "name": "Inetum (Nice Arenas & Sophia)",
        "score": 94,
        "sector": "ESN Conseil Digital & Services Informatiques",
        "naf": "62.02A",
        "size": "250-499 salariés (Agence Azur)",
        "size_code": "31",
        "city": "Nice",
        "departement": "06",
        "address": "Immeuble Le Premium, 455 Promenade des Anglais, 06200 Nice",
        "created": "1992-01-01",
        "age_years": 33,
        "decision_makers": "Direction d'Agence Nice / Sophia & Staffing",
        "website": "https://www.inetum.com/fr",
        "careers_url": "https://www.inetum.com/fr/carrieres",
        "emails": "contact.france@inetum.com",
        "phones": "",
        "linkedin": "https://www.linkedin.com/company/inetum/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "",
        "site_title": "Inetum | Positive digital flow",
        "icebreaker": "Inetum disposant d'un ancrage fort à Nice Arénas et Sophia Antipolis, je serais ravi de vous accompagner en sous-traitance freelance sur vos projets d'ergonomie et portails digitaux.",
        "email_subject": "Renfort UI/UX Designer freelance - Inetum Agence Côte d'Azur",
        "email_1": (
            "Bonjour,\n\n"
            "Basé à Nice, j'accompagne des cabinets de conseil et intégrateurs en renfort de conception UI/UX sur leurs projets clients.\n\n"
            "J'interviens rapidement sur la refonte de dashboards métier, la simplification de formulaires complexes et la création de maquettes haute fidélité testées et documentées.\n\n"
            "Avez-vous des besoins de staffing ponctuels ou de longue durée chez vos clients des Alpes-Maritimes ?\n\n"
            "Bien cordialement,"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer concernant vos projets digitaux à Nice / Sophia.",
        "relance_2": "Bonjour, je reste à l'écoute de vos opportunités de staffing chez Inetum.",
        "linkedin_message": "Bonjour, je suis UI/UX designer basé à Nice (Arénas). Dispo pour vos staffing et projets clients dans le 06. Ravi de nous connecter !",
        "status": "à contacter",
        "notes": "Implantation clé au quartier d'affaires Arénas (Nice) et à Sophia Antipolis."
    }
]


def seed():
    now = datetime.now().isoformat(timespec="seconds")
    if PROSPECTS_DB.exists():
        conn = sqlite3.connect(PROSPECTS_DB)
        for p in KEY_PROSPECTS:
            conn.execute("""
                INSERT INTO prospects (
                    siren, name, score, sector, naf, size, size_code, city, departement, address,
                    created, age_years, decision_makers, website, careers_url, emails, phones, linkedin,
                    https, mobile_ready, copyright_year, cms, site_title, icebreaker, email_subject,
                    email_1, relance_1, relance_2, linkedin_message, status, notes, updated_at
                ) VALUES (
                    ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?,
                    ?, ?, ?, ?, ?, ?, ?
                )
                ON CONFLICT(siren) DO UPDATE SET
                    name = excluded.name,
                    score = excluded.score,
                    sector = excluded.sector,
                    naf = excluded.naf,
                    website = excluded.website,
                    careers_url = excluded.careers_url,
                    emails = excluded.emails,
                    decision_makers = excluded.decision_makers,
                    linkedin = excluded.linkedin,
                    icebreaker = excluded.icebreaker,
                    email_subject = excluded.email_subject,
                    email_1 = excluded.email_1,
                    notes = excluded.notes,
                    updated_at = excluded.updated_at
            """, (
                p["siren"], p["name"], p["score"], p["sector"], p["naf"], p["size"], p["size_code"],
                p["city"], p["departement"], p["address"], p["created"], p["age_years"],
                p["decision_makers"], p["website"], p["careers_url"], p["emails"], p["phones"],
                p["linkedin"], p["https"], p["mobile_ready"], p["copyright_year"], p["cms"],
                p["site_title"], p["icebreaker"], p["email_subject"], p["email_1"], p["relance_1"],
                p["relance_2"], p["linkedin_message"], p["status"], p["notes"], now
            ))
        conn.commit()
        conn.close()
        print(f"Injecté {len(KEY_PROSPECTS)} prospects clés dans {PROSPECTS_DB}.")

    if NETWORK_DB.exists():
        conn = sqlite3.connect(NETWORK_DB)
        # Nettoyage strict : aucune agence web ou entreprise cliente dans le réseau ESN
        conn.execute("DELETE FROM network WHERE company LIKE '%Shakebiz%' OR company LIKE '%Haute Société%' OR company LIKE '%PRO BTP%'")
        for p in KEY_PROSPECTS:
            if not p.get("is_esn"):
                continue
            li_url = p["linkedin"]
            contact_name = p["decision_makers"].split(";")[0].strip() if p.get("decision_makers") else "Business Manager / Staffing"
            conn.execute("""
                INSERT INTO network (
                    linkedin_url, name, first_name, company, title, degree, connected_on,
                    siren, naf, city, score, segment, why, linkedin_message, updated_at
                ) VALUES (?, ?, ?, ?, ?, '', '', ?, ?, ?, ?, 'relance', ?, ?, ?)
                ON CONFLICT(linkedin_url) DO UPDATE SET
                    company = excluded.company,
                    score = excluded.score,
                    why = excluded.why,
                    linkedin_message = excluded.linkedin_message,
                    updated_at = excluded.updated_at
            """, (
                li_url,
                contact_name,
                "Business Manager",
                p["name"],
                "Direction & Business / Staffing",
                p["siren"],
                p["naf"],
                p["city"],
                p["score"],
                p["notes"],
                p["linkedin_message"],
                now
            ))
        conn.commit()
        conn.close()
        print(f"Injecté les contacts ESN qualifiés dans {NETWORK_DB}.")


if __name__ == "__main__":
    seed()
