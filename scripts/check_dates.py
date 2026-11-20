import sqlite3

conn = sqlite3.connect('prospects.db')
cur = conn.cursor()
cur.execute("SELECT published, first_seen_at, title, url FROM offers ORDER BY published ASC LIMIT 10")
for r in cur.fetchall():
    print(r)
conn.close()
