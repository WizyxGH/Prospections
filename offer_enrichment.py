"""Extraction des prérequis structurés et enrichissement complet des fiches offres (JSON-LD + DOM)."""
import html
import json
import re
from typing import Callable, Optional

import requests
from bs4 import BeautifulSoup

_EDU_PATTERNS = [
    (r"\b(?:bac\s*\+\s*5|master|m2|ing[eé]nieur|école\s+d'ing[eé]nieur|école\s+de\s+commerce)\b", "Bac+5 / Master"),
    (r"\b(?:bac\s*\+\s*[34]|licence|bachelor|m1|but)\b", "Bac+3 / Licence"),
    (r"\b(?:bac\s*\+\s*2|bts|dut|deust)\b", "Bac+2 / BTS-DUT"),
    (r"\b(?:cap|bep|titre\s+professionnel)\b", "CAP / BEP"),
    (r"\b(?:baccalaur[eé]at|niveau\s+bac|\bbac\b)\b", "Bac"),
]

_CERT_PATTERNS = [
    (r"\bcqp\s*asa\b", "CQP ASA"),
    (r"\bsst\b|sauveteur\s+secouriste", "SST"),
    (r"\btoeic\b", "TOEIC"),
    (r"\btoefl\b", "TOEFL"),
    (r"\bcaces\b", "CACES"),
    (r"\bhabilitation\s+[eé]lectrique\b", "Habilitation électrique"),
    (r"\bbafa\b", "BAFA"),
    (r"\bbnssa\b", "BNSSA"),
    (r"\bps[ce]1\b", "PSC1"),
    (r"\bpermis\s*b\b|permis\s*obligatoire|v[eé]hicul[eé]", "Permis B"),
    (r"\bportfolio\b|\bbook\b", "Portfolio / Book"),
]

_SKILL_PATTERNS = [
    "Figma", "Design System", "Adobe XD", "Sketch", "Photoshop", "Illustrator",
    "InDesign", "After Effects", "Premiere Pro", "Canva", "Webflow", "Framer",
    "Shopify", "WordPress", "React", "TypeScript", "JavaScript", "Python",
    "HTML", "CSS", "SEO", "SEA", "Google Ads", "Meta Ads", "Notion", "Excel",
    "Pack Office", "HubSpot", "Salesforce", "Anglais", "Copywriting", "UX Research",
]

EXPIRED_OFFER_RE = re.compile(
    r"n['’]est plus disponible|offre expir[ée]e|annonce expir[ée]e|offre pourvue|poste pourvu|"
    r"cette offre n['’]existe plus|no longer available|job has expired|position has been filled|"
    r"page introuvable|offre supprim[ée]e",
    re.I,
)


def extract_requirements(mission: dict) -> dict:
    """Extrait les prérequis structurés (diplômes, certifications, expérience, compétences) depuis l'annonce."""
    title = mission.get("title") or ""
    details = mission.get("details") or ""
    text = f"{title} {details}".lower()

    education = []
    for pat, label in _EDU_PATTERNS:
        if re.search(pat, text, re.I) and label not in education:
            education.append(label)

    certifications = []
    for pat, label in _CERT_PATTERNS:
        if re.search(pat, text, re.I) and label not in certifications:
            certifications.append(label)

    experience_req = ""
    req_years = mission.get("required_years")
    if req_years:
        experience_req = f"{req_years}+ ans d'exp."
    elif re.search(r"d[eé]butant\s+accept[eé]|ouvert\s+aux\s+d[eé]butants|sans\s+exp[eé]rience|aucune\s+exp[eé]rience|premi[eè]re\s+exp[eé]rience|0\s*[àa\-]\s*2\s*ans?", text, re.I):
        experience_req = "Junior / Débutant accepté"
    else:
        range_m = re.search(
            r"(?:exp[eé]rience[^.\n]{0,40}?)(\d{1,2})\s*(?:à|a|-|–)\s*(\d{1,2})\s*ans?|\b(\d{1,2})\s*(?:à|a|-|–)\s*(\d{1,2})\s*ans?\s*(?:d'exp|minimum|requis|exig[eé]|souhait[eé])",
            text,
            re.I,
        )
        single_m = re.search(
            r"(?:exp[eé]rience(?:\s+(?:exig[eé]e?|souhait[eé]e?|requise?|minimum))?\s*[:\-]?\s*(?:de\s+|d')?(?:au\s+moins\s+|minimum\s+)?)(\d{1,2})\s*\+?\s*an(?:s|\(s\))?|(\d{1,2})\s*\+?\s*an(?:s|\(s\))?\s*(?:d'exp[eé]rience|minimum|d'exp)",
            text,
            re.I,
        )
        if range_m:
            y1 = range_m.group(1) or range_m.group(3)
            y2 = range_m.group(2) or range_m.group(4)
            experience_req = f"{y1}–{y2} ans d'exp."
        elif single_m:
            yrs = int(single_m.group(1) or single_m.group(2))
            if yrs == 0:
                experience_req = "Junior / Débutant accepté"
            elif yrs == 1:
                experience_req = "1+ an d'exp."
            else:
                experience_req = f"{yrs}+ ans d'exp."
        elif re.search(r"\b(?:senior|s[eé]nior|expert|lead)\b", text, re.I):
            experience_req = "Senior (5+ ans)"
        elif re.search(r"\b(?:confirm[eé]e?|interm[eé]diaire)\b", text, re.I):
            experience_req = "Confirmé (2-5 ans)"
        elif re.search(r"\bjunior\b", text, re.I):
            experience_req = "Junior"

    skills = [
        sk for sk in _SKILL_PATTERNS
        if re.search(rf"(?<!\w){re.escape(sk.lower())}(?!\w)", text)
    ]

    snippet = re.sub(r"\s+", " ", details).strip()[:400]
    return {
        "education": ", ".join(education[:2]),
        "certifications": ", ".join(certifications[:4]),
        "experience_req": experience_req,
        "skills_req": ", ".join(skills[:8]),
        "details_snippet": snippet,
    }


