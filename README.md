# MissionFreelance & CDI

Ce projet est un outil local pour aider un UI/UX Designer à trouver des opportunités autour de Nice :

- offres de CDI / emploi en design produit / UI UX
- missions freelance / consulting / mission courte
- consolidation de résultats depuis plusieurs sources publiques
- export en CSV et suivi simple des opportunités

## Installation

```bash
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

## Utilisation

### Chercher un CDI

```bash
python app.py --type cdi --city "Nice" --limit 15
```

### Chercher des missions freelance

```bash
python app.py --type freelance --city "Nice" --limit 15
```

### Rechercher les deux en même temps

```bash
python app.py --type both --city "Nice" --limit 20
```

### Export CSV

```bash
python app.py --type both --city "Nice" --limit 25 --export results.csv
```

### Mode surveillance simple

```bash
python app.py --type both --city "Nice" --watch --interval 1800
```

### Bot Telegram

1. Créer un bot Telegram avec BotFather
2. Définir le token dans l’environnement :

```bash
set TELEGRAM_BOT_TOKEN=TON_TOKEN
```

3. Lancer le bot :

```bash
python telegram_bot.py
```

Commandes disponibles :

```text
/help
/jobs                  missions freelance UI/UX (full remote ou autour de Nice)
/jobs Nice cdi
/jobs Nice both
/posts                 liens vers les posts LinkedIn récents de gens qui cherchent un designer
/history Nice freelance
/last Nice freelance
```

Sources : Free-Work, LinkedIn (offres publiques), HelloWork, Codeur.com, We Work Remotely, Remotive, France Travail (CDI). Ne sont gardées que les offres en full remote, autour de la ville, ou en remote partiel. Pour LinkedIn, le bot lit le détail de chaque offre (type de contrat, télétravail, nombre de candidats) et remonte celles qui ont **25 candidats ou moins**. Une recherche prend environ 30 à 60 secondes.

### Hébergement gratuit (Render + base hébergée, sans carte bancaire)

Render fait tourner le bot ; l'historique est stocké dans une base hébergée gratuite, au choix :

- **Neon** (Postgres) : variable `DATABASE_URL`
- **Turso** (SQLite hébergée) : variables `TURSO_DATABASE_URL` et `TURSO_AUTH_TOKEN`

Sur Render, le bot passe automatiquement en mode **webhook** (variable `RENDER_EXTERNAL_URL` fournie par Render). Sans base configurée, il utilise le fichier SQLite `jobs.db` (perdu à chaque mise en veille sur Render). En local, sans ces variables, il reste en polling avec SQLite.

1. Créer la base :
   - **Neon** (https://neon.tech, connexion avec GitHub) : créer un projet, région Europe (Frankfurt), copier la *connection string* (`postgresql://...?sslmode=require`).
   - ou **Turso** (https://turso.tech) : créer une base, récupérer son URL (`libsql://...turso.io`) et un token (**Create Token**).
2. **Render** (https://render.com, connexion avec GitHub) : **New → Blueprint**, choisir le dépôt `MissionFreelance-CDI`. Le fichier `render.yaml` configure un service web Docker gratuit.
3. Renseigner `TELEGRAM_BOT_TOKEN` et les variables de la base choisie ; laisser les autres vides.
4. Valider. Au démarrage, le bot crée la table et enregistre lui-même son webhook auprès de Telegram.

Le service gratuit se met en veille après ~15 min sans message : la première réponse suivante prend 30 à 60 s, le temps du réveil. Chaque `git push` sur `master` redéploie automatiquement.

### Alternative : VM toujours allumée (Oracle Cloud / Google Cloud, carte requise)

- **Oracle Cloud Always Free** (forme `VM.Standard.A1.Flex` ou `VM.Standard.E2.1.Micro`, image Ubuntu)
- **Google Cloud e2-micro** (gratuit dans les régions `us-west1`, `us-central1`, `us-east1`)

Aucun port entrant n'est nécessaire : seul l'accès SSH doit être ouvert.

1. Créer la VM Ubuntu en y ajoutant la clé SSH publique de ce PC (`~/.ssh/id_ed25519.pub`).
2. Depuis ce PC (Git Bash), dans le dossier du projet :

```bash
./remote_deploy.sh <ip-de-la-vm>            # utilisateur "ubuntu" par défaut
./remote_deploy.sh <ip-de-la-vm> mon_user   # sur Google Cloud
```

Le script copie le projet sur la VM par SSH (pas besoin d'accès GitHub côté VM) puis lance `deploy.sh`. Relancer la même commande pour mettre le bot à jour.

Alternative, directement sur la VM (dépôt public ou token GitHub) :

```bash
sudo apt-get update && sudo apt-get install -y git
git clone https://github.com/WizyxGH/MissionFreelance-CDI.git
cd MissionFreelance-CDI
chmod +x deploy.sh
./deploy.sh
```

Au premier lancement, le script installe Docker, demande le token Telegram et l'enregistre dans `.env` (non versionné), puis démarre le conteneur avec redémarrage automatique. L'historique SQLite est conservé dans le volume Docker `jobbot-data`.

- Mettre à jour le bot : `./deploy.sh` (fait un `git pull` puis reconstruit)
- Voir les logs : `sudo docker logs -f jobbot`
- Arrêter le bot : `sudo docker stop jobbot`

Ne mets jamais le token dans le dépôt ou dans le `Dockerfile`. Si le dépôt GitHub est privé, il faudra un token d'accès GitHub pour le `git clone`.

Le script va :

1. construire des requêtes ciblées sur UI/UX / Product Designer
2. chercher via plusieurs moteurs publics
3. filtrer les résultats affichés autour de Nice / Alpes-Maritimes
4. dédupliquer les liens identiques
5. exporter les résultats si demandé

## Idée d'extension

Tu peux ensuite connecter ce script à :

- Notion ou Airtable
- un canal Slack / Discord / email
- un fichier Google Sheet
- une vraie API de job boards si tu trouves des sources avec accès public

## Exemple de résultats attendus

- UI/UX Designer H/F
- Product Designer
- Designer UX / Interface
- Freelance UX Designer
- UX Researcher / Product Designer

## Ce que je te conseille ensuite

- ajouter une liste de mots-clés par secteur (fintech, SaaS, e-commerce)
- ajouter un score par pertinence
- filtrer par salaire, hybride / remote, mission courte / long terme
- sauvegarder les opportunités dans une base locale SQLite
