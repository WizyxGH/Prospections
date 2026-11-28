# MissionFreelance & CDI

Outils pour un UI/UX designer freelance basé à Nice :

- **missions** : offres freelance (et CDI) UI/UX en full remote ou autour de Nice, agrégées depuis une quinzaine de sites et classées par score ;
- **prospection à froid** : entreprises à démarcher, avec contacts, score et séquence de messages ;
- **bot Telegram** hébergé gratuitement sur Render pour tout piloter depuis le téléphone.

## Installation

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

Variables dans `.env` (jamais versionné) :

```text
TELEGRAM_BOT_TOKEN=...                   # BotFather
PROFILE_NAME=Ton prénom et nom           # signature des messages de prospection
PORTFOLIO_URL=https://ton-portfolio.fr   # lien inséré dans les messages
NOCODB_TOKEN=...                         # facultatif, voir « Tableau de suivi NocoDB »
NOCODB_BASE_ID=p...
NOCODB_TABLE_ID=...
NOCODB_NETWORK_TABLE_ID=...          # créé par nocodb_setup.py (table « Réseau »)
```

## Configuration ICP

`config/icp.yaml` est le **seul endroit** où l'on décide qui contacter, dans quel ordre et avec quel rythme. Rien de tout cela n'est écrit en dur dans le code : pour ajuster ta cible ou ton barème, tu édites ce fichier, sans toucher au Python.

| section | ce qu'elle décrit |
| --- | --- |
| `offre` | ton métier et ta zone : la fiche de base |
| `secteurs` | codes NAF et leur poids — les cibles qui ont un besoin UI/UX probable et récurrent |
| `tailles` | tranches d'effectif INSEE : les structures qui ont le budget pour une mission |
| `scoring_prospect` | le barème complet du score sur 100, point par point |
| `relances` | le rythme (J+4 puis J+10), les colonnes de pilotage et les statuts fermés, pour le réseau **et** pour les prospects à froid |

Le fichier est validé au démarrage : une clé manquante ou une YAML invalide arrête le script en nommant la section fautive, plutôt que de produire silencieusement des scores faux. Un chemin alternatif peut être donné avec la variable d'environnement `ICP_CONFIG`.

Après modification du barème, les scores sont recalculés au prochain `python prospect.py`, ou immédiatement avec `python prospect.py --refresh-messages`.

## Interface Web locale & Cockpit de Prospection

Une interface web moderne et réactive sans dépendance npm externe (accessible sur `http://127.0.0.1:8765`) :

```bash
python web.py
```

Elle rassemble :
- **🏢 Base Entreprises (`prospects.db`)** : 
  - Filtrage multi-critères : recherche textuelle instantanée (nom commercial ou légal, ville, email, NAF), filtres géographiques multi-hubs (`Nice`, `Sophia Antipolis`, `Cannes` avec rayons 10 km, 25 km, 50 km via `geo.py`), taille d'entreprise (`Micro 1-9`, `PME 10-49`, `ETI 50+`), statut de relance et score d'affinité.
  - Détection automatique des **connexions LinkedIn existantes** : badge vert et encadré dédié indiquant les relations déjà établies dans chaque entreprise cible issues de `network.db`.
  - **Lien rapide LinkedIn en 1 clic** (`btn-linkedin-quick`) : ouvre la page officielle de l'entreprise ou lance une recherche pré-ciblée sans déplier la carte.
  - **Bouton « Chercher Designers UX/UI »** : lance directement une recherche LinkedIn ciblée sur l'équipe produit (`[Entreprise] (UX OR UI OR Designer OR Product)`) pour identifier des opportunités de renfort / overflow ou candidatures spontanées.
  - Fiches complètes : nom commercial en priorité (forme légale entre parenthèses en casse naturelle), logos haute résolution via favicon CDN, coordonnées dirigeants, notes et bouton 1 clic « Marquer envoyé (Relance J+4) ».
  - Séquences de messages : 1er email, Relance J+4, Clôture J+10, Message LinkedIn et un onglet dédié **« Renfort Équipe Design »**.
