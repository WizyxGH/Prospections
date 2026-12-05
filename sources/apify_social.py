"""Collecteur et analyseur à la demande de posts recrutement (Instagram, TikTok, X) via Apify.

Conçu sans collecte automatique par défaut :
- Peut ingérer un export JSON Apify (`--file`) ou un Dataset ID (`--dataset`) sans consommer de crédits.
- Peut lancer un Actor Apify à la demande (`APIFY_TOKEN` requis) sur des hashtags/comptes locaux.
- Filtre les signaux réels de recrutement (exclut les chercheurs d'emploi), normalise, score et stocke
  les offres trouvées dans la base SQLite pour recherche immédiate dans l'interface.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import threading
import unicodedata
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Iterable, List, Optional
from urllib.parse import quote

import requests

from sources.http import _mission, detect_contract

DEFAULT_ACTORS: dict[str, str] = {
    "instagram": os.getenv("APIFY_INSTAGRAM_ACTOR", "apify~instagram-hashtag-scraper"),
    "tiktok": os.getenv("APIFY_TIKTOK_ACTOR", "clockworks~tiktok-scraper"),
    "twitter": os.getenv("APIFY_TWITTER_ACTOR", "apidojo~tweet-scraper"),
}

PLATFORM_LABELS: dict[str, str] = {
    "instagram": "Instagram",
    "tiktok": "TikTok",
    "twitter": "X (Twitter)",
}

DEFAULT_LOCAL_HASHTAGS: tuple[str, ...] = (
    "recrutementnice",
    "emploinice",
)

_RECRUIT_SIGNAL_RE = re.compile(
    r"\b(?:"
    r"(?<!ne\s)(?<!n['’])recrut(?:e|ons)"
    r"|recrutement(?:\s+en\s+cours)?"
    r"|poste\s+[àa]\s+pourvoir"
    r"|offre\s+d['’]emploi"
    r"|rejoins?\s+(?:notre|l['’])\s*[ée]quipe"
    r"|rejoignez[- ]nous"
    r"|agrandir\s+(?:notre|l['’]|la)\s*(?:[ée]quipe|famille)"
    r"|envoyez?\s+(?:votre|ton)\s+cv"
    r"|candidature(?:s)?\s+(?:en\s+dm|par\s+mail|par\s+message)"
    r"|(?:on\s+|nous\s+)?(?:recherche|recherchons|cherche|cherchons)\s+(?:un|une|des|nos|son|sa|notre)\s+(?:futur(?:e|s)?\s+)?"
    r"(?:vendeurs?|vendeuses?|conseill[eè]rs?|serveurs?|serveuses?|baristas?|cuisiniers?|cuisini[eè]res?|"
    r"p[aâ]tissiers?|boulangers?|coiffeurs?|coiffeuses?|esth[eé]ticiennes?|h[oô]tes?|h[oô]tesses?|"
    r"pr[eé]parateurs?|livreurs?|managers?|responsables?|assistants?|employ[eé]s?|community\s+managers?|"
    r"graphistes?|designers?|alternants?|stagiaires?|ambassadeurs?|ambassadrices?|animateurs?|animatrices?|"
    r"[ée]quipiers?|[ée]quipi[eè]res?|collaborateurs?|collaboratrices?)"
    r")\b",
    re.I,
)

_SEEKING_JOB_RE = re.compile(
    r"\b(?:"
    r"je\s+(?:suis\s+[àa]\s+la\s+)?recherche(?:\s+d['’]un|\s+active)"
    r"|je\s+cherche\s+(?:un\s+poste|un\s+emploi|un\s+stage|une\s+alternance|un\s+cdi|un\s+cdd|du\s+travail)"
    r"|[àa]\s+la\s+recherche\s+d['’]un\s+(?:emploi|poste|stage|cdd|cdi)"
    r"|open\s+to\s+work"
    r"|disponible\s+imm[eé]diatement\s+pour\s+(?:un\s+poste|travailler)"
    r")\b",
    re.I,
)

_EMAIL_RE = re.compile(r"[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}")
_PHONE_RE = re.compile(r"(?:\+33|0)[1-9](?:[\s.-]?\d{2}){4}")
_HASHTAG_RE = re.compile(r"#[\wÀ-ÿ-]+")
_CITY_HINT_RE = re.compile(
    r"\b(nice|cannes|antibes|cagnes[- ]sur[- ]mer|saint[- ]laurent[- ]du[- ]var|monaco|"
    r"menton|villefranche[- ]sur[- ]mer|sophia[- ]antipolis|grasse|vallauris|carros)\b",
    re.I,
)


def normalize_platform(platform: str) -> str:
    p = (platform or "").strip().lower()
    if p in ("ig", "insta", "instagram"):
        return "instagram"
    if p in ("tt", "tik", "tiktok"):
        return "tiktok"
    if p in ("x", "twitter", "x (twitter)"):
        return "twitter"
    return "instagram"


def _first_str(obj: dict, *keys: str) -> str:
    for key in keys:
        cur: Any = obj
        for part in key.split("."):
            if isinstance(cur, dict):
                cur = cur.get(part)
            else:
                cur = None
                break
        if isinstance(cur, str) and cur.strip():
            return cur.strip()
    return ""


def _parse_published(item: dict) -> str:
    raw = _first_str(item, "timestamp", "createTimeISO", "createdAt", "date", "publishedAt")
    if raw:
        m = re.match(r"(\d{4}-\d{2}-\d{2})", raw)
        if m:
            return m.group(1)
    ts = item.get("createTime") or item.get("taken_at")
    if isinstance(ts, (int, float)) and ts > 1_000_000_000:
        return datetime.fromtimestamp(float(ts), tz=timezone.utc).strftime("%Y-%m-%d")
    return datetime.now(tz=timezone.utc).strftime("%Y-%m-%d")


def _extract_title(text: str, author: str, platform_label: str) -> str:
    cleaned = _HASHTAG_RE.sub("", text or "")
    lines = [re.sub(r"\s+", " ", ln).strip(" -•|✨🔥🚀📢") for ln in cleaned.splitlines()]
    lines = [ln for ln in lines if len(ln) >= 6]
    if lines:
        headline = lines[0][:95]
        return f"📲 {platform_label} ({author}) : {headline}" if author else f"📲 {platform_label} : {headline}"
    return f"📲 Offre {platform_label} — {author or 'Commerce local'}"


def _build_post_url(item: dict, platform: str) -> str:
    direct = _first_str(item, "url", "webVideoUrl", "postUrl", "tweetUrl", "link")
    if direct.startswith("http"):
        return direct
    if platform == "instagram":
        code = _first_str(item, "shortCode", "code", "id")
        if code:
            return f"https://www.instagram.com/p/{code}/"
    elif platform == "tiktok":
        vid = _first_str(item, "id", "videoId")
        user = _first_str(item, "authorMeta.name", "author.uniqueId", "username")
        if vid and user:
            return f"https://www.tiktok.com/@{user}/video/{vid}"
    elif platform == "twitter":
        tid = _first_str(item, "id", "id_str", "rest_id")
        user = _first_str(item, "author.userName", "user.screen_name", "username")
        if tid and user:
            return f"https://x.com/{user}/status/{tid}"
    return ""


def parse_social_post(
    item: dict,
    platform: str = "instagram",
    default_city: str = "Nice",
    require_recruit_signal: bool = True,
) -> Optional[dict]:
    """Convertit un item JSON Apify (Instagram/TikTok/X) en offre normalisée si c'est un vrai signal de recrutement."""
    if not isinstance(item, dict):
        return None
    plat = normalize_platform(platform or _first_str(item, "platform", "source"))
    plat_label = PLATFORM_LABELS.get(plat, "Social")

    text_parts = [
        _first_str(item, "caption", "text", "desc", "description", "full_text", "title"),
        _first_str(item, "alt", "transcript", "subtitles"),
    ]
    raw_text = "\n".join(p for p in text_parts if p).strip()
    if not raw_text:
        return None
    if _SEEKING_JOB_RE.search(raw_text):
        return None
    if require_recruit_signal and not _RECRUIT_SIGNAL_RE.search(raw_text):
        return None

    url = _build_post_url(item, plat)
    if not url:
        return None

    author = _first_str(
        item,
        "ownerFullName",
        "ownerUsername",
        "authorMeta.nickName",
        "authorMeta.name",
        "author.name",
        "author.userName",
        "username",
    )
    handle = _first_str(item, "ownerUsername", "authorMeta.name", "author.userName", "username")
    company = author or (f"@{handle}" if handle else f"Compte {plat_label}")

    bio = _first_str(item, "authorMeta.signature", "author.description", "biography")
    bio_link = _first_str(item, "authorMeta.bioLink", "externalUrl")
    loc_raw = _first_str(item, "locationName", "location", "place.full_name", "city", "authorMeta.region")
    city_match = _CITY_HINT_RE.search(f"{loc_raw} {bio} {raw_text}")
    city = city_match.group(1).title() if city_match else (loc_raw or default_city)

    title = _extract_title(raw_text, company, plat_label)
    contract = detect_contract(title, raw_text, "cdi")
    published = _parse_published(item)

    emails = sorted(set(_EMAIL_RE.findall(f"{raw_text}\n{bio}")))
    phones = sorted(set(_PHONE_RE.findall(f"{raw_text}\n{bio}")))
    contact_lines = []
    if handle:
        contact_lines.append(f"Compte : @{handle.lstrip('@')}")
    if bio:
        contact_lines.append(f"Bio commerce : {re.sub(r'\\s+', ' ', bio)[:240]}")
    if bio_link:
        contact_lines.append(f"Lien : {bio_link}")
    if emails:
        contact_lines.append(f"Email : {', '.join(emails[:2])}")
    if phones:
        contact_lines.append(f"Tél : {', '.join(phones[:2])}")

    snippet = "\n".join(contact_lines + ["", raw_text]).strip() if contact_lines else raw_text

    m = _mission(
        title,
        url,
        plat_label,
        company=company,
        location=city,
        remote="",
        rate="",
        published=published,
        contract=contract,
    )
    m["city"] = city
    m["summary"] = re.sub(r"\s+", " ", raw_text)[:320]
    m["details"] = f"{title} {company} {city} {bio} {raw_text}".lower()[:4000]
    m["details_snippet"] = snippet[:6000]
    if handle:
        m["social_handle"] = f"@{handle.lstrip('@')}"
    return m


