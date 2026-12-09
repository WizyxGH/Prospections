"""Gestion multi-utilisateurs (comptes, e-mails, alertes dédiées et statut consultée/suivi par utilisateur)."""
import json
from datetime import datetime
from typing import Any, Dict, List, Optional


def ensure_users_tables(conn) -> None:
    """Crée les tables multi-utilisateurs si absentes et amorce le compte principal depuis app_state."""
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            name TEXT DEFAULT '',
            active INTEGER DEFAULT 1,
            profile_json TEXT DEFAULT '{}',
            notifications_json TEXT DEFAULT '{}',
            created_at TEXT DEFAULT '',
            updated_at TEXT DEFAULT ''
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS user_alerts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT DEFAULT '',
            criteria_json TEXT NOT NULL,
            active INTEGER DEFAULT 1,
            last_sent_at TEXT DEFAULT '',
            created_at TEXT DEFAULT '',
            updated_at TEXT DEFAULT ''
        )
        """
    )
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS user_offer_states (
            user_id INTEGER NOT NULL,
            offer_url TEXT NOT NULL,
            status TEXT DEFAULT 'nouveau',
            viewed INTEGER DEFAULT 0,
            viewed_at TEXT DEFAULT '',
            dismissed_reason TEXT DEFAULT '',
            dismissed_detail TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            updated_at TEXT DEFAULT '',
            PRIMARY KEY (user_id, offer_url)
        )
        """
    )
    conn.execute("CREATE INDEX IF NOT EXISTS idx_user_alerts_user ON user_alerts(user_id)")
    conn.execute("CREATE INDEX IF NOT EXISTS idx_user_offer_states_user ON user_offer_states(user_id, status)")
    conn.commit()
    ensure_primary_user(conn)


def _read_app_state_json(conn, key: str, default: Any) -> Any:
    try:
        row = conn.execute("SELECT value FROM app_state WHERE key = ?", (key,)).fetchone()
        if row and row[0]:
            return json.loads(row[0])
    except Exception:
        pass
    return default


def ensure_primary_user(conn) -> int:
    """Garantit l'existence d'un utilisateur principal (id=1) en migrant l'état mono-utilisateur si besoin."""
    existing = conn.execute("SELECT id FROM users ORDER BY id ASC LIMIT 1").fetchone()
    if existing:
        return int(existing[0])

    now = datetime.now().isoformat(timespec="seconds")
    settings = _read_app_state_json(conn, "user_settings", {})
    if not isinstance(settings, dict):
        settings = {}
    notif = settings.get("notifications") if isinstance(settings.get("notifications"), dict) else {}
    email = str(notif.get("email_to") or "default@prospections.local").strip().lower()
    profile = settings.get("profile") if isinstance(settings.get("profile"), dict) else {}

    conn.execute(
        """
        INSERT INTO users (id, email, name, active, profile_json, notifications_json, created_at, updated_at)
        VALUES (1, ?, ?, 1, ?, ?, ?, ?)
        """,
        (
            email,
            str(profile.get("name") or "Principal"),
            json.dumps(profile, ensure_ascii=False),
            json.dumps(notif, ensure_ascii=False),
            now,
            now,
        ),
    )

    # Migrer les alertes existantes de user_settings -> user_alerts
    raw_alerts = settings.get("alerts")
    if isinstance(raw_alerts, list):
        for al in raw_alerts:
            if not isinstance(al, dict):
                continue
            conn.execute(
                """
                INSERT INTO user_alerts (user_id, name, criteria_json, active, created_at, updated_at)
                VALUES (1, ?, ?, ?, ?, ?)
                """,
                (
                    str(al.get("name") or al.get("query") or "Alerte").strip(),
                    json.dumps(al, ensure_ascii=False),
                    1 if al.get("active", True) else 0,
                    now,
                    now,
                ),
            )

    # Migrer les offres consultées existantes de app_state -> user_offer_states
    viewed_urls = _read_app_state_json(conn, "viewed_offers", [])
    if isinstance(viewed_urls, list):
        for u in viewed_urls:
            if isinstance(u, str) and u.strip():
                conn.execute(
                    """
                    INSERT OR IGNORE INTO user_offer_states (user_id, offer_url, status, viewed, viewed_at, updated_at)
                    VALUES (1, ?, 'nouveau', 1, ?, ?)
                    """,
                    (u.strip(), now, now),
                )

    conn.commit()
    return 1


