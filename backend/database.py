"""
Kanakku AI (கணக்கு AI) Database Module
Dual-engine (SQLite for offline/local APK + PostgreSQL via DATABASE_URL for cloud SaaS)
with multi-tenant shop_id isolation, encrypted PII fields, PIN & recovery-code storage,
and full encrypted snapshot export/restore.
"""

import json
import sqlite3
from datetime import date, datetime, timedelta
from typing import Any, Optional

from backend.config import DATABASE_PATH, DATABASE_URL, DEFAULT_BUSINESS_TYPE, DEFAULT_LANGUAGE
from backend.services.security import (
    decrypt_bytes,
    decrypt_text,
    encrypt_bytes,
    encrypt_text,
    get_current_shop_id,
    hash_mobile_lookup,
    sanitize_text,
)

IS_POSTGRES: bool = DATABASE_URL.startswith(("postgres://", "postgresql://"))


def _pg_dsn() -> str:
    if DATABASE_URL.startswith("postgres://"):
        return "postgresql://" + DATABASE_URL[len("postgres://") :]
    return DATABASE_URL


def _active_shop_id(shop_id: Optional[int]) -> int:
    return int(shop_id) if shop_id is not None else int(get_current_shop_id())


def _sql_date_eq(col: str = "created_at") -> str:
    return f"({col})::date = (?)::date" if IS_POSTGRES else f"DATE({col}) = DATE(?)"


def _sql_date_gte_days_ago(days: int, col: str = "created_at") -> str:
    n = max(0, int(days))
    if IS_POSTGRES:
        return f"({col})::date >= (CURRENT_DATE - INTERVAL '{n} days')"
    return f"DATE({col}) >= DATE('now', '-{n} days')"


def _sql_month_eq(col: str = "created_at") -> str:
    return f"TO_CHAR({col}, 'YYYY-MM') = ?" if IS_POSTGRES else f"strftime('%Y-%m', {col}) = ?"


class _DBCursor:
    """Thin cursor wrapper exposing sqlite3-like row dicts and lastrowid on Postgres."""

    def __init__(self, raw_cur: Any, lastrowid: Optional[int] = None):
        self._cur = raw_cur
        self.lastrowid = lastrowid if lastrowid is not None else getattr(raw_cur, "lastrowid", None)
        self.rowcount = getattr(raw_cur, "rowcount", 0)

    def fetchone(self) -> Optional[dict]:
        row = self._cur.fetchone()
        return dict(row) if row is not None else None

    def fetchall(self) -> list[dict]:
        return [dict(r) for r in self._cur.fetchall()]


class _DBConnection:
    """Unified SQLite / PostgreSQL connection interface."""

    def __init__(self):
        if IS_POSTGRES:
            import psycopg
            from psycopg.rows import dict_row

            self._conn = psycopg.connect(_pg_dsn(), row_factory=dict_row)
            self._is_pg = True
        else:
            conn = sqlite3.connect(DATABASE_PATH)
            conn.row_factory = sqlite3.Row
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA foreign_keys=ON")
            self._conn = conn
            self._is_pg = False

    def execute(self, sql: str, params: tuple | list = ()) -> _DBCursor:
        if not self._is_pg:
            cur = self._conn.execute(sql, tuple(params))
            return _DBCursor(cur)

        pg_sql = sql.replace("?", "%s")
        upper = pg_sql.lstrip().upper()
        is_insert_returning_id = (
            upper.startswith("INSERT ")
            and "RETURNING" not in upper
            and "ON CONFLICT" not in upper
            and " INTO BUSINESS_PROFILE" not in upper
        )
        # Every table with SERIAL id supports RETURNING id
        if upper.startswith("INSERT ") and "RETURNING" not in upper and "AUTH_CONFIG" not in upper:
            pg_sql = pg_sql.rstrip().rstrip(";") + " RETURNING id"
            is_insert_returning_id = True
        else:
            is_insert_returning_id = False

        cur = self._conn.cursor()
        cur.execute(pg_sql, tuple(params))
        lastrowid = None
        if is_insert_returning_id:
            row = cur.fetchone()
            if row and "id" in row:
                lastrowid = row["id"]
        return _DBCursor(cur, lastrowid=lastrowid)

    def commit(self) -> None:
        self._conn.commit()

    def close(self) -> None:
        self._conn.close()


def get_db() -> _DBConnection:
    """Return a database connection supporting dict-like rows on SQLite and Postgres."""
    return _DBConnection()


def _ensure_column(conn: _DBConnection, table: str, column: str, definition: str) -> None:
    """Safely add a column to an existing table if missing."""
    if IS_POSTGRES:
        row = conn.execute(
            """SELECT 1 AS ok FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = ? AND column_name = ?""",
            (table, column),
        ).fetchone()
        if not row:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")
    else:
        cols = [row["name"] for row in conn.execute(f"PRAGMA table_info({table})").fetchall()]
        if column not in cols:
            conn.execute(f"ALTER TABLE {table} ADD COLUMN {column} {definition}")


def _migrate_sqlite_dealers_unique_constraint(conn: sqlite3.Connection) -> None:
    """Upgrade legacy `dealers(name UNIQUE)` to multi-tenant `UNIQUE(shop_id, name)` cleanly."""
    row = conn.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='dealers'").fetchone()
    if not row or not row["sql"]:
        return
    ddl = row["sql"]
    if "UNIQUE(shop_id, name)" in ddl or "UNIQUE (shop_id, name)" in ddl:
        return
    conn.execute("PRAGMA foreign_keys=OFF")
    conn.executescript(
        """
        ALTER TABLE dealers RENAME TO _dealers_legacy;
        CREATE TABLE dealers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            shop_id INTEGER NOT NULL DEFAULT 1,
            name TEXT NOT NULL,
            phone TEXT,
            total_credit REAL DEFAULT 0,
            total_paid REAL DEFAULT 0,
            balance REAL DEFAULT 0,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            UNIQUE(shop_id, name)
        );
        INSERT INTO dealers (id, shop_id, name, phone, total_credit, total_paid, balance, created_at)
        SELECT id, COALESCE(shop_id, 1), name, phone, total_credit, total_paid, balance, created_at
        FROM _dealers_legacy;
        DROP TABLE _dealers_legacy;
        """
    )
    conn.execute("PRAGMA foreign_keys=ON")


