FROM python:3.12-slim

WORKDIR /app

# Mise à jour du magasin de certificats (révocation eMudhra) et patchs de sécurité
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY *.py ./
COPY core/ ./core/
COPY config/ ./config/
COPY sources/ ./sources/
COPY web/ ./web/
COPY data/ ./data/

CMD ["python", "web.py", "--no-browser"]
