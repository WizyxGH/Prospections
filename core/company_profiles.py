"""Recherche et enregistrement des sites web et pages LinkedIn des entreprises."""
import argparse
import base64
import logging
import re
import sqlite3
import unicodedata
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import requests
from bs4 import BeautifulSoup

import storage

PROSPECTS_DB = storage.PROSPECTS_DB
SEARCH_URL = "https://html.duckduckgo.com/html/"
BING_SEARCH_URL = "https://www.bing.com/search"
USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0 Safari/537.36"
SEARCH_TIMEOUT = 10
NO_RESULT_RETRY_DAYS = 30
ERROR_RETRY_HOURS = 24
_LOGGER = logging.getLogger(__name__)
_STOP_WORDS = {
    "agence", "company", "entreprise", "etablissements", "exploitation", "france",
    "groupe", "group", "holding", "sas", "sarl", "sasu", "sa", "sci", "eurl",
    "societe", "ste", "the", "les", "des", "pour", "and", "chez",
}
_NON_COMPANY_HOSTS = {
    "annuaire-entreprises.data.gouv.fr", "apec.fr", "bodacc.fr", "cadremploi.fr",
    "facebook.com", "fr.linkedin.com", "francetravail.fr", "glassdoor.com", "glassdoor.fr",
    "hellowork.com", "indeed.com", "indeed.fr", "infogreffe.fr", "instagram.com",
    "journaldunet.com", "keljob.com", "kompass.com", "lefigaro.fr", "linkedin.com",
    "manageo.fr", "mappy.com", "meteojob.com", "pagesjaunes.fr", "pappers.fr",
    "societe.com", "tiktok.com", "tripadvisor.fr", "twitter.com", "verif.com",
    "welcome-to-the-jungle.com", "welcometothejungle.com", "wikipedia.org",
    "x.com", "yelp.fr", "youtube.com",
    "thesun.co.uk", "dailymail.co.uk", "bbc.co.uk", "bbc.com", "theguardian.com",
    "forbes.com", "lemonde.fr", "bfmtv.com", "cnews.fr", "20minutes.fr",
}


def _clean_search_name(name: str) -> str:
    cleaned = re.sub(r"\([^)]*\)", " ", name or "")
    cleaned = re.sub(
        r"\b(?:sasu?|sarl|eurl|sa|sci|soci[eé]t[eé]\s+d['’]exploitation(?:\s+des\s+[eé]tablissements)?)\b",
        " ",
        cleaned,
        flags=re.I,
    )
    return re.sub(r"\s+", " ", cleaned).strip() or (name or "").strip()


def _normalized(value: str) -> str:
    value = unicodedata.normalize("NFKD", value or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", " ", value).strip()


def _company_tokens(name: str) -> list[str]:
    return [word for word in _normalized(name).split() if len(word) >= 3 and word not in _STOP_WORDS]


def _unwrap_result(href: str) -> str:
    parsed = urlparse(href)
    if parsed.hostname and parsed.hostname.endswith("duckduckgo.com"):
        target = parse_qs(parsed.query).get("uddg", [""])[0]
        if target:
            return target
    if parsed.hostname and parsed.hostname.endswith("bing.com") and parsed.path == "/ck/a":
        target = parse_qs(parsed.query).get("u", [""])[0]
        if target.startswith("a1"):
            encoded = target[2:]
            try:
                return base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)).decode("utf-8")
            except (ValueError, UnicodeDecodeError):
                return href
    if href.startswith("//"):
        return "https:" + href
    return href


def _parse_search_results(soup: BeautifulSoup, selector: str) -> list[tuple[str, str]]:
    results = []
    for result in soup.select(selector):
        anchor = result.select_one("h2 a") if selector == "li.b_algo" else result.select_one(".result__a")
        if not anchor:
            continue
        url = _unwrap_result(anchor.get("href", "").strip())
        text = anchor.get_text(" ", strip=True)
        snippet = result.select_one(".result__snippet")
        if snippet:
            text = f"{text} {snippet.get_text(' ', strip=True)}"
        if urlparse(url).scheme in ("http", "https"):
            results.append((url, text))
    return results


def _search_results(query: str) -> list[tuple[str, str]]:
    failures = []
    for search_url, selector in ((BING_SEARCH_URL, "li.b_algo"), (SEARCH_URL, ".result")):
        try:
            response = requests.get(
                search_url,
                params={"q": query},
                headers={"User-Agent": USER_AGENT},
                timeout=SEARCH_TIMEOUT,
            )
            if response.status_code != 200:
                raise requests.HTTPError(f"Recherche HTTP {response.status_code}", response=response)
            results = _parse_search_results(BeautifulSoup(response.text, "html.parser"), selector)
            if results:
                return results
            failures.append(f"{search_url}: aucun résultat exploitable")
        except requests.RequestException as exc:
            failures.append(f"{search_url}: {exc}")
    raise requests.RequestException("; ".join(failures))