def init_db() -> None:
    """Create all tables and perform lightweight migrations cleanly across SQLite and PostgreSQL."""
    conn = get_db()
    try:
        id_pk = "SERIAL PRIMARY KEY" if IS_POSTGRES else "INTEGER PRIMARY KEY AUTOINCREMENT"
        ddl_statements = [
            f"""
            CREATE TABLE IF NOT EXISTS shops (
                id {id_pk},
                owner_name TEXT NOT NULL DEFAULT '',
                shop_name TEXT NOT NULL DEFAULT 'கணக்கு AI கடை',
                mobile_number TEXT,
                mobile_hash TEXT UNIQUE,
                upi_id TEXT,
                business_type TEXT NOT NULL DEFAULT 'general',
                primary_language TEXT NOT NULL DEFAULT 'ta',
                pin_hash TEXT NOT NULL DEFAULT '',
                pin_salt TEXT NOT NULL DEFAULT '',
                recovery_hash TEXT NOT NULL DEFAULT '',
                recovery_salt TEXT NOT NULL DEFAULT '',
                biometric_enabled INTEGER DEFAULT 0,
                device_only INTEGER DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS business_profile (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                owner_name TEXT NOT NULL DEFAULT '',
                shop_name TEXT NOT NULL DEFAULT 'கணக்கு AI கடை',
                mobile_number TEXT,
                upi_id TEXT,
                business_type TEXT NOT NULL DEFAULT 'general',
                primary_language TEXT NOT NULL DEFAULT 'ta',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS sales (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                item_name TEXT NOT NULL,
                quantity REAL NOT NULL,
                unit TEXT DEFAULT 'piece',
                unit_price REAL NOT NULL,
                total_price REAL NOT NULL,
                payment_mode TEXT DEFAULT 'cash',
                customer_name TEXT,
                language TEXT DEFAULT 'ta',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS tailor_orders (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                customer_name TEXT NOT NULL,
                customer_phone TEXT,
                garment_type TEXT NOT NULL DEFAULT 'shirt',
                measurements_json TEXT NOT NULL DEFAULT '{{}}',
                total_charge REAL DEFAULT 0,
                advance_paid REAL DEFAULT 0,
                balance_due REAL DEFAULT 0,
                delivery_date TEXT,
                status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'stitched', 'delivered')),
                notes TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS dealers (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                name TEXT NOT NULL,
                phone TEXT,
                total_credit REAL DEFAULT 0,
                total_paid REAL DEFAULT 0,
                balance REAL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(shop_id, name)
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS dealer_transactions (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                dealer_id INTEGER NOT NULL,
                amount REAL NOT NULL,
                transaction_type TEXT NOT NULL CHECK(transaction_type IN ('credit', 'payment')),
                description TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (dealer_id) REFERENCES dealers(id)
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS expenses (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                category TEXT NOT NULL,
                description TEXT,
                amount REAL NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS chat_history (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                role TEXT NOT NULL,
                message TEXT NOT NULL,
                intent TEXT,
                metadata_json TEXT,
                language TEXT DEFAULT 'ta',
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
            """
            CREATE TABLE IF NOT EXISTS auth_config (
                id INTEGER PRIMARY KEY CHECK(id = 1),
                pin_hash TEXT NOT NULL,
                pin_salt TEXT NOT NULL,
                biometric_enabled INTEGER DEFAULT 0,
                device_only INTEGER DEFAULT 1,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
            f"""
            CREATE TABLE IF NOT EXISTS voice_recordings (
                id {id_pk},
                shop_id INTEGER NOT NULL DEFAULT 1,
                category TEXT NOT NULL DEFAULT 'general',
                language TEXT NOT NULL DEFAULT 'ta',
                stt_source TEXT NOT NULL DEFAULT 'browser',
                transcript_enc TEXT NOT NULL DEFAULT '',
                ai_reply_enc TEXT NOT NULL DEFAULT '',
                audio_enc TEXT NOT NULL DEFAULT '',
                mime_type TEXT NOT NULL DEFAULT 'audio/wav',
                size_bytes INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
            """,
        ]

        for stmt in ddl_statements:
            conn.execute(stmt)

        # Lightweight migrations for pre-existing tables
        for tbl in ("business_profile", "sales", "tailor_orders", "dealers", "dealer_transactions", "expenses", "chat_history"):
            _ensure_column(conn, tbl, "shop_id", "INTEGER NOT NULL DEFAULT 1")

        _ensure_column(conn, "business_profile", "owner_name", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "business_profile", "mobile_number", "TEXT")
        _ensure_column(conn, "business_profile", "upi_id", "TEXT")
        _ensure_column(conn, "sales", "payment_mode", "TEXT DEFAULT 'cash'")
        _ensure_column(conn, "chat_history", "intent", "TEXT")
        _ensure_column(conn, "chat_history", "metadata_json", "TEXT")
        _ensure_column(conn, "shops", "recovery_hash", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "shops", "recovery_salt", "TEXT NOT NULL DEFAULT ''")
        _ensure_column(conn, "shops", "mobile_hash", "TEXT")

        if not IS_POSTGRES:
            _migrate_sqlite_dealers_unique_constraint(conn._conn)

        # Helpful tenant indexes
        for idx_sql in (
            "CREATE INDEX IF NOT EXISTS idx_sales_shop ON sales(shop_id, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_tailor_shop ON tailor_orders(shop_id, status)",
            "CREATE INDEX IF NOT EXISTS idx_dealers_shop ON dealers(shop_id)",
            "CREATE INDEX IF NOT EXISTS idx_expenses_shop ON expenses(shop_id, created_at)",
            "CREATE INDEX IF NOT EXISTS idx_chat_shop ON chat_history(shop_id, id)",
            "CREATE INDEX IF NOT EXISTS idx_recordings_shop ON voice_recordings(shop_id, category, id)",
        ):
            conn.execute(idx_sql)

        # Migrate legacy single-shop auth_config + business_profile into shops row 1 if needed
        existing_shop = conn.execute("SELECT id FROM shops LIMIT 1").fetchone()
        legacy_auth = conn.execute("SELECT * FROM auth_config WHERE id = 1").fetchone()
        legacy_profile = conn.execute("SELECT * FROM business_profile ORDER BY id ASC LIMIT 1").fetchone()

        if not existing_shop and legacy_auth:
            p = legacy_profile or {}
            mobile_plain = decrypt_text(p.get("mobile_number")) or ""
            m_hash = hash_mobile_lookup(mobile_plain) if mobile_plain else None
            conn.execute(
                """INSERT INTO shops
                   (id, owner_name, shop_name, mobile_number, mobile_hash, upi_id, business_type, primary_language,
                    pin_hash, pin_salt, biometric_enabled, device_only)
                   VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    p.get("owner_name", ""),
                    p.get("shop_name", "கணக்கு AI கடை"),
                    p.get("mobile_number"),
                    m_hash,
                    p.get("upi_id"),
                    p.get("business_type", DEFAULT_BUSINESS_TYPE),
                    p.get("primary_language", DEFAULT_LANGUAGE),
                    legacy_auth["pin_hash"],
                    legacy_auth["pin_salt"],
                    legacy_auth.get("biometric_enabled", 0),
                    legacy_auth.get("device_only", 1),
                ),
            )
            if IS_POSTGRES:
                conn.execute("SELECT setval(pg_get_serial_sequence('shops', 'id'), COALESCE((SELECT MAX(id) FROM shops), 1), true)")

        if not legacy_profile:
            conn.execute(
                "INSERT INTO business_profile (shop_id, shop_name, business_type, primary_language) VALUES (1, ?, ?, ?)",
                ("கணக்கு AI கடை", DEFAULT_BUSINESS_TYPE, DEFAULT_LANGUAGE),
            )

        conn.commit()
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Multi-Tenant Shop Registry & Auth Helpers
# ---------------------------------------------------------------------------

def _deserialize_shop(row: dict) -> dict:
    d = dict(row)
    d["mobile_number"] = decrypt_text(d.get("mobile_number")) or ""
    d["upi_id"] = decrypt_text(d.get("upi_id")) or ""
    d.pop("pin_hash", None)
    d.pop("pin_salt", None)
    d.pop("recovery_hash", None)
    d.pop("recovery_salt", None)
    d.pop("mobile_hash", None)
    return d


def count_registered_shops() -> int:
    conn = get_db()
    try:
        row = conn.execute("SELECT COUNT(*) AS cnt FROM shops WHERE pin_hash <> ''").fetchone()
        cnt = int(row["cnt"]) if row else 0
        if cnt > 0:
            return cnt
        legacy = conn.execute("SELECT id FROM auth_config WHERE id = 1").fetchone()
        return 1 if legacy else 0
    finally:
        conn.close()


def is_pin_configured() -> bool:
    """Return True once at least one shop has registered a PIN lock."""
    return count_registered_shops() > 0


def shop_exists(shop_id: int) -> bool:
    conn = get_db()
    try:
        row = conn.execute("SELECT id FROM shops WHERE id = ?", (int(shop_id),)).fetchone()
        if row:
            return True
        if int(shop_id) == 1:
            return conn.execute("SELECT id FROM auth_config WHERE id = 1").fetchone() is not None
        return False
    finally:
        conn.close()


def get_shop_auth_by_id(shop_id: int) -> Optional[dict]:
    """Internal auth record lookup by shop_id (contains hashes; never return directly to clients)."""
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM shops WHERE id = ?", (int(shop_id),)).fetchone()
        if row and row.get("pin_hash"):
            return row
        if int(shop_id) == 1:
            legacy = conn.execute("SELECT * FROM auth_config WHERE id = 1").fetchone()
            if legacy:
                legacy["id"] = 1
                legacy.setdefault("recovery_hash", "")
                legacy.setdefault("recovery_salt", "")
                return legacy
        return None
    finally:
        conn.close()


def get_shop_auth_by_mobile(mobile_number: str) -> Optional[dict]:
    """Lookup a registered shop by normalized mobile blind index."""
    m_hash = hash_mobile_lookup(mobile_number)
    if not m_hash:
        return None
    conn = get_db()
    try:
        return conn.execute("SELECT * FROM shops WHERE mobile_hash = ?", (m_hash,)).fetchone()
    finally:
        conn.close()


def get_auth_config(shop_id: Optional[int] = None) -> Optional[dict]:
    """Return active shop auth config (defaults to shop 1 if unauthenticated)."""
    sid = _active_shop_id(shop_id)
    return get_shop_auth_by_id(sid)


def register_shop(
    owner_name: str,
    shop_name: str,
    mobile_number: str,
    upi_id: Optional[str],
    business_type: str,
    primary_language: str,
    pin_hash: str,
    pin_salt: str,
    recovery_hash: str,
    recovery_salt: str,
    biometric_enabled: bool = False,
) -> dict:
    """Register a brand-new isolated shop tenant with its own PIN and recovery code."""
    m_hash = hash_mobile_lookup(mobile_number)
    enc_mobile = encrypt_text(sanitize_text(mobile_number, 20))
    enc_upi = encrypt_text(sanitize_text(upi_id, 80)) if upi_id else None
    clean_owner = sanitize_text(owner_name, 100) or ""
    clean_shop = sanitize_text(shop_name, 100) or clean_owner or "என் கடை"

    conn = get_db()
    try:
        existing = conn.execute("SELECT id FROM shops WHERE mobile_hash = ?", (m_hash,)).fetchone()
        if existing:
            raise ValueError("DUPLICATE_MOBILE")

        # Reserve shop_id = 1 if this is the very first shop so pre-onboarding local rows belong to it
        cursor = conn.execute(
            """INSERT INTO shops
               (owner_name, shop_name, mobile_number, mobile_hash, upi_id, business_type, primary_language,
                pin_hash, pin_salt, recovery_hash, recovery_salt, biometric_enabled, device_only)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)""",
            (
                clean_owner,
                clean_shop,
                enc_mobile,
                m_hash,
                enc_upi,
                business_type or DEFAULT_BUSINESS_TYPE,
                primary_language or DEFAULT_LANGUAGE,
                pin_hash,
                pin_salt,
                recovery_hash,
                recovery_salt,
                1 if biometric_enabled else 0,
            ),
        )
        new_id = int(cursor.lastrowid or 1)
        # Keep business_profile table synced for any direct inspection
        bp = conn.execute("SELECT id FROM business_profile WHERE shop_id = ?", (new_id,)).fetchone()
        if bp:
            conn.execute(
                """UPDATE business_profile
                   SET owner_name = ?, shop_name = ?, mobile_number = ?, upi_id = ?,
                       business_type = ?, primary_language = ?
                   WHERE shop_id = ?""",
                (clean_owner, clean_shop, enc_mobile, enc_upi, business_type, primary_language, new_id),
            )
        else:
            conn.execute(
                """INSERT INTO business_profile
                   (shop_id, owner_name, shop_name, mobile_number, upi_id, business_type, primary_language)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (new_id, clean_owner, clean_shop, enc_mobile, enc_upi, business_type, primary_language),
            )
        conn.commit()
        row = conn.execute("SELECT * FROM shops WHERE id = ?", (new_id,)).fetchone()
        return _deserialize_shop(row)
    finally:
        conn.close()


