import sqlite3

conn = sqlite3.connect('prospects.db')
cur = conn.cursor()
cur.execute("SELECT MIN(published), MAX(published), MIN(first_seen_at), MAX(first_seen_at) FROM offers WHERE published != ''")
print("Dates non vides:", cur.fetchall())
conn.close()
