#!/usr/bin/env bash
# Installe (ou met à jour) le bot Telegram sur une VM Ubuntu/Debian.
# Usage : ./deploy.sh   (depuis le dossier du dépôt cloné sur la VM)
set -euo pipefail

IMAGE="jobbot"
CONTAINER="jobbot"
VOLUME="jobbot-data"

cd "$(dirname "$0")"

# 1. Docker
if ! command -v docker >/dev/null 2>&1; then
    echo "Installation de Docker..."
    sudo apt-get update
    sudo apt-get install -y docker.io
    sudo systemctl enable --now docker
fi

# 2. Fichier .env (jamais commité)
if [ ! -f .env ]; then
    read -rp "Token du bot Telegram (BotFather) : " token
    printf 'TELEGRAM_BOT_TOKEN=%s\nDEFAULT_LIMIT=5\n' "$token" > .env
    chmod 600 .env
    echo ".env créé."
fi

# 3. Code à jour
if [ -d .git ]; then
    git pull --ff-only || echo "git pull impossible, déploiement du code local."
fi

# 4. Build + (re)lancement
sudo docker build -t "$IMAGE" .
sudo docker rm -f "$CONTAINER" >/dev/null 2>&1 || true
sudo docker run -d \
    --name "$CONTAINER" \
    --restart unless-stopped \
    --env-file .env \
    -e JOB_DB_PATH=/data/jobs.db \
    -v "$VOLUME":/data \
    "$IMAGE"

echo
echo "Bot démarré. Logs : sudo docker logs -f $CONTAINER"