def set_auth_pin(
    pin_hash: str,
    pin_salt: str,
    biometric_enabled: bool = False,
    shop_id: Optional[int] = None,
    recovery_hash: Optional[str] = None,
    recovery_salt: Optional[str] = None,
) -> None:
    """Update the PIN (and optionally recovery code) for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute("SELECT id FROM shops WHERE id = ?", (sid,)).fetchone()
        if row:
            if recovery_hash is not None and recovery_salt is not None:
                conn.execute(
                    """UPDATE shops
                       SET pin_hash = ?, pin_salt = ?, recovery_hash = ?, recovery_salt = ?,
                           biometric_enabled = ?, updated_at = CURRENT_TIMESTAMP
                       WHERE id = ?""",
                    (pin_hash, pin_salt, recovery_hash, recovery_salt, 1 if biometric_enabled else 0, sid),
                )
            else:
                conn.execute(
                    """UPDATE shops
                       SET pin_hash = ?, pin_salt = ?, biometric_enabled = ?, updated_at = CURRENT_TIMESTAMP
                       WHERE id = ?""",
                    (pin_hash, pin_salt, 1 if biometric_enabled else 0, sid),
                )
        elif sid == 1:
            conn.execute(
                """INSERT INTO auth_config (id, pin_hash, pin_salt, biometric_enabled, device_only, updated_at)
                   VALUES (1, ?, ?, ?, 1, CURRENT_TIMESTAMP)
                   ON CONFLICT(id) DO UPDATE SET
                     pin_hash = excluded.pin_hash,
                     pin_salt = excluded.pin_salt,
                     biometric_enabled = excluded.biometric_enabled,
                     updated_at = CURRENT_TIMESTAMP""",
                (pin_hash, pin_salt, 1 if biometric_enabled else 0),
            )
        conn.commit()
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Business Profile CRUD (Shop-Scoped)
# ---------------------------------------------------------------------------

def _deserialize_profile(row: dict) -> dict:
    d = dict(row)
    d["mobile_number"] = decrypt_text(d.get("mobile_number")) or ""
    d["upi_id"] = decrypt_text(d.get("upi_id")) or ""
    d.pop("pin_hash", None)
    d.pop("pin_salt", None)
    d.pop("recovery_hash", None)
    d.pop("recovery_salt", None)
    d.pop("mobile_hash", None)
    return d


def get_business_profile(shop_id: Optional[int] = None) -> dict:
    """Return the active shop profile (with decrypted local contact fields)."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM shops WHERE id = ?", (sid,)).fetchone()
        if row:
            prof = _deserialize_profile(row)
            prof["shop_id"] = sid
            return prof
        row = conn.execute("SELECT * FROM business_profile WHERE shop_id = ? ORDER BY id ASC LIMIT 1", (sid,)).fetchone()
        if row:
            return _deserialize_profile(row)
        return {
            "id": sid,
            "shop_id": sid,
            "owner_name": "",
            "shop_name": "கணக்கு AI கடை",
            "mobile_number": "",
            "upi_id": "",
            "business_type": DEFAULT_BUSINESS_TYPE,
            "primary_language": DEFAULT_LANGUAGE,
        }
    finally:
        conn.close()