def _extract_jsonld_job(soup: BeautifulSoup) -> dict:
    """Extrait les données structurées Schema.org JobPosting si présentes dans la page."""
    def _walk(node):
        if isinstance(node, dict):
            t = node.get("@type")
            if t == "JobPosting" or (isinstance(t, list) and "JobPosting" in t):
                return node
            for v in node.values():
                found = _walk(v)
                if found:
                    return found
        elif isinstance(node, list):
            for item in node:
                found = _walk(item)
                if found:
                    return found
        return None

    for sc in soup.find_all("script", attrs={"type": "application/ld+json"}):
        raw = sc.string or sc.get_text() or ""
        if not raw.strip():
            continue
        try:
            data = json.loads(raw)
        except Exception:
            continue
        job = _walk(data)
        if job:
            return job
    return {}


def _clean_html_description(raw_html: str) -> str:
    if not raw_html:
        return ""
    frag = BeautifulSoup(html.unescape(raw_html), "html.parser")
    for br in frag.find_all(["br", "p", "li", "h2", "h3", "h4"]):
        br.insert_before("\n")
    txt = frag.get_text(" ")
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in txt.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def fetch_offer_details(
    url: str,
    title: str = "",
    *,
    session: Optional[requests.Session] = None,
    headers: Optional[dict] = None,
    contract_detector: Optional[Callable[[str, str, str], str]] = None,
) -> dict:
    """Télécharge la fiche complète d'une offre et en extrait description complète + prérequis."""
    if not url or not url.startswith("http"):
        return {}
    http = session or requests
    try:
        resp = http.get(url, headers=headers, timeout=15, allow_redirects=True)
    except requests.RequestException:
        return {}
    if resp.status_code in (404, 410):
        return {"expired": True}
    if not resp.ok:
        return {}
    soup = BeautifulSoup(resp.text, "html.parser")
    job_ld = _extract_jsonld_job(soup)

    for tag in soup(["script", "style", "noscript", "svg", "nav", "header", "footer"]):
        tag.decompose()

    ld_desc = _clean_html_description(job_ld.get("description") or "")
    container = (
        soup.select_one("[itemprop='description']")
        or soup.select_one(".show-more-less-html__markup")
        or soup.select_one(".description__text")
        or soup.select_one("[data-truncate-text-target='content']")
        or soup.select_one("[data-cy='jobDescription']")
        or soup.select_one(".cc-job-description")
        or soup.select_one("#job-description")
        or soup.select_one(".job-description")
        or soup.select_one(".offer-description")
        or soup.select_one("[class*='jobDescription']")
        or soup.select_one("article")
        or soup.select_one("main")
        or soup.body
        or soup
    )
    dom_text = _clean_html_description(str(container)) if container else ""
    text = ld_desc if len(ld_desc) >= 120 else (dom_text or ld_desc)
    flat_check = re.sub(r"\s+", " ", text).strip()
    if EXPIRED_OFFER_RE.search(flat_check[:2500]):
        return {"expired": True}
    if len(flat_check) < 40:
        return {}

    reqs = extract_requirements({"title": title, "details": flat_check[:12000]})
    reqs["details_snippet"] = text[:6000]

    emp_type = str(job_ld.get("employmentType") or "")
    if contract_detector:
        detected_c = contract_detector(title, f"{emp_type} {flat_check[:3000]}", "")
        if detected_c:
            reqs["contract"] = detected_c
    if job_ld.get("datePosted"):
        reqs["published"] = str(job_ld["datePosted"])[:32]
    if str(job_ld.get("jobLocationType") or "").upper() == "TELECOMMUTE":
        reqs["remote"] = "full"

    base_sal = job_ld.get("baseSalary")
    if isinstance(base_sal, dict):
        val = base_sal.get("value") or {}
        if isinstance(val, dict) and (val.get("minValue") or val.get("value")):
            lo = val.get("minValue") or val.get("value")
            hi = val.get("maxValue")
            unit = str(val.get("unitText") or "").upper()
            unit_lbl = {"MONTH": "/mois", "YEAR": "/an", "DAY": "/jour", "HOUR": "/h"}.get(unit, "")
            reqs["rate"] = f"{lo}–{hi} € {unit_lbl}".strip() if hi and hi != lo else f"{lo} € {unit_lbl}".strip()

    if not reqs.get("rate"):
        rate_match = re.search(
            r"(\d[\d\s.,]{1,8}\s*€(?:\s*[-–à]\s*\d[\d\s.,]{1,8}\s*€)?(?:\s*/\s*(?:an|mois|jour|heure)|(?:\s+par\s+(?:an|mois|jour|heure)))?)",
            flat_check[:4000],
            re.I,
        )
        if rate_match:
            reqs["rate"] = rate_match.group(1).strip()
    return reqs
