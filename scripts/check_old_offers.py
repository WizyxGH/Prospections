import sqlite3

conn = sqlite3.connect('prospects.db')
cur = conn.cursor()
cur.execute("SELECT count(*), title, published, source FROM offers WHERE published != '' AND published < '2026-10-01' LIMIT 10")
print("Offers older than Oct 1 2026:", cur.fetchall())

cur.execute("SELECT count(*) FROM offers WHERE published != '' AND published < '2026-10-15'")
print("Offers older than 35 days (before Oct 15 2026):", cur.fetchone()[0])
conn.close()
