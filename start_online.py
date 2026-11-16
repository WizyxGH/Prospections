"""Lance le serveur Prospections et ouvre un tunnel public sécurisé Cloudflare (HTTPS).
Accessible immédiatement depuis n'importe quel smartphone ou navigateur.
"""
import subprocess
import sys
import time
import re
import webbrowser

def main():
    print("=======================================================")
    print("🚀 Démarrage de Prospections en ligne (HTTPS Cloudflare)")
    print("=======================================================\n")

    # 1. Démarrer le serveur local si pas déjà en cours
    server_proc = subprocess.Popen([sys.executable, "web.py", "--no-browser"])
    time.sleep(1)

    # 2. Démarrer Cloudflare Tunnel
    print("Création du tunnel sécurisé...")
    tunnel_proc = subprocess.Popen(
        [".\\cloudflared.exe", "tunnel", "--url", "http://localhost:8765"],
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        encoding="utf-8",
        errors="ignore"
    )

    public_url = None
    for line in iter(tunnel_proc.stdout.readline, ""):
        m = re.search(r"https://[a-zA-Z0-9\-]+\.trycloudflare\.com", line)
        if m:
            public_url = m.group(0)
            break

    if public_url:
        print("\n" + "=" * 60)
        print("🌍 VOTRE SITE EST ACCESSIBLE EN LIGNE !")
        print(f"👉 URL Publique (Mobile / Tout appareil) : {public_url}")
        print("💻 URL Locale (PC)                       : http://localhost:8765")
        print("=" * 60 + "\n")
        webbrowser.open(public_url)
    else:
        print("Impossible d'extraire l'URL du tunnel.")

    try:
        tunnel_proc.wait()
    except KeyboardInterrupt:
        print("\nArrêt du tunnel et du serveur...")
        tunnel_proc.terminate()
        server_proc.terminate()

if __name__ == "__main__":
    main()
