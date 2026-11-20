import sqlite3

conn = sqlite3.connect('prospects.db')
cur = conn.cursor()
cur.execute("SELECT DISTINCT status FROM offers")
print("Distinct statuses in offers:", cur.fetchall())

cur.execute("""
    SELECT count(*), title, source, published, first_seen_at 
    FROM offers 
    WHERE status = 'expiré' 
       OR title LIKE '%expir%' 
       OR summary LIKE '%expir%' 
       OR summary LIKE '%pourvue%' 
       OR summary LIKE '%clotur%'
""")
print("Matched expired patterns:", cur.fetchall())

# Check offers older than 60 days
cur.execute("SELECT count(*) FROM offers WHERE published < '2026-09-01' OR first_seen_at < '2026-09-01'")
print("Offers older than Sept 2026:", cur.fetchone()[0])
conn.close()