- **👥 Réseau & Apport d'affaires (`network.db`)** : consultation des contacts qualifiés (ESN, studios, pairs) avec historique d'échanges et messages d'approche sur-mesure.
- **💼 Agrégation en direct du Marché** : 
  - Scan en temps réel des opportunités freelance et CDI (Free-Work, Welcome to the Jungle, Indeed).
  - Indicateur de progression dynamique en plusieurs étapes (connexion flux, scraping, scoring UI/UX) avec skeleton loaders et chronomètre en direct.
  - Cartes fluides 100% responsives adaptées mobiles et tablettes avec liens directs vers les annonces et vers les équipes recrutement/design des entreprises sur LinkedIn.

## Découverte des sites web & Sources de données

1. **Registre public Sirene (INPI / RNE)** :
   - L'API publique d'État fournit les données légales certifiées (SIREN, forme juridique, NAF, adresse, effectifs et dirigeants).
   - **Important** : Le registre Sirene ne contient **aucun site web ni email**. 
   - La détection de sites web s'appuie sur une heuristique DNS/HTTPS automatisée. Si une entreprise opère sous un nom de domaine spécifique (ex. `.io`, `.ai`, `.studio`, `.app` ou nom de produit différent de la raison sociale), son site web peut ne pas être détecté automatiquement. Dans ce cas, le bouton **Lien rapide LinkedIn** permet d'accéder immédiatement à sa vitrine numérique et son équipe en 1 clic.
   - Le cockpit complète aussi les sites et pages LinkedIn manquants par recherche web, à raison de 30 entreprises par cycle quotidien. Les liens déjà renseignés sont conservés. Pour lancer un lot manuellement : `python company_profiles.py --max 300`. Les résultats dépendent de leur disponibilité publique et peuvent nécessiter une vérification.
   - Pour une collecte autonome et des notifications sur téléphone, déployez ce dépôt avec le Blueprint Render défini dans `render.yaml`. Il utilise un service payant toujours actif et un disque persistant pour les bases, préférences et clés push. Render récupère les annonces toutes les 12 heures; aucune tâche planifiée Windows n'est utilisée. Les données existantes du dépôt sont copiées sur le disque au premier démarrage s'il est vide.
   - Les notifications Web Push sont envoyées pendant une collecte pour les nouvelles annonces qui correspondent aux critères des alertes de recherche activées, si l'autorisation navigateur et l'option push sont activées dans **Paramètres > Notifications**. Ouvre l'URL HTTPS Render depuis le téléphone, autorise les notifications, puis enregistre les préférences. Sur iPhone/iPad, ajoute le site à l'écran d'accueil avant d'activer les notifications. La clé VAPID et les abonnements restent sur le disque persistant Render. Le bouton de test vérifie l'envoi réel via le service push.
2. **Sièges vs Établissements secondaires** :
   - De nombreuses entreprises tech et scale-ups ont leur siège social déclaré à Paris, Lyon ou Montpellier tout en disposant d'un **établissement secondaire physique** actif à Nice ou Sophia Antipolis (ex: pôle R&D, lab de développement, agence régionale). La recherche sur l'API nationale prend en compte les `matching_etablissements` situés dans le 06 pour ne pas écarter ces cibles stratégiques.

## Missions freelance / CDI

```bash
python app.py                                    # missions freelance autour de Nice
python app.py --type cdi                         # CDI autour de Nice
python app.py --type cdi --remote full           # CDI full remote (France entière, peu de candidats en tête)
python app.py --type freelance --remote full     # freelance full remote
python app.py --type both --remote full --limit 20
python app.py --type both --export results.csv
python app.py --watch --interval 1800            # relance toutes les 30 min
```

