"""Extraction des prérequis structurés et enrichissement complet des fiches offres (JSON-LD + DOM)."""
import html
import json
import re
from datetime import datetime
from pathlib import Path
from typing import Callable, Optional

import requests
from bs4 import BeautifulSoup

_RULES_PATH = Path(__file__).resolve().parent.parent / "config" / "requirements_rules.json"
_RULES_DATA = json.loads(_RULES_PATH.read_text(encoding="utf-8"))

_EDU_PATTERNS = [(re.compile(r["pattern"], re.I), r["label"]) for r in _RULES_DATA["education_levels"]]

_LICENSE_PATTERNS = [(re.compile(r["pattern"], re.I), r["label"]) for r in _RULES_DATA["licenses"]]

_CERT_PATTERNS = [
    (re.compile(r["pattern"], re.I), r["label"])
    for r in _RULES_DATA["certifications"]
    if r["key"] != "caces"
] + [
    (re.compile(p, re.I), lbl)
    for p, lbl in [
        (r"\btoeic\b", "TOEIC"),
        (r"\btoefl\b", "TOEFL"),
        (r"\bcaces\b", "CACES"),
        (r"\bps[ce]1\b", "PSC1"),
        (r"\bbnssa\b", "BNSSA"),
        (r"\beng1\b", "ENG1"),
        (r"\bportfolio\b|\bbook\b", "Portfolio / Book"),
    ]
]

_SKILL_PATTERNS = [
    (sk, re.compile(rf"(?<![.\w/]){re.escape(sk.lower())}(?!\w)"))
    for sk in [
        "Figma", "Design System", "Adobe XD", "Sketch", "Photoshop", "Illustrator",
        "InDesign", "After Effects", "Premiere Pro", "Canva", "Webflow", "Framer",
        "Shopify", "WordPress", "React", "TypeScript", "JavaScript", "Python",
        "HTML", "CSS", "SEO", "SEA", "Google Ads", "Meta Ads", "Notion", "Excel",
        "Pack Office", "HubSpot", "Salesforce", "Anglais", "Copywriting", "UX Research",
    ]
]

EXPIRED_OFFER_RE = re.compile(
    r"n['’]est\s+plus\s+(?:disponible|en\s+ligne|ouverte|publi[eé]e)|"
    r"(?:cette\s+)?offre\s+est\s+termin[ée]e?|offre\s+termin[ée]e|"
    r"(?:offre|annonce|poste)(?:\s+d['’]emploi)?\s+(?:a\s+[eé]t[eé]\s+pourvue?|expir[ée]e?|a\s+expir[ée]|est\s+pourvue?|pourvue?|cl[oô]tur[eé]e?|supprim[eé]e?)|"
    r"emploi expir[ée]|cette offre n['’]existe plus|ce poste est pourvu|recrutement (?:cl[oô]tur[eé]|termin[eé])|"
    r"(?:ne\s+sont\s+plus|n['’]accepte\s+plus)\s+(?:les\s+)?candidatures|candidatures?\s+(?:cl[oô]tur[ée]es?|ferm[ée]es?)|"
    r"no longer accepting applications|no longer available|(?:this\s+)?job has expired|position has been filled|"
    r"page introuvable|offre supprim[ée]e",
    re.I,
)


_FR_MONTH_NUMS = {
    "janvier": 1, "janv": 1, "fevrier": 2, "février": 2, "fevr": 2, "févr": 2,
    "mars": 3, "avril": 4, "avr": 4, "mai": 5, "juin": 6,
    "juillet": 7, "juil": 7, "aout": 8, "août": 8,
    "septembre": 9, "sept": 9, "octobre": 10, "oct": 10,
    "novembre": 11, "nov": 11, "decembre": 12, "décembre": 12, "dec": 12, "déc": 12,
}


def is_offer_deadline_passed(text: str, today: Optional[datetime] = None) -> bool:
    """Retourne True si le texte indique une date limite / fin de validité / fin de mission déjà dépassée."""
    if not text:
        return False
    ref = (today or datetime.now()).date()
    low = re.sub(r"\s+", " ", text).lower()

    def _parse_date(d_str: str) -> Optional[datetime.date]:
        s = d_str.strip().rstrip(".,;)")
        m_iso = re.match(r"^(\d{4})-(\d{2})-(\d{2})$", s)
        if m_iso:
            try:
                return datetime(int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3))).date()
            except ValueError:
                return None
        m_num = re.match(r"^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})$", s)
        if m_num:
            d, mo, y = int(m_num.group(1)), int(m_num.group(2)), int(m_num.group(3))
            if y < 100:
                y += 2000
            try:
                return datetime(y, mo, d).date()
            except ValueError:
                return None
        m_w = re.match(r"^(\d{1,2})(?:er)?\s+([a-zàâäéèêëïîôöùûüç]+)\.?\s+(\d{4})$", s)
        if m_w and m_w.group(2) in _FR_MONTH_NUMS:
            try:
                return datetime(int(m_w.group(3)), _FR_MONTH_NUMS[m_w.group(2)], int(m_w.group(1))).date()
            except ValueError:
                return None
        return None

    date_tok = r"(\d{4}-\d{2}-\d{2}|\d{1,2}[/.\-]\d{1,2}[/.\-]\d{2,4}|\d{1,2}(?:er)?\s+[a-zàâäéèêëïîôöùûüç]+\.?\s+\d{4})"
    deadline_pats = (
        rf"(?:date\s+limite(?:\s+de\s+candidature)?|offre\s+valable\s+jusqu['’]au|valable\s+jusqu['’]au|cl[oô]ture(?:\s+des\s+candidatures)?\s*:?\s*(?:le\s+)?|postuler\s+avant\s+le|candidatures?\s+(?:jusqu['’]au|avant\s+le)|fin\s+de\s+(?:mission|contrat|validit[eé]|publication)\s*:?\s*(?:le\s+)?)\s*:?\s*{date_tok}",
        rf"\bdu\s+{date_tok}\s+au\s+{date_tok}\b",
    )
    for pat in deadline_pats:
        for m in re.finditer(pat, low):
            dt = _parse_date(m.group(m.lastindex or 1))
            if dt and dt < ref:
                return True
    return False

_SOURCE_OR_INTERMEDIARY_RE = re.compile(
    r"^(?:hellowork|indeed|france\s*travail|p[oô]le\s*emploi|meteojob|linkedin|glassdoor|"
    r"welcome\s*to\s*the\s*jungle|wttj|apec|cadremploi|regionsjob|monster|keljob|"
    r"talent\.com|jooble|adzuna|optioncarriere|directemploi|confidentiel|non\s*communiqu[eé]|"
    r"entreprise\s*anonyme|n/?a|nc)$|"
    r"\b(?:adecco|manpower|randstad|synergie|proman|start\s*people|actual|expectra|"
    r"michael\s*page|page\s*personnel|hays|robert\s*half|ras\s*int[eé]rim|temporis|"
    r"supplay|partnaire|crit\s*int[eé]rim|kelly\s*services?|springs?|asap\.work|cabinet\s+de\s+recrutement)\b",
    re.I,
)


def _clean_real_company(raw: str) -> str:
    """Retourne le nom d'entreprise s'il ne s'agit ni d'un job-board, ni d'un intermédiaire générique."""
    name = html.unescape(re.sub(r"\s+", " ", (raw or "")).strip(" -–|:.,"))
    name = re.sub(r"(?:\s*[-–]\s*|\s+)(?:H\s*/\s*F(?:\s*/\s*X)?|F\s*/\s*H(?:\s*/\s*X)?|H\s*/\s*F\s*/\s*NB)\s*[-–]?\s*$", "", name, flags=re.I).strip(" -–|:.,")
    if len(name) < 2 or len(name) > 90:
        return ""
    if _SOURCE_OR_INTERMEDIARY_RE.search(name):
        return ""
    return name


