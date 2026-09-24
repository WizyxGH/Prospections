#!/usr/bin/env bash
# Déploie le bot depuis ce PC vers une VM, via SSH (pas besoin d'accès GitHub sur la VM).
# Usage : ./remote_deploy.sh <ip-de-la-vm> [utilisateur]   (utilisateur par défaut : ubuntu)
# Le token est lu dans .env local, ou dans la variable TELEGRAM_BOT_TOKEN.
set -euo pipefail

HOST="${1:?Usage : ./remote_deploy.sh <ip-de-la-vm> [utilisateur]}"
USER_NAME="${2:-ubuntu}"
TARGET="$USER_NAME@$HOST"
REMOTE_DIR="jobbot"
SSH_OPTS=(-o StrictHostKeyChecking=accept-new)

cd "$(dirname "$0")"

if [ -n "${TELEGRAM_BOT_TOKEN:-}" ] && [ ! -f .env ]; then
    printf 'TELEGRAM_BOT_TOKEN=%s\nDEFAULT_LIMIT=5\n' "$TELEGRAM_BOT_TOKEN" > .env
fi

echo "Copie du projet vers $TARGET:~/$REMOTE_DIR ..."
files=(Dockerfile requirements.txt app.py telegram_bot.py deploy.sh)
[ -f .env ] && files+=(.env)
tar -czf - "${files[@]}" | ssh "${SSH_OPTS[@]}" "$TARGET" \
    "mkdir -p ~/$REMOTE_DIR && tar -xzf - -C ~/$REMOTE_DIR && chmod 600 ~/$REMOTE_DIR/.env 2>/dev/null; sed -i 's/\r$//' ~/$REMOTE_DIR/deploy.sh && chmod +x ~/$REMOTE_DIR/deploy.sh"

echo "Lancement du déploiement sur la VM ..."
ssh -t "${SSH_OPTS[@]}" "$TARGET" "cd ~/$REMOTE_DIR && ./deploy.sh"
