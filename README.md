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
```

## Missions freelance / CDI

```bash
python app.py                                # missions freelance autour de Nice / full remote
python app.py --type cdi --limit 20
python app.py --type both --export results.csv
python app.py --watch --interval 1800        # relance toutes les 30 min
```

Marché français uniquement (moins de concurrence que les plateformes de remote international) : Free-Work, Collective.work, Welcome to the Jungle, LeHibou, 404works, Codeur.com, Meteojob, APEC et France Travail (CDI), HelloWork, LinkedIn (France). Les annonces rédigées en anglais et les postes basés à l'étranger sont écartés.

Filtres du profil : UI/UX / product designer, 5 ans d'expérience demandés au maximum (pas de lead / head of), full remote ou autour de la ville. Le remote partiel hors région n'est gardé que si la présence sur site est très légère (quelques jours par mois). Sur Codeur.com et 404works, les projets clients sont gardés s'ils expriment un besoin de design (maquette, ergonomie, parcours utilisateur…) sans développement ni print. Chaque offre a un score sur 100 : poste (30), lieu / remote (30), concurrence (15, LinkedIn : 25 candidats ou moins en tête), fraîcheur (15), bonus TJM / freelance / client direct plutôt que cabinet ou ESN (15).

### Postes locaux vente / influence

Pour les CDI autour de la ville, le bot cherche aussi, sur site, des postes de **vente** (vendeur, conseiller de vente) et d'**influence / social media** (chargé d'influence, social media ou community manager, créateur de contenu, communication digitale). Sources : France Travail, HelloWork, Meteojob, Welcome to the Jungle, LinkedIn. Alternance, stage, intérim, CDD et postes d'encadrement sont écartés.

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

## Bot Telegram

```text
/jobs                  missions freelance UI/UX (full remote ou autour de Nice)
/jobs Nice cdi         CDI UI/UX + postes locaux vente / influence
/jobs Nice local       seulement les postes locaux vente / influence (CDI, sur site accepté)
/jobs Nice both        tout
/prospects             entreprises à démarcher dans le 06, avec le CSV complet des messages
/prospects 06,83 10    départements et nombre de prospects affichés
/prospects france
/posts                 liens vers les posts LinkedIn récents de gens qui cherchent un designer
/history Nice freelance
/last Nice freelance
```

En local : `python telegram_bot.py` (mode polling). Un seul mode peut être actif à la fois pour un même bot : mettre le service Render en pause avant de lancer le bot en local.

### Hébergement gratuit sur Render

Le bot tourne sur Render (offre gratuite, sans carte bancaire), en mode **webhook** : la variable `RENDER_EXTERNAL_URL` fournie par Render suffit à l'activer.

1. **Render** (https://render.com, connexion avec GitHub) : **New → Blueprint**, choisir le dépôt `MissionFreelance-CDI`. Le fichier `render.yaml` configure un service web Docker gratuit.
2. Renseigner `TELEGRAM_BOT_TOKEN`, `PROFILE_NAME`, `PORTFOLIO_URL` et, si besoin, les variables NocoDB et de base de données.
3. Valider. Au démarrage, le bot enregistre lui-même son webhook auprès de Telegram. Chaque `git push` sur `master` redéploie automatiquement.

Le service gratuit se met en veille après ~15 min sans message : la première réponse suivante prend 30 à 60 s.

L'historique des recherches (`/history`, `/last`) est effacé à chaque mise en veille, sauf avec une base hébergée gratuite :

- **Neon** (Postgres, https://neon.tech) : variable `DATABASE_URL` ;
- **Turso** (SQLite hébergée, https://turso.tech) : variables `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN`.