def parse_apify_items(
    items: Iterable[dict],
    platform: str = "instagram",
    default_city: str = "Nice",
    require_recruit_signal: bool = True,
) -> List[dict]:
    """Filtre et normalise un lot d'items Apify en offres prêtes à être scorées/stockées."""
    seen_urls: set[str] = set()
    offers: List[dict] = []
    for item in items or []:
        offer = parse_social_post(
            item,
            platform=platform,
            default_city=default_city,
            require_recruit_signal=require_recruit_signal,
        )
        if not offer or offer["url"] in seen_urls:
            continue
        seen_urls.add(offer["url"])
        offers.append(offer)
    return offers


def fetch_apify_dataset(dataset_id: str, token: Optional[str] = None, limit: int = 200) -> List[dict]:
    """Récupère les items JSON d'un dataset Apify existant (sans lancer de nouveau scraping)."""
    ds_id = (dataset_id or "").strip()
    if not ds_id:
        raise ValueError("dataset_id requis")
    api_token = (token or os.getenv("APIFY_TOKEN", "")).strip()
    params: dict[str, Any] = {"clean": "true", "limit": max(1, min(int(limit), 1000))}
    if api_token:
        params["token"] = api_token
    url = f"https://api.apify.com/v2/datasets/{quote(ds_id)}/items"
    resp = requests.get(url, params=params, timeout=45)
    resp.raise_for_status()
    data = resp.json()
    return data if isinstance(data, list) else []


