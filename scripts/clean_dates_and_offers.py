import sqlite3
import re

conn = sqlite3.connect('prospects.db')
cur = conn.cursor()

months_fr = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']

def fr_date(m):
    y, mon, d = m.group(1), int(m.group(2)), int(m.group(3))
    m_name = months_fr[mon - 1] if 1 <= mon <= 12 else str(mon)
    return f'publiée le {d} {m_name} {y}'

cur.execute("SELECT id, summary FROM offers WHERE summary LIKE '%publiée le %'")
rows = cur.fetchall()
updated = 0
for id_, summary in rows:
    new_s = re.sub(r'publi[ée]e?\s*le\s*(\d{4})-(\d{2})-(\d{2})', fr_date, summary)
    if new_s != summary:
        cur.execute("UPDATE offers SET summary = ? WHERE id = ?", (new_s, id_))
        updated += 1

# Fix row 849 (boulangerie in Angouleme)
cur.execute("UPDATE offers SET company = 'CANEGAB', location = 'Angoulême' WHERE id = 849")

# Update company names for Symbiose offers where real company is at the beginning of summary
cur.execute("SELECT id, summary FROM offers WHERE source = 'Symbiose Emploi' AND (company = 'Symbiose Emploi' OR company = '')")
sym_rows = cur.fetchall()
sym_updated = 0
for id_, summary in sym_rows:
    # First token or uppercase word before location or contract
    m = re.match(r"^([A-Z0-9\s'&–\-]{3,35})\s+(?:NICE|Nice|CDI|CDD|Intérim|12\s*€|\d+\s*€)", summary)
    if m:
        comp = m.group(1).strip()
        if comp and comp.lower() != "symbiose" and comp.lower() != "toutes":
            cur.execute("UPDATE offers SET company = ? WHERE id = ?", (comp.title() if comp.isupper() else comp, id_))
            sym_updated += 1

conn.commit()
print(f"Updated {updated} offer summaries with French dates.")
print(f"Updated {sym_updated} Symbiose offers with real company names.")
print("Row 849 fixed to CANEGAB / Angoulême.")
conn.close()
