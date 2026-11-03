FROM python:3.12-slim

WORKDIR /app

# Mise à jour du magasin de certificats (révocation eMudhra) et patchs de sécurité
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py missions.py prospect.py network.py telegram_bot.py icp.py followup.py recherche.py ./
COPY config/ ./config/

CMD ["python", "telegram_bot.py"]
