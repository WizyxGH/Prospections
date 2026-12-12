"""Envoi des alertes par e-mail via l'API Resend (même mécanique que Maïoun)."""
import html
import os
from typing import Dict, List

import requests

RESEND_API_URL = "https://api.resend.com/emails"
DEFAULT_SITE_URL = "https://work.wizyx.me/"


def mailer_configured() -> bool:
    return bool((os.getenv("EMAIL_API_KEY") or "").strip() and (os.getenv("EMAIL_FROM") or "").strip())


def send_email(to: str, subject: str, html_body: str, text_body: str) -> Dict[str, object]:
    """Envoie un e-mail transactionnel via Resend."""
    api_key = (os.getenv("EMAIL_API_KEY") or "").strip()
    email_from = (os.getenv("EMAIL_FROM") or "").strip()
    recipient = (to or "").strip()
    if not api_key or not email_from:
        return {"sent": False, "error": "EMAIL_API_KEY et EMAIL_FROM requis."}
    if not recipient:
        return {"sent": False, "error": "Adresse e-mail destinataire manquante."}

    resp = requests.post(
        RESEND_API_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json={
            "from": email_from,
            "to": [recipient],
            "subject": subject,
            "html": html_body,
            "text": text_body,
        },
        timeout=15,
    )
    if not resp.ok:
        return {"sent": False, "error": f"Resend HTTP {resp.status_code}: {resp.text[:300]}"}
    data = resp.json() if resp.content else {}
    return {"sent": True, "id": data.get("id", "")}


def _offer_link(radar_url: str, o: dict, title: str) -> str:
    from urllib.parse import quote_plus
    base = radar_url.rstrip("/")
    oid = o.get("id")
    if oid:
        return f"{base}/offer?id={oid}"
    offer_url = str(o.get("url") or "").strip()
    if offer_url:
        return f"{base}/offer?url={quote_plus(offer_url)}"
    return f"{base}/?q={quote_plus(title)}"


def send_new_offers_email(to: str, offers: List[dict], site_url: str = "", alert_name: str = "") -> Dict[str, object]:
    """Envoie un récapitulatif HTML + texte des nouvelles offres correspondant aux alertes."""
    if not offers:
        return {"sent": False, "error": "Aucune offre à envoyer."}

    radar_url = (site_url or os.getenv("SITE_URL") or DEFAULT_SITE_URL).strip() or DEFAULT_SITE_URL
    sorted_offers = sorted(offers, key=lambda o: float(o.get("score") or 0), reverse=True)
    shown = sorted_offers[:25]
    count = len(sorted_offers)
    clean_alert = (alert_name or "").strip()
    if clean_alert:
        subject = f"{count} annonce{'s' if count > 1 else ''} trouvée{'s' if count > 1 else ''} pour {clean_alert}"
    else:
        subject = f"Prospections · {count} nouvelle{'s' if count > 1 else ''} annonce{'s' if count > 1 else ''}"

    text_lines = [
        f"{count} nouvelle(s) annonce(s) correspondent à vos alertes :",
        "",
    ]
    html_items = []
    for o in shown:
        title = str(o.get("title") or "Annonce")
        company = str(o.get("company") or "Entreprise")
        location = str(o.get("location") or o.get("city") or "France")
        contract = str(o.get("contract") or "").upper()
        rate = str(o.get("rate") or "").strip()
        score = o.get("score")
        url = _offer_link(radar_url, o, title)

        meta_parts = [p for p in [company, location, contract, rate, f"Score {score}" if score is not None else ""] if p]
        meta_txt = " · ".join(meta_parts)
        text_lines.append(f"- {title} ({meta_txt}) : {url}")
        html_items.append(
            f'<li style="margin-bottom:12px;">'
            f'<a href="{html.escape(url)}" style="font-weight:600;color:#1d4ed8;text-decoration:none;">'
            f'{html.escape(title)}</a>'
            f'<div style="font-size:13px;color:#475569;margin-top:2px;">{html.escape(meta_txt)}</div>'
            f'</li>'
        )

    if count > len(shown):
        extra = count - len(shown)
        text_lines.append(f"\n… et {extra} autre(s) annonce(s) sur Radar : {radar_url}")
        extra_html = f'<p style="font-size:13px;color:#475569;">… et {extra} autre(s) annonce(s) dans l\'application.</p>'
    else:
        extra_html = ""

    text_lines.append(f"\nOuvrir Prospections : {radar_url}")
    html_body = (
        '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;">'
        f'<h2 style="font-size:18px;margin-bottom:8px;">{count} nouvelle{"s" if count > 1 else ""} annonce{"s" if count > 1 else ""}</h2>'
        '<p style="font-size:14px;color:#334155;margin-top:0;">Voici les offres détectées lors de la dernière collecte automatique :</p>'
        f'<ul style="padding-left:18px;margin:16px 0;">{"".join(html_items)}</ul>'
        f'{extra_html}'
        f'<p style="margin-top:20px;"><a href="{html.escape(radar_url)}" '
        'style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-size:14px;">'
        'Ouvrir Prospections</a></p>'
        '</div>'
    )
    return send_email(to=to, subject=subject, html_body=html_body, text_body="\n".join(text_lines))