_COMPANY_NOISE_RE = re.compile(
    r"^(?:notre\s+[eé]quipe|nos\s+[eé]quipes|nous|vous|l['’][eé]quipe|une?\s+entreprise|cette\s+entreprise|"
    r"un\s+client|une?\s+soci[eé]t[eé]|un\s+groupe|ce\s+poste|notre\s+client|france\s+travail|p[oô]le\s+emploi)$",
    re.I,
)


def _extract_client_company_from_text(text: str) -> str:
    """Tente d'extraire le nom de l'entreprise cliente ou de l'enseigne mentionnée dans une annonce."""
    if not text:
        return ""
    patterns = (
        r"(?:[Nn]otre\s+client|[Ee]ntreprise\s+utilisatrice|[Pp]our\s+le\s+compte\s+de|[Rr]ecrutons\s+pour)\s*[,:]?\s*"
        r"(?:[Ll]a\s+soci[eé]t[eé]|[Ll]e\s+groupe|[Ll]['’]entreprise|[Ll]a\s+maison)?\s*"
        r"([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,45}?)(?=[,.;!\n]|(?:\s+(?:recrute|recherche|bas[eé]|situ[eé]|un\s+|une\s+|dans\s+le\s+cadre))|$)",
        r"(?:[Rr]ejoignez|[Rr]ejoindre|[Bb]ienvenue\s+chez|[Cc]hez)\s+(?:la\s+maison\s+|le\s+groupe\s+|l['’]enseigne\s+)?([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,40}?)(?=[,.;!\n]|(?:\s+(?:est|nous|vous|en\s+tant|c['’]est|acteur|marque))|$)",
        r"(?:[Ll]a\s+maison|[Ll]a\s+soci[eé]t[eé]|[Ll]e\s+groupe|[Ll]['’]entreprise|[Ll]['’]h[oô]tel|[Ll]e\s+restaurant|[Ll]a\s+brasserie|(?:[Ll]e|[Nn]otre|[Nn]os)\s+magasins?|(?:[Ll]a|[Nn]otre)\s+boutique|(?:[Ll]['’]|[Nn]otre\s+)enseigne|[Ll]a\s+clinique|[Ll]e\s+cabinet)\s*,?\s*([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,40}?)(?=[,.;!\n]|(?:\s+(?:recrute|recherche|bas[eé]|situ[eé]|est\s+un|valorise|compte))|$)",
        r"[Aa]mbassadeur(?:\s*\/\s*[Aa]mbassadrice)?\s+(?:de\s+|d['’])([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\- ]{2,40}?)(?=[,.;!\n]|(?:\s+(?:aupr[eè]s|recrute|recherche|situ[eé]))|$)",
        r"(?:fid[eé]lit[eé]\s+des\s+clients|satisfaction(?:\s+et\s+la\s+fid[eé]lit[eé])?\s+des\s+clients|clients\s+de\s+la\s+marque)\s+([A-ZÀ-ÖØ-Þ][A-Za-zÀ-ÖØ-öø-ÿ0-9&'’.\-]{2,35})(?=[,.;!\n\s]|$)",
    )
    for pat in patterns:
        m = re.search(pat, text[:3000])
        if m:
            cand = _clean_real_company(m.group(1))
            if cand and not _COMPANY_NOISE_RE.match(cand):
                return cand
    return ""