def update_business_profile(
    shop_name: Optional[str] = None,
    business_type: Optional[str] = None,
    primary_language: Optional[str] = None,
    owner_name: Optional[str] = None,
    mobile_number: Optional[str] = None,
    upi_id: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> dict:
    """Update the active shop's profile fields (encrypting mobile/UPI at rest)."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        enc_mobile = encrypt_text(sanitize_text(mobile_number, 20)) if mobile_number is not None else None
        enc_upi = encrypt_text(sanitize_text(upi_id, 80)) if upi_id is not None else None
        m_hash = hash_mobile_lookup(mobile_number) if mobile_number is not None else None

        shop_row = conn.execute("SELECT * FROM shops WHERE id = ?", (sid,)).fetchone()
        if shop_row:
            new_owner = sanitize_text(owner_name, 100) if owner_name is not None else (shop_row["owner_name"] or "")
            new_name = sanitize_text(shop_name, 100) if shop_name is not None else shop_row["shop_name"]
            new_mobile = enc_mobile if enc_mobile is not None else shop_row["mobile_number"]
            new_mhash = m_hash if m_hash else shop_row.get("mobile_hash")
            new_upi = enc_upi if enc_upi is not None else shop_row["upi_id"]
            new_type = business_type if business_type is not None else shop_row["business_type"]
            new_lang = primary_language if primary_language is not None else shop_row["primary_language"]
            conn.execute(
                """UPDATE shops
                   SET owner_name = ?, shop_name = ?, mobile_number = ?, mobile_hash = ?,
                       upi_id = ?, business_type = ?, primary_language = ?, updated_at = CURRENT_TIMESTAMP
                   WHERE id = ?""",
                (new_owner, new_name, new_mobile, new_mhash, new_upi, new_type, new_lang, sid),
            )

        profile = conn.execute("SELECT * FROM business_profile WHERE shop_id = ? ORDER BY id ASC LIMIT 1", (sid,)).fetchone()
        if not profile:
            conn.execute(
                """INSERT INTO business_profile
                   (shop_id, owner_name, shop_name, mobile_number, upi_id, business_type, primary_language)
                   VALUES (?, ?, ?, ?, ?, ?, ?)""",
                (
                    sid,
                    sanitize_text(owner_name, 100) if owner_name else "",
                    sanitize_text(shop_name, 100) if shop_name else "கணக்கு AI கடை",
                    enc_mobile,
                    enc_upi,
                    business_type or DEFAULT_BUSINESS_TYPE,
                    primary_language or DEFAULT_LANGUAGE,
                ),
            )
        else:
            new_owner = sanitize_text(owner_name, 100) if owner_name is not None else (profile["owner_name"] or "")
            new_name = sanitize_text(shop_name, 100) if shop_name is not None else profile["shop_name"]
            new_mobile = enc_mobile if enc_mobile is not None else profile["mobile_number"]
            new_upi = enc_upi if enc_upi is not None else profile["upi_id"]
            new_type = business_type if business_type is not None else profile["business_type"]
            new_lang = primary_language if primary_language is not None else profile["primary_language"]
            conn.execute(
                """UPDATE business_profile
                   SET owner_name = ?, shop_name = ?, mobile_number = ?, upi_id = ?,
                       business_type = ?, primary_language = ?
                   WHERE id = ?""",
                (new_owner, new_name, new_mobile, new_upi, new_type, new_lang, profile["id"]),
            )
        conn.commit()
        return get_business_profile(shop_id=sid)
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Sales CRUD (Shop-Scoped)
# ---------------------------------------------------------------------------

def create_sale(
    item_name: str,
    quantity: float,
    unit_price: float,
    total_price: float,
    unit: str = "piece",
    payment_mode: str = "cash",
    customer_name: Optional[str] = None,
    language: str = "ta",
    shop_id: Optional[int] = None,
) -> dict:
    """Insert a new sale for the active shop and return it."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cursor = conn.execute(
            """INSERT INTO sales (shop_id, item_name, quantity, unit, unit_price, total_price, payment_mode, customer_name, language)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (sid, item_name, quantity, unit, unit_price, total_price, payment_mode, customer_name, language),
        )
        conn.commit()
        return conn.execute("SELECT * FROM sales WHERE id = ? AND shop_id = ?", (cursor.lastrowid, sid)).fetchone()
    finally:
        conn.close()


def update_sale_amount(sale_id: int, new_total_price: float, shop_id: Optional[int] = None) -> Optional[dict]:
    """Update a sale's total price (and recompute unit_price) scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM sales WHERE id = ? AND shop_id = ?", (sale_id, sid)).fetchone()
        if not row:
            return None
        qty = row["quantity"] or 1
        unit_price = new_total_price / qty
        conn.execute(
            "UPDATE sales SET total_price = ?, unit_price = ? WHERE id = ? AND shop_id = ?",
            (new_total_price, unit_price, sale_id, sid),
        )
        conn.commit()
        return conn.execute("SELECT * FROM sales WHERE id = ? AND shop_id = ?", (sale_id, sid)).fetchone()
    finally:
        conn.close()


def get_sales(
    sale_date: Optional[str] = None,
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> list[dict]:
    """Return sales for the active shop optionally filtered by date range."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        if sale_date:
            sql = (
                "SELECT * FROM sales WHERE shop_id = ? AND (created_at)::date = (?)::date ORDER BY created_at DESC, id DESC"
                if IS_POSTGRES
                else "SELECT * FROM sales WHERE shop_id = ? AND DATE(created_at) = DATE(?) ORDER BY created_at DESC, id DESC"
            )
            return conn.execute(sql, (sid, sale_date)).fetchall()
        if start_date and end_date:
            sql = (
                "SELECT * FROM sales WHERE shop_id = ? AND (created_at)::date BETWEEN (?)::date AND (?)::date ORDER BY created_at DESC, id DESC"
                if IS_POSTGRES
                else "SELECT * FROM sales WHERE shop_id = ? AND DATE(created_at) BETWEEN DATE(?) AND DATE(?) ORDER BY created_at DESC, id DESC"
            )
            return conn.execute(sql, (sid, start_date, end_date)).fetchall()
        if start_date:
            sql = (
                "SELECT * FROM sales WHERE shop_id = ? AND (created_at)::date >= (?)::date ORDER BY created_at DESC, id DESC"
                if IS_POSTGRES
                else "SELECT * FROM sales WHERE shop_id = ? AND DATE(created_at) >= DATE(?) ORDER BY created_at DESC, id DESC"
            )
            return conn.execute(sql, (sid, start_date)).fetchall()
        if end_date:
            sql = (
                "SELECT * FROM sales WHERE shop_id = ? AND (created_at)::date <= (?)::date ORDER BY created_at DESC, id DESC"
                if IS_POSTGRES
                else "SELECT * FROM sales WHERE shop_id = ? AND DATE(created_at) <= DATE(?) ORDER BY created_at DESC, id DESC"
            )
            return conn.execute(sql, (sid, end_date)).fetchall()
        return conn.execute("SELECT * FROM sales WHERE shop_id = ? ORDER BY created_at DESC, id DESC", (sid,)).fetchall()
    finally:
        conn.close()


def get_today_sales(shop_id: Optional[int] = None) -> list[dict]:
    """Return all sales created today for the active shop."""
    return get_sales(sale_date=date.today().isoformat(), shop_id=shop_id)


def get_today_sales_summary(shop_id: Optional[int] = None) -> dict:
    """Return aggregate summary of today's sales for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        today = date.today().isoformat()
        row_sql = (
            "SELECT COUNT(*) as count, COALESCE(SUM(total_price), 0) as total FROM sales WHERE shop_id = ? AND (created_at)::date = (?)::date"
            if IS_POSTGRES
            else "SELECT COUNT(*) as count, COALESCE(SUM(total_price), 0) as total FROM sales WHERE shop_id = ? AND DATE(created_at) = DATE(?)"
        )
        items_sql = (
            "SELECT item_name, SUM(quantity) as total_qty, unit, SUM(total_price) as total_revenue FROM sales WHERE shop_id = ? AND (created_at)::date = (?)::date GROUP BY item_name, unit ORDER BY total_revenue DESC"
            if IS_POSTGRES
            else "SELECT item_name, SUM(quantity) as total_qty, unit, SUM(total_price) as total_revenue FROM sales WHERE shop_id = ? AND DATE(created_at) = DATE(?) GROUP BY item_name, unit ORDER BY total_revenue DESC"
        )
        row = conn.execute(row_sql, (sid, today)).fetchone()
        items = conn.execute(items_sql, (sid, today)).fetchall()
        return {
            "date": today,
            "total_sales": row["count"] if row else 0,
            "total_revenue": float(row["total"]) if row else 0.0,
            "items": items,
        }
    finally:
        conn.close()


def delete_sale(sale_id: int, shop_id: Optional[int] = None) -> bool:
    """Delete a sale by id scoped to the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cursor = conn.execute("DELETE FROM sales WHERE id = ? AND shop_id = ?", (sale_id, sid))
        conn.commit()
        return cursor.rowcount > 0
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Tailor Orders & Measurement Cards CRUD (Shop-Scoped)
# ---------------------------------------------------------------------------

def _deserialize_tailor_order(row: dict) -> dict:
    d = dict(row)
    raw_m = decrypt_text(d.get("measurements_json") or "{}")
    try:
        d["measurements"] = json.loads(raw_m or "{}")
    except json.JSONDecodeError:
        d["measurements"] = {}
    d["measurements_json"] = raw_m or "{}"
    d["customer_phone"] = decrypt_text(d.get("customer_phone"))
    d["notes"] = decrypt_text(d.get("notes"))
    return d


def create_tailor_order(
    customer_name: str,
    garment_type: str = "shirt",
    measurements: Optional[dict] = None,
    total_charge: float = 0,
    advance_paid: float = 0,
    delivery_date: Optional[str] = None,
    customer_phone: Optional[str] = None,
    notes: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> dict:
    """Create a tailor measurement & stitching order (sensitive fields encrypted at rest)."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        clean_name = sanitize_text(customer_name, 120) or "Customer"
        clean_garment = sanitize_text(garment_type, 40) or "shirt"
        enc_measurements = encrypt_text(json.dumps(measurements or {}, ensure_ascii=False))
        enc_phone = encrypt_text(sanitize_text(customer_phone, 30)) if customer_phone else None
        enc_notes = encrypt_text(sanitize_text(notes, 400)) if notes else None
        balance_due = max(0.0, float(total_charge) - float(advance_paid))
        cursor = conn.execute(
            """INSERT INTO tailor_orders
               (shop_id, customer_name, customer_phone, garment_type, measurements_json,
                total_charge, advance_paid, balance_due, delivery_date, status, notes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)""",
            (
                sid,
                clean_name,
                enc_phone,
                clean_garment,
                enc_measurements,
                total_charge,
                advance_paid,
                balance_due,
                delivery_date,
                enc_notes,
            ),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM tailor_orders WHERE id = ? AND shop_id = ?", (cursor.lastrowid, sid)).fetchone()
        return _deserialize_tailor_order(row)
    finally:
        conn.close()


def get_tailor_orders(
    status: Optional[str] = None,
    customer_query: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> list[dict]:
    """List tailor orders for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        query = "SELECT * FROM tailor_orders WHERE shop_id = ?"
        params: list = [sid]
        if status and status != "all":
            query += " AND status = ?"
            params.append(status)
        if customer_query:
            query += " AND LOWER(customer_name) LIKE LOWER(?)"
            params.append(f"%{customer_query}%")
        query += " ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'stitched' THEN 1 ELSE 2 END, created_at DESC"
        rows = conn.execute(query, params).fetchall()
        return [_deserialize_tailor_order(r) for r in rows]
    finally:
        conn.close()


def get_tailor_order_by_id(order_id: int, shop_id: Optional[int] = None) -> Optional[dict]:
    """Fetch a single tailor order scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM tailor_orders WHERE id = ? AND shop_id = ?", (order_id, sid)).fetchone()
        return _deserialize_tailor_order(row) if row else None
    finally:
        conn.close()


def search_tailor_measurements(
    customer_name: str,
    garment_type: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> list[dict]:
    """Recall past tailor measurements for a customer within the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        query = "SELECT * FROM tailor_orders WHERE shop_id = ? AND LOWER(customer_name) LIKE LOWER(?)"
        params: list = [sid, f"%{customer_name}%"]
        if garment_type:
            query += " AND LOWER(garment_type) = LOWER(?)"
            params.append(garment_type)
        query += " ORDER BY created_at DESC LIMIT 5"
        rows = conn.execute(query, params).fetchall()
        return [_deserialize_tailor_order(r) for r in rows]
    finally:
        conn.close()


def update_tailor_order(
    order_id: int,
    status: Optional[str] = None,
    measurements: Optional[dict] = None,
    total_charge: Optional[float] = None,
    advance_paid: Optional[float] = None,
    delivery_date: Optional[str] = None,
    notes: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> Optional[dict]:
    """Update tailor order status, measurements, or payments scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM tailor_orders WHERE id = ? AND shop_id = ?", (order_id, sid)).fetchone()
        if not row:
            return None
        new_status = status or row["status"]
        new_measurements = (
            encrypt_text(json.dumps(measurements, ensure_ascii=False))
            if measurements is not None
            else row["measurements_json"]
        )
        new_total = total_charge if total_charge is not None else row["total_charge"]
        new_advance = advance_paid if advance_paid is not None else row["advance_paid"]
        new_balance = max(0.0, float(new_total) - float(new_advance))
        new_delivery = delivery_date if delivery_date is not None else row["delivery_date"]
        new_notes = encrypt_text(sanitize_text(notes, 400)) if notes is not None else row["notes"]

        conn.execute(
            """UPDATE tailor_orders
               SET status = ?, measurements_json = ?, total_charge = ?,
                   advance_paid = ?, balance_due = ?, delivery_date = ?, notes = ?
               WHERE id = ? AND shop_id = ?""",
            (new_status, new_measurements, new_total, new_advance, new_balance, new_delivery, new_notes, order_id, sid),
        )
        conn.commit()
        updated = conn.execute("SELECT * FROM tailor_orders WHERE id = ? AND shop_id = ?", (order_id, sid)).fetchone()
        return _deserialize_tailor_order(updated)
    finally:
        conn.close()


def collect_tailor_balance(
    order_id: int,
    payment_amount: Optional[float] = None,
    shop_id: Optional[int] = None,
) -> Optional[dict]:
    """Record remaining payment on a tailor order and log it as a sale in the same shop."""
    sid = _active_shop_id(shop_id)
    order = get_tailor_order_by_id(order_id, shop_id=sid)
    if not order:
        return None
    amount = float(payment_amount) if payment_amount is not None else float(order["balance_due"])
    if amount <= 0:
        return order
    new_advance = float(order["advance_paid"]) + amount
    updated = update_tailor_order(order_id, advance_paid=new_advance, shop_id=sid)
    create_sale(
        item_name=f"{order['customer_name']} - {order['garment_type']} balance",
        quantity=1,
        unit="order",
        unit_price=amount,
        total_price=amount,
        payment_mode="cash",
        customer_name=order["customer_name"],
        language="ta",
        shop_id=sid,
    )
    return updated


def delete_tailor_order(order_id: int, shop_id: Optional[int] = None) -> bool:
    """Delete a tailor order by ID scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cursor = conn.execute("DELETE FROM tailor_orders WHERE id = ? AND shop_id = ?", (order_id, sid))
        conn.commit()
        return cursor.rowcount > 0
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Dealers CRUD (Shop-Scoped)
# ---------------------------------------------------------------------------

def _deserialize_dealer(row: dict) -> dict:
    d = dict(row)
    d["phone"] = decrypt_text(d.get("phone"))
    return d


def create_dealer(name: str, phone: Optional[str] = None, shop_id: Optional[int] = None) -> dict:
    """Create a new dealer with encrypted phone number scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        clean_name = sanitize_text(name, 120)
        enc_phone = encrypt_text(sanitize_text(phone, 30)) if phone else None
        cursor = conn.execute(
            "INSERT INTO dealers (shop_id, name, phone) VALUES (?, ?, ?)",
            (sid, clean_name, enc_phone),
        )
        conn.commit()
        row = conn.execute("SELECT * FROM dealers WHERE id = ? AND shop_id = ?", (cursor.lastrowid, sid)).fetchone()
        return _deserialize_dealer(row)
    finally:
        conn.close()


def get_dealers(shop_id: Optional[int] = None) -> list[dict]:
    """Return all dealers for the active shop ordered by balance descending."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        rows = conn.execute("SELECT * FROM dealers WHERE shop_id = ? ORDER BY balance DESC", (sid,)).fetchall()
        return [_deserialize_dealer(r) for r in rows]
    finally:
        conn.close()


def get_dealer_by_id(dealer_id: int, shop_id: Optional[int] = None) -> Optional[dict]:
    """Return a single dealer by id scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute("SELECT * FROM dealers WHERE id = ? AND shop_id = ?", (dealer_id, sid)).fetchone()
        return _deserialize_dealer(row) if row else None
    finally:
        conn.close()


def get_dealer_by_name(name: str, shop_id: Optional[int] = None) -> Optional[dict]:
    """Find a dealer by name within the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT * FROM dealers WHERE shop_id = ? AND (LOWER(name) = LOWER(?) OR LOWER(name) LIKE LOWER(?))",
            (sid, name, f"%{name}%"),
        ).fetchone()
        return _deserialize_dealer(row) if row else None
    finally:
        conn.close()


def add_dealer_transaction(
    dealer_id: int,
    amount: float,
    transaction_type: str,
    description: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> Optional[dict]:
    """Add a credit or payment transaction scoped to the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        dealer_check = conn.execute("SELECT id FROM dealers WHERE id = ? AND shop_id = ?", (dealer_id, sid)).fetchone()
        if not dealer_check:
            return None
        conn.execute(
            """INSERT INTO dealer_transactions (shop_id, dealer_id, amount, transaction_type, description)
               VALUES (?, ?, ?, ?, ?)""",
            (sid, dealer_id, amount, transaction_type, description),
        )

        if transaction_type == "credit":
            conn.execute(
                "UPDATE dealers SET total_credit = total_credit + ?, balance = balance + ? WHERE id = ? AND shop_id = ?",
                (amount, amount, dealer_id, sid),
            )
        else:
            conn.execute(
                "UPDATE dealers SET total_paid = total_paid + ?, balance = balance - ? WHERE id = ? AND shop_id = ?",
                (amount, amount, dealer_id, sid),
            )

        conn.commit()
        dealer = conn.execute("SELECT * FROM dealers WHERE id = ? AND shop_id = ?", (dealer_id, sid)).fetchone()
        return _deserialize_dealer(dealer) if dealer else None
    finally:
        conn.close()


def delete_dealer_transaction(txn_id: int, shop_id: Optional[int] = None) -> bool:
    """Revert and delete a dealer transaction scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        txn = conn.execute("SELECT * FROM dealer_transactions WHERE id = ? AND shop_id = ?", (txn_id, sid)).fetchone()
        if not txn:
            return False
        if txn["transaction_type"] == "credit":
            conn.execute(
                "UPDATE dealers SET total_credit = total_credit - ?, balance = balance - ? WHERE id = ? AND shop_id = ?",
                (txn["amount"], txn["amount"], txn["dealer_id"], sid),
            )
        else:
            conn.execute(
                "UPDATE dealers SET total_paid = total_paid - ?, balance = balance + ? WHERE id = ? AND shop_id = ?",
                (txn["amount"], txn["amount"], txn["dealer_id"], sid),
            )
        conn.execute("DELETE FROM dealer_transactions WHERE id = ? AND shop_id = ?", (txn_id, sid))
        conn.commit()
        return True
    finally:
        conn.close()


def get_dealer_transactions(dealer_id: int, shop_id: Optional[int] = None) -> list[dict]:
    """Return all transactions for a dealer in the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        return conn.execute(
            "SELECT * FROM dealer_transactions WHERE dealer_id = ? AND shop_id = ? ORDER BY created_at DESC",
            (dealer_id, sid),
        ).fetchall()
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Expenses CRUD (Shop-Scoped)
# ---------------------------------------------------------------------------

def create_expense(
    category: str,
    amount: float,
    description: Optional[str] = None,
    shop_id: Optional[int] = None,
) -> dict:
    """Insert a new expense for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cursor = conn.execute(
            "INSERT INTO expenses (shop_id, category, description, amount) VALUES (?, ?, ?, ?)",
            (sid, category, description, amount),
        )
        conn.commit()
        return conn.execute("SELECT * FROM expenses WHERE id = ? AND shop_id = ?", (cursor.lastrowid, sid)).fetchone()
    finally:
        conn.close()


def update_expense_amount(expense_id: int, new_amount: float, shop_id: Optional[int] = None) -> Optional[dict]:
    """Update an expense amount scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        conn.execute("UPDATE expenses SET amount = ? WHERE id = ? AND shop_id = ?", (new_amount, expense_id, sid))
        conn.commit()
        return conn.execute("SELECT * FROM expenses WHERE id = ? AND shop_id = ?", (expense_id, sid)).fetchone()
    finally:
        conn.close()


def get_expenses(month: Optional[str] = None, shop_id: Optional[int] = None) -> list[dict]:
    """Return expenses for the active shop, optionally filtered by month ('YYYY-MM')."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        if month:
            sql = (
                "SELECT * FROM expenses WHERE shop_id = ? AND TO_CHAR(created_at, 'YYYY-MM') = ? ORDER BY created_at DESC, id DESC"
                if IS_POSTGRES
                else "SELECT * FROM expenses WHERE shop_id = ? AND strftime('%Y-%m', created_at) = ? ORDER BY created_at DESC, id DESC"
            )
            return conn.execute(sql, (sid, month)).fetchall()
        return conn.execute(
            "SELECT * FROM expenses WHERE shop_id = ? ORDER BY created_at DESC, id DESC",
            (sid,),
        ).fetchall()
    finally:
        conn.close()


def get_expense_summary(month: Optional[str] = None, shop_id: Optional[int] = None) -> list[dict]:
    """Return expense totals grouped by category for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        if month:
            sql = (
                "SELECT category, COUNT(*) as count, SUM(amount) as total FROM expenses WHERE shop_id = ? AND TO_CHAR(created_at, 'YYYY-MM') = ? GROUP BY category ORDER BY total DESC"
                if IS_POSTGRES
                else "SELECT category, COUNT(*) as count, SUM(amount) as total FROM expenses WHERE shop_id = ? AND strftime('%Y-%m', created_at) = ? GROUP BY category ORDER BY total DESC"
            )
            return conn.execute(sql, (sid, month)).fetchall()
        return conn.execute(
            "SELECT category, COUNT(*) as count, SUM(amount) as total FROM expenses WHERE shop_id = ? GROUP BY category ORDER BY total DESC",
            (sid,),
        ).fetchall()
    finally:
        conn.close()


def delete_expense(expense_id: int, shop_id: Optional[int] = None) -> bool:
    """Delete an expense by id scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cursor = conn.execute("DELETE FROM expenses WHERE id = ? AND shop_id = ?", (expense_id, sid))
        conn.commit()
        return cursor.rowcount > 0
    finally:
        conn.close()


def get_today_expenses_total(shop_id: Optional[int] = None) -> float:
    """Return total expenses for today for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        today = date.today().isoformat()
        sql = (
            "SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE shop_id = ? AND (created_at)::date = (?)::date"
            if IS_POSTGRES
            else "SELECT COALESCE(SUM(amount), 0) as total FROM expenses WHERE shop_id = ? AND DATE(created_at) = DATE(?)"
        )
        row = conn.execute(sql, (sid, today)).fetchone()
        return float(row["total"]) if row else 0.0
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Chat History CRUD (Shop-Scoped)
# ---------------------------------------------------------------------------

def add_chat_message(
    role: str,
    message: str,
    language: str = "ta",
    intent: Optional[str] = None,
    metadata: Optional[dict] = None,
    shop_id: Optional[int] = None,
) -> dict:
    """Save a chat message for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        meta_str = json.dumps(metadata, ensure_ascii=False) if metadata else None
        cursor = conn.execute(
            "INSERT INTO chat_history (shop_id, role, message, intent, metadata_json, language) VALUES (?, ?, ?, ?, ?, ?)",
            (sid, role, message, intent, meta_str, language),
        )
        conn.commit()
        d = conn.execute("SELECT * FROM chat_history WHERE id = ? AND shop_id = ?", (cursor.lastrowid, sid)).fetchone()
        d["text"] = d["message"]
        d["structured_data"] = metadata
        return d
    finally:
        conn.close()


def get_chat_history(limit: int = 50, shop_id: Optional[int] = None) -> list[dict]:
    """Return the last N chat messages for the active shop in chronological order."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        rows = conn.execute(
            "SELECT * FROM chat_history WHERE shop_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
            (sid, limit),
        ).fetchall()
        result = []
        for d in reversed(rows):
            d["text"] = d["message"]
            try:
                d["structured_data"] = json.loads(d["metadata_json"]) if d.get("metadata_json") else None
            except json.JSONDecodeError:
                d["structured_data"] = None
            result.append(d)
        return result
    finally:
        conn.close()


def clear_chat_history(shop_id: Optional[int] = None) -> int:
    """Delete chat history for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cursor = conn.execute("DELETE FROM chat_history WHERE shop_id = ?", (sid,))
        conn.commit()
        return cursor.rowcount
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Analytics Helpers (Shop-Scoped)
# ---------------------------------------------------------------------------

def get_weekly_sales_and_expenses(shop_id: Optional[int] = None) -> list[dict]:
    """Return 7-day aligned revenue and expense buckets for charts scoped to active shop."""
    sid = _active_shop_id(shop_id)
    cutoff = (date.today() - timedelta(days=6)).isoformat()
    conn = get_db()
    try:
        sales_sql = (
            "SELECT (created_at)::date as day, COALESCE(SUM(total_price), 0) as revenue FROM sales WHERE shop_id = ? AND (created_at)::date >= (?)::date GROUP BY (created_at)::date"
            if IS_POSTGRES
            else "SELECT DATE(created_at) as day, COALESCE(SUM(total_price), 0) as revenue FROM sales WHERE shop_id = ? AND DATE(created_at) >= DATE(?) GROUP BY DATE(created_at)"
        )
        exp_sql = (
            "SELECT (created_at)::date as day, COALESCE(SUM(amount), 0) as expenses FROM expenses WHERE shop_id = ? AND (created_at)::date >= (?)::date GROUP BY (created_at)::date"
            if IS_POSTGRES
            else "SELECT DATE(created_at) as day, COALESCE(SUM(amount), 0) as expenses FROM expenses WHERE shop_id = ? AND DATE(created_at) >= DATE(?) GROUP BY DATE(created_at)"
        )
        sales_rows = conn.execute(sales_sql, (sid, cutoff)).fetchall()
        exp_rows = conn.execute(exp_sql, (sid, cutoff)).fetchall()
        sales_map = {str(r["day"]): float(r["revenue"]) for r in sales_rows}
        exp_map = {str(r["day"]): float(r["expenses"]) for r in exp_rows}
        today = date.today()
        series = []
        for i in range(6, -1, -1):
            d = today - timedelta(days=i)
            iso = d.isoformat()
            series.append({
                "date": iso,
                "day": d.strftime("%a"),
                "revenue": sales_map.get(iso, 0),
                "expenses": exp_map.get(iso, 0),
            })
        return series
    finally:
        conn.close()


def get_weekly_sales_trend(shop_id: Optional[int] = None) -> list[dict]:
    """Return daily sales totals for the past 7 days scoped to active shop."""
    sid = _active_shop_id(shop_id)
    cutoff = (date.today() - timedelta(days=6)).isoformat()
    conn = get_db()
    try:
        sql = (
            "SELECT (created_at)::date as day, COUNT(*) as count, COALESCE(SUM(total_price), 0) as total FROM sales WHERE shop_id = ? AND (created_at)::date >= (?)::date GROUP BY (created_at)::date ORDER BY day"
            if IS_POSTGRES
            else "SELECT DATE(created_at) as day, COUNT(*) as count, COALESCE(SUM(total_price), 0) as total FROM sales WHERE shop_id = ? AND DATE(created_at) >= DATE(?) GROUP BY DATE(created_at) ORDER BY day"
        )
        rows = conn.execute(sql, (sid, cutoff)).fetchall()
        for r in rows:
            r["day"] = str(r["day"])
        return rows
    finally:
        conn.close()


def get_top_items(limit: int = 10, shop_id: Optional[int] = None) -> list[dict]:
    """Return the top-selling items by revenue for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        return conn.execute(
            """SELECT item_name, unit, SUM(quantity) as total_qty, SUM(total_price) as total_revenue, COUNT(*) as sale_count
               FROM sales WHERE shop_id = ? GROUP BY item_name, unit ORDER BY total_revenue DESC LIMIT ?""",
            (sid, limit),
        ).fetchall()
    finally:
        conn.close()


def get_revenue_trends(days: int = 30, shop_id: Optional[int] = None) -> list[dict]:
    """Return daily revenue for the last N days scoped to active shop."""
    sid = _active_shop_id(shop_id)
    cutoff = (date.today() - timedelta(days=max(0, days - 1))).isoformat()
    conn = get_db()
    try:
        sql = (
            "SELECT (created_at)::date as day, COALESCE(SUM(total_price), 0) as revenue FROM sales WHERE shop_id = ? AND (created_at)::date >= (?)::date GROUP BY (created_at)::date ORDER BY day"
            if IS_POSTGRES
            else "SELECT DATE(created_at) as day, COALESCE(SUM(total_price), 0) as revenue FROM sales WHERE shop_id = ? AND DATE(created_at) >= DATE(?) GROUP BY DATE(created_at) ORDER BY day"
        )
        rows = conn.execute(sql, (sid, cutoff)).fetchall()
        for r in rows:
            r["day"] = str(r["day"])
        return rows
    finally:
        conn.close()


def get_period_summary(start: str, end: str, shop_id: Optional[int] = None) -> dict:
    """Return aggregate summary for a date range scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        sales_sql = (
            "SELECT COUNT(*) as count, COALESCE(SUM(total_price), 0) as total FROM sales WHERE shop_id = ? AND (created_at)::date BETWEEN (?)::date AND (?)::date"
            if IS_POSTGRES
            else "SELECT COUNT(*) as count, COALESCE(SUM(total_price), 0) as total FROM sales WHERE shop_id = ? AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)"
        )
        exp_sql = (
            "SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as total FROM expenses WHERE shop_id = ? AND (created_at)::date BETWEEN (?)::date AND (?)::date"
            if IS_POSTGRES
            else "SELECT COUNT(*) as count, COALESCE(SUM(amount), 0) as total FROM expenses WHERE shop_id = ? AND DATE(created_at) BETWEEN DATE(?) AND DATE(?)"
        )
        sales_row = conn.execute(sales_sql, (sid, start, end)).fetchone()
        expense_row = conn.execute(exp_sql, (sid, start, end)).fetchone()
        s_total = float(sales_row["total"]) if sales_row else 0.0
        e_total = float(expense_row["total"]) if expense_row else 0.0
        return {
            "period": {"start": start, "end": end},
            "sales": {"count": sales_row["count"] if sales_row else 0, "total": s_total},
            "expenses": {"count": expense_row["count"] if expense_row else 0, "total": e_total},
            "profit": s_total - e_total,
        }
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Full Snapshot Export & Atomic Restore (Shop-Scoped)
# ---------------------------------------------------------------------------

def export_shop_snapshot(shop_id: Optional[int] = None) -> dict:
    """Export all store records for the active shop."""
    sid = _active_shop_id(shop_id)
    dealers = get_dealers(shop_id=sid)
    dealer_txns = []
    for d in dealers:
        dealer_txns.extend(get_dealer_transactions(d["id"], shop_id=sid))
    return {
        "schema_version": 2,
        "exported_at": datetime.utcnow().isoformat() + "Z",
        "profile": get_business_profile(shop_id=sid),
        "sales": get_sales(shop_id=sid),
        "tailor_orders": get_tailor_orders(shop_id=sid),
        "dealers": dealers,
        "dealer_transactions": dealer_txns,
        "expenses": get_expenses(shop_id=sid),
    }


def restore_shop_snapshot(snapshot: dict, shop_id: Optional[int] = None) -> dict:
    """
    Restore an encrypted backup snapshot cleanly into the active shop
    (replacing active shop ledger data atomically while keeping shop PIN/ID intact).
    """
    if not isinstance(snapshot, dict):
        raise ValueError("Invalid snapshot payload.")
    sid = _active_shop_id(shop_id)

    profile = snapshot.get("profile") or {}
    if profile:
        update_business_profile(
            owner_name=profile.get("owner_name"),
            shop_name=profile.get("shop_name"),
            upi_id=profile.get("upi_id"),
            business_type=profile.get("business_type"),
            primary_language=profile.get("primary_language"),
            shop_id=sid,
        )

    conn = get_db()
    try:
        # Clear active shop records cleanly before importing snapshot
        conn.execute("DELETE FROM dealer_transactions WHERE shop_id = ?", (sid,))
        conn.execute("DELETE FROM dealers WHERE shop_id = ?", (sid,))
        conn.execute("DELETE FROM tailor_orders WHERE shop_id = ?", (sid,))
        conn.execute("DELETE FROM sales WHERE shop_id = ?", (sid,))
        conn.execute("DELETE FROM expenses WHERE shop_id = ?", (sid,))

        counts = {"sales": 0, "tailor_orders": 0, "dealers": 0, "expenses": 0}

        for s in snapshot.get("sales") or []:
            conn.execute(
                """INSERT INTO sales (shop_id, item_name, quantity, unit, unit_price, total_price, payment_mode, customer_name, language)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    sid,
                    sanitize_text(str(s.get("item_name") or "Item"), 120),
                    float(s.get("quantity") or 1),
                    sanitize_text(str(s.get("unit") or "piece"), 30),
                    float(s.get("unit_price") or 0),
                    float(s.get("total_price") or 0),
                    str(s.get("payment_mode") or "cash") if s.get("payment_mode") in ("cash", "upi", "credit") else "cash",
                    sanitize_text(s.get("customer_name"), 120) if s.get("customer_name") else None,
                    str(s.get("language") or "ta")[:10],
                ),
            )
            counts["sales"] += 1

        for o in snapshot.get("tailor_orders") or []:
            meas = o.get("measurements") or {}
            enc_meas = encrypt_text(json.dumps(meas, ensure_ascii=False))
            enc_phone = encrypt_text(sanitize_text(o.get("customer_phone"), 30)) if o.get("customer_phone") else None
            enc_notes = encrypt_text(sanitize_text(o.get("notes"), 400)) if o.get("notes") else None
            total_c = float(o.get("total_charge") or 0)
            adv_p = float(o.get("advance_paid") or 0)
            status = o.get("status") if o.get("status") in ("pending", "stitched", "delivered") else "pending"
            conn.execute(
                """INSERT INTO tailor_orders
                   (shop_id, customer_name, customer_phone, garment_type, measurements_json,
                    total_charge, advance_paid, balance_due, delivery_date, status, notes)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    sid,
                    sanitize_text(str(o.get("customer_name") or "Customer"), 120),
                    enc_phone,
                    sanitize_text(str(o.get("garment_type") or "shirt"), 40),
                    enc_meas,
                    total_c,
                    adv_p,
                    max(0.0, total_c - adv_p),
                    o.get("delivery_date"),
                    status,
                    enc_notes,
                ),
            )
            counts["tailor_orders"] += 1

        old_to_new_dealer: dict[int, int] = {}
        for d in snapshot.get("dealers") or []:
            enc_phone = encrypt_text(sanitize_text(d.get("phone"), 30)) if d.get("phone") else None
            cur = conn.execute(
                """INSERT INTO dealers (shop_id, name, phone, total_credit, total_paid, balance)
                   VALUES (?, ?, ?, ?, ?, ?)""",
                (
                    sid,
                    sanitize_text(str(d.get("name") or "Supplier"), 120),
                    enc_phone,
                    float(d.get("total_credit") or 0),
                    float(d.get("total_paid") or 0),
                    float(d.get("balance") or 0),
                ),
            )
            if d.get("id") is not None and cur.lastrowid:
                old_to_new_dealer[int(d["id"])] = int(cur.lastrowid)
            counts["dealers"] += 1

        for tx in snapshot.get("dealer_transactions") or []:
            mapped_did = old_to_new_dealer.get(int(tx.get("dealer_id", 0)))
            if mapped_did:
                tx_type = tx.get("transaction_type") if tx.get("transaction_type") in ("credit", "payment") else "credit"
                conn.execute(
                    """INSERT INTO dealer_transactions (shop_id, dealer_id, amount, transaction_type, description)
                       VALUES (?, ?, ?, ?, ?)""",
                    (sid, mapped_did, float(tx.get("amount") or 0), tx_type, sanitize_text(tx.get("description"), 250)),
                )

        for e in snapshot.get("expenses") or []:
            conn.execute(
                "INSERT INTO expenses (shop_id, category, description, amount) VALUES (?, ?, ?, ?)",
                (
                    sid,
                    sanitize_text(str(e.get("category") or "misc"), 40),
                    sanitize_text(e.get("description"), 250),
                    float(e.get("amount") or 0),
                ),
            )
            counts["expenses"] += 1

        conn.commit()
        return {"restored": counts, "shop_id": sid}
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Encrypted Separated Voice Recordings Vault (Shop-Scoped)
# ---------------------------------------------------------------------------

_ALLOWED_RECORDING_CATEGORIES = ("sales", "tailor", "dealers", "expenses", "translator", "summary", "navigation", "general")
_MAX_AUDIO_STORE_BYTES = 2 * 1024 * 1024  # Cap individual clip storage at 2 MB


def save_voice_recording(
    category: str = "general",
    language: str = "ta",
    stt_source: str = "browser",
    transcript: str = "",
    ai_reply: str = "",
    audio_bytes: Optional[bytes] = None,
    mime_type: str = "audio/wav",
    shop_id: Optional[int] = None,
) -> dict:
    """Save an encrypted, shop-isolated & category-separated voice recording entry."""
    sid = _active_shop_id(shop_id)
    clean_cat = category if category in _ALLOWED_RECORDING_CATEGORIES else "general"
    clean_transcript = sanitize_text(transcript, 2000)
    clean_reply = sanitize_text(ai_reply, 2000)
    enc_transcript = encrypt_text(clean_transcript) or ""
    enc_reply = encrypt_text(clean_reply) or ""

    store_bytes = audio_bytes if (audio_bytes and len(audio_bytes) <= _MAX_AUDIO_STORE_BYTES) else b""
    enc_audio = encrypt_bytes(store_bytes) if store_bytes else ""
    size_bytes = len(store_bytes)

    conn = get_db()
    try:
        cur = conn.execute(
            """INSERT INTO voice_recordings
               (shop_id, category, language, stt_source, transcript_enc, ai_reply_enc, audio_enc, mime_type, size_bytes)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            (sid, clean_cat, str(language or "ta")[:10], str(stt_source or "browser")[:40], enc_transcript, enc_reply, enc_audio, str(mime_type or "audio/wav")[:60], size_bytes),
        )
        conn.commit()
        return {
            "id": cur.lastrowid,
            "category": clean_cat,
            "language": language,
            "stt_source": stt_source,
            "transcript": clean_transcript,
            "ai_reply": clean_reply,
            "has_audio": bool(store_bytes),
            "size_bytes": size_bytes,
        }
    finally:
        conn.close()


def get_voice_recordings(
    category: Optional[str] = None,
    limit: int = 80,
    shop_id: Optional[int] = None,
) -> dict:
    """List decrypted metadata of recordings separated by category strictly for the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cat_rows = conn.execute(
            "SELECT category, COUNT(*) AS cnt FROM voice_recordings WHERE shop_id = ? GROUP BY category",
            (sid,),
        ).fetchall()
        counts = {r["category"]: int(r["cnt"]) for r in cat_rows}
        counts["all"] = sum(counts.values())

        if category and category != "all":
            rows = conn.execute(
                """SELECT id, shop_id, category, language, stt_source, transcript_enc, ai_reply_enc, mime_type, size_bytes, created_at
                   FROM voice_recordings WHERE shop_id = ? AND category = ?
                   ORDER BY id DESC LIMIT ?""",
                (sid, category, int(limit)),
            ).fetchall()
        else:
            rows = conn.execute(
                """SELECT id, shop_id, category, language, stt_source, transcript_enc, ai_reply_enc, mime_type, size_bytes, created_at
                   FROM voice_recordings WHERE shop_id = ?
                   ORDER BY id DESC LIMIT ?""",
                (sid, int(limit)),
            ).fetchall()

        items = []
        for r in rows:
            items.append({
                "id": r["id"],
                "category": r["category"],
                "language": r["language"],
                "stt_source": r["stt_source"],
                "transcript": decrypt_text(r.get("transcript_enc")) or "",
                "ai_reply": decrypt_text(r.get("ai_reply_enc")) or "",
                "mime_type": r.get("mime_type") or "audio/wav",
                "has_audio": int(r.get("size_bytes") or 0) > 0,
                "size_bytes": int(r.get("size_bytes") or 0),
                "created_at": str(r.get("created_at") or ""),
            })
        return {"recordings": items, "counts": counts}
    finally:
        conn.close()


def get_voice_recording_audio(recording_id: int, shop_id: Optional[int] = None) -> Optional[tuple[bytes, str]]:
    """Decrypt and return raw audio bytes ONLY if owned by the active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        row = conn.execute(
            "SELECT audio_enc, mime_type FROM voice_recordings WHERE id = ? AND shop_id = ?",
            (int(recording_id), sid),
        ).fetchone()
        if not row or not row.get("audio_enc"):
            return None
        audio_bytes = decrypt_bytes(row["audio_enc"])
        if not audio_bytes:
            return None
        return audio_bytes, row.get("mime_type") or "audio/wav"
    finally:
        conn.close()


def delete_voice_recording(recording_id: int, shop_id: Optional[int] = None) -> bool:
    """Delete a voice recording strictly scoped to active shop."""
    sid = _active_shop_id(shop_id)
    conn = get_db()
    try:
        cur = conn.execute("DELETE FROM voice_recordings WHERE id = ? AND shop_id = ?", (int(recording_id), sid))
        conn.commit()
        return cur.rowcount > 0
    finally:
        conn.close()
