import sqlite3

conn = sqlite3.connect('prospects.db')
cur = conn.cursor()

print('=== OFFRES AEROPORT DANS OFFERS ===')
cur.execute("""
    SELECT id, title, company, location, contract, rate, url, summary
    FROM offers 
    WHERE title LIKE '%aérop%' OR title LIKE '%aerop%' OR title LIKE '%escale%' OR title LIKE '%piste%'
       OR company LIKE '%aérop%' OR company LIKE '%aerop%' OR company LIKE '%aviapartner%'
       OR summary LIKE '%aérop%' OR summary LIKE '%aerop%' OR summary LIKE '%escale%'
""")
offers = cur.fetchall()
print(f"Total offres trouvees : {len(offers)}")
for o in offers:
    print(f"[{o[0]}] {o[1]} | {o[2]} | {o[3]} | {o[4]} | {o[5]}")
    print(f"   URL: {o[6]}")
    print(f"   Summary: {o[7][:120]}...")

print('\n=== ENTREPRISES LIEES A L AEROPORT DANS PROSPECTS ===')
cur.execute("""
    SELECT id, name, sector, city, address, website 
    FROM prospects 
    WHERE name LIKE '%aérop%' OR name LIKE '%aerop%' OR name LIKE '%avia%' OR name LIKE '%airport%'
       OR address LIKE '%aérop%' OR address LIKE '%aerop%'
""")
prospects = cur.fetchall()
print(f"Total entreprises trouvees : {len(prospects)}")
for p in prospects:
    print(f"[{p[0]}] {p[1]} | {p[2]} | {p[3]} | {p[4]} | {p[5]}")

conn.close()