def extract_requirements(mission: dict) -> dict:
    """Extrait les prérequis structurés (diplômes, certifications, expérience, compétences) depuis l'annonce."""
    title = mission.get("title") or ""
    details = " ".join(
        str(p) for p in (mission.get("details"), mission.get("details_snippet"), mission.get("summary")) if p
    )
    text = f"{title} {details}".lower()

    edu_text = re.sub(
        r"\b(?:sans|aucun|pas\s+de)\s+dipl[oô]me\b|\bdipl[oô]me\s+non\s+(?:exig[eé]|requis|obligatoire)\b|[^\n.,;]{0,90}\(\s*(?:optionnel(?:le)?|facultatif)\s*\)",
        " ",
        text,
        flags=re.I,
    )
    education = []
    for pat, label in _EDU_PATTERNS:
        if pat.search(edu_text) and label not in education:
            education.append(label)
    if not education:
        m_form = re.search(
            r"(?:avoir\s+une\s+formation|formation\s+(?:initiale|sp[eé]cialis[eé]e|professionnelle)?\s*(?:exig[eé]e|requise|indispensable)?|dipl[oô]me\s+(?:exig[eé]|requis|indispensable)?)\s+(?:en|dans\s+le\s+domaine\s+(?:de\s+|du\s+|des\s+)?)\s*([a-zà-ÿ0-9'’\-\s,/]{3,45}?)(?=[.;!\n]|$|\b(?:ou\s+exp[eé]rience|et\s+exp[eé]rience|avoir\s+une\s+exp[eé]rience))",
            edu_text,
            re.I,
        )
        if m_form:
            dom = re.sub(r"\s+", " ", m_form.group(1)).strip(" -–:,.")
            if dom and not re.search(r"interne|assur[eé]e|th[eé]orique|pratique|poste|entreprise", dom, re.I):
                education.append(f"Formation ({dom[:35]})")
            else:
                education.append("Formation requise")

    _OPTIONAL_LICENSE_RE = re.compile(
        r"\b(?:sans|pas\s+de|aucun)\s+(?:permis|caces)\b|"
        r"\b(?:titulaire\s+du\s+)?permis(?:\s+de\s+conduire)?(?:\s+(?:am|a[12]?|be?|eb|c1?|ce|ec|d1?|de|pl|spl|moto))?"
        r"(?:\s*[:\-–]\s*|\s+(?:est|serait|sont|seraient)\s+|\s*\(\s*|\s+)"
        r"(?:tr[eè]s\s+|vivement\s+|fortement\s+)?(?:appr[eé]ci[eé]e?s?|souhait[eé]e?s?|souhaitable|recommand[eé]e?s?|facultatife?s?|facultative?s?|optionnel(?:le)?s?|pr[eé]f[eé]rables?|bienvenue?s?|un\s+(?:\+|plus|atout|avantage)|non\s+(?:exig[eé]e?|requis(?:e)?|obligatoire))(?:\s*\))?|"
        r"\bcaces(?:\s+(?:r\s*\d{1,4}|\d{1,2})(?:\s*[,/&+\- ]\s*(?:r\s*\d{1,4}|\d{1,2}))*)?(?:\s*[:\-–]\s*|\s+(?:est|serait|sont|seraient)\s+|\s*\(\s*|\s+)"
        r"(?:tr[eè]s\s+|vivement\s+|fortement\s+)?(?:appr[eé]ci[eé]e?s?|souhait[eé]e?s?|souhaitable|recommand[eé]e?s?|facultatife?s?|facultative?s?|optionnel(?:le)?s?|pr[eé]f[eé]rables?|bienvenue?s?|un\s+(?:\+|plus|atout|avantage)|non\s+(?:exig[eé]e?|requis(?:e)?|obligatoire))(?:\s*\))?|"
        r"\b(?:[eê]tre\s+)?v[eé]hicul[eé](?:\(e\)|e)?s?"
        r"(?:\s*[:\-–]\s*|\s+(?:est|serait)\s+|\s*\(\s*|\s+)"
        r"(?:tr[eè]s\s+|vivement\s+|fortement\s+)?(?:appr[eé]ci[eé]e?s?|souhait[eé]e?s?|souhaitable|recommand[eé]e?s?|facultatife?s?|facultative?s?|optionnel(?:le)?s?|pr[eé]f[eé]rables?|bienvenue?s?|un\s+(?:\+|plus|atout|avantage)|non\s+(?:exig[eé]e?|requis(?:e)?|obligatoire))(?:\s*\))?",
        re.I,
    )
    license_text = re.sub(
        r"\bpermis\s+de\s+(?:construire|d[eé]molir|am[eé]nager|lotir|s[eé]jour|travail|chasse|p[eê]che)\b",
        " ",
        _OPTIONAL_LICENSE_RE.sub(" ", text),
        flags=re.I,
    )

    certifications = []
    has_specific_license = False
    for pat, label in _LICENSE_PATTERNS:
        if label == "Permis B" and has_specific_license:
            continue
        if pat.search(license_text) and label not in certifications:
            certifications.append(label)
            if label.startswith("Permis ") and label != "Permis B":
                has_specific_license = True
    if not has_specific_license and re.search(
        r"permis\s*(?:de\s+conduire\s*)?(?:obligatoire|exig[eé]|requis)|"
        r"moyen\s+de\s+(?:locomotion|transport)\s+(?:personnel|individuel)?\s*(?:est\s+)?(?:obligatoire|exig[eé]|requis|indispensable|n[eé]cessaire)|"
        r"v[eé]hicule\s+(?:personnel|individuel)\s*(?:est\s+)?(?:obligatoire|exig[eé]|requis|indispensable|n[eé]cessaire)|"
        r"v[eé]hicul[eé]|v[eé]hicule\s+(?:de\s+(?:fonction|service|soci[eé]t[eé])|fourni)|\bitin[eé]rant(?:e|s)?\b",
        license_text,
        re.I,
    ):
        certifications.append("Permis B")
    cert_text = re.sub(
        r"\b(?:caces(?:\s+[a-z0-9,+/\- ]{1,14})?|sst|haccp|bafa|ssiap(?:\s*[123])?|aipr|stcw|carte\s+pro(?:fessionnelle)?|habilitation\s+[eé]lectrique)"
        r"(?:\s*[:\-–]\s*|\s+(?:est|serait|sont|seraient)\s+|\s*\(\s*|\s+)"
        r"(?:tr[eè]s\s+|vivement\s+|fortement\s+)?(?:appr[eé]ci[eé]e?s?|souhait[eé]e?s?|souhaitable|recommand[eé]e?s?|facultatife?s?|facultative?s?|optionnel(?:le)?s?|pr[eé]f[eé]rables?|bienvenue?s?|un\s+(?:\+|plus|atout|avantage)|non\s+(?:exig[eé]e?|requis(?:e)?|obligatoire))(?:\s*\))?",
        " ",
        text,
        flags=re.I,
    )
    for pat, label in _CERT_PATTERNS:
        target_txt = license_text if label == "CACES" else cert_text
        if pat.search(target_txt) and label not in certifications:
            certifications.append(label)

    exp_clean = re.sub(
        r"(?:depuis(?:\s+plus\s+de)?|fond[eé]e?\s+(?:il\s+y\s+a|depuis)|il\s+y\s+a)\s+\d{1,3}\s*ans?\b|\b\d{1,3}\s*ans?\s+d['’](?:existence|histoire|savoir[- ]faire)\b|(?:avec\s+(?:plus\s+de\s+)?|fort\s+de\s+)\d{1,3}\s*ans?\s+d['’]exp[eé]rience|\b[aâ]g[eé](?:e|s|es)?\s+de\s+\d{1,2}(?:\s*(?:[àa]|–|-)\s*\d{1,2})?\s*ans\b|[^\n.,;]{0,90}\(\s*(?:optionnel(?:le)?|facultatif)\s*\)",
        " ",
        text,
        flags=re.I,
    )
    _WORD_NUMS = {"un": "1 ", "une": "1 ", "deux": "2 ", "trois": "3 ", "quatre": "4 ", "cinq": "5 ", "six": "6 ", "sept": "7 ", "huit": "8 ", "neuf": "9 ", "dix": "10 "}
    exp_clean = re.sub(
        r"\b(?:d['’]\s*)?(un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+(?=ans?\b|ann[eé]es?\b)",
        lambda m: _WORD_NUMS[m.group(1).lower()],
        exp_clean,
        flags=re.I,
    )
    exp_clean_months = re.sub(
        r"\b(?:cdd|contrat|mission|stage|alternance|int[eé]rim|dur[eé]e|pendant|renouvelable|sur)\s*(?:de\s+|d['’]|:\s*)?\d{1,2}\s*mois\b",
        " ",
        exp_clean,
        flags=re.I,
    )
    experience_req = ""
    req_years = mission.get("required_years")
    if req_years:
        experience_req = f"{req_years}+ ans d'exp."
    else:
        range_m = re.search(
            r"(?:exp[eé]rience[^.\n]{0,40}?)(\d{1,2})\s*(?:à|a|-|/|–|to)\s*(\d{1,2})\s*(?:ans?|years?|yrs?)\b|\b(\d{1,2})\s*(?:à|a|-|/|–|to)\s*(\d{1,2})\s*(?:ans?|years?|yrs?)\s*(?:[^.\n]{0,30}?\bexp[eé]rience|d['’]exp|minimum|requis|exig[eé]|souhait[eé]|required)",
            exp_clean,
            re.I,
        )
        single_m = re.search(
            r"(?:(?:exp[eé]rience|minimum(?:\s+of)?)(?:\s+(?:exig[eé]e?|souhait[eé]e?|requise?|minimum|d['’]au\s+moins))?\s*[:\-]?\s*(?:de\s+|d['’])?(?:au\s+moins\s+|minimum\s+|plus\s+de\s+)?)(\d{1,2})\s*\+?\s*(?:an(?:s|\(s\))?|years?|yrs?)\b|(\d{1,2})\s*\+?\s*(?:an(?:s|\(s\))?|years?|yrs?)\s*(?:[^.\n]{0,35}?\bexperience\b|d['’]exp[eé]rience|minimum|d['’]exp|\(?\s*(?:requis[e]?|exig[eé]e?|souhait[eé]e?|obligatoire|indispensable|appr[eé]ci[eé]e?|required)\s*\)?)",
            exp_clean,
            re.I,
        )
        months_m = re.search(
            r"(?:exp[eé]rience(?:\s+(?:exig[eé]e?|souhait[eé]e?|requise?|minimum|d['’]au\s+moins))?\s*[:\-]?\s*(?:de\s+|d['’])?(?:au\s+moins\s+|minimum\s+|plus\s+de\s+)?)(\d{1,2})\s*mois\b|\b(\d{1,2})\s*mois\s*(?:d['’]exp[eé]rience|minimum|d['’]exp|\(?\s*(?:requis[e]?|exig[eé]e?|souhait[eé]e?|obligatoire|indispensable|appr[eé]ci[eé]e?)\s*\)?)",
            exp_clean_months,
            re.I,
        )
        if range_m:
            y1 = int(range_m.group(1) or range_m.group(3))
            y2 = int(range_m.group(2) or range_m.group(4))
            if y1 <= 15 and y2 <= 20:
                if y1 == 0 and y2 <= 1:
                    experience_req = "Débutant accepté"
                elif y1 == 0 and y2 <= 2:
                    experience_req = "Junior (0-2 ans)"
                else:
                    experience_req = f"{y1}–{y2} ans d'exp."
        elif single_m:
            yrs = int(single_m.group(1) or single_m.group(2))
            if yrs <= 15:
                if yrs == 0:
                    experience_req = "Débutant accepté"
                elif yrs == 1:
                    experience_req = "1+ an d'exp."
                else:
                    experience_req = f"{yrs}+ ans d'exp."
        elif months_m:
            mos = int(months_m.group(1) or months_m.group(2))
            if 1 <= mos < 12:
                experience_req = f"{mos} mois d'exp."
            elif 12 <= mos < 18:
                experience_req = "1+ an d'exp."
            elif mos >= 18:
                experience_req = f"{round(mos / 12)}+ ans d'exp."
        elif re.search(r"(?:d[eé]butant\s+accept[eé]|ouvert\s+aux\s+d[eé]butants|sans\s+exp[eé]rience|aucune\s+exp[eé]rience)(?!\s+non\s+accept[eé])", exp_clean, re.I):
            experience_req = "Débutant accepté"
        elif re.search(r"(?:premi[eè]re\s+exp[eé]rience|1[eè]re\s+exp[eé]rience|\bjunior\b)(?!\s+non\s+accept[eé])", exp_clean, re.I):
            experience_req = "Junior"
        elif re.search(r"\b(?:senior|s[eé]nior|expert|lead)\b", exp_clean, re.I):
            experience_req = "Senior"
        elif re.search(r"\bexp[eé]riment[eé](?:e|s)?\b", exp_clean, re.I):
            experience_req = "Expérimenté"
        elif re.search(r"\b(?:confirm[eé]e?|interm[eé]diaire)\b", exp_clean, re.I):
            experience_req = "Confirmé"
        elif re.search(
            r"justifiez\s+d['’]une\s+exp[eé]rience|exp[eé]rience\s+(?:exig[eé]e|requise|indispensable|obligatoire|r[eé]ussie|significative|av[eé]r[eé]e|solide|probante|similaire(?:\s+(?:exig[eé]e|requise))?|(?:sur|dans|[àa])\s+un\s+poste\s+(?:[eé]quivalent|similaire))",
            exp_clean,
            re.I,
        ):
            experience_req = "Expérience requise"

    skills_text = re.sub(r"https?://\S+|www\.\S+", " ", text)
    skills = [
        sk for sk, pat in _SKILL_PATTERNS
        if pat.search(skills_text)
    ]
    for cm in re.finditer(r"\bcaces\s*(?:r\s*\d{3}|[1-9](?:\s*[,/&]\s*[1-9])*)", license_text, re.I):
        caces_lbl = re.sub(r"\s+", " ", cm.group(0).upper()).strip()
        if caces_lbl not in certifications:
            certifications.append(caces_lbl)

    _JOBBOARD_NOISE_LINE_RE = re.compile(
        r"^(?:"
        r"salaires?\s+pour\b.*|"
        r".+\bjob\s+types\s+in\b.*|"
        r"comment\s+(?:devenir|faire)\b.*\?|"
        r"que\s+fait\s+un(?:e)?\b.*\?|"
        r"formation\s+en\b.*:\s*le\s+guide|"
        r"les\s+m[eé]tiers\s+du\b.*:\s*\d+\s*r[oô]les?\s+[àa]\s+d[eé]couvrir|"
        r".+,\s*[A-Za-zÀ-ÿ'\-\s]+\(\d{2,3}\)\s*:\s*emplois?"
        r")$",
        re.I,
    )
    cleaned_lines = [
        ln for ln in details.splitlines()
        if not _JOBBOARD_NOISE_LINE_RE.match(ln.strip())
    ]
    snippet = re.sub(r"\s+", " ", "\n".join(cleaned_lines)).strip()[:6000]
    return {
        "education": ", ".join(education[:2]),
        "certifications": ", ".join(certifications[:4]),
        "experience_req": experience_req,
        "skills_req": _normalize_skills_list(skills),
        "details_snippet": snippet,
    }


