import sqlite3
import requests
from bs4 import BeautifulSoup
from concurrent.futures import ThreadPoolExecutor
from urllib.parse import urljoin, urlparse

CAREER_KEYWORDS = (
    "carriere", "carrieres", "career", "careers", "recrutement",
    "jobs", "job", "rejoindre", "join-us", "recrute", "travailler-avec-nous"
)
ATS_DOMAINS = (
    "welcometothejungle.com", "lever.co", "greenhouse.io", "teamtailor.com",
    "taleez.com", "workable.com", "smartrecruiters.com", "recruitee.com"
)

def check_company_career(row):
    siren, name, website = row
    if not website:
        return siren, None
    try:
        resp = requests.get(website, headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"}, timeout=6, allow_redirects=True)
        if resp.status_code != 200 or "text/html" not in resp.headers.get("Content-Type", ""):
            return siren, None
        soup = BeautifulSoup(resp.text[:500000], "html.parser")
        
        # 1. Search for external ATS links first (e.g. welcometothejungle.com, teamtailor.com...)
        for a in soup.select("a[href]"):
            href = a["href"].strip()
            if any(ats in href.lower() for ats in ATS_DOMAINS):
                return siren, href
                
        # 2. Search for internal career link
        for a in soup.select("a[href]"):
            href = a["href"].strip()
            text = (a.get_text() or "").lower()
            h_low = href.lower()
            if any(k in h_low for k in CAREER_KEYWORDS) or any(k in text for k in ("carrière", "carriere", "recrutement", "rejoignez-nous", "jobs", "nous rejoindre")):
                full = urljoin(website, href)
                # verify it is http
                if full.startswith("http"):
                    return siren, full
        return siren, None
    except Exception:
        return siren, None

def main():
    conn = sqlite3.connect("prospects.db")
    rows = conn.execute("SELECT siren, name, website FROM prospects WHERE website IS NOT NULL AND website != ''").fetchall()
    print(f"Scanning {len(rows)} websites for career pages...")
    
    found = 0
    with ThreadPoolExecutor(max_workers=12) as pool:
        for siren, career_url in pool.map(check_company_career, rows):
            if career_url:
                found += 1
                conn.execute("UPDATE prospects SET careers_url = ? WHERE siren = ?", (career_url, siren))
                print(f"  [+] Found career page for {siren}: {career_url}")
    conn.commit()
    conn.close()
    print(f"Total career pages detected and updated: {found}")

if __name__ == "__main__":
    main()

