"""Local Web Push subscriptions and VAPID delivery."""
import base64
import json
import os
import threading
from pathlib import Path
from urllib.parse import urlparse

import storage

DATA_DIR = storage.DATA_DIR
PRIVATE_KEY_FILE = DATA_DIR / "web_push_private.pem"
SUBSCRIPTIONS_FILE = DATA_DIR / "web_push_subscriptions.json"
_key_lock = threading.Lock()
_ALLOWED_ENDPOINT_SUFFIXES = (
    ".googleapis.com",
    ".push.services.mozilla.com",
    ".push.apple.com",
    ".notify.windows.com",
)


def _vapid():
    from py_vapid import Vapid

    env_pem = (os.getenv("VAPID_PRIVATE_KEY") or "").strip()
    if env_pem:
        return Vapid.from_pem(env_pem.replace("\\n", "\n").encode("utf-8"))

    with _key_lock:
        if PRIVATE_KEY_FILE.exists():
            return Vapid.from_file(str(PRIVATE_KEY_FILE))
        cloud_pem = storage.get_app_state("vapid_private_pem", "")
        if isinstance(cloud_pem, str) and "BEGIN " in cloud_pem:
            return Vapid.from_pem(cloud_pem.encode("utf-8"))
        vapid = Vapid()
        vapid.generate_keys()
        pem_bytes = vapid.private_pem()
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        temporary_file = PRIVATE_KEY_FILE.with_suffix(".pem.tmp")
        temporary_file.write_bytes(pem_bytes)
        temporary_file.replace(PRIVATE_KEY_FILE)
        storage.set_app_state("vapid_private_pem", pem_bytes.decode("utf-8"))
        return vapid


def get_public_key() -> str:
    from cryptography.hazmat.primitives import serialization

    public_key = _vapid().public_key.public_bytes(
        serialization.Encoding.X962,
        serialization.PublicFormat.UncompressedPoint,
    )
    return base64.urlsafe_b64encode(public_key).decode("ascii").rstrip("=")


def _validate_endpoint(endpoint: object) -> str:
    if not isinstance(endpoint, str):
        raise ValueError("Endpoint push invalide.")
    parsed = urlparse(endpoint)
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or not any(parsed.hostname.lower().endswith(suffix) for suffix in _ALLOWED_ENDPOINT_SUFFIXES)
    ):
        raise ValueError("Le fournisseur push de cet abonnement n'est pas pris en charge.")
    return endpoint


def save_subscription(subscription: object) -> None:
    if not isinstance(subscription, dict):
        raise ValueError("Abonnement push invalide.")
    endpoint = _validate_endpoint(subscription.get("endpoint"))
    keys = subscription.get("keys")
    if not isinstance(keys, dict) or not all(
        isinstance(keys.get(name), str) and keys[name] for name in ("p256dh", "auth")
    ):
        raise ValueError("Clés de l'abonnement push manquantes.")

    subscriptions = _load_subscriptions()
    subscriptions = [item for item in subscriptions if item.get("endpoint") != endpoint]
    subscriptions.append({"endpoint": endpoint, "keys": {"p256dh": keys["p256dh"], "auth": keys["auth"]}})
    _save_subscriptions(subscriptions)


def remove_subscription(endpoint: object) -> bool:
    endpoint = _validate_endpoint(endpoint)
    subscriptions = _load_subscriptions()
    remaining = [item for item in subscriptions if item.get("endpoint") != endpoint]
    if len(remaining) == len(subscriptions):
        return False
    _save_subscriptions(remaining)
    return True


def send_notification(payload: dict) -> dict:
    from pywebpush import WebPushException, webpush

    subscriptions = _load_subscriptions()
    if not subscriptions:
        return {"sent": 0, "expired": 0, "failed": 0}

    import tempfile

    vapid = _vapid()
    env_pem = (os.getenv("VAPID_PRIVATE_KEY") or "").strip()
    temp_pem_path = ""
    if env_pem or not PRIVATE_KEY_FILE.exists():
        tmp = tempfile.NamedTemporaryFile(mode="wb", suffix=".pem", delete=False)
        try:
            tmp.write(vapid.private_pem())
        finally:
            tmp.close()
        temp_pem_path = tmp.name
        private_key = temp_pem_path
    else:
        private_key = str(PRIVATE_KEY_FILE)
    vapid_subject = (os.getenv("VAPID_SUBJECT") or "mailto:notifications@wizyx.me").strip()
    sent = expired = failed = 0
    errors = []
    remaining = []
    try:
        for subscription in subscriptions:
            try:
                webpush(
                    subscription_info=subscription,
                    data=json.dumps(payload, ensure_ascii=False),
                    vapid_private_key=private_key,
                    vapid_claims={"sub": vapid_subject},
                )
                sent += 1
                remaining.append(subscription)
            except WebPushException as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                if status in (401, 403, 404, 410):
                    expired += 1
                    if status in (401, 403):
                        failed += 1
                        errors.append(f"WebPushException (HTTP {status} - abonnement réinitialisé)")
                else:
                    failed += 1
                    errors.append(f"WebPushException (HTTP {status or 'inconnu'})")
                    remaining.append(subscription)
            except Exception as exc:
                failed += 1
                errors.append(f"{type(exc).__name__}: {exc}")
                remaining.append(subscription)
    finally:
        if temp_pem_path:
            try:
                os.unlink(temp_pem_path)
            except OSError:
                pass

    if expired:
        _save_subscriptions(remaining)
    return {"sent": sent, "expired": expired, "failed": failed, "errors": errors}


def _load_subscriptions() -> list:
    if storage.is_turso_enabled():
        cloud = storage.get_app_state("push_subscriptions", [])
        return cloud if isinstance(cloud, list) else []
    if not SUBSCRIPTIONS_FILE.exists():
        return []
    data = json.loads(SUBSCRIPTIONS_FILE.read_text(encoding="utf-8"))
    if not isinstance(data, list):
        raise ValueError("Le fichier des abonnements push est invalide.")
    return data


def _save_subscriptions(subscriptions: list) -> None:
    if storage.is_turso_enabled():
        storage.set_app_state("push_subscriptions", subscriptions)
        return
    SUBSCRIPTIONS_FILE.parent.mkdir(parents=True, exist_ok=True)
    temporary_file = SUBSCRIPTIONS_FILE.with_suffix(".json.tmp")
    temporary_file.write_text(
        json.dumps(subscriptions, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    temporary_file.replace(SUBSCRIPTIONS_FILE)