def resolve_user_id(conn, headers=None, params: Optional[dict] = None) -> int:
    """Résout l'utilisateur courant via X-User-Id / X-User-Email / query params, sinon utilisateur principal (1)."""
    ensure_users_tables(conn)
    params = params or {}
    uid_raw = (headers.get("X-User-Id") if headers else None) or params.get("user_id")
    if uid_raw is not None and str(uid_raw).strip().isdigit():
        uid = int(str(uid_raw).strip())
        row = conn.execute("SELECT id FROM users WHERE id = ? AND active = 1", (uid,)).fetchone()
        if row:
            return int(row[0])

    email_raw = (headers.get("X-User-Email") if headers else None) or params.get("user_email")
    if email_raw and str(email_raw).strip():
        row = conn.execute(
            "SELECT id FROM users WHERE LOWER(email) = LOWER(?) AND active = 1",
            (str(email_raw).strip(),),
        ).fetchone()
        if row:
            return int(row[0])

    return ensure_primary_user(conn)


def _row_to_user(row) -> dict:
    d = dict(row)
    for field, out_key in (("profile_json", "profile"), ("notifications_json", "notifications")):
        try:
            d[out_key] = json.loads(d.pop(field) or "{}")
        except Exception:
            d[out_key] = {}
    d["active"] = bool(d.get("active", 1))
    return d


def list_users(conn, include_inactive: bool = False) -> List[dict]:
    ensure_users_tables(conn)
    sql = "SELECT * FROM users" + ("" if include_inactive else " WHERE active = 1") + " ORDER BY id ASC"
    return [_row_to_user(r) for r in conn.execute(sql).fetchall()]


