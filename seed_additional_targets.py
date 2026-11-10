"""Ajout des nouvelles entreprises et agences pépites dans prospects.db."""
import sqlite3
from datetime import datetime

con = sqlite3.connect("prospects.db")
now = datetime.now().isoformat(timespec="seconds")

NEW_ENTITIES = [
    {
        "siren": "901912832",
        "name": "TrainSweatEat (TISSY & CO)",
        "score": 96,
        "sector": "App mobile fitness, nutrition & e-commerce (TSE / Rore Active)",
        "naf": "47.91B",
        "size": "10-19 salariés",
        "size_code": "03",
        "city": "Biot (Sophia Antipolis) & Nice",
        "departement": "06",
        "address": "Bâtiment Ebene, 950 Avenue Roumanille, 06410 Biot",
        "created": "2021-07-23",
        "age_years": 5,
        "decision_makers": "Célia Léo (Sissy Mua) ; Tinihei Lorfevre (Tini)",
        "website": "https://trainsweateat.com",
        "careers_url": "https://trainsweateat.com",
        "emails": "contact@trainsweateat.com",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/trainsweateat/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Custom App / React Native / Shopify",
        "site_title": "TrainSweatEat | Application Fitness & Nutrition n°1 en France",
        "icebreaker": "en suivant l'évolution de TrainSweatEat, j'ai été impressionné par la dynamique de vos programmes vidéo : je suis UI/UX designer et créateur de contenu basé à Nice et j'aide des apps mobiles à booster leur rétention et fluidifier leurs parcours d'entraînement sur Figma.",
        "email_subject": "Renfort UI/UX mobile & création de contenu pour TrainSweatEat",
        "email_1": (
            "Bonjour Célia, Tinihei,\n\n"
            "En suivant le développement de l'application TrainSweatEat et de Rore Active, j'ai beaucoup d'admiration pour la communauté engagée et l'écosystème complet que vous avez bâtis depuis la Côte d'Azur.\n\n"
            "Je suis UI/UX designer et créateur de contenu basé à Nice. J'accompagne des applications mobiles et marques sur l'optimisation continue de leurs interfaces : refontes de parcours séances/nutrition, systèmes de rétention & gamification (streaks, badges), harmonisation du Design System sur Figma et déclinaison de visuels engageants pour les réseaux sociaux.\n\n"
            "Auriez-vous des chantiers ou des sprints de design mobile prévus sur l'application dans les prochaines semaines ?\n\n"
            "Ce serait un plaisir d'échanger 10 minutes avec vous sur Biot ou à Nice !"
        ),
        "relance_1": "Bonjour Célia, Tinihei, je me permets de vous relancer concernant vos chantiers UI/UX mobile sur TSE. Seriez-vous ouverts à un court échange cette semaine ?",
        "relance_2": "Bonjour Célia, Tinihei, dernière relance pour savoir si vous aviez des besoins ponctuels en design mobile ou en création de contenu pour accompagner vos prochaines sorties.",
        "linkedin_message": "Bonjour, je suis UI/UX designer et créateur de contenu basé à Nice. Grand admirateur de la trajectoire de TrainSweatEat, je serais ravi d'échanger avec vous si vous recherchez un renfort créatif sur votre application mobile !",
        "status": "à contacter",
        "notes": "App mobile fitness leader fondée par Sissy Mua et Tini. Basée à Biot (Sophia Antipolis) et Nice. Cible de rêve : fort besoin UI/UX mobile (onboarding, player, gamification) et identité visuelle."
    },
    {
        "siren": "878729862",
        "name": "YouStock",
        "score": 95,
        "sector": "PropTech & Stockage à la demande (App mobile & Web)",
        "naf": "52.10B",
        "size": "20-49 salariés",
        "size_code": "12",
        "city": "Nice",
        "departement": "06",
        "address": "37 Avenue Maréchal Foch, 06000 Nice",
        "created": "2019-11-06",
        "age_years": 7,
        "decision_makers": "Jacopo Marzocco (CEO) ; Alexis Bouresche (DG)",
        "website": "https://www.youstock.fr",
        "careers_url": "https://www.welcometothejungle.com/fr/companies/youstock",
        "emails": "contact@youstock.fr",
        "phones": "09 80 80 08 20",
        "linkedin": "https://www.linkedin.com/company/youstock-france/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Custom Web / React",
        "site_title": "YouStock | Stockage et déménagement nouvelle génération",
        "icebreaker": "j'ai vu que YouStock avait précédemment ouvert des postes en Product Design / UI/UX à Nice. En tant que designer UI/UX local, j'accompagne des scale-ups sur leurs interfaces et design systems avec la réactivité d'un freelance sur Figma.",
        "email_subject": "Renfort UI/UX & Product Design pour vos interfaces YouStock",
        "email_1": (
            "Bonjour Jacopo, Alexis,\n\n"
            "En observant la croissance de YouStock depuis Nice et vos ouvertures de villes, je trouve votre proposition de valeur de stockage à la demande avec inventaire en ligne particulièrement bien pensée.\n\n"
            "J'ai noté que vous aviez déjà recherché des profils Product Designer / UI/UX pour vos équipes. Je suis UI/UX designer basé à Nice, et j'interviens justement auprès de scale-ups pour fluidifier les tunnels de réservation, harmoniser les design systems sur Figma et concevoir des applications web/mobiles claires et sans friction.\n\n"
            "Avez-vous des besoins de renfort ponctuel sur vos sprints produit en ce moment ?\n\n"
            "Au plaisir d'échanger quelques minutes !"
        ),
        "relance_1": "Bonjour Jacopo, je me permets de vous relancer suite à mon message. Seriez-vous disponible pour un rapide point sur vos chantiers produit ?",
        "relance_2": "Bonjour Jacopo, dernière relance pour savoir si vous aviez des chantiers UI/UX nécessitant un renfort freelance rapide.",
        "linkedin_message": "Bonjour Jacopo, j'ai vu le développement impressionnant de YouStock depuis Nice et votre historique d'intérêt pour le Product Design. Étant UI/UX designer basé à Nice, je serais ravi de me connecter avec vous !",
        "status": "à contacter",
        "notes": "Scale-up niçoise ayant déjà recruté des profils Product Designer / UI/UX (Welcome to the Jungle). Plateforme web + app mobile logistique. Cible prioritaire à fort potentiel."
    },
    {
        "siren": "929363828",
        "name": "Harissa Studio",
        "score": 94,
        "sector": "Studio de design numérique, UI/UX, Webflow & Product Design",
        "naf": "73.11Z",
        "size": "1-5 salariés",
        "size_code": "01",
        "city": "Nice",
        "departement": "06",
        "address": "Boulevard du Parc Impérial, 06000 Nice",
        "created": "2024-05-28",
        "age_years": 2,
        "decision_makers": "Direction & Fondateurs Harissa Studio",
        "website": "https://harissa.studio",
        "careers_url": "https://harissa.studio",
        "emails": "hello@harissa.studio",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/harissa-studio/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Webflow",
        "site_title": "Harissa Studio | Digital Product & Web Design à Nice",
        "icebreaker": "j'ai découvert les réalisations et les vlogs de Harissa Studio à Nice, votre approche design et produit est très inspirante : je suis également designer UI/UX à Nice et je serais ravi de tisser des liens confraternels.",
        "email_subject": "Échange confraternel & renfort UI/UX freelance à Nice",
        "email_1": (
            "Bonjour l'équipe Harissa Studio,\n\n"
            "Je suis votre travail et vos contenus depuis Nice, et j'apprécie énormément votre exigence graphique et votre culture produit (UI/UX, Webflow, branding).\n\n"
            "Étant moi-même designer UI/UX et créateur de contenu basé à Nice, je serais ravi de faire votre connaissance. Si vous avez parfois des pics de charge, des projets demandant un renfort sur Figma ou des opportunités de co-traitance locale, ce serait un vrai plaisir de collaborer.\n\n"
            "Seriez-vous partants pour prendre un café à Nice à l'occasion ?"
        ),
        "relance_1": "Bonjour l'équipe, petit mot pour savoir si vous étiez disponibles pour un café rapide sur Nice cette semaine ou la suivante !",
        "relance_2": "Bonjour, dernière relance confraternelle, n'hésitez pas si vous cherchez un profil UI/UX réactif pour vous épauler.",
        "linkedin_message": "Bonjour, admiratif de vos projets chez Harissa Studio à Nice, je serais ravi de me connecter avec vous entre designers niçois !",
        "status": "à contacter",
        "notes": "Studio de design numérique niçois très moderne (Product design, UI/UX, Webflow). Partenaire potentiel pour sous-traitance, co-working ou entraide confraternelle."
    },
    {
        "siren": "804473874",
        "name": "Agence KZN (Kaizen Technologies)",
        "score": 93,
        "sector": "Agence de communication digitale & marques de prestige",
        "naf": "73.11Z",
        "size": "5-15 salariés",
        "size_code": "02",
        "city": "Nice",
        "departement": "06",
        "address": "18 Avenue Jean Médecin, 06000 Nice",
        "created": "2014-09-08",
        "age_years": 12,
        "decision_makers": "Direction Agence KZN",
        "website": "https://agence-kzn.com",
        "careers_url": "https://agence-kzn.com/contact/",
        "emails": "contact@agence-kzn.com",
        "phones": "04 93 16 00 00",
        "linkedin": "https://www.linkedin.com/company/agence-kzn/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress / Elementor",
        "site_title": "Agence KZN | Agence Web, SEO & Communication Digitale à Nice",
        "icebreaker": "en découvrant vos projets chez KZN sur des marques prestigieuses de la Côte d'Azur, j'ai vu votre positionnement premium : je suis UI/UX designer à Nice et je peux vous épauler sur vos maquettes web et contenus visuels.",
        "email_subject": "Renfort UI/UX & création de contenu pour vos projets clients KZN",
        "email_1": (
            "Bonjour l'équipe KZN,\n\n"
            "En découvrant vos réalisations pour des marques haut de gamme et établissements de prestige sur la Côte d'Azur, j'ai beaucoup aimé l'élégance de vos chartes et votre approche orientée performance.\n\n"
            "Je suis UI/UX designer et créateur de contenu basé à Nice (Avenue Jean Médecin / centre). J'accompagne des agences en renfort de production : conception d'interfaces claires et raffinées sur Figma, refontes de sites vitrines et e-commerce, et création de templates visuels engageants.\n\n"
            "Avez-vous des besoins de renfort ponctuel pour vos clients en ce moment ?\n\n"
            "Au plaisir d'échanger avec vous autour d'un café sur Jean Médecin !"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer suite à mon message. Seriez-vous disponibles pour un court échange ?",
        "relance_2": "Bonjour, dernière relance pour savoir si vous aviez des projets web nécessitant un renfort design réactif.",
        "linkedin_message": "Bonjour, étant designer UI/UX basé à Nice, j'apprécie particulièrement le positionnement premium de l'agence KZN. Ravi de me connecter si vous avez des besoins en sous-traitance digitale.",
        "status": "à contacter",
        "notes": "Agence digitale au 18 avenue Jean Médecin à Nice. Positionnement premium (luxe, hôtellerie, gastronomie, immobilier). Cible idéale pour sous-traitance UI web."
    },
    {
        "siren": "803276666",
        "name": "MouvementCom",
        "score": 91,
        "sector": "Agence de communication globale, événementiel & web",
        "naf": "73.11Z",
        "size": "5-10 salariés",
        "size_code": "02",
        "city": "Nice",
        "departement": "06",
        "address": "23 Rue de Lépante, 06000 Nice",
        "created": "2014-06-25",
        "age_years": 12,
        "decision_makers": "Claudie Croizet (Co-gérante) ; Thibault Missimilly (DA)",
        "website": "https://mouvementcom.fr",
        "careers_url": "https://mouvementcom.fr/contact/",
        "emails": "hello@mouvementcom.fr",
        "phones": "04 93 21 09 07",
        "linkedin": "https://www.linkedin.com/company/mouvement-com/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "MouvementCom | Agence de communication et événementiel à Nice",
        "icebreaker": "en visitant MouvementCom rue de Lépante à Nice, j'ai vu votre dynamique sur les identités visuelles et les dispositifs 360° : je suis UI/UX designer à Nice et je peux renforcer votre pôle web sur vos pics de charge.",
        "email_subject": "Renfort UI/UX & Webdesign freelance pour MouvementCom",
        "email_1": (
            "Bonjour Claudie, Thibault,\n\n"
            "En découvrant l'univers de MouvementCom rue de Lépante, j'ai beaucoup apprécié votre polyvalence entre communication 360°, événementiel et création visuelle.\n\n"
            "Je suis designer UI/UX et créateur de contenu basé à Nice. J'accompagne des agences locales pour concevoir des maquettes web modernes sur Figma, fluidifier les parcours utilisateurs et créer des supports digitaux impactants.\n\n"
            "Avez-vous des projets clients ou des appels d'offres récents nécessitant un renfort créatif ponctuel ?\n\n"
            "Au plaisir de faire votre connaissance !"
        ),
        "relance_1": "Bonjour Claudie, Thibault, je me permets de vous relancer pour savoir si vous aviez des besoins de renfort graphique/web.",
        "relance_2": "Bonjour, dernière relance pour rester en contact si un besoin de renfort se présente chez MouvementCom.",
        "linkedin_message": "Bonjour, designer UI/UX basé à Nice, j'aime beaucoup la créativité de MouvementCom. Ravi d'échanger avec vous si vous recherchez un renfort de production !",
        "status": "à contacter",
        "notes": "Agence niçoise de la rue de Lépante. Pôles web, graphique et événementiel. Cible locale réactive pour renfort de sous-traitance."
    },
    {
        "siren": "820980480",
        "name": "Hypersthène",
        "score": 92,
        "sector": "Agence de branding, design & communication visuelle",
        "naf": "73.11Z",
        "size": "5-10 salariés",
        "size_code": "02",
        "city": "Cannes",
        "departement": "06",
        "address": "10 Avenue de Grasse, 06400 Cannes",
        "created": "2016-06-01",
        "age_years": 10,
        "decision_makers": "Direction Agence Hypersthène",
        "website": "https://hypersthene.fr",
        "careers_url": "https://hypersthene.fr/contact/",
        "emails": "contact@hypersthene.fr",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/hypersthene/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "WordPress",
        "site_title": "Hypersthène | Agence de Branding et Design à Cannes",
        "icebreaker": "en découvrant vos identités visuelles chez Hypersthène à Cannes, j'ai beaucoup apprécié votre exigence graphique : je suis UI/UX designer sur le 06 et je peux vous apporter un renfort précis sur vos maquettes web et Figma.",
        "email_subject": "Renfort UI/UX & Webdesign freelance pour l'agence Hypersthène",
        "email_1": (
            "Bonjour l'équipe Hypersthène,\n\n"
            "En parcourant vos réalisations de branding et de design à Cannes, j'ai été marqué par la finesse de vos chartes et la cohérence de vos univers visuels.\n\n"
            "Je suis UI/UX designer et créateur de contenu basé dans les Alpes-Maritimes. J'interviens en renfort d'agences exigeantes pour traduire des identités de marque fortes en interfaces web ergonomiques, intuitives et prêtes pour le développement (Figma auto-layout, design tokens, responsive).\n\n"
            "Avez-vous des projets de sites ou des refontes nécessitant un œil UI/UX en ce moment ?\n\n"
            "Ce serait un plaisir d'échanger avec vous !"
        ),
        "relance_1": "Bonjour, je me permets de vous relancer pour savoir si vous aviez des besoins de renfort UI/UX sur vos projets web.",
        "relance_2": "Bonjour, dernière relance pour savoir si vous recherchez un partenaire freelance pour vos interfaces.",
        "linkedin_message": "Bonjour, admiratif de l'élégance des chartes d'Hypersthène à Cannes, je serais ravi de me connecter avec vous pour d'éventuelles collaborations web/design !",
        "status": "à contacter",
        "notes": "Agence de branding et design à Cannes (10 av de Grasse). Très forte culture visuelle et ergonomie de marque. Excellente cible pour sous-traitance UI web."
    },
    {
        "siren": "791986425",
        "name": "Teach on Mars",
        "score": 95,
        "sector": "EdTech & Mobile Learning SaaS (Leader européen formation native)",
        "naf": "58.29C",
        "size": "50-99 salariés",
        "size_code": "21",
        "city": "Sophia Antipolis",
        "departement": "06",
        "address": "Sophia Antipolis, 06560 Valbonne",
        "created": "2013-03-20",
        "age_years": 13,
        "decision_makers": "Vincent Desnot (CEO) ; Pôle Produit & Design",
        "website": "https://www.teachonmars.com",
        "careers_url": "https://www.welcometothejungle.com/fr/companies/teach-on-mars",
        "emails": "contact@teachonmars.com",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/teach-on-mars/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Custom App / Flutter",
        "site_title": "Teach on Mars | Application de Mobile Learning de nouvelle génération",
        "icebreaker": "en suivant le rayonnement de Teach on Mars depuis Sophia Antipolis, j'ai vu votre exigence en matière d'expérience apprenant sur mobile : je suis UI/UX designer sur la Côte d'Azur et je serais ravi d'échanger sur vos enjeux de design system et d'interfaces natives.",
        "email_subject": "Renfort UI/UX & Design System pour Teach on Mars",
        "email_1": (
            "Bonjour Vincent,\n\n"
            "En observant le développement de Teach on Mars depuis Sophia Antipolis auprès des plus grands groupes, je trouve votre approche du micro-learning mobile particulièrement inspirante.\n\n"
            "J'ai noté votre historique régulier de recrutement sur les métiers du Product Design et de l'UX. En tant que designer UI/UX basé sur la Côte d'Azur, j'accompagne des éditeurs SaaS et applications natives sur la fluidification des parcours utilisateurs, l'accessibilité et la structuration de design systems modulaires sur Figma.\n\n"
            "Avez-vous des chantiers ou des sprints produit prévus nécessitant un renfort freelance rapide ?\n\n"
            "Au plaisir d'échanger avec vous !"
        ),
        "relance_1": "Bonjour Vincent, je me permets de vous relancer concernant vos chantiers design chez Teach on Mars. Seriez-vous disponible pour un court échange ?",
        "relance_2": "Bonjour Vincent, dernière relance pour savoir si vous aviez des besoins d'accompagnement produit ou design.",
        "linkedin_message": "Bonjour Vincent, très attentif aux innovations de Teach on Mars depuis Sophia Antipolis, je serais ravi d'échanger avec vous sur vos enjeux UX/UI !",
        "status": "à contacter",
        "notes": "Pépite EdTech de Sophia Antipolis avec historique avéré de recrutement Product Designers / UX Designers. Application mobile native primée. Cible de premier choix."
    },
    {
        "siren": "492823868",
        "name": "Vulog",
        "score": 95,
        "sector": "Mobility Tech SaaS (Leader mondial autopartage & flottes)",
        "naf": "62.01Z",
        "size": "50-99 salariés",
        "size_code": "21",
        "city": "Nice",
        "departement": "06",
        "address": "Nice Meridia, 06200 Nice",
        "created": "2006-11-20",
        "age_years": 20,
        "decision_makers": "Grégory Ducongé (CEO) ; Pôle Product & Design",
        "website": "https://www.vulog.com",
        "careers_url": "https://www.vulog.com/careers/",
        "emails": "contact@vulog.com",
        "phones": "04 93 00 00 00",
        "linkedin": "https://www.linkedin.com/company/vulog/",
        "https": 1,
        "mobile_ready": 1,
        "copyright_year": 2024,
        "cms": "Custom SaaS",
        "site_title": "Vulog | The World Leader in Shared Mobility Solutions",
        "icebreaker": "en suivant le déploiement mondial des technologies de mobilité partagée de Vulog depuis Nice Meridia, j'admire la complexité de vos applications utilisateurs et dashboards : je suis UI/UX designer à Nice et j'accompagne des équipes produit sur leurs interfaces.",
        "email_subject": "Renfort UI/UX & Product Design pour vos applications Vulog",
        "email_1": (
            "Bonjour Grégory,\n\n"
            "En suivant l'empreinte mondiale de Vulog depuis Nice Meridia, je mesure l'importance cruciale de l'expérience utilisateur dans l'adoption de la mobilité partagée (réservation en quelques secondes, déverrouillage fluide, clarté des dashboards de flotte).\n\n"
            "Vulog a régulièrement ouvert des opportunités pour des talents UI/UX et Product Design. En tant que designer UI/UX basé à Nice, j'interviens auprès de scale-ups tech pour concevoir des parcours mobiles sans couture et harmoniser les composants d'interfaces sur Figma.\n\n"
            "Avez-vous des besoins de renfort temporaire sur vos sprints design actuels ?\n\n"
            "Au plaisir d'échanger quelques minutes !"
        ),
        "relance_1": "Bonjour Grégory, je me permets de vous relancer concernant vos chantiers UI/UX produit. Seriez-vous disponible pour un court point ?",
        "relance_2": "Bonjour Grégory, dernière relance pour rester à disposition si Vulog a besoin d'un renfort réactif en design.",
        "linkedin_message": "Bonjour Grégory, admiratif de la technologie de Vulog développée depuis Nice Meridia, je serais ravi de me connecter avec vous !",
        "status": "à contacter",
        "notes": "Scale-up star de Nice Meridia (mobilité partagée mondiale). Forte culture produit avec équipe design dédiée et historique de postes UI/UX."
    }
]

for p in NEW_ENTITIES:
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
print(f"Injecté {len(NEW_ENTITIES)} nouvelles entreprises qualifiées avec succès.")