def send_expired_favorites_email(to: str, offers: List[dict], site_url: str = "") -> Dict[str, object]:
    """Envoie un e-mail prévenant que des offres enregistrées en favoris ne sont plus disponibles."""
    if not offers:
        return {"sent": False, "error": "Aucune offre expirée à signaler."}

    radar_url = (site_url or os.getenv("SITE_URL") or DEFAULT_SITE_URL).strip() or DEFAULT_SITE_URL
    count = len(offers)
    shown = offers[:25]
    subject = (
        f"Prospections · {count} annonce{'s' if count > 1 else ''} en favori "
        f"n'est plus disponible" if count == 1 else
        f"Prospections · {count} annonces en favori ne sont plus disponibles"
    )
    text_lines = [
        f"{count} annonce(s) enregistrée(s) en favoris ont expiré :",
        "",
    ]
    html_items = []
    for o in shown:
        title = str(o.get("title") or "Annonce")
        company = str(o.get("company") or "Entreprise")
        location = str(o.get("location") or o.get("city") or "France")
        contract = str(o.get("contract") or "").upper()
        url = _offer_link(radar_url, o, title)
        meta_txt = " · ".join(p for p in [company, location, contract] if p)
        text_lines.append(f"- {title} ({meta_txt}) : {url}")
        html_items.append(
            f'<li style="margin-bottom:12px;">'
            f'<a href="{html.escape(url)}" style="font-weight:600;color:#b91c1c;text-decoration:none;">'
            f'{html.escape(title)}</a>'
            f'<div style="font-size:13px;color:#475569;margin-top:2px;">{html.escape(meta_txt)}</div>'
            f'</li>'
        )

    text_lines.append(f"\nOuvrir Prospections : {radar_url}")
    html_body = (
        '<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;margin:0 auto;color:#0f172a;">'
        f'<h2 style="font-size:18px;margin-bottom:8px;">{count} favori{"s" if count > 1 else ""} expiré{"s" if count > 1 else ""}</h2>'
        '<p style="font-size:14px;color:#334155;margin-top:0;">Les annonces suivantes ne sont plus disponibles en ligne :</p>'
        f'<ul style="padding-left:18px;margin:16px 0;">{"".join(html_items)}</ul>'
        f'<p style="margin-top:20px;"><a href="{html.escape(radar_url)}" '
        'style="display:inline-block;background:#0f172a;color:#fff;padding:10px 16px;border-radius:6px;text-decoration:none;font-size:14px;">'
        'Voir mes favoris</a></p>'
        '</div>'
    )
    return send_email(to=to, subject=subject, html_body=html_body, text_body="\n".join(text_lines))


def dispatch_alerts_for_all_users(conn, offers: List[dict], site_url: str = "") -> List[Dict[str, object]]:
    """Évalue et envoie les alertes e-mail indépendamment pour chaque utilisateur actif."""
    from core import push_alerts, users

    results: List[Dict[str, object]] = []
    if not offers:
        return results

    for account in users.get_all_active_user_alerts(conn):
        email = (account.get("email") or "").strip()
        alerts = account.get("alerts") or []
        if not email or "@" not in email or email.endswith(".local") or not alerts:
            continue
        states = users.get_user_offer_states(conn, account["user_id"])
        # Exclure les offres déjà écartées/archivées par cet utilisateur précis
        eligible = [
            o for o in offers
            if (states.get(o.get("url") or "", {}).get("status") or "nouveau") not in ("rejeté", "refusé", "archivé", "expiré")
        ]
        matched = push_alerts.filter_offers_python(eligible, alerts)
        if not matched:
            continue
        alert_names = ", ".join(a.get("name") or a.get("query") or "Alerte" for a in alerts[:2] if (a.get("name") or a.get("query")))
        res = send_new_offers_email(to=email, offers=matched, site_url=site_url, alert_name=alert_names)
        results.append({"user_id": account["user_id"], "email": email, "matched": len(matched), **res})
    return results