def _normalize_skills_list(raw_items: list, fallback_text: str = "", limit: int = 8) -> str:
    """Nettoie et déduplique les compétences/outils pour éviter les découpages sur virgule et le bruit ROME."""
    out: list[str] = []
    seen: set[str] = set()
    if fallback_text:
        clean_fb = re.sub(r"https?://\S+|www\.\S+", " ", fallback_text.lower())
        for sk, pat in _SKILL_PATTERNS:
            if pat.search(clean_fb) and sk.lower() not in seen:
                seen.add(sk.lower())
                out.append(sk)
    for item in raw_items:
        s = re.sub(r"\s+", " ", str(item or "")).strip(" -–·,;.")
        if not s or len(s) < 2:
            continue
        # Éviter les phrases ROME génériques trop longues ou contenant des virgules internes qui cassent split(",")
        s = re.sub(r"\s*,\s*", " / ", s)
        if len(s) > 48:
            continue
        if s.lower() not in seen:
            seen.add(s.lower())
            out.append(s)
        if len(out) >= limit:
            break
    return ", ".join(out[:limit])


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


_COOKIE_LINE_RE = re.compile(
    r"(?:nous\s+utilisons\s+des\s+cookies|gestion\s+des\s+cookies|politique\s+(?:de\s+|relative\s+aux\s+)?cookies|"
    r"g[eé]rer\s+(?:mes\s+)?pr[eé]f[eé]rences|accepter\s+(?:et\s+continuer|tous\s+les\s+cookies)|"
    r"refuser\s+tous\s+les\s+cookies|param[eè]tres\s+des\s+cookies|cookies?\s+n[eé]cessaires|"
    r"activation\s+des\s+cookies(?:\s+fonctionnels)?|"
    r"partenaires?\s+utilisent\s+des\s+cookies|consentement\s+aux\s+cookies|didomi|axeptio|onetrust|cookiebot|tarteaucitron|"
    r"^\s*(?:je\s+suis\s+int[eé]ress[eé]\(?e?\)?|i['’]m\s+interested|avis\s+de\s+confidentialit[eé]|lieu\s+du\s+poste|privacy\s+policy|cookie\s+policy)\s*$)",
    re.I,
)


def _clean_html_description(raw_html) -> str:
    if not raw_html:
        return ""
    if isinstance(raw_html, dict):
        raw_html = raw_html.get("@value") or raw_html.get("value") or ""
    if not isinstance(raw_html, str):
        raw_html = str(raw_html)
    normalized = raw_html.replace("\\r\\n", "\n").replace("\\n", "\n").replace("\\t", " ")
    unescaped = html.unescape(html.unescape(normalized))
    frag = BeautifulSoup(unescaped, "html.parser")
    for junk in frag(["script", "style", "noscript", "svg", "template"]):
        junk.decompose()
    for cookie_el in frag.select("[id*='cookie' i], [class*='cookie' i], [id*='didomi' i], [class*='didomi' i], [id*='axeptio' i], [class*='axeptio' i], [id*='onetrust' i], [class*='onetrust' i], [id*='cookiebot' i], [id*='tarteaucitron' i], [aria-label*='cookie' i]"):
        cookie_el.decompose()
    for br in frag.find_all(["br", "p", "li", "h2", "h3", "h4"]):
        br.insert_before("\n")
    txt = html.unescape(frag.get_text(" "))
    txt = re.sub(r"<[^>]{1,160}>", " ", txt)
    txt = re.sub(r"<[a-zA-Z!/][^>]{0,80}$", "", txt)
    lines = [re.sub(r"[ \t]+", " ", ln).strip() for ln in txt.splitlines()]
    return "\n".join(ln for ln in lines if ln and not _COOKIE_LINE_RE.search(ln))