def _is_company_linkedin(url: str, tokens: list[str]) -> bool:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    parts = [part for part in parsed.path.lower().split("/") if part]
    if host not in ("linkedin.com", "fr.linkedin.com") or len(parts) < 2 or parts[0] != "company":
        return False
    slug_tokens = _company_tokens(parts[1].replace("-", " "))
    return bool(set(tokens) & set(slug_tokens))


def _website_score(url: str, text: str, tokens: list[str]) -> int:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower().removeprefix("www.")
    if not host or any(host == blocked or host.endswith("." + blocked) for blocked in _NON_COMPANY_HOSTS):
        return -1
    if host.endswith((".co.uk", ".uk", ".de", ".es", ".it", ".ru", ".cn", ".jp", ".br")):
        return -1
    host_stem = re.sub(r"\.(com|fr|net|org|io|eu|co|tech|ai|app|biz|info)$", "", host)
    host_words = _normalized(host_stem).split()
    host_flat = re.sub(r"[^a-z0-9]", "", host_stem)
    host_hits = len(set(tokens) & set(host_words))
    if not host_hits and tokens:
        concat_hits = sum(1 for t in tokens if t in host_flat)
        if concat_hits >= min(2, len(tokens)):
            host_hits = concat_hits
    text_words = set(_normalized(text).split())
    text_hits = len(set(tokens) & text_words)
    if not host_hits and (not tokens or text_hits != len(set(tokens))):
        return -1
    root_bonus = 2 if parsed.path in ("", "/") else 0
    return host_hits * 4 + text_hits + root_bonus


def _root_website_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme in ("http", "https") and parsed.netloc:
        return f"{parsed.scheme}://{parsed.netloc}"
    return url.rstrip("/")


def _verify_company_website(url: str, tokens: list[str], city: str = "", siren: str = "") -> bool:
    """Vérifie que la page d'accueil correspond réellement à l'entreprise (SIREN, ville ou mentions légales)."""
    try:
        resp = requests.get(url, headers={"User-Agent": USER_AGENT}, timeout=6, allow_redirects=True)
        if not resp.ok or len(resp.text or "") < 200:
            return False
        raw = resp.text[:200000]
        digits = re.sub(r"\D+", "", raw)
        clean_siren = re.sub(r"\D+", "", siren or "")
        if clean_siren and len(clean_siren) == 9 and clean_siren in digits:
            return True
        norm_text = _normalized(BeautifulSoup(raw, "html.parser").get_text(" ", strip=True))
        token_hits = sum(1 for t in set(tokens) if t in norm_text)
        if token_hits == 0:
            return False
        norm_city = _normalized(city)
        if norm_city and norm_city in norm_text:
            return True
        if not norm_city and token_hits >= len(set(tokens)) and ("siret" in norm_text or "siren" in norm_text or "mentions legales" in norm_text):
            return True
        return False
    except requests.RequestException:
        return False


def find_company_profiles(
    name: str,
    need_website: bool = True,
    need_linkedin: bool = True,
    city: str = "",
    siren: str = "",
) -> dict:
    """Cherche les coordonnées publiques sans retenir les annuaires ou les profils personnels."""
    search_name = _clean_search_name(name)
    tokens = _company_tokens(search_name) or _company_tokens(name)
    if not tokens:
        return {"website": "", "linkedin": ""}

    city_hint = (city or "").strip()
    queries = []
    if need_website:
        q_web = f"{search_name} {city_hint} site officiel".strip() if city_hint else f"{search_name} site officiel"
        queries.append(("website", q_web))
    if need_linkedin:
        queries.append(("linkedin", f"{search_name} LinkedIn"))

    profiles = {"website": "", "linkedin": ""}
    errors = []
    for kind, query in queries:
        try:
            results = _search_results(query)
        except requests.RequestException as exc:
            _LOGGER.warning("Recherche %s impossible pour %r: %s", kind, name, exc)
            errors.append(exc)
            continue

        if kind == "website":
            candidates = [
                (_website_score(url, text, tokens), _root_website_url(url))
                for url, text in results
                if not _is_company_linkedin(url, tokens)
            ]
            candidates = [(score, url) for score, url in candidates if score >= 0]
            candidates.sort(key=lambda item: item[0], reverse=True)
            for _, cand_url in candidates[:3]:
                if _verify_company_website(cand_url, tokens, city=city_hint, siren=siren):
                    profiles["website"] = cand_url
                    break
        else:
            for url, _ in results:
                if _is_company_linkedin(url, tokens):
                    parsed = urlparse(url)
                    parts = [part for part in parsed.path.split("/") if part]
                    profiles["linkedin"] = f"https://www.linkedin.com/company/{parts[1]}/"
                    break

    profiles["had_error"] = bool(errors)
    return profiles


