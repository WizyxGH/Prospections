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
/jobs Nice
/jobs Nice cdi
/jobs Nice freelance
/jobs Nice both
/history Nice cdi
/last Nice cdi
```

La commande `/jobs` accepte une ville, un type optionnel (`cdi`, `freelance` ou `both`) et une limite optionnelle. Par défaut, elle recherche les CDI et les missions freelance avec le nombre de résultats défini par `DEFAULT_LIMIT`.

### Hébergement gratuit

Le bot peut être déployé comme worker Docker sur un hébergeur proposant un service gratuit toujours actif, par exemple Koyeb selon les limites de son offre au moment du déploiement.

1. Pousser le projet dans un dépôt GitHub privé ou public.
2. Créer un service Docker depuis ce dépôt.
3. Définir la variable secrète `TELEGRAM_BOT_TOKEN` dans l'hébergeur.
4. Déployer avec le `Dockerfile` présent à la racine.

Ne mets jamais le token dans le dépôt ou dans le `Dockerfile`. Le bot utilise SQLite pour son historique ; sans volume persistant, cet historique peut être perdu lors d'un redéploiement.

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