def get_apify_quota(token: Optional[str] = None) -> dict[str, Any]:
    """Consulte les limites et l'usage mensuel Apify sans consommer de crédit."""
    api_token = (token or os.getenv("APIFY_TOKEN", "")).strip()
    if not api_token:
        return {"configured": False, "error": "APIFY_TOKEN non configuré"}
    limits_resp = requests.get(
        "https://api.apify.com/v2/users/me/limits",
        params={"token": api_token},
        timeout=15,
    )
    limits_resp.raise_for_status()
    limits_data = (limits_resp.json() or {}).get("data") or {}
    limits = limits_data.get("limits") or {}
    current = limits_data.get("current") or {}
    max_usd = limits.get("maxMonthlyUsageUsd")
    used_usd = current.get("monthlyUsageUsd")
    remaining_usd = (
        round(float(max_usd) - float(used_usd), 4)
        if isinstance(max_usd, (int, float)) and isinstance(used_usd, (int, float))
        else None
    )
    return {
        "configured": True,
        "monthly_limit_usd": max_usd,
        "used_usd": used_usd,
        "remaining_usd": remaining_usd,
        "max_concurrent_runs": limits.get("maxConcurrentActorJobs"),
        "cycle_end": (limits_data.get("monthlyUsageCycle") or {}).get("endAt"),
    }