Marché français et remote ouvert à la France : Free-Work, Collective.work, Welcome to the Jungle, LeHibou, 404works, Codeur.com, Meteojob, APEC et France Travail (CDI), HelloWork, Indeed, Glassdoor, LinkedIn (France) ainsi que Product Jobs Anywhere (offres Product Design ouvertes EMEA / Worldwide). Les annonces pour des postes basés exclusivement hors de France/Europe sans ouverture remote sont écartées.

Indeed bloque les requêtes Python classiques (Cloudflare) : il est interrogé avec `curl_cffi`, qui imite un navigateur Chrome. Sans ce paquet, Indeed est simplement ignoré. Glassdoor n'a pas de filtre de contrat fiable : freelance et CDI sont déduits du texte de l'annonce.

### Métiers, lieu et profil : `config/recherche.yaml`

Comme `icp.yaml` pour la prospection, ce fichier est le **seul endroit** qui décide quelles offres te correspondent. Rien n'est écrit en dur dans `missions.py`.

| Section | Rôle |
| --- | --- |
| `metiers` | métiers recherchés, du plus au moins prioritaire : points (sur 30), mots-clés envoyés aux sites, motifs de titre gardés / exclus, recherche principale et/ou locale, `actif: false` pour en mettre un en pause |
| `lieu` | communes de la zone de Nice ; dans la zone : sur place, hybride, full remote ; hors zone : full remote, et hybride seulement avec une présence de quelques jours par mois |
| `profil` | expérience maximale demandée, anciens employeurs (leurs salariés passent en tête de `/reseau` avec un message dédié), ta recherche en une phrase |
| `titres_trop_seniors`, `contrats_exclus` | lead, head of… ; alternance, stage, CDD, intérim |
| `ajustements_titre` | bonus et malus (senior −10, confirmé +5) |

Métiers actuels : UI/UX design, copywriting / UX writing, stratégie social media, rédaction, et vente en piste secondaire (recherche locale). Un motif invalide ou une clé manquante arrête le programme avec un message qui dit quoi corriger. Le métier détecté s'affiche en tête du résumé de chaque offre.

Sur Codeur.com et 404works, les projets clients sont gardés s'ils expriment un besoin de design (maquette, ergonomie, parcours utilisateur…) sans développement ni print. Chaque offre a un score sur 100 : poste (points du métier, sur 30), lieu / remote (30), concurrence (15 — boosté à 20 en mode full remote), fraîcheur (15), bonus TJM / freelance / client direct plutôt que cabinet ou ESN (15).

Tests : `.venv\Scripts\python.exe test_recherche.py`.

**Mode full remote** (`--remote full` en CLI, `remote` comme localisation dans le bot) : seules les offres 100 % télétravail sont retournées, la recherche est élargie à la France entière, et le score concurrence est renforcé (≤ 25 candidats = +20 pts au lieu de +15) pour mettre en tête les offres les moins encombrées.

### Postes locaux (sur site)

Pour les CDI autour de la ville, le bot cherche aussi, sur site, les métiers marqués `recherches: [locale]` dans `config/recherche.yaml` : aujourd'hui stratégie social media et vente. Sources : France Travail, HelloWork, Indeed, Glassdoor, Meteojob, Welcome to the Jungle, LinkedIn. Alternance, stage, intérim, CDD et postes d'encadrement sont écartés.

## Prospection à froid

`prospect.py` suit le workflow : profil client idéal -> liste d'entreprises -> enrichissement -> score -> base de suivi -> messages.

```bash
python prospect.py --departements 06 --max 50 --export prospects.csv
python prospect.py --max 200                       # toute la France
python prospect.py --secteurs 58.29C,47.91B --max 30
```