def enrich_missing_companies(
    db_path: Path = PROSPECTS_DB,
    max_companies: int = 30,
    max_workers: int = 3,
) -> dict:
    """Enrichit un lot de fiches incomplètes, sans remplacer de valeur déjà renseignée."""
    if not storage.db_exists(db_path):
        return {"attempted": 0, "websites_added": 0, "linkedin_added": 0}
    if max_companies <= 0 or max_workers <= 0:
        raise ValueError("max_companies et max_workers doivent être positifs")

    conn = storage.connect(db_path, timeout=15)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS company_profile_lookups (
                siren TEXT PRIMARY KEY,
                attempted_at TEXT NOT NULL,
                status TEXT NOT NULL
            )
            """
        )
        now = datetime.now()
        retry_after = {
            "done": (now - timedelta(days=NO_RESULT_RETRY_DAYS)).isoformat(timespec="seconds"),
            "error": (now - timedelta(hours=ERROR_RETRY_HOURS)).isoformat(timespec="seconds"),
        }
        has_city = any(r[1] == "city" for r in conn.execute("PRAGMA table_info(prospects)").fetchall())
        city_col = "p.city" if has_city else "'' AS city"
        rows = conn.execute(
            f"""
            SELECT p.siren, p.name, p.website, p.linkedin, {city_col}
            FROM prospects p
            LEFT JOIN company_profile_lookups l ON l.siren = p.siren
            WHERE (COALESCE(TRIM(p.website), '') = '' OR COALESCE(TRIM(p.linkedin), '') = '')
              AND (
                l.siren IS NULL
                OR (l.status = 'error' AND l.attempted_at <= ?)
                OR (l.status != 'error' AND l.attempted_at <= ?)
              )
            ORDER BY p.score DESC, p.name
            LIMIT ?
            """,
            (retry_after["error"], retry_after["done"], max_companies),
        ).fetchall()
        if not rows:
            conn.commit()
            return {"attempted": 0, "websites_added": 0, "linkedin_added": 0}

        results = {}
        with ThreadPoolExecutor(max_workers=max_workers) as pool:
            futures = {
                pool.submit(
                    find_company_profiles,
                    row["name"] or "",
                    not bool(row["website"]),
                    not bool(row["linkedin"]),
                    row["city"] or "",
                    row["siren"] or "",
                ): row
                for row in rows
            }
            for future in as_completed(futures):
                row = futures[future]
                results[row["siren"]] = (row, future.result())

        websites_added = linkedin_added = 0
        attempted_at = datetime.now().isoformat(timespec="seconds")
        prospect_updates = []
        lookup_updates = []
        for siren, (row, profile) in results.items():
            website = profile.get("website") or ""
            linkedin = profile.get("linkedin") or ""
            websites_added += int(not row["website"] and bool(website))
            linkedin_added += int(not row["linkedin"] and bool(linkedin))
            if website or linkedin:
                prospect_updates.append((website, linkedin, siren))
            status = "error" if profile.get("had_error") else "done"
            lookup_updates.append((siren, attempted_at, status))

        if prospect_updates:
            conn.executemany(
                """
                UPDATE prospects
                SET website = CASE WHEN COALESCE(TRIM(website), '') = '' THEN ? ELSE website END,
                    linkedin = CASE WHEN COALESCE(TRIM(linkedin), '') = '' THEN ? ELSE linkedin END
                WHERE siren = ?
                """,
                prospect_updates,
            )
        if lookup_updates:
            conn.executemany(
                """
                INSERT INTO company_profile_lookups (siren, attempted_at, status)
                VALUES (?, ?, ?)
                ON CONFLICT (siren) DO UPDATE SET attempted_at = excluded.attempted_at, status = excluded.status
                """,
                lookup_updates,
            )
        conn.commit()
        return {
            "attempted": len(rows),
            "websites_added": websites_added,
            "linkedin_added": linkedin_added,
        }
    finally:
        conn.close()


def main():
    parser = argparse.ArgumentParser(description="Complète les sites web et pages LinkedIn manquants.")
    parser.add_argument("--max", type=int, default=30, help="Nombre maximum d'entreprises à traiter")
    parser.add_argument("--workers", type=int, default=3, help="Nombre de recherches parallèles")
    args = parser.parse_args()
    result = enrich_missing_companies(max_companies=args.max, max_workers=args.workers)
    print(
        f"{result['attempted']} entreprises recherchées ; "
        f"{result['websites_added']} sites et {result['linkedin_added']} pages LinkedIn ajoutés."
    )


if __name__ == "__main__":
    main()