def build_low_cost_actor_input(
    platform: str,
    hashtags: Optional[List[str]] = None,
    accounts: Optional[List[str]] = None,
    queries: Optional[List[str]] = None,
    limit: int = 15,
    newer_than_days: int = 14,
) -> tuple[str, dict[str, Any]]:
    """Construit l'input minimaliste d'un Actor Apify (texte seul, sans médias, fenêtre récente)."""
    plat = normalize_platform(platform)
    tags = [t.lstrip("#").strip() for t in (hashtags or list(DEFAULT_LOCAL_HASHTAGS)) if t and t.strip()]
    max_items = max(1, min(int(limit), 50))
    days = max(1, min(int(newer_than_days), 60))

    if plat == "instagram":
        payload: dict[str, Any] = {
            "hashtags": tags[:3],
            "resultsLimit": max_items,
            "resultsType": "posts",
            "onlyPostsNewerThan": f"{days} days",
        }
        if accounts:
            payload["directUrls"] = [
                f"https://www.instagram.com/{a.lstrip('@').strip()}/" for a in accounts[:5] if a.strip()
            ]
    elif plat == "tiktok":
        payload = {
            "resultsPerPage": max_items,
            "shouldDownloadVideos": False,
            "shouldDownloadCovers": False,
            "shouldDownloadSubtitles": False,
            "shouldDownloadSlideshowImages": False,
        }
        if queries:
            payload["searchQueries"] = [q.strip() for q in queries[:3] if q and q.strip()]
        else:
            payload["hashtags"] = tags[:3]
        if accounts:
            payload["profiles"] = [a.lstrip("@").strip() for a in accounts[:5] if a.strip()]
    else:
        search_terms = queries or [f'("recrute" OR "recrutement") #{t}' for t in tags[:2]]
        payload = {"searchTerms": search_terms, "maxItems": max_items, "tweetLanguage": "fr"}

    return plat, payload


def run_apify_actor(
    platform: str = "instagram",
    hashtags: Optional[List[str]] = None,
    accounts: Optional[List[str]] = None,
    queries: Optional[List[str]] = None,
    limit: int = 15,
    token: Optional[str] = None,
    actor_id: Optional[str] = None,
    newer_than_days: int = 14,
    memory_mb: int = 512,
    timeout_secs: int = 60,
) -> List[dict]:
    """Lance un Actor Apify en mode économique (mémoire/timeout/maxItems plafonnés) et renvoie les items."""
    api_token = (token or os.getenv("APIFY_TOKEN", "")).strip()
    if not api_token:
        raise RuntimeError("APIFY_TOKEN manquant dans l'environnement")

    plat, payload = build_low_cost_actor_input(
        platform=platform,
        hashtags=hashtags,
        accounts=accounts,
        queries=queries,
        limit=limit,
        newer_than_days=newer_than_days,
    )
    chosen_actor = (actor_id or DEFAULT_ACTORS.get(plat) or "").strip()
    if not chosen_actor:
        raise ValueError(f"Aucun actor Apify configuré pour {plat}")

    max_items = max(1, min(int(limit), 50))
    mem = max(128, min(int(memory_mb), 4096))
    tout = max(15, min(int(timeout_secs), 180))

    url = f"https://api.apify.com/v2/acts/{quote(chosen_actor, safe='~')}/run-sync-get-dataset-items"
    resp = requests.post(
        url,
        params={
            "token": api_token,
            "memory": mem,
            "timeout": tout,
            "maxItems": max_items,
            "clean": "true",
        },
        json=payload,
        timeout=tout + 20,
    )
    resp.raise_for_status()
    data = resp.json()
    return data if isinstance(data, list) else []