def _fetch_france_travail_details(
    offer_id: str,
    url: str,
    title: str,
    http,
    headers: Optional[dict],
    contract_detector: Optional[Callable[[str, str, str], str]],
) -> dict:
    """Récupère la fiche complète France Travail via son API JSON interne sans bruit DOM."""
    # Vérifier d'abord la disponibilité réelle de la page publique (api-descriptifoffre renvoie 200 même si clôturée)
    try:
        pub_resp = http.get(url, headers=headers, timeout=10, allow_redirects=True)
        pub_status = getattr(pub_resp, "status_code", 200)
        pub_final = (getattr(pub_resp, "url", "") or "").lower()
        pub_text = getattr(pub_resp, "text", "") or ""
        if pub_status in (404, 410) or ("/offres/recherche" in pub_final and "/detail/" not in pub_final):
            return {"expired": True}
        if pub_text and EXPIRED_OFFER_RE.search(re.sub(r"\s+", " ", pub_text[:40000])):
            return {"expired": True}
    except requests.RequestException:
        pass

    api_url = f"https://candidat.francetravail.fr/api-descriptifoffre/offre/{offer_id}"
    req_headers = {**(headers or {}), "Accept": "application/json", "Referer": url}
    try:
        resp = http.get(api_url, headers=req_headers, timeout=15)
    except requests.RequestException:
        return {}
    if resp.status_code in (404, 410):
        return {"expired": True}
    if not resp.ok:
        return {}
    if "/offres/recherche" in (getattr(resp, "url", "") or ""):
        return {"expired": True}
    try:
        data = resp.json()
    except ValueError:
        return {}
    if not isinstance(data, dict) or not (data.get("descriptif") or data.get("intituleOffre")):
        return {}
    if data.get("estPourvue") is True or data.get("offrePourvue") is True or re.match(
        r"^(?:pourvue?|cl[oô]tur[eé]e?|expir[eé]e?|supprim[eé]e?|annul[eé]e?|archiv[eé]e?)$",
        str(data.get("statut") or data.get("etat") or "").strip(),
        re.I,
    ):
        return {"expired": True}

    parts = []
    if data.get("descriptif"):
        parts.append(str(data["descriptif"]).strip())
    if data.get("descriptionEntreprise"):
        parts.append("À propos de l'entreprise :\n" + str(data["descriptionEntreprise"]).strip())
    cond = data.get("conditionTravailPoste")
    if isinstance(cond, str) and cond.strip():
        parts.append("Conditions de travail :\n" + cond.strip())
    elif isinstance(cond, dict):
        cond_lines = []
        for k in ("libelleConditionTravail", "commentaireConditionTravail"):
            v = str(cond.get(k) or "").strip()
            if v:
                cond_lines.append(v)
        for k in ("listeLibelleTypeHoraire", "listeLibelleConditionExerciceHoraire"):
            items = cond.get(k)
            if isinstance(items, list) and items:
                cleaned = [str(x).strip() for x in items if isinstance(x, str) and x.strip()]
                if cleaned:
                    cond_lines.append(", ".join(cleaned))
        if cond_lines:
            parts.append("Conditions de travail :\n" + "\n".join(cond_lines))
    horaire = str(data.get("syntheseHoraire") or "").strip()
    if horaire and horaire.lower() != "non disponible":
        parts.append(f"Horaires : {horaire}")
    qualif = str(data.get("qualification") or "").strip()
    if qualif:
        parts.append(f"Qualification : {qualif}")
    secteur = str(data.get("syntheseSecteurActivite") or "").strip()
    if secteur:
        parts.append(f"Secteur : {secteur}")
    if isinstance(data.get("listeSavoirEtre"), list) and data["listeSavoirEtre"]:
        savoirs = [str(s.get("libelle") if isinstance(s, dict) else s).strip() for s in data["listeSavoirEtre"] if s]
        savoirs = [s for s in savoirs if s]
        if savoirs:
            parts.append("Savoir-être : " + ", ".join(savoirs[:6]))
    if isinstance(data.get("listeLangue"), list) and data["listeLangue"]:
        langs = [str(l.get("libelleLangue") or l.get("libelle") or "").strip() for l in data["listeLangue"] if isinstance(l, dict) and (l.get("libelleLangue") or l.get("libelle"))]
        if langs:
            parts.append("Langues : " + ", ".join(langs))
    if isinstance(data.get("listeAvantages"), list) and data["listeAvantages"]:
        avgs = [str(a.get("libelle") if isinstance(a, dict) else a).strip() for a in data["listeAvantages"] if a]
        avgs = [a for a in avgs if a]
        if avgs:
            parts.append("Avantages : " + ", ".join(avgs[:6]))
    text = "\n\n".join(parts).strip()
    flat_check = re.sub(r"\s+", " ", text).strip()
    if EXPIRED_OFFER_RE.search(flat_check[:2500]):
        return {"expired": True}
    if len(flat_check) < 40:
        return {}

    reqs = extract_requirements({"title": title or data.get("intituleOffre") or "", "details": flat_check[:12000]})
    reqs["details_snippet"] = text[:6000]
    ent_obj = data.get("entreprise") if isinstance(data.get("entreprise"), dict) else {}
    etab_obj = data.get("etablissement") if isinstance(data.get("etablissement"), dict) else {}
    ft_comp = _clean_real_company(str(ent_obj.get("nom") or etab_obj.get("libelleEnseigne") or ""))
    if not ft_comp:
        ft_comp = _extract_client_company_from_text(flat_check)
    if ft_comp:
        reqs["company"] = ft_comp
    ft_addr = str(etab_obj.get("adresse") or etab_obj.get("libelleAdresse") or "").strip()
    if ft_addr and re.search(r"\d", ft_addr):
        reqs["location"] = ft_addr[:120]

    # Prérequis structurés fournis directement par France Travail
    if not reqs.get("education") and isinstance(data.get("listeFormation"), list):
        edus = [f.get("libelleFormation") or f.get("libelle") or f.get("commentaire") for f in data["listeFormation"] if isinstance(f, dict)]
        edus = [e.strip() for e in edus if isinstance(e, str) and e.strip()]
        if edus:
            reqs["education"] = ", ".join(edus[:2])

    if isinstance(data.get("listeCompetence"), list):
        comps = [c.get("libelleCompetence") or c.get("libelle") for c in data["listeCompetence"] if isinstance(c, dict) and (c.get("libelleCompetence") or c.get("libelle"))]
        existing = [s.strip() for s in (reqs.get("skills_req") or "").split(",") if s.strip()]
        merged_sk = _normalize_skills_list(existing + comps)
        if merged_sk:
            reqs["skills_req"] = merged_sk

    if isinstance(data.get("listeLangues"), list) and data["listeLangues"]:
        langs_ft = []
        for lg in data["listeLangues"]:
            if not isinstance(lg, dict):
                continue
            lib = str(lg.get("libelle") or "").strip()
            if not lib:
                continue
            niv = str(lg.get("niveau") or "").strip()
            exig = str(lg.get("libelleExigence") or "").strip()
            ex_code = str(lg.get("exigence") or "").strip().upper()
            part = f"{lib} ({niv})" if niv else lib
            if ex_code == "E" or "exig" in exig.lower():
                part += " [exigé]"
            langs_ft.append(part)
        if langs_ft:
            existing_sk = [s.strip() for s in (reqs.get("skills_req") or "").split(",") if s.strip()]
            merged_lg = _normalize_skills_list(existing_sk + langs_ft)
            if merged_lg:
                reqs["skills_req"] = merged_lg

    if isinstance(data.get("listePermis"), list) and data["listePermis"]:
        permis = [
            (p.get("libellePermis") or p.get("libelle"))
            for p in data["listePermis"]
            if isinstance(p, dict)
            and (p.get("libellePermis") or p.get("libelle"))
            and str(p.get("exigence") or p.get("codeExigence") or "").strip().upper() != "S"
            and "souhait" not in str(p.get("libelleExigence") or p.get("libellePermis") or p.get("libelle") or "").lower()
        ]
        if permis:
            existing_cert = [c.strip() for c in (reqs.get("certifications") or "").split(",") if c.strip()]
            for p in permis:
                if p not in existing_cert:
                    existing_cert.append(str(p).strip())
            reqs["certifications"] = ", ".join(existing_cert[:4])

    exp_obj = data.get("experience") if isinstance(data.get("experience"), dict) else {}
    raw_exp_profil = data.get("experienceProfil")
    if isinstance(raw_exp_profil, dict):
        exp_label = raw_exp_profil.get("experience") or raw_exp_profil.get("libelle") or exp_obj.get("syntheseExperience") or ""
    else:
        exp_label = raw_exp_profil or exp_obj.get("syntheseExperience") or ""
    if not reqs.get("experience_req") and isinstance(exp_label, str) and exp_label.strip():
        reqs["experience_req"] = exp_label.strip()[:60]

    sal = str(data.get("salaire") or "").strip()
    if sal:
        sal_clean = re.sub(r"\.0\b", "", sal)
        reqs["rate"] = sal_clean[:80]
    if data.get("dateDerniereModification"):
        reqs["published"] = str(data["dateDerniereModification"])[:32]

    if contract_detector:
        synthese = str(data.get("syntheseContrat") or "")
        detected_c = contract_detector(title, f"{synthese} {flat_check[:2000]}", "")
        if detected_c:
            reqs["contract"] = detected_c
    return reqs


