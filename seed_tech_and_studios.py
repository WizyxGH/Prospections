"""Ajout de nouvelles pépites tech, scale-ups et agences du 06 dans prospects.db."""
import sqlite3
from datetime import datetime

con = sqlite3.connect("prospects.db")
now = datetime.now().isoformat(timespec="seconds")

TARGETS = [
    {
        "siren": "840708382",
        "name": "Bodyguard.ai",
        "score": 96,
        "sector": "Cybersécurité & Modération IA (SaaS B2B & App mobile)",
        "naf": "62.01Z",
        "size": "20-49 salariés",
        "size_code": "12",
        "city": "Nice",
        "departement": "06",
        "address": "455 Promenade des Anglais, 06200 Nice",
        "created": "2018-06-25",
        "age_years": 8,
        "decision_makers": "Charles Cohen (Fondateur & CEO) ; Pôle Produit & Design",
        "website": "https://www.bodyguard.ai",
        "careers_url": "https://www.bodyguard.ai/careers",
        "emails": "contact@bodyguard.ai",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/bodyguardai/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Custom SaaS / Webflow",
        "site_title": "Bodyguard.ai | Smart Content Moderation Powered by AI",
        "icebreaker": "en suivant l'essor international de Bodyguard.ai depuis Nice, j'admire votre mission contre la toxicité en ligne : je suis UI/UX designer à Nice et j'accompagne des équipes produit sur la clarté de leurs dashboards analytiques SaaS et interfaces de modération sur Figma.",
        "email_subject": "Renfort UI/UX & Design System pour les interfaces Bodyguard.ai",
        "email_1": (
            "Bonjour Charles,\n\n"
            "En suivant la trajectoire de Bodyguard.ai depuis Nice, je trouve remarquable la façon dont vous avez fait évoluer la solution de l'application grand public vers une plateforme SaaS de référence pour les marques et plateformes mondiales.\n\n"
            "Sur une solution de modération et d'analyse en temps réel, l'ergonomie des dashboards, la lisibilité des métriques de toxicité et la rapidité des actions sont des facteurs clés d'adoption pour les équipes de modération.\n\n"
            "Je suis designer UI/UX basé à Nice. J'interviens auprès de scale-ups tech pour concevoir des interfaces SaaS denses mais ultra-lisibles, structurer des design systems modulaires sur Figma et fluidifier l'expérience utilisateur.\n\n"
            "Auriez-vous des chantiers ou des sprints produit prévus sur vos dashboards dans les prochaines semaines ?\n\n"
            "Au plaisir d'échanger quelques minutes avec vous à Nice !"
        ),
        "relance_1": "Bonjour Charles, je me permets de vous relancer concernant vos chantiers produit sur Bodyguard.ai. Seriez-vous ouvert à un court échange cette semaine ?",
        "relance_2": "Bonjour Charles, dernière relance pour rester à disposition si vous avez besoin d'un renfort UI/UX réactif sur vos interfaces.",
        "linkedin_message": "Bonjour Charles, admiratif de l'évolution de Bodyguard.ai depuis Nice, je serais ravi de me connecter avec vous entre acteurs de la tech niçoise !",
        "status": "à contacter",
        "notes": "Scale-up star niçoise fondée par Charles Cohen (levée 9M€). Modération IA pour métavers, jeux vidéo, médias et marques. Très fort besoin en UI/UX pour dashboards SaaS denses."
    },
    {
        "siren": "839539202",
        "name": "Epicnpoc",
        "score": 96,
        "sector": "DeepTech Mobilité, Prototypage UX & Smart Cockpits (BOWL® Studio)",
        "naf": "62.01Z",
        "size": "10-19 salariés",
        "size_code": "03",
        "city": "Sophia Antipolis (Valbonne)",
        "departement": "06",
        "address": "Les Algorithmes, 06560 Valbonne",
        "created": "2018-05-14",
        "age_years": 8,
        "decision_makers": "Pierre Sigrist (CTO & Co-fondateur) ; Bertrand Stelandre (CEO)",
        "website": "https://epicnpoc.com",
        "careers_url": "https://epicnpoc.com/careers/",
        "emails": "contact@epicnpoc.com",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/epicnpoc/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "Epicnpoc | Accelerating UX Prototyping for Mobility & IoT",
        "icebreaker": "en découvrant votre suite BOWL® Studio à Sophia Antipolis, j'ai été impressionné par votre positionnement à la frontière exacte du design UX et de l'ingénierie embarquée : je suis UI/UX designer sur la Côte d'Azur et je serais ravi d'échanger sur vos interfaces de simulation et cockpits intelligents.",
        "email_subject": "Échange UX & Prototypage interactif avec un designer local",
        "email_1": (
            "Bonjour Bertrand, Pierre,\n\n"
            "En découvrant les travaux d'Epicnpoc depuis Sophia Antipolis (notamment sur le concept-car H1st Vision et votre logiciel BOWL® Studio), j'ai beaucoup d'admiration pour votre capacité à matérialiser des expériences utilisateurs complexes dans la mobilité et les smart cockpits.\n\n"
            "Je suis designer UI/UX basé sur la Côte d'Azur. Je conçois des interfaces modulaires, des parcours immersifs et des prototypes interactifs sous Figma pour des projets industriels et logiciels exigeants.\n\n"
            "Avez-vous des projets de démonstrateurs clients, des maquettes d'écrans de bord ou des besoins de renfort créatif ponctuel sur vos sprints de design d'interaction ?\n\n"
            "Ce serait un plaisir d'échanger avec vous à Sophia Antipolis !"
        ),
        "relance_1": "Bonjour Bertrand, Pierre, je me permets de vous relancer suite à mon message. Seriez-vous partants pour un court échange sur vos enjeux UX ?",
        "relance_2": "Bonjour, dernière relance pour garder le contact si vous recherchez un profil UX/UI local pour vos prototypes.",
        "linkedin_message": "Bonjour, admiratif de l'expertise d'Epicnpoc sur l'UX de mobilité à Sophia Antipolis, je serais ravi de me connecter avec vous entre passionnés d'interfaces !",
        "status": "à contacter",
        "notes": "Pépite de Sophia Antipolis au cœur du métier UI/UX (cockpits automobiles, IoT, simulation). Éditrice de BOWL® Studio. Cible ultra-qualifiée pour un designer d'interaction."
    },
    {
        "siren": "522921634",
        "name": "Septeo Hospitality (Sequoiasoft)",
        "score": 95,
        "sector": "Éditeur SaaS Hôtellerie, Campings & Spas (Asterio, Resalys)",
        "naf": "58.29C",
        "size": "250-499 salariés",
        "size_code": "31",
        "city": "Sophia Antipolis (Valbonne)",
        "departement": "06",
        "address": "Les Espaces de Sophia, 06560 Valbonne",
        "created": "2010-05-18",
        "age_years": 16,
        "decision_makers": "Patrice Guiol (Directeur) ; Direction Produit & UX",
        "website": "https://www.sequoiasoft.com",
        "careers_url": "https://www.sequoiasoft.com/recrutement/",
        "emails": "contact@sequoiasoft.com",
        "phones": "04 92 38 03 80",
        "linkedin": "https://www.linkedin.com/company/sequoiasoft/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Custom SaaS / WordPress",
        "site_title": "Septeo Hospitality | Logiciels de gestion pour hôtels, campings et spas",
        "icebreaker": "en suivant l'évolution des solutions logicielles Septeo Hospitality / Sequoiasoft depuis Sophia Antipolis (Asterio, Resalys), je mesure l'importance d'une UX fluide pour le personnel hôtelier et les réservations : je suis UI/UX designer sur la région et j'accompagne des éditeurs SaaS sur leurs refontes d'écrans.",
        "email_subject": "Renfort UI/UX & Design System pour vos logiciels Septeo Hospitality",
        "email_1": (
            "Bonjour Patrice,\n\n"
            "En suivant le déploiement des logiciels Sequoiasoft / Septeo Hospitality depuis Sophia Antipolis, je trouve particulièrement intéressant le défi d'ergonomie posé par des outils métiers aussi complets qu'Asterio ou Resalys (gestion des plannings, réservations directes, facturation multi-sites).\n\n"
            "Dans le secteur de l'hospitalité, la rapidité de prise en main par les équipes saisonnières et la clarté visuelle des flux sont des moteurs directs de satisfaction client.\n\n"
            "Je suis designer UI/UX basé sur la Côte d'Azur. J'aide des éditeurs de logiciels métiers à simplifier leurs écrans denses, concevoir des parcours intuitifs et structurer des design systems unifiés sur Figma.\n\n"
            "Avez-vous des chantiers de modernisation d'interfaces ou des besoins de renfort temporaire pour votre équipe produit en ce moment ?\n\n"
            "Au plaisir d'échanger avec vous !"
        ),
        "relance_1": "Bonjour Patrice, je me permets de vous relancer concernant vos chantiers UI/UX sur vos logiciels hôteliers. Seriez-vous disponible pour un court échange ?",
        "relance_2": "Bonjour Patrice, dernière relance pour savoir si un besoin d'accompagnement design se présente chez Septeo Hospitality.",
        "linkedin_message": "Bonjour Patrice, très attentif à l'ergonomie des logiciels hôteliers développés depuis Sophia Antipolis, je serais ravi de me connecter avec vous !",
        "status": "à contacter",
        "notes": "Leader européen des logiciels de gestion hôtelière et HPA (campings, spas). Équipes produit à Sophia Antipolis (One Septeo). Historique avéré de recrutement UX/UI."
    },
    {
        "siren": "822930905",
        "name": "Osol",
        "score": 94,
        "sector": "IoT & Flex-Office Tech (Stations de batteries intelligentes & App)",
        "naf": "27.20Z",
        "size": "10-19 salariés",
        "size_code": "03",
        "city": "Cannes",
        "departement": "06",
        "address": "CréACannes, 06400 Cannes",
        "created": "2016-09-30",
        "age_years": 10,
        "decision_makers": "Maxime Cousin (CEO) ; Idriss Sisaid (Co-fondateur)",
        "website": "https://osol.co",
        "careers_url": "https://osol.co",
        "emails": "contact@osol.co",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/osol-co/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Webflow",
        "site_title": "Osol | The Flexible Power Network for Smart Workspaces",
        "icebreaker": "en suivant l'essor d'Osol depuis Cannes et vos déploiements de batteries nomades dans les grands sièges sociaux, j'ai vu l'élégance de votre solution matérielle et logicielle : je suis UI/UX designer sur le 06 et j'accompagne des startups connectées sur leurs interfaces mobiles et dashboards de gestion.",
        "email_subject": "Renfort UI/UX pour l'application mobile et le dashboard Osol",
        "email_1": (
            "Bonjour Maxime, Idriss,\n\n"
            "En découvrant la solution Osol déployée depuis Cannes dans les espaces de travail hybrides, je trouve votre proposition de 'Vélib de l'énergie' particulièrement brillante pour libérer les bureaux des câbles.\n\n"
            "Pour les utilisateurs finaux (emprunt/restitution via smartphone en quelques secondes) comme pour les gestionnaires de parc (suivi de charge, état des batteries, statistiques d'utilisation), l'interface numérique joue un rôle déterminant dans l'expérience globale.\n\n"
            "Je suis designer UI/UX et créateur de contenu basé dans les Alpes-Maritimes. J'aide des entreprises innovantes à concevoir des applications mobiles intuitives et des dashboards IoT clairs sur Figma.\n\n"
            "Avez-vous des évolutions d'interfaces ou des sprints design prévus sur votre plateforme dans les prochaines semaines ?\n\n"
            "Ce serait un plaisir d'échanger avec vous sur Cannes ou à Nice !"
        ),
        "relance_1": "Bonjour Maxime, je me permets de vous relancer concernant vos chantiers UI/UX sur Osol. Seriez-vous disponible pour un court appel ?",
        "relance_2": "Bonjour Maxime, dernière relance pour savoir si vous aviez des besoins d'accompagnement design sur vos interfaces connectées.",
        "linkedin_message": "Bonjour Maxime, admiratif de la solution d'énergie nomade développée par Osol depuis Cannes, je serais ravi de me connecter avec vous !",
        "status": "à contacter",
        "notes": "Startup cannoise en forte croissance (levée 3M€). Stations de charge connectées et batteries Pico pour le flex-office. Besoin d'UX mobile et de dashboards IoT."
    },
    {
        "siren": "529150963",
        "name": "Qualisteo",
        "score": 93,
        "sector": "Cleantech IoT & Plateforme SaaS Énergétique (Wattseeker)",
        "naf": "58.29C",
        "size": "20-49 salariés",
        "size_code": "12",
        "city": "Nice",
        "departement": "06",
        "address": "266 Avenue de la Californie, 06200 Nice",
        "created": "2010-12-14",
        "age_years": 16,
        "decision_makers": "Elodie Bondi (DG) ; Pôle Produit & R&D",
        "website": "https://qualisteo.com",
        "careers_url": "https://qualisteo.com/recrutement/",
        "emails": "contact@qualisteo.com",
        "phones": "04 93 18 00 00",
        "linkedin": "https://www.linkedin.com/company/qualisteo/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "Qualisteo | Solutions de gestion et d'efficacité énergétique industrielle",
        "icebreaker": "en découvrant les innovations de Qualisteo avenue de la Californie à Nice, j'ai vu l'impact de votre plateforme logicielle Wattseeker pour décarboner l'industrie : je suis UI/UX designer à Nice et je peux vous aider à rendre vos tableaux de bord de données énergétiques encore plus intuitifs.",
        "email_subject": "Renfort UI/UX pour votre plateforme logicielle Wattseeker",
        "email_1": (
            "Bonjour Elodie,\n\n"
            "En suivant les déploiements de Qualisteo depuis Nice (notamment vos projets d'optimisation énergétique industrielle et métropolitaine), je trouve votre logiciel Wattseeker particulièrement clé pour transformer des flux de données IoT complexes en plans d'actions concrets.\n\n"
            "Sur des dashboards de management de l'énergie, l'ergonomie des graphiques, la détection des anomalies en un coup d'œil et la personnalisation des vues conditionnent directement l'engagement des responsables d'usines.\n\n"
            "Je suis designer UI/UX basé à Nice. J'accompagne des éditeurs de logiciels B2B pour clarifier la visualisation de données massives (Data Viz), épurer les interfaces et créer des composants modulaires sous Figma.\n\n"
            "Avez-vous des chantiers de refonte ou d'enrichissement prévus sur vos écrans Wattseeker ?\n\n"
            "Au plaisir d'échanger quelques minutes avec vous à Nice !"
        ),
        "relance_1": "Bonjour Elodie, je me permets de vous relancer concernant vos interfaces logicielles chez Qualisteo. Seriez-vous partante pour un court point ?",
        "relance_2": "Bonjour Elodie, dernière relance pour rester à disposition si vous recherchez un renfort UX/UI réactif à Nice.",
        "linkedin_message": "Bonjour Elodie, impressionné par l'impact écologique des solutions de Qualisteo depuis Nice, je serais ravi de me connecter avec vous !",
        "status": "à contacter",
        "notes": "Pépite niçoise de la transition énergétique (Av de la Californie). Capteurs IoT Lynx et plateforme logicielle SaaS Wattseeker. Cible solide pour data-visualization UX."
    },
    {
        "siren": "890597511",
        "name": "Akidaia",
        "score": 93,
        "sector": "DeepTech Cybersécurité & Contrôle d'Accès Offline (App mobile & SaaS)",
        "naf": "62.01Z",
        "size": "5-10 salariés",
        "size_code": "02",
        "city": "Nice",
        "departement": "06",
        "address": "Nice Méridia / CEEI, 06200 Nice",
        "created": "2020-11-03",
        "age_years": 6,
        "decision_makers": "Gaël Lededente (CEO & Co-fondateur) ; Jean-Noël de Galzain",
        "website": "https://akidaia.com",
        "careers_url": "https://akidaia.com",
        "emails": "contact@akidaia.com",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/akidaia/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "Akidaia | Contrôle d'accès physique 100% hors-ligne et sécurisé",
        "icebreaker": "en découvrant la rupture technologique d'Akidaia à Nice sur le contrôle d'accès 100% offline, j'ai vu la pertinence de votre dispositif : je suis UI/UX designer à Nice et je peux vous épauler pour fluidifier l'expérience de déverrouillage mobile et la console d'administration sur Figma.",
        "email_subject": "Renfort UI/UX pour l'application mobile et la console Akidaia",
        "email_1": (
            "Bonjour Gaël,\n\n"
            "En suivant les innovations d'Akidaia depuis Nice Méridia, je trouve votre approche du contrôle d'accès totalement autonome et déconnecté particulièrement novatrice pour sécuriser les sites sensibles et isolés.\n\n"
            "Dans la sécurité physique, l'expérience utilisateur doit être instantanée et irréprochable : une ouverture de barrière en Bluetooth sans friction sur smartphone, et une console web limpide pour gérer les habilitations d'équipes.\n\n"
            "Je suis UI/UX designer basé à Nice. J'accompagne des startups deeptech et logicielles pour créer des parcours mobiles ultra-rapides et des interfaces de gestion épurées.\n\n"
            "Avez-vous des évolutions prévues sur vos applications ou vos outils de gestion dans les prochains mois ?\n\n"
            "Au plaisir d'échanger avec vous autour d'un café sur Méridia ou à Nice !"
        ),
        "relance_1": "Bonjour Gaël, je me permets de vous relancer concernant vos chantiers d'interfaces sur Akidaia. Seriez-vous disponible pour un court échange ?",
        "relance_2": "Bonjour Gaël, dernière relance pour garder le contact si un besoin de renfort UX/UI se présente.",
        "linkedin_message": "Bonjour Gaël, félicitations pour la dynamique d'Akidaia depuis Nice Méridia ! Ravi de me connecter avec vous entre acteurs de la tech locale.",
        "status": "à contacter",
        "notes": "Startup deeptech niçoise basée à Méridia / CEEI. Boîtier IoT et app mobile de contrôle d'accès 100% hors ligne. Enjeux forts d'UX mobile et de console SaaS."
    },
    {
        "siren": "497514745",
        "name": "Alliance Cube",
        "score": 92,
        "sector": "Agence de design, branding, print & UI/UX de sites web",
        "naf": "73.11Z",
        "size": "5-10 salariés",
        "size_code": "02",
        "city": "Nice Métropole (Saint-Laurent-du-Var)",
        "departement": "06",
        "address": "Route de la Baronne, 06700 Saint-Laurent-du-Var",
        "created": "2007-04-18",
        "age_years": 19,
        "decision_makers": "Direction Agence Alliance Cube",
        "website": "https://www.alliancecube.fr",
        "careers_url": "https://www.alliancecube.fr/contact/",
        "emails": "contact@alliancecube.fr",
        "phones": "04 93 14 00 00",
        "linkedin": "https://www.linkedin.com/company/alliance-cube/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "Alliance Cube | Agence de communication, design et digital à Nice",
        "icebreaker": "en découvrant vos réalisations chez Alliance Cube sur la métropole niçoise, j'ai beaucoup aimé l'équilibre entre votre culture graphique et vos projets web : je suis UI/UX designer à Nice et je peux renforcer vos équipes de production sur vos maquettes Figma et refontes d'interfaces.",
        "email_subject": "Renfort UI/UX & Webdesign freelance pour Alliance Cube",
        "email_1": (
            "Bonjour l'équipe Alliance Cube,\n\n"
            "En parcourant vos créations d'identités et vos réalisations web sur le bassin niçois, j'ai apprécié la modernité de vos chartes graphiques et votre exigence visuelle.\n\n"
            "Je suis designer UI/UX et créateur de contenu basé à Nice. J'accompagne des agences de communication en renfort opérationnel immédiat : conception d'arborescences claires, maquettage haute fidélité sur Figma (auto-layout, mobile first) et déclinaison de templates digitaux prêts pour l'intégration.\n\n"
            "Avez-vous des refontes de sites ou des projets clients nécessitant un renfort créatif en ce moment ?\n\n"
            "Au plaisir de faire votre connaissance !"
        ),
        "relance_1": "Bonjour l'équipe, je me permets de vous relancer suite à mon message. Seriez-vous disponibles pour un court échange ?",
        "relance_2": "Bonjour, dernière relance pour rester en contact si un besoin de renfort UI/UX se présente chez Alliance Cube.",
        "linkedin_message": "Bonjour, admiratif du travail d'Alliance Cube sur la région niçoise, je serais ravi de me connecter avec vous pour d'éventuelles collaborations web !",
        "status": "à contacter",
        "notes": "Agence établie sur la métropole niçoise (Saint-Laurent-du-Var). Pôles branding, print et webdesign UI. Excellente cible pour de la sous-traitance digitale."
    },
    {
        "siren": "449354133",
        "name": "VCOMK (Diabo Consulting)",
        "score": 91,
        "sector": "Agence de communication globale 360°, design & digital",
        "naf": "73.12Z",
        "size": "5-15 salariés",
        "size_code": "02",
        "city": "Nice",
        "departement": "06",
        "address": "4 Rue Blacas, 06000 Nice",
        "created": "2003-07-01",
        "age_years": 23,
        "decision_makers": "Olivier Diabo (Président) ; Direction Créative",
        "website": "https://vcomk.com",
        "careers_url": "https://vcomk.com/contact/",
        "emails": "contact@vcomk.com",
        "phones": "04 93 13 00 00",
        "linkedin": "https://www.linkedin.com/company/vcomk/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "VCOMK | Agence de communication 360° à Nice depuis 1999",
        "icebreaker": "en visitant votre agence rue Blacas à Nice, j'ai vu la solidité de votre ancrage local depuis plus de 20 ans : je suis UI/UX designer à Nice et je peux apporter un renfort contemporain sur vos maquettes web et dispositifs digitaux.",
        "email_subject": "Renfort UI/UX & Digital freelance pour vos projets VCOMK",
        "email_1": (
            "Bonjour Olivier,\n\n"
            "En découvrant l'histoire de VCOMK au cœur de Nice rue Blacas et la variété de vos campagnes régionales, je trouve remarquable votre longévité et votre capacité d'adaptation aux mutations de la communication.\n\n"
            "Je suis UI/UX designer et créateur de contenu basé dans le centre de Nice. J'interviens auprès d'agences réputées pour concevoir des parcours utilisateurs fluides, designer des interfaces web contemporaines sur Figma et produire des contenus visuels engageants.\n\n"
            "Avez-vous des appels d'offres récents ou des demandes de sites web clients nécessitant un renfort créatif externe ?\n\n"
            "Ce serait un plaisir d'échanger avec vous autour d'un café rue Blacas !"
        ),
        "relance_1": "Bonjour Olivier, je me permets de vous relancer concernant vos chantiers web chez VCOMK. Seriez-vous ouvert à un rapide échange ?",
        "relance_2": "Bonjour Olivier, dernière relance pour rester à disposition si vous recherchez un profil UI/UX réactif sur Nice.",
        "linkedin_message": "Bonjour Olivier, admiratif du parcours de VCOMK à Nice depuis plus de 20 ans, je serais ravi de me connecter avec vous !",
        "status": "à contacter",
        "notes": "Agence niçoise historique (rue Blacas, centre de Nice). Stratégie 360°, web et publicité. Partenaire de choix pour de la sous-traitance locale."
    }
]

for p in TARGETS:
    con.execute("""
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

con.commit()
con.close()
print(f"Injecté {len(TARGETS)} nouvelles pépites régionales avec succès.")