1. **Entreprises** : API publique Recherche d'entreprises (sans clé). Éditeurs de logiciels, agences web / com / design, e-commerce, startups tech, de 1 à 99 salariés, avec leurs dirigeants.
2. **Enrichissement** : le site est deviné à partir du nom, puis validé par les mentions légales (SIREN, code postal ou ville). Extraction de l'email de contact, du téléphone, du LinkedIn, et des signaux d'un site vieillissant (pas adapté au mobile, copyright ancien, pas de HTTPS).
3. **Score sur 100** : secteur (30), taille (15), jeune entreprise (10), joignabilité (25), opportunité visible sur le site (25).
4. **Suivi** : base locale `prospects.db` (colonnes `status` et `notes`), export CSV, et table NocoDB si configurée.
5. **Messages** : accroche personnalisée selon le secteur et ce qui a été observé sur le site, email complet, relance à J+4, relance de clôture à J+10 et message LinkedIn (300 caractères max). À relire avant chaque envoi.

Prospection B2B par email en France : autorisée si le message concerne l'activité professionnelle du destinataire, avec un moyen simple de refuser les messages suivants.

### Tableau de suivi NocoDB

1. Créer un compte gratuit sur https://app.nocodb.com et une base (par exemple « Prospection »).
2. Créer un jeton d'API (**Team & Settings → API Tokens**) et renseigner `NOCODB_TOKEN` et `NOCODB_BASE_ID` dans `.env`.
3. Lancer `python nocodb_setup.py`. Il crée la table « Prospects » si le jeton en a le droit ; sinon, importer d'abord un export CSV des prospects dans la base (**Import → CSV**), puis relancer le script. Il repère la table (colonne `siren`), enregistre `NOCODB_TABLE_ID` dans `.env` et importe les prospects locaux.
4. Pour que le bot alimente aussi la table, ajouter `NOCODB_TOKEN` et `NOCODB_TABLE_ID` dans les variables d'environnement de Render.

Chaque prospection (script ou `/prospects`) ajoute ensuite les nouveaux prospects. Les lignes existantes ne sont jamais modifiées : le statut et les notes saisis à la main sont conservés.

### Réseau LinkedIn (apport d'affaires)