def _is_redirected_to_search(orig_url: str, final_url: str) -> bool:
    """Détecte si une fiche d'offre a redirigé vers une page liste/recherche générique."""
    if not final_url or final_url == orig_url:
        return False
    f = final_url.rstrip("/")
    return (
        ("/emplois/" in orig_url and "/emploi/recherche" in f)
        or ("/offres/recherche/detail/" in orig_url and "/detail/" not in f)
        or ("meteojob.com/jobs/" in orig_url and f.endswith("/jobs"))
        or ("welcometothejungle.com/" in orig_url and "/jobs/" in orig_url and "/jobs/" not in f)
        or ("crit-job.com/offres/" in orig_url and f.endswith("/offres"))
        or ("profilculture.com/annonce/" in orig_url and orig_url.endswith(".html") and not f.endswith(".html"))
        or ("indeed." in orig_url and "/viewjob" in orig_url and "/viewjob" not in f)
        or ("apec.fr/" in orig_url and "/detail-offre/" in orig_url and "/detail-offre/" not in f)
    )


def _fetch_wttj_details(org_slug: str, job_slug: str, title: str, http, headers: Optional[dict]) -> dict:
    api_url = f"https://api.welcometothejungle.com/api/v1/organizations/{org_slug}/jobs/{job_slug}"
    try:
        r = http.get(api_url, headers={"Accept": "application/json", **(headers or {})}, timeout=12)
    except requests.RequestException:
        return {}
    if r.status_code in (404, 410):
        return {"expired": True}
    if not r.ok:
        return {}
    try:
        job = (r.json() or {}).get("job") or {}
    except ValueError:
        return {}
    if not job:
        return {}
    if job.get("archived_at") or str(job.get("status") or "").lower() == "archived":
        return {"expired": True}

    def _clean(v) -> str:
        if not isinstance(v, str) or not v.strip():
            return ""
        s = BeautifulSoup(v, "html.parser").get_text("\n")
        return "\n".join(re.sub(r"\s+", " ", ln).strip() for ln in s.splitlines() if ln.strip())

    sections = []
    comp_desc = _clean(job.get("company_description"))
    if comp_desc:
        sections.append(f"À propos de l'entreprise :\n{comp_desc}")
    summ = _clean(job.get("summary"))
    if summ:
        sections.append(summ)
    desc = _clean(job.get("description"))
    if desc:
        sections.append(f"Descriptif du poste :\n{desc}")
    prof = _clean(job.get("profile"))
    if prof:
        sections.append(f"Profil recherché :\n{prof}")
    proc = _clean(job.get("recruitment_process"))
    if proc:
        sections.append(f"Processus de recrutement :\n{proc}")
    if isinstance(job.get("start_date"), str) and job["start_date"].strip():
        sections.append(f"Prise de poste : {job['start_date'].strip()[:10]}")
    benefits = job.get("benefits")
    if isinstance(benefits, list) and benefits:
        b_names = [
            (b.get("name") if isinstance(b, dict) else str(b)).strip()
            for b in benefits
            if (isinstance(b, dict) and b.get("name")) or (isinstance(b, str) and b.strip())
        ]
        if b_names:
            sections.append("Avantages :\n" + ", ".join(b_names[:15]))

    full_text = "\n\n".join(sections).strip()
    flat = re.sub(r"\s+", " ", full_text).strip()
    reqs = extract_requirements({"title": title, "details": flat[:12000]})
    reqs["details_snippet"] = full_text[:12000]

    office = job.get("office") if isinstance(job.get("office"), dict) else {}
    addr_parts = [str(office.get(k) or "").strip() for k in ("address", "zip_code", "city") if str(office.get(k) or "").strip()]
    if addr_parts:
        reqs["location"] = ", ".join(addr_parts)

    from sources.wttj import _wttj_format_rate
    rate_val = _wttj_format_rate(job.get("salary_min"), job.get("salary_max"), str(job.get("salary_period") or ""))
    if rate_val:
        reqs["rate"] = rate_val

    skills = job.get("skills")
    if isinstance(skills, list) and skills and not reqs.get("skills_req"):
        s_names = [(s.get("name") if isinstance(s, dict) else str(s)).strip() for s in skills]
        s_names = [x for x in s_names if x]
        if s_names:
            reqs["skills_req"] = ", ".join(s_names[:10])
    return reqs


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
    ft_match = re.search(r"candidat\.francetravail\.fr/offres/recherche/detail/([A-Za-z0-9]+)", url)
    if ft_match:
        ft_res = _fetch_france_travail_details(ft_match.group(1), url, title, http, headers, contract_detector)
        if ft_res:
            return ft_res
    wttj_match = re.search(r"welcometothejungle\.com/(?:[a-z]{2}/)?companies/([^/]+)/jobs/([^/?#]+)", url, re.I)
    if wttj_match:
        wttj_res = _fetch_wttj_details(wttj_match.group(1), wttj_match.group(2), title, http, headers)
        if wttj_res:
            return wttj_res
    li_m = re.search(r"linkedin\.com/jobs/view/(?:[^/?#]*-)?(\d{6,})", url, re.I) or re.search(r"currentJobId=(\d{6,})", url, re.I)
    if li_m:
        url = f"https://www.linkedin.com/jobs-guest/jobs/api/jobPosting/{li_m.group(1)}"
    td_m = re.search(r"talentdetection\.com/fr-fr/emplois/(\d+\.html)", url, re.I)
    if td_m:
        url = f"https://www.hellowork.com/fr-fr/emplois/{td_m.group(1)}"
    try:
        resp = http.get(url, headers=headers, timeout=15, allow_redirects=True)
    except requests.RequestException:
        resp = None
    if (resp is None or resp.status_code in (403, 429)) and session is None:
        try:
            from curl_cffi import requests as cffi_requests
            resp = cffi_requests.get(url, impersonate="chrome", timeout=15, allow_redirects=True)
        except Exception:
            pass
    if resp is None:
        return {}
    if resp.status_code in (404, 410):
        return {"expired": True}
    if not resp.ok:
        return {}
    final_url = (getattr(resp, "url", "") or "").lower()
    src_url = url.lower()
    if final_url and (
        "/offres/recherche" in final_url
        or "/emploi/recherche" in final_url
        or ("hellowork.com" in src_url and "/emplois/" in src_url and "/emplois/" not in final_url)
        or ("welcometothejungle.com" in src_url and "/jobs/" in src_url and "/jobs/" not in final_url)
        or (re.search(r"meteojob\.com/jobs/\d+", src_url) and not re.search(r"meteojob\.com/jobs/\d+", final_url))
    ):
        return {"expired": True}
    from sources.http import ensure_response_encoding
    ensure_response_encoding(resp)
    lower_html = resp.text[:4000].lower()
    if "security | glassdoor" in lower_html or "just a moment..." in lower_html or "cf-browser-verification" in lower_html:
        if session is None:
            try:
                from curl_cffi import requests as cffi_requests
                c_resp = cffi_requests.get(url, impersonate="chrome", timeout=15, allow_redirects=True)
                if c_resp is not None and c_resp.ok:
                    ensure_response_encoding(c_resp)
                    c_low = c_resp.text[:4000].lower()
                    if "security | glassdoor" not in c_low and "just a moment..." not in c_low and "cf-browser-verification" not in c_low:
                        resp = c_resp
                        lower_html = c_low
            except Exception:
                pass
    if "security | glassdoor" in lower_html or "just a moment..." in lower_html or "cf-browser-verification" in lower_html:
        return {}
    soup = BeautifulSoup(resp.text, "html.parser")
    job_ld = _extract_jsonld_job(soup)
    header_hint = ""
    h1_el = soup.find("h1")
    if h1_el and h1_el.parent:
        header_hint = re.sub(r"\s+", " ", h1_el.parent.get_text(" ", strip=True))[:400]
    valid_through = str(job_ld.get("validThrough") or "").strip()[:10]
    today_iso = datetime.now().strftime("%Y-%m-%d")
    if re.match(r"^\d{4}-\d{2}-\d{2}$", valid_through) and valid_through < today_iso:
        return {"expired": True}
    for tag in soup(["script", "style", "noscript", "svg", "nav", "header", "footer", "figure", "img"]):
        tag.decompose()
    for cookie_el in soup.select("[id*='cookie' i], [class*='cookie' i], [id*='didomi' i], [class*='didomi' i], [id*='axeptio' i], [class*='axeptio' i], [id*='onetrust' i], [class*='onetrust' i], [id*='cookiebot' i], [id*='tarteaucitron' i], [aria-label*='cookie' i]"):
        cookie_el.decompose()
    raw_visible_check = re.sub(r"\s+", " ", soup.get_text(" ", strip=True))[:4000]
    if EXPIRED_OFFER_RE.search(raw_visible_check) or is_offer_deadline_passed(raw_visible_check):
        return {"expired": True}
    for gal in soup.select("[data-gallery-target]"):
        gal.decompose()

    if "jobleads.com" in url.lower():
        nuxt_el = soup.select_one("#__NUXT_DATA__")
        if nuxt_el and nuxt_el.string:
            try:
                from sources.regional_boards import _decode_nuxt_data, _format_jobleads_rate
                root = _decode_nuxt_data(json.loads(nuxt_el.string), 0)
                j = ((root.get("pinia") or {}).get("job-store") or {}).get("job") or {}
                jl_desc = _clean_html_description(j.get("description") or "")
                if jl_desc and len(jl_desc) >= 40:
                    reqs = extract_requirements({"title": title or (j.get("title") or ""), "details": jl_desc[:12000]})
                    reqs["details_snippet"] = jl_desc[:12000]
                    if j.get("company"):
                        reqs["company"] = _clean_real_company(str(j["company"]))
                    jl_rate = _format_jobleads_rate(j)
                    if jl_rate and not reqs.get("rate"):
                        reqs["rate"] = jl_rate
                    pc = str(j.get("postalCode") or "").strip()
                    loc_name = str(j.get("location") or "").strip()
                    if pc or loc_name:
                        reqs["location"] = " ".join(p for p in (pc, loc_name) if p).strip()
                    return reqs
            except Exception:
                pass

    ld_parts = []
    if job_ld.get("description"):
        ld_parts.append(_clean_html_description(job_ld.get("description") or ""))
    if isinstance(job_ld.get("qualifications"), str) and job_ld.get("qualifications").strip():
        qual_txt = _clean_html_description(job_ld["qualifications"])
        if qual_txt and qual_txt not in (ld_parts[0] if ld_parts else ""):
            ld_parts.append("Profil recherché :\n" + qual_txt)
    ld_desc = "\n\n".join(p for p in ld_parts if p).strip()
    site_container = (
        soup.select_one(".seven.columns.offset-by-one") if "404works.com" in url else None
    )
    container = (
        site_container
        or soup.select_one("[itemprop='description']")
        or soup.select_one(".project-description")
        or soup.select_one(".show-more-less-html__markup")
        or soup.select_one(".description__text")
        or soup.select_one("[data-truncate-text-target='content']")
        or soup.select_one("[data-cy='jobDescription']")
        or soup.select_one("#jobDescriptionText")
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
    flat_dom_check = re.sub(r"\s+", " ", dom_text).strip()
    if EXPIRED_OFFER_RE.search(flat_dom_check[:4000]):
        return {"expired": True}
    text = ld_desc if len(ld_desc) >= 120 else (dom_text or ld_desc)
    flat_check = re.sub(r"\s+", " ", text).strip()
    if EXPIRED_OFFER_RE.search(flat_check[:4000]):
        return {"expired": True}
    if len(flat_check) < 40:
        return {}

    hw_alert_re = re.compile(
        r"Cr[eé]ez\s+votre\s+compte\s+Hellowork\s+et\s+activez\s+votre\s+alerte[\s\S]*?(?:Stage\s+de\s+lyc[eé]e(?:\s+Postuler)?|Postuler)\b",
        re.IGNORECASE,
    )
    text = re.sub(r"\n{3,}", "\n\n", hw_alert_re.sub("", text)).strip()
    flat_check = re.sub(r"\s{2,}", " ", hw_alert_re.sub(" ", flat_check)).strip()
    reqs = extract_requirements({"title": title, "details": flat_check[:12000]})
    reqs["details_snippet"] = text[:12000]

    hiring_org = job_ld.get("hiringOrganization")
    ld_comp = ""
    ld_logo = ""
    if isinstance(hiring_org, dict):
        ld_comp = _clean_real_company(str(hiring_org.get("name") or ""))
        raw_logo = hiring_org.get("logo")
        if isinstance(raw_logo, dict):
            raw_logo = raw_logo.get("url") or raw_logo.get("contentUrl")
        if isinstance(raw_logo, str) and raw_logo.strip():
            from urllib.parse import urljoin
            cand_logo = urljoin(url, raw_logo.strip())
            if not re.search(r"plany\.fr/logo\.png", cand_logo, re.I):
                ld_logo = cand_logo
    elif isinstance(hiring_org, str):
        ld_comp = _clean_real_company(hiring_org)
    if not ld_logo and "plany.jobs" in url.lower():
        plany_img = soup.select_one("img[src*='api.plany.jobs/agencies/']")
        if plany_img and plany_img.get("src"):
            ld_logo = str(plany_img.get("src") or "").strip()
    if not ld_comp:
        page_title = soup.title.get_text(" ", strip=True) if soup.title else ""
        recrut_m = re.search(r"Recrutement\s+par\s+([^|\-–]{2,60}?)\s*(?:\||$)", page_title, re.I)
        if recrut_m:
            ld_comp = _clean_real_company(recrut_m.group(1))
        if not ld_comp and "hellowork.com" in url.lower():
            hw_comp_m = re.search(r'"Nom-Entreprise"\s*:\s*"([^"]{2,60})"', resp.text[:40000])
            if hw_comp_m:
                ld_comp = _clean_real_company(hw_comp_m.group(1).replace("-", " ").title())
    real_comp = ld_comp or _extract_client_company_from_text(flat_check)
    if real_comp:
        reqs["company"] = real_comp
    if ld_logo:
        reqs["logo_url"] = ld_logo

    emp_type = str(job_ld.get("employmentType") or "")
    if contract_detector:
        detected_c = contract_detector(title, f"{emp_type} {flat_check[:3000]}", "")
        if detected_c:
            reqs["contract"] = detected_c
    if job_ld.get("datePosted"):
        reqs["published"] = str(job_ld["datePosted"])[:32]
    if str(job_ld.get("jobLocationType") or "").upper() == "TELECOMMUTE":
        reqs["remote"] = "full"

    jloc = job_ld.get("jobLocation")
    if isinstance(jloc, list) and jloc:
        jloc = jloc[0]
    if isinstance(jloc, dict):
        addr = jloc.get("address")
        if isinstance(addr, dict):
            street = str(addr.get("streetAddress") or "").strip()
            postal = str(addr.get("postalCode") or "").strip()
            locality = str(addr.get("addressLocality") or "").strip()
            if street and re.search(r"\d", street):
                from core.geo import normalize_french_address
                reqs["location"] = normalize_french_address(" ".join(p for p in (street, postal, locality) if p).strip())[:140]
            elif postal or locality:
                reqs["location"] = " ".join(p for p in (postal, locality) if p).strip()[:140]

    ld_skills = job_ld.get("skills")
    if ld_skills and not reqs.get("skills_req"):
        if isinstance(ld_skills, list):
            clean_sk = [str(s).strip() for s in ld_skills if isinstance(s, str) and s.strip()]
            if clean_sk:
                reqs["skills_req"] = ", ".join(clean_sk[:8])
        elif isinstance(ld_skills, str) and ld_skills.strip():
            reqs["skills_req"] = ld_skills.strip()[:200]

    ld_org = job_ld.get("hiringOrganization")
    if isinstance(ld_org, dict):
        raw_ld_logo = ld_org.get("logo")
        if isinstance(raw_ld_logo, dict):
            raw_ld_logo = raw_ld_logo.get("url") or raw_ld_logo.get("contentUrl")
        if isinstance(raw_ld_logo, str) and raw_ld_logo.startswith("http"):
            reqs["logo_url"] = raw_ld_logo.strip()

    ld_exp = job_ld.get("experienceRequirements")
    if ld_exp and not reqs.get("experience_req"):
        if isinstance(ld_exp, dict):
            months = ld_exp.get("monthsOfExperience")
            if isinstance(months, (int, float)):
                if months <= 0:
                    reqs["experience_req"] = "Débutant accepté"
                elif months < 12:
                    reqs["experience_req"] = f"{round(months)} mois d'exp."
                elif months < 18:
                    reqs["experience_req"] = "1+ an d'exp."
                else:
                    reqs["experience_req"] = f"{round(months / 12)}+ ans d'exp."
        elif isinstance(ld_exp, str):
            exp_low = ld_exp.strip().lower()
            if "no requirement" in exp_low or "aucun" in exp_low or "débutant" in exp_low:
                reqs["experience_req"] = "Débutant accepté"
            elif (ym := re.search(r"(\d+)\s*(?:year|an)", exp_low)):
                yrs = int(ym.group(1))
                reqs["experience_req"] = "1+ an d'exp." if yrs == 1 else f"{yrs}+ ans d'exp."
            elif (mm := re.search(r"(\d+)\s*(?:month|mois)", exp_low)):
                reqs["experience_req"] = f"{mm.group(1)} mois d'exp."

    for sal_candidate in (job_ld.get("baseSalary"), job_ld.get("estimatedSalary")):
        base_sal = sal_candidate[0] if isinstance(sal_candidate, list) and sal_candidate else sal_candidate
        if isinstance(base_sal, dict):
            val = base_sal.get("value") or {}
            if isinstance(val, dict) and (val.get("minValue") or val.get("value")):
                lo = val.get("minValue") or val.get("value")
                hi = val.get("maxValue")
                unit = str(val.get("unitText") or "").upper()
                unit_lbl = {"MONTH": "/mois", "YEAR": "/an", "DAY": "/jour", "HOUR": "/h"}.get(unit, "")
                reqs["rate"] = f"{lo}–{hi} € {unit_lbl}".strip() if hi and hi != lo else f"{lo} € {unit_lbl}".strip()
                break

    edu_ld = job_ld.get("educationRequirements")
    if edu_ld and not reqs.get("education"):
        edu_items = edu_ld if isinstance(edu_ld, list) else [edu_ld]
        edu_map = {
            "bachelor": "Bac+3",
            "master": "Bac+5",
            "associate": "Bac+2",
            "high school": "Bac",
            "professional": "CAP/BEP",
        }
        found_edu = []
        for item in edu_items:
            cat = str(item.get("credentialCategory") if isinstance(item, dict) else item or "").lower()
            for k, lbl in edu_map.items():
                if k in cat and lbl not in found_edu:
                    found_edu.append(lbl)
        if found_edu:
            reqs["education"] = ", ".join(found_edu[:2])

    from sources.http import extract_rate_from_text, normalize_rate

    if reqs.get("rate"):
        reqs["rate"] = normalize_rate(reqs["rate"], f"{header_hint} {flat_check[:2500]}") or reqs["rate"]
    if not reqs.get("rate"):
        extracted_rate = extract_rate_from_text(f"{header_hint}\n{flat_check[:4500]}")
        if extracted_rate:
            reqs["rate"] = extracted_rate

    emp_type = str(job_ld.get("employmentType") or "").upper()
    if emp_type == "CONTRACTOR":
        reqs["contract"] = "independant"
    else:
        detector = contract_detector
        if detector is None:
            try:
                from sources.http import detect_contract as detector
            except Exception:
                detector = None
        if detector and (header_hint or emp_type or flat_check):
            detected_c = detector(title, f"{emp_type} {header_hint} {flat_check[:2500]}", "")
            if detected_c and detected_c != "cdi":
                reqs["contract"] = detected_c
    return reqs