def upsert_user(conn, email: str, name: str = "", profile: Optional[dict] = None, notifications: Optional[dict] = None) -> dict:
    ensure_users_tables(conn)
    clean_email = (email or "").strip().lower()
    if not clean_email or "@" not in clean_email:
        raise ValueError("Adresse e-mail invalide")
    now = datetime.now().isoformat(timespec="seconds")
    existing = conn.execute("SELECT * FROM users WHERE LOWER(email) = LOWER(?)", (clean_email,)).fetchone()
    if existing:
        cur = _row_to_user(existing)
        new_name = name.strip() if name else cur.get("name", "")
        new_prof = {**cur.get("profile", {}), **(profile or {})}
        new_notif = {**cur.get("notifications", {}), **(notifications or {})}
        new_notif.setdefault("email_to", clean_email)
        conn.execute(
            """
            UPDATE users SET name = ?, active = 1, profile_json = ?, notifications_json = ?, updated_at = ?
            WHERE id = ?
            """,
            (new_name, json.dumps(new_prof, ensure_ascii=False), json.dumps(new_notif, ensure_ascii=False), now, cur["id"]),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM users WHERE id = ?", (cur["id"],)).fetchone()
        return _row_to_user(row)

    notif_obj = dict(notifications or {})
    notif_obj.setdefault("email_to", clean_email)
    cur = conn.execute(
        """
        INSERT INTO users (email, name, active, profile_json, notifications_json, created_at, updated_at)
        VALUES (?, ?, 1, ?, ?, ?, ?)
        """,
        (
            clean_email,
            (name or clean_email.split("@")[0]).strip(),
            json.dumps(profile or {}, ensure_ascii=False),
            json.dumps(notif_obj, ensure_ascii=False),
            now,
            now,
        ),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone()
    return _row_to_user(row)


def update_user(conn, user_id: int, *, email: Optional[str] = None, name: Optional[str] = None, active: Optional[bool] = None, profile: Optional[dict] = None, notifications: Optional[dict] = None) -> Optional[dict]:
    ensure_users_tables(conn)
    row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not row:
        return None
    cur = _row_to_user(row)
    now = datetime.now().isoformat(timespec="seconds")
    new_email = (email.strip().lower() if email and "@" in email else cur["email"])
    new_name = (name.strip() if name is not None else cur.get("name", ""))
    new_active = (1 if active else 0) if active is not None else (1 if cur.get("active", True) else 0)
    new_prof = {**cur.get("profile", {}), **profile} if isinstance(profile, dict) else cur.get("profile", {})
    new_notif = {**cur.get("notifications", {}), **notifications} if isinstance(notifications, dict) else cur.get("notifications", {})
    conn.execute(
        """
        UPDATE users SET email = ?, name = ?, active = ?, profile_json = ?, notifications_json = ?, updated_at = ?
        WHERE id = ?
        """,
        (new_email, new_name, new_active, json.dumps(new_prof, ensure_ascii=False), json.dumps(new_notif, ensure_ascii=False), now, user_id),
    )
    conn.commit()
    updated = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    return _row_to_user(updated)


def get_user_alerts(conn, user_id: int) -> List[dict]:
    ensure_users_tables(conn)
    rows = conn.execute("SELECT * FROM user_alerts WHERE user_id = ? ORDER BY id ASC", (user_id,)).fetchall()
    out: List[dict] = []
    for r in rows:
        try:
            crit = json.loads(r["criteria_json"] or "{}")
        except Exception:
            crit = {}
        crit["id"] = r["id"]
        crit["user_id"] = r["user_id"]
        crit["name"] = r["name"] or crit.get("name") or ""
        crit["active"] = bool(r["active"])
        crit["last_sent_at"] = r["last_sent_at"] or ""
        out.append(crit)
    return out


def save_user_alerts(conn, user_id: int, alerts: List[dict]) -> List[dict]:
    ensure_users_tables(conn)
    now = datetime.now().isoformat(timespec="seconds")
    conn.execute("DELETE FROM user_alerts WHERE user_id = ?", (user_id,))
    for al in alerts or []:
        if not isinstance(al, dict):
            continue
        conn.execute(
            """
            INSERT INTO user_alerts (user_id, name, criteria_json, active, last_sent_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                user_id,
                str(al.get("name") or al.get("query") or "Alerte").strip(),
                json.dumps(al, ensure_ascii=False),
                1 if al.get("active", True) else 0,
                str(al.get("last_sent_at") or ""),
                now,
                now,
            ),
        )
    conn.commit()
    return get_user_alerts(conn, user_id)


def get_user_offer_states(conn, user_id: int) -> Dict[str, dict]:
    ensure_users_tables(conn)
    rows = conn.execute("SELECT * FROM user_offer_states WHERE user_id = ?", (user_id,)).fetchall()
    return {
        r["offer_url"]: {
            "status": r["status"] or "nouveau",
            "viewed": bool(r["viewed"]),
            "viewed_at": r["viewed_at"] or "",
            "dismissed_reason": r["dismissed_reason"] or "",
            "dismissed_detail": r["dismissed_detail"] or "",
            "notes": r["notes"] or "",
            "updated_at": r["updated_at"] or "",
        }
        for r in rows
    }


def get_user_viewed_urls(conn, user_id: int) -> List[str]:
    ensure_users_tables(conn)
    rows = conn.execute(
        "SELECT offer_url FROM user_offer_states WHERE user_id = ? AND viewed = 1",
        (user_id,),
    ).fetchall()
    return [r[0] for r in rows]


def mark_user_offers_viewed(conn, user_id: int, urls: List[str], viewed: bool = True) -> List[str]:
    ensure_users_tables(conn)
    now = datetime.now().isoformat(timespec="seconds")
    for raw_u in urls or []:
        u = str(raw_u or "").strip()
        if not u:
            continue
        conn.execute(
            """
            INSERT INTO user_offer_states (user_id, offer_url, status, viewed, viewed_at, updated_at)
            VALUES (?, ?, 'nouveau', ?, ?, ?)
            ON CONFLICT(user_id, offer_url) DO UPDATE SET
                viewed = excluded.viewed,
                viewed_at = CASE WHEN excluded.viewed = 1 AND COALESCE(user_offer_states.viewed_at, '') = '' THEN excluded.viewed_at ELSE user_offer_states.viewed_at END,
                updated_at = excluded.updated_at
            """,
            (user_id, u, 1 if viewed else 0, now if viewed else "", now),
        )
    conn.commit()
    return get_user_viewed_urls(conn, user_id)


def set_user_offer_status(
    conn,
    user_id: int,
    offer_url: str,
    status: str,
    *,
    notes: Optional[str] = None,
    dismissed_reason: str = "",
    dismissed_detail: str = "",
) -> None:
    ensure_users_tables(conn)
    u = (offer_url or "").strip()
    if not u:
        return
    now = datetime.now().isoformat(timespec="seconds")
    conn.execute(
        """
        INSERT INTO user_offer_states (user_id, offer_url, status, viewed, dismissed_reason, dismissed_detail, notes, updated_at)
        VALUES (?, ?, ?, 0, ?, ?, ?, ?)
        ON CONFLICT(user_id, offer_url) DO UPDATE SET
            status = excluded.status,
            dismissed_reason = CASE WHEN excluded.dismissed_reason != '' OR excluded.status = 'nouveau' THEN excluded.dismissed_reason ELSE user_offer_states.dismissed_reason END,
            dismissed_detail = CASE WHEN excluded.dismissed_detail != '' OR excluded.status = 'nouveau' THEN excluded.dismissed_detail ELSE user_offer_states.dismissed_detail END,
            notes = COALESCE(?, user_offer_states.notes),
            updated_at = excluded.updated_at
        """,
        (user_id, u, status, dismissed_reason, dismissed_detail, notes or "", now, notes),
    )
    conn.commit()


def get_all_active_user_alerts(conn) -> List[dict]:
    """Retourne la liste des comptes actifs avec leurs alertes actives pour le dispatch multi-utilisateurs."""
    ensure_users_tables(conn)
    out: List[dict] = []
    for u in list_users(conn, include_inactive=False):
        alerts = [a for a in get_user_alerts(conn, u["id"]) if a.get("active", True)]
        out.append({
            "user_id": u["id"],
            "email": u["email"],
            "name": u["name"],
            "notifications": u.get("notifications", {}),
            "alerts": alerts,
        })
    return out