LinkedIn n'ouvre pas ses contacts à des tiers : **rien n'est scrapé** (contraire aux conditions de LinkedIn, cassé à chaque changement d'interface, avec un risque de blocage du compte). Le script consomme ton **archive officielle** et fait le tri que tu ne ferais plus à la main.

```bash
python network.py --archive linkedin_export --print
python network.py --archive linkedin_export --enrich-companies 40 --min-score 30 --export reseau.csv
```

1. **Archive** : LinkedIn → Paramètres et confidentialité → **Données** → « Obtenir une archive » (5 à 10 minutes, le lien arrive par e-mail). Décompresse l'archive et garde `Connections.csv` dans un dossier. Trois fichiers facultatifs améliorent fortement le scoring : `Messages.csv`, `Comments.csv`, `Reactions.csv` — ce sont eux qui prouvent qu'une relation existe vraiment.
2. **Score sur 100** : pouvoir de décision dans le titre (25), secteur de l'entreprise (25), relation prouvée par les messages et commentaires échangés (jusqu'à 35), ancienneté de la connexion (10). Les profils étudiants / alternants sont écartés.
3. **Trois segments, une action par contact** : `relance` (relation existante ou décideur d'une boîte cible), `recommandation` (pair du design ou agence, à faible potentiel client), `veille` (rien de solide, on ne contacte pas).
4. **Messages** : un message prêt à copier par contact, adapté au segment et à l'entreprise, jamais coupé au milieu d'une phrase (300 caractères maximum sur LinkedIn). À relire et envoyer à la main.
5. **Suivi** : base locale `network.db`, export CSV, et table NocoDB « Réseau » (créée par `nocodb_setup.py`, ou import du CSV). Les contacts déjà présents sont mis à jour, le statut et les notes saisis à la main ne sont jamais écrasés.

Le tableau NocoDB est distinct de celui des prospects à froid : réseau d'un côté, entreprises trouvées de l'autre.

#### Relances

Les deux tableaux de suivi (« Réseau » et « Prospects ») utilisent les mêmes colonnes de pilotage, **créées automatiquement** par le script si le jeton a les droits : plus rien à ajouter à la main dans NocoDB.

| colonne | type | rôle |
| --- | --- | --- |
| `next_action_at` | Date | jour où la prochaine relance est due |
| `relances` | Nombre | combien de relances déjà envoyées |

Le tableau fait foi : le script lit le statut, calcule ce qui est dû et propose le bon message.

```text
/relances              relances du réseau LinkedIn (par défaut)
/relances prospects    relances des entreprises à froid
/relances prospects 6  six relances à envoyer aujourd'hui
/envoye 5              j'ai envoyé les 5 premiers du réseau : programme la relance à J+4
/envoye prospects 5    même chose pour les prospects à froid
```

Le rythme est défini dans `config/icp.yaml` (section `relances`) : premier message, relance 1 à **J+4**, relance 2 à **J+10**, puis arrêt — au-delà, c'est du spam et le contact passe en « pas maintenant ». Les statuts fermés (a répondu, rendez-vous, proposition envoyée, en cours, client, pas intéressé, pas maintenant) ne sont jamais relancés.

Tests : `.venv\Scripts\python.exe test_network.py` (réseau) et `.venv\Scripts\python.exe test_followup.py` (config ICP, score, relances des deux flux).

## Bot Telegram

```text
/jobs                      missions freelance UI/UX (Nice par défaut)
/jobs cdi                  CDI autour de Nice
/jobs cdi remote           CDI full remote France (peu de candidats prioritaires)
/jobs freelance remote     missions freelance full remote France
/jobs both remote          tout (freelance + CDI) en full remote
/jobs local                postes locaux vente / influence autour de Nice
/jobs cdi Paris 10         CDI à Paris, limité à 10 résultats
/prospects                 entreprises à démarcher dans le 06, avec le CSV complet des messages
/prospects 06,83 10    départements et nombre de prospects affichés
/prospects france
/posts                 liens vers les posts LinkedIn récents de gens qui cherchent un designer
/reseau                tri du réseau LinkedIn : segment d'action + message prêt à copier
/reseau 8 25           8 contacts affichés, score minimum 25
/relances             relances du réseau LinkedIn, avec le bon message
/relances prospects   relances des entreprises à froid
/envoye 5             j'ai envoyé aux 5 premiers du réseau, programme la relance J+4
/envoye prospects 5   même chose pour les prospects à froid
/history Nice freelance
/last Nice freelance
```

En local : `python telegram_bot.py` (mode polling). Un seul mode peut être actif à la fois pour un même bot : mettre le service Render en pause avant de lancer le bot en local.

Pour `/reseau`, envoie au bot le fichier `Connections.csv` de ton archive LinkedIn (il le range dans `linkedin_archive/`), puis lance `/reseau`. Sur Render, ce dossier est éphémère : renvoie le CSV après chaque redéploiement.

### Hébergement gratuit sur Render

Le bot tourne sur Render (offre gratuite, sans carte bancaire), en mode **webhook** : la variable `RENDER_EXTERNAL_URL` fournie par Render suffit à l'activer.

1. **Render** (https://render.com, connexion avec GitHub) : **New → Blueprint**, choisir le dépôt `MissionFreelance-CDI`. Le fichier `render.yaml` configure un service web Docker gratuit.
2. Renseigner `TELEGRAM_BOT_TOKEN`, `PROFILE_NAME`, `PORTFOLIO_URL` et, si besoin, les variables NocoDB et de base de données.
3. Valider. Au démarrage, le bot enregistre lui-même son webhook auprès de Telegram. Chaque `git push` sur `master` redéploie automatiquement.

Le service gratuit se met en veille après ~15 min sans message : la première réponse suivante prend 30 à 60 s.

L'historique des recherches (`/history`, `/last`) est effacé à chaque mise en veille, sauf avec une base hébergée gratuite :

- **Neon** (Postgres, https://neon.tech) : variable `DATABASE_URL` ;
- **Turso** (SQLite hébergée, https://turso.tech) : variables `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN`.