def score_and_store_social_offers(offers: List[dict], city: str = "Nice", dry_run: bool = False) -> dict[str, Any]:
    """Classe, score et enregistre les offres sociales dans SQLite via web.store_offers."""
    import missions

    scored: List[dict] = []
    for offer in offers:
        item = dict(offer)
        fam = missions.local_family(f"{item.get('title', '')} {item.get('summary', '')}")
        if fam is not None and hasattr(fam, "value"):
            item["metier"] = fam.value
        item["score"] = missions.score_mission(item, item.get("city") or city)
        scored.append(item)

    scored.sort(key=lambda o: (o.get("score", 0), o.get("published", "")), reverse=True)
    stored = 0
    if not dry_run and scored:
        import web

        stored = web.store_offers(scored)
    return {"matched": len(scored), "stored": stored, "offers": scored}


def search_social_offers(offers: Iterable[dict], query: str = "", city: str = "") -> List[dict]:
    """Recherche simple dans les descriptions/métadonnées des offres sociales récupérées."""
    terms = [t for t in re.split(r"\s+", (query or "").strip().lower()) if t]
    city_low = (city or "").strip().lower()
    results: List[dict] = []
    for o in offers:
        hay = " ".join(
            str(o.get(k) or "") for k in ("title", "company", "location", "city", "summary", "details", "details_snippet")
        ).lower()
        if city_low and city_low not in hay:
            continue
        if terms and not all(t in hay for t in terms):
            continue
        results.append(o)
    return results


def search_stored_social_offers(query: str = "", platform: str = "", city: str = "", limit: int = 100) -> List[dict]:
    """Recherche directement dans les descriptions des posts sociaux déjà stockés en base."""
    import storage

    if not storage.db_exists(storage.PROSPECTS_DB):
        return []
    conn = storage.connect(storage.PROSPECTS_DB)
    try:
        rows = conn.execute(
            """
            SELECT title, url, company, location, city, contract, source, score, published, summary, details_snippet
            FROM offers
            WHERE source IN ('Instagram', 'TikTok', 'X (Twitter)')
              AND COALESCE(status, 'nouveau') NOT IN ('rejeté', 'expiré')
            ORDER BY score DESC, published DESC
            LIMIT ?
            """,
            (max(1, min(int(limit), 500)),),
        ).fetchall()
    finally:
        conn.close()
    items = [dict(r) for r in rows]
    if platform:
        target_label = PLATFORM_LABELS.get(normalize_platform(platform), "")
        if target_label:
            items = [i for i in items if (i.get("source") or "") == target_label]
    return search_social_offers(items, query=query, city=city)


_AUTO_LOCK = threading.Lock()
_COOLDOWN_HOURS = 24


def _city_slug(city: str) -> str:
    norm = unicodedata.normalize("NFKD", city or "nice").encode("ascii", "ignore").decode("ascii").lower()
    return re.sub(r"[^a-z0-9]+", "", norm) or "nice"


def auto_local_social_jobs(city: str = "Nice", cooldown_hours: int = _COOLDOWN_HOURS) -> List[dict]:
    """Collecte automatique ultra-économique (max 1 fois / 24h / ville) pour LOCAL_SOURCES."""
    if os.getenv("APIFY_AUTO_COLLECT", "1").strip().lower() in ("0", "false", "no", "off"):
        return []
    if not os.getenv("APIFY_TOKEN", "").strip():
        return []

    c_clean = (city or "Nice").strip()
    c_slug = _city_slug(c_clean)
    allowed_cities = {
        _city_slug(x) for x in os.getenv("APIFY_AUTO_CITIES", "nice").split(",") if x.strip()
    }
    if c_slug not in allowed_cities:
        return []
    now = datetime.now(timezone.utc)

    with _AUTO_LOCK:
        import storage

        state = storage.get_app_state("apify_social_last_run", {}) if storage.db_exists(storage.PROSPECTS_DB) else {}
        if not isinstance(state, dict):
            state = {}
        last_iso = state.get(c_slug)
        if isinstance(last_iso, str) and last_iso:
            try:
                last_dt = datetime.fromisoformat(last_iso)
                if last_dt.tzinfo is None:
                    last_dt = last_dt.replace(tzinfo=timezone.utc)
                if now - last_dt < timedelta(hours=max(1, cooldown_hours)):
                    return []
            except ValueError:
                pass

        try:
            quota = get_apify_quota()
            rem = quota.get("remaining_usd")
            if isinstance(rem, (int, float)) and rem < 0.20:
                return []
        except Exception:
            pass

        state[c_slug] = now.isoformat(timespec="seconds")
        if storage.db_exists(storage.PROSPECTS_DB):
            storage.set_app_state("apify_social_last_run", state)

    city_low = c_clean.lower()
    collected: List[dict] = []

    try:
        tt_raw = run_apify_actor(
            platform="tiktok",
            queries=[f"on recrute {city_low}", f"recrute {city_low}", f"recrutement {city_low}"],
            limit=12,
            memory_mb=512,
            timeout_secs=60,
        )
        collected.extend(parse_apify_items(tt_raw, platform="tiktok", default_city=c_clean))
    except Exception:
        pass

    ig_accounts = [
        a.strip() for a in os.getenv("APIFY_INSTAGRAM_ACCOUNTS", "").split(",") if a.strip()
    ]
    if ig_accounts:
        try:
            ig_raw = run_apify_actor(
                platform="instagram",
                accounts=ig_accounts,
                limit=10,
                newer_than_days=7,
                memory_mb=512,
                timeout_secs=60,
            )
            collected.extend(parse_apify_items(ig_raw, platform="instagram", default_city=c_clean))
        except Exception:
            pass

    return collected


