"""Filtrage des nouvelles annonces selon les alertes actives (Node.js ou fallback Python)."""
import json
import re
import subprocess
from pathlib import Path

_CITY_PATTERNS = {
    "nice": {
        "exact": r"\bnice\b|06000|06100|06200|06300|a[eé]roport\s*nice",
        "10": r"\bnice\b|saint[- ]laurent|cagnes|villefranche|beaulieu|\beze\b|carros|trinit[eé]|06000|06100|06200|06300",
        "25": r"\bnice\b|cannes|antibes|grasse|monaco|menton|cagnes|saint[- ]laurent|valbonne|sophia|biot|mougins|villeneuve|vence|vallauris|06\d{3}",
        "50": r"\bnice\b|cannes|antibes|grasse|monaco|menton|mandelieu|cagnes|valbonne|sophia|06\d{3}",
        "100": r"\bnice\b|cannes|antibes|monaco|toulon|fr[eé]jus|draguignan|hy[eè]res|06\d{3}|83\d{3}",
    },
    "toulon": {
        "exact": r"\btoulon\b|83000|83100|83200",
        "10": r"\btoulon\b|la seyne|valette|la garde|ollioules|six[- ]fours|pradet|revest|83\d{3}",
        "25": r"\btoulon\b|la seyne|valette|la garde|ollioules|six[- ]fours|pradet|hy[eè]res|sanary|bandol|83\d{3}",
        "50": r"\btoulon\b|hy[eè]res|la seyne|six[- ]fours|bandol|sanary|brignoles|83\d{3}",
        "100": r"\btoulon\b|hy[eè]res|fr[eé]jus|draguignan|marseille|aix|nice|83\d{3}|13\d{3}",
    },
    "pons": {
        "exact": r"\bpons\b|17800",
        "10": r"\bpons\b|17800|villars[- ]en[- ]pons|jazennes|bougneau|biron|marignac",
        "25": r"\bpons\b|17800|saintes|17100|cognac|16100|jonzac|17500|g[eé]mozac",
        "50": r"\bpons\b|saintes|cognac|jonzac|royan|angoul[eê]me|rochefort|17\d{3}|16\d{3}",
        "100": r"\bpons\b|saintes|cognac|jonzac|royan|angoul[eê]me|la rochelle|bordeaux|17\d{3}|16\d{3}|33\d{3}",
    },
}

_EXP_RE = re.compile(r"\b(\d{1,2})\s*(?:\+?\s*ans?|à\s*\d+\s*ans?)", re.I)
_LICENSE_NEG_OR_OPT_RE = re.compile(
    r"\b(?:sans|pas\s+de|aucun)\s+permis\b|"
    r"\bpermis(?:\s+de\s+conduire)?\s+non\s+(?:exig[eé]|requis|obligatoire)\b|"
    r"\bpermis(?:\s+[a-z0-9]{1,3})?\s+(?:appr[eé]ci[eé]|souhait[eé]|serait\s+un\s+plus|est\s+un\s+plus|un\s+atout)\b",
    re.I,
)
_LICENSE_RE = re.compile(
    r"\bpermis\s*(?:b|a[12]?|be|c1?|ce|d1?|de|am|pl|moto|poids\s*lourds?)\b|"
    r"\bpermis\s+(?:de\s+conduire\s+)?(?:obligatoire|exig[eé]|requis|indispensable|valide|en\s+cours\s+de\s+validit[eé])\b|"
    r"\b(?:titulaire\s+du\s+permis|disposer\s+du\s+permis|avoir\s+le\s+permis|[eê]tre\s+v[eé]hicul[eé])\b|"
    r"\bv[eé]hicule\s+(?:personnel|individuel|indispensable|exig[eé]|requis|de\s+(?:fonction|service|soci[eé]t[eé])|fourni)\b|"
    r"\bmoyen\s+de\s+(?:locomotion|transport)\s+(?:personnel|individuel)?\s*(?:obligatoire|exig[eé]|requis|indispensable)\b|"
    r"\bcaces\b|\bfimo\b|\bfco\b",
    re.I,
)


def _offer_requires_license(offer: dict, hay: str) -> bool:
    """Retourne True si l'offre exige un permis de conduire / véhicule."""
    raw_flags = offer.get("offer_flags")
    if raw_flags:
        try:
            flags = json.loads(raw_flags) if isinstance(raw_flags, str) else raw_flags
            if isinstance(flags, dict) and flags.get("lic"):
                return True
        except Exception:
            pass
    certs = str(offer.get("certifications") or "")
    cleaned = _LICENSE_NEG_OR_OPT_RE.sub(" ", f"{certs} {hay}")
    return bool(_LICENSE_RE.search(cleaned))


def offer_matches_location(offer: dict, city_input: str, radius: str) -> bool:
    """Vérifie si une offre correspond à la ville et au rayon d'une alerte."""
    if not city_input or radius == "all":
        return True
    raw_loc = (offer.get("location") or "").strip()
    is_generic = not raw_loc or raw_loc.lower() in ("france", "remote", "télétravail", "full remote")
    primary = (offer.get("city") or raw_loc if is_generic else raw_loc).lower()
    full_geo = f"{primary} {offer.get('title') or ''}".lower()
    target = primary if (radius == "exact" and primary and not is_generic) else full_geo
    city_key = city_input.strip().lower()
    if city_key in _CITY_PATTERNS:
        pat = _CITY_PATTERNS[city_key].get(radius) or _CITY_PATTERNS[city_key]["exact"]
        return bool(re.search(pat, target, re.I))
    return city_key in target


