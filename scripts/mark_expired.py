import sqlite3
from datetime import datetime, timezone, timedelta

conn = sqlite3.connect('prospects.db')
cur = conn.cursor()

# Seuil d'expiration : plus de 45 jours par rapport à aujourd'hui (20 novembre 2026) -> avant le 6 octobre 2026
threshold_date = "2026-10-06"

cur.execute("""
    UPDATE offers 
    SET status = 'expiré' 
    WHERE status != 'sauvegardé' 
      AND status != 'postulé'
      AND (
          (published != '' AND published < ?)
          OR title LIKE '%expir%'
          OR summary LIKE '%expir%'
          OR summary LIKE '%pourvue%'
          OR summary LIKE '%clôtur%'
      )
""", (threshold_date,))

affected = cur.rowcount
conn.commit()
print(f"Marqué {affected} offres comme expirées dans prospects.db")

cur.execute("SELECT status, count(*) FROM offers GROUP BY status")
print("Répartition des statuts dans offers:", cur.fetchall())
conn.close()