def load_apify_file(path: str | Path) -> List[dict]:
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(raw, list):
        return raw
    if isinstance(raw, dict) and isinstance(raw.get("items"), list):
        return raw["items"]
    return []


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(description="Ingestion & recherche d'offres sociales Apify (Instagram/TikTok/X)")
    parser.add_argument("--platform", default="instagram", help="instagram, tiktok ou twitter")
    parser.add_argument("--city", default="Nice", help="Ville par défaut si absente du post")
    parser.add_argument("--dataset", default="", help="ID d'un dataset Apify existant à importer")
    parser.add_argument("--file", default="", help="Chemin vers un export JSON Apify local")
    parser.add_argument("--hashtags", nargs="*", default=None, help="Hashtags à scraper si appel Actor Apify")
    parser.add_argument("--queries", nargs="*", default=None, help="Mots-clés de recherche dans les descriptions (TikTok/X)")
    parser.add_argument("--limit", type=int, default=15, help="Nombre max de posts (défaut économique: 15)")
    parser.add_argument("--days", type=int, default=14, help="Fenêtre temporelle en jours (défaut: 14)")
    parser.add_argument("--quota", action="store_true", help="Affiche le quota Apify restant et quitte")
    parser.add_argument("--search-db", action="store_true", help="Cherche dans les descriptions des posts déjà en base")
    parser.add_argument("--query", default="", help="Filtrer les résultats trouvés par mots-clés")
    parser.add_argument("--dry-run", action="store_true", help="Analyse sans écrire en base")
    args = parser.parse_args(argv)

    if args.quota:
        print(json.dumps(get_apify_quota(), ensure_ascii=False, indent=2))
        return 0

    if args.search_db:
        hits = search_stored_social_offers(query=args.query, platform=args.platform if args.platform != "all" else "", city=args.city)
        print(f"Résultats en base ({len(hits)}):")
        for o in hits[:20]:
            print(f"- [{o.get('source')}] {o.get('title')} ({o.get('city')}) -> {o.get('url')}")
        return 0

    if args.file:
        raw_items = load_apify_file(args.file)
    elif args.dataset:
        raw_items = fetch_apify_dataset(args.dataset, limit=args.limit)
    else:
        raw_items = run_apify_actor(
            platform=args.platform,
            hashtags=args.hashtags,
            queries=args.queries,
            limit=args.limit,
            newer_than_days=args.days,
        )

    offers = parse_apify_items(raw_items, platform=args.platform, default_city=args.city)
    if args.query:
        offers = search_social_offers(offers, query=args.query)
    res = score_and_store_social_offers(offers, dry_run=args.dry_run)
    print(f"Posts bruts: {len(raw_items)} | Recrutements détectés: {res['matched']} | Stockés: {res['stored']}")
    for o in res["offers"][:15]:
        print(f"- [{o.get('score', 0)}] {o.get('title')} ({o.get('location')}) -> {o.get('url')}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