def filter_offers_python(offers: list, active_alerts: list) -> list:
    """Évaluation Python pure des critères d'alertes (fallback sans Node.js en prod Docker)."""
    matched_urls = set()
    for alert in active_alerts:
        terms = [t.strip().lower() for t in re.split(r"[,;\n]+", alert.get("query") or "") if t.strip()]
        city_input = (alert.get("city") or "").strip().lower()
        radius = str(alert.get("radius") or "25")
        min_score = int(alert.get("min_score") or 0)
        contracts = set(alert.get("contracts") or [])
        modes = set(alert.get("modes") or [])
        min_exp = alert.get("min_exp_years")
        max_exp = alert.get("max_exp_years")
        license_pref = alert.get("license") or "all"
        excluded_jobs = [str(t or "").strip().lower() for t in (alert.get("excluded_jobs") or []) if str(t or "").strip()]

        for o in offers:
            url = o.get("url")
            if not url or url in matched_urls:
                continue
            status = (o.get("status") or "nouveau").lower()
            if status in ("expiré", "archivé"):
                continue
            if (o.get("score") or 0) < min_score:
                continue
            if not offer_matches_location(o, city_input, radius):
                continue

            hay = " ".join(
                str(o.get(k) or "")
                for k in ("title", "company", "summary", "metier", "details_snippet", "skills_req", "education", "experience_req", "certifications", "notes")
            ).lower()
            if terms and not any(
                bool(re.search(rf"\b{re.escape(t)}\b", hay)) if len(t) <= 4 else (t in hay)
                for t in terms
            ):
                continue

            raw_c = (o.get("contract") or o.get("offer_type") or "").lower()
            c_key = "interim" if "interim" in raw_c or "intérim" in raw_c else (
                "freelance" if "freelance" in raw_c else (
                    "alternance" if "alternan" in raw_c else (
                        "stage" if "stage" in raw_c else ("cdd" if "cdd" in raw_c else "cdi")
                    )
                )
            )
            if contracts and len(contracts) < 6 and c_key not in contracts:
                continue

            raw_r = (o.get("remote") or "").lower()
            mode = "remote" if raw_r == "full" else ("hybrid" if raw_r == "partial" else "onsite")
            if modes and len(modes) < 3 and mode not in modes:
                continue

            if (min_exp is not None and int(min_exp) > 0) or (max_exp is not None and int(max_exp) < 10):
                exp_txt = f"{o.get('experience_req') or ''} {o.get('title') or ''} {o.get('summary') or ''}"
                m_exp = _EXP_RE.search(exp_txt)
                if m_exp:
                    yrs = int(m_exp.group(1))
                    if min_exp is not None and yrs < int(min_exp):
                        continue
                    if max_exp is not None and int(max_exp) < 10 and yrs > int(max_exp):
                        continue

            if license_pref == "no" and _offer_requires_license(o, hay):
                continue

            if excluded_jobs:
                tm_hay = f"{o.get('title') or ''} {o.get('metier') or ''} {o.get('education') or ''}".lower()
                if any(ex in tm_hay or ex.rstrip("s") in tm_hay for ex in excluded_jobs):
                    continue

            matched_urls.add(url)
    return [offer for offer in offers if offer.get("url") in matched_urls]


def filter_new_offers_by_active_alerts(offers: list, alerts: list, matcher_path: Path | None = None, profile: dict | None = None) -> list:
    """Filtre les nouvelles annonces selon les alertes actives (via Node.js ou fallback Python)."""
    active_alerts = [alert for alert in alerts if alert.get("enabled")]
    if not offers or not active_alerts:
        return []

    matcher = matcher_path or (Path(__file__).resolve().parent.parent / "scripts" / "match-push-alerts.mjs")
    if not matcher.exists():
        return filter_offers_python(offers, active_alerts)
    try:
        result = subprocess.run(
            ["node", "--experimental-strip-types", str(matcher)],
            input=json.dumps({"offers": offers, "alerts": active_alerts, "profile": profile or {}}),
            capture_output=True,
            text=True,
            encoding="utf-8",
            timeout=60,
            check=False,
        )
    except FileNotFoundError:
        return filter_offers_python(offers, active_alerts)
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("Le filtrage des alertes push a dépassé 60 secondes.") from exc

    if result.returncode != 0:
        details = result.stderr.strip() or result.stdout.strip() or "erreur inconnue"
        raise RuntimeError(f"Impossible d'évaluer les alertes push : {details}")
    try:
        matching_urls = set(json.loads(result.stdout))
    except (json.JSONDecodeError, TypeError) as exc:
        raise RuntimeError("Réponse invalide du filtre d'alertes push.") from exc
    return [offer for offer in offers if offer.get("url") in matching_urls]


def group_new_offers_by_alert(offers: list, alerts: list, matcher_path: Path | None = None, profile: dict | None = None) -> list:
    """Retourne [(alert_name, [offers triées par score desc])] pour chaque alerte active ayant des résultats."""
    active_alerts = [alert for alert in alerts if alert.get("enabled")]
    if not offers or not active_alerts:
        return []
    groups = []
    for alert in active_alerts:
        matched = filter_new_offers_by_active_alerts(offers, [alert], matcher_path=matcher_path, profile=profile)
        if matched:
            matched_sorted = sorted(matched, key=lambda o: float(o.get("score") or 0), reverse=True)
            name = str(alert.get("name") or alert.get("query") or "Alerte").strip()
            groups.append((name, matched_sorted))
    return groups
