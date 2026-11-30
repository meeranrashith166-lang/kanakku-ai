"""
Kanakku AI Security Module
Provides:
- Device-local / cloud-configured Fernet (AES-128-CBC + HMAC-SHA256) field encryption
- Portable passphrase-protected backup encryption (PBKDF2-HMAC-SHA256 + Fernet)
- Salted PBKDF2-HMAC-SHA256 PIN & Recovery-Code hashing (200,000 iterations)
- Blind-indexed HMAC mobile lookup hashes (no plaintext mobile required for lookup)
- HMAC-SHA256 signed session tokens scoped by shop_id with expiration
- Proxy-aware client IP extraction, brute-force PIN lockout & per-IP rate limiting
- Input sanitization & strict malware/magic-byte upload validation
"""

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from collections import defaultdict
from contextvars import ContextVar
from typing import AsyncGenerator, Optional

from cryptography.fernet import Fernet, InvalidToken
from fastapi import Header, HTTPException, Request

from backend.config import DEVICE_KEY_PATH, MAX_UPLOAD_BYTES

_CURRENT_SHOP_ID: ContextVar[int] = ContextVar("current_shop_id", default=1)


def get_current_shop_id() -> int:
    """Return the authenticated shop_id for the active request context."""
    return _CURRENT_SHOP_ID.get()


def _load_or_create_device_secret() -> bytes:
    """Load or generate a 32-byte master key stored outside the database."""
    env_key = os.getenv("KANAKKU_DEVICE_KEY", "").strip()
    if env_key:
        try:
            Fernet(env_key.encode("utf-8"))
            return env_key.encode("utf-8")
        except (ValueError, TypeError) as exc:
            print(f"[Security] Invalid KANAKKU_DEVICE_KEY ignored: {exc}")

    key_dir = os.path.dirname(DEVICE_KEY_PATH)
    if key_dir:
        os.makedirs(key_dir, exist_ok=True)

    if os.path.exists(DEVICE_KEY_PATH):
        with open(DEVICE_KEY_PATH, "rb") as f:
            key = f.read().strip()
            try:
                Fernet(key)
                return key
            except (ValueError, TypeError) as exc:
                print(f"[Security] Rotating invalid device key: {exc}")

    new_key = Fernet.generate_key()
    with open(DEVICE_KEY_PATH, "wb") as f:
        f.write(new_key)
    try:
        os.chmod(DEVICE_KEY_PATH, 0o600)
    except OSError as exc:
        print(f"[Security] chmod skipped: {exc}")
    return new_key


_FERNET_KEY = _load_or_create_device_secret()
_FERNET = Fernet(_FERNET_KEY)
_SESSION_SECRET = hashlib.sha256(_FERNET_KEY + b"|kanakku-session").digest()
_MOBILE_INDEX_SECRET = hashlib.sha256(_FERNET_KEY + b"|kanakku-mobile-idx").digest()


# ---------------------------------------------------------------------------
# Field-Level Encryption & Portable Backups
# ---------------------------------------------------------------------------

def encrypt_text(plain: Optional[str]) -> Optional[str]:
    """Encrypt sensitive plaintext with device/server Fernet key."""
    if plain is None or plain == "":
        return plain
    if str(plain).startswith("enc:"):
        return plain
    token = _FERNET.encrypt(str(plain).encode("utf-8")).decode("ascii")
    return f"enc:{token}"


def decrypt_text(cipher: Optional[str]) -> Optional[str]:
    """Decrypt enc:-prefixed ciphertext; pass through legacy plaintext safely."""
    if cipher is None or cipher == "":
        return cipher
    s = str(cipher)
    if not s.startswith("enc:"):
        return s
    try:
        return _FERNET.decrypt(s[4:].encode("ascii")).decode("utf-8")
    except (InvalidToken, ValueError):
        return ""


def encrypt_bytes(data: Optional[bytes]) -> str:
    """Encrypt raw binary audio/data with the shop's Fernet master key."""
    if not data:
        return ""
    token = _FERNET.encrypt(base64.b64encode(data)).decode("ascii")
    return f"encb:{token}"


def decrypt_bytes(cipher: Optional[str]) -> bytes:
    """Decrypt encb:-prefixed encrypted binary data safely."""
    if not cipher or not str(cipher).startswith("encb:"):
        return b""
    try:
        b64_bytes = _FERNET.decrypt(str(cipher)[5:].encode("ascii"))
        return base64.b64decode(b64_bytes)
    except (InvalidToken, ValueError):
        return b""


def _derive_passphrase_fernet(passphrase: str, salt: bytes) -> Fernet:
    dk = hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, 200_000, dklen=32)
    return Fernet(base64.urlsafe_b64encode(dk))


def encrypt_portable_backup(plain_json: str, passphrase: Optional[str] = None) -> str:
    """
    Encrypt backup JSON either with a user passphrase (pbkv2: — portable across servers/devices)
    or with the active server Fernet key (enc:).
    """
    if passphrase and passphrase.strip():
        salt = secrets.token_bytes(16)
        fernet = _derive_passphrase_fernet(passphrase.strip(), salt)
        token = fernet.encrypt(plain_json.encode("utf-8")).decode("ascii")
        b64_salt = base64.urlsafe_b64encode(salt).decode("ascii")
        return f"pbkv2:{b64_salt}:{token}"
    return encrypt_text(plain_json) or ""


def decrypt_portable_backup(blob_text: str, passphrase: Optional[str] = None) -> str:
    """Decrypt either pbkv2:<salt>:<token> (passphrase) or enc:<token> (server key)."""
    s = (blob_text or "").strip()
    if not s:
        raise ValueError("Empty backup file.")

    if s.startswith("pbkv2:"):
        parts = s.split(":", 2)
        if len(parts) != 3:
            raise ValueError("Corrupted portable backup header.")
        if not passphrase or not passphrase.strip():
            raise ValueError("Backup passphrase (PIN or Recovery Code) is required to unlock this backup.")
        try:
            salt = base64.urlsafe_b64decode(parts[1].encode("ascii"))
            fernet = _derive_passphrase_fernet(passphrase.strip(), salt)
            return fernet.decrypt(parts[2].encode("ascii")).decode("utf-8")
        except (InvalidToken, ValueError) as exc:
            raise ValueError("Incorrect backup passphrase or corrupted backup file.") from exc

    if s.startswith("enc:"):
        plain = decrypt_text(s)
        if not plain:
            raise ValueError("Could not decrypt backup with this device key. Provide original backup passphrase if exported separately.")
        return plain

    raise ValueError("Unsupported backup format.")


def hash_mobile_lookup(mobile_number: Optional[str]) -> str:
    """Create a deterministic HMAC blind index for normalized mobile numbers."""
    digits = re.sub(r"\D", "", str(mobile_number or ""))
    if len(digits) > 10 and digits.startswith("91") and len(digits) == 12:
        digits = digits[2:]
    if not digits:
        return ""
    return hmac.new(_MOBILE_INDEX_SECRET, digits.encode("ascii"), hashlib.sha256).hexdigest()


# ---------------------------------------------------------------------------
# PIN / Recovery Hashing & Scoped Session Tokens
# ---------------------------------------------------------------------------

def hash_pin(pin: str, salt_hex: Optional[str] = None) -> tuple[str, str]:
    """Hash a secret PIN/recovery code using PBKDF2-HMAC-SHA256 with 200,000 iterations."""
    salt = bytes.fromhex(salt_hex) if salt_hex else secrets.token_bytes(16)
    dk = hashlib.pbkdf2_hmac("sha256", pin.encode("utf-8"), salt, 200_000)
    return dk.hex(), salt.hex()


def verify_pin(pin: str, stored_hash: str, salt_hex: str) -> bool:
    """Constant-time verification against a stored PBKDF2 hash."""
    if not stored_hash or not salt_hex:
        return False
    candidate, _ = hash_pin(pin, salt_hex)
    return hmac.compare_digest(candidate, stored_hash)


def generate_recovery_code() -> str:
    """Generate a human-friendly 6-digit recovery code for forgotten-PIN resets."""
    return f"{secrets.randbelow(900000) + 100000}"


def create_session_token(shop_id: int = 1, ttl_seconds: int = 86400 * 30) -> str:
    """Issue a signed HMAC-SHA256 session token valid until explicit logout (30-day TTL)."""
    payload = {
        "shop_id": int(shop_id),
        "iat": int(time.time()),
        "exp": int(time.time()) + ttl_seconds,
        "jti": secrets.token_hex(12),
    }
    b64_payload = base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).decode("ascii")
    sig = hmac.new(_SESSION_SECRET, b64_payload.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64_payload}.{sig}"


def decode_session_token(token: Optional[str]) -> Optional[dict]:
    """Verify HMAC signature and expiration of a session token, returning claims if valid."""
    if not token or "." not in token:
        return None
    try:
        b64_payload, sig = token.split(".", 1)
        expected_sig = hmac.new(_SESSION_SECRET, b64_payload.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected_sig):
            return None
        payload = json.loads(base64.urlsafe_b64decode(b64_payload.encode("ascii")).decode("utf-8"))
        if int(payload.get("exp", 0)) <= int(time.time()):
            return None
        payload.setdefault("shop_id", 1)
        return payload
    except Exception:
        return None


def verify_session_token(token: Optional[str]) -> bool:
    """Return True if a session token has a valid signature and is unexpired."""
    return decode_session_token(token) is not None


# ---------------------------------------------------------------------------
# Proxy-Aware Rate Limiting & PIN Brute-Force Lockout
# ---------------------------------------------------------------------------

_RATE_BUCKETS: dict[str, list[float]] = defaultdict(list)
_PIN_FAILURES: dict[str, dict] = {}


def get_client_ip(request: Request) -> str:
    """Extract client IP safely across reverse proxies (Render, Cloudflare, Nginx)."""
    fwd = (request.headers.get("x-forwarded-for") or "").strip()
    if fwd:
        first = fwd.split(",")[0].strip()
        if first and len(first) <= 64:
            return first
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    if real_ip and len(real_ip) <= 64:
        return real_ip
    return request.client.host if request.client else "local"


def reset_security_state() -> None:
    """Reset in-memory rate limiters (used in automated tests)."""
    _RATE_BUCKETS.clear()
    _PIN_FAILURES.clear()


def check_rate_limit(key: str, max_requests: int = 120, window_seconds: int = 60) -> None:
    """Sliding-window rate limiter against DoS and scraping."""
    now = time.time()
    bucket = _RATE_BUCKETS[key]
    _RATE_BUCKETS[key] = [ts for ts in bucket if now - ts < window_seconds]
    if len(_RATE_BUCKETS[key]) >= max_requests:
        raise HTTPException(status_code=429, detail="Too many requests. Please slow down.")
    _RATE_BUCKETS[key].append(now)


def check_pin_lockout(lock_key: str) -> None:
    """Block PIN/recovery attempts after 5 consecutive failures for 60 seconds."""
    entry = _PIN_FAILURES.get(lock_key)
    if entry and entry.get("locked_until", 0) > time.time():
        remaining = int(entry["locked_until"] - time.time()) + 1
        raise HTTPException(
            status_code=429,
            detail=f"Too many wrong attempts. Locked for {remaining}s.",
        )


def record_pin_failure(lock_key: str) -> int:
    """Increment failure count and lock after 5 bad attempts."""
    entry = _PIN_FAILURES.setdefault(lock_key, {"count": 0, "locked_until": 0})
    entry["count"] += 1
    if entry["count"] >= 5:
        entry["locked_until"] = time.time() + 60
        entry["count"] = 0
        return 0
    return 5 - entry["count"]


def clear_pin_failures(lock_key: str) -> None:
    _PIN_FAILURES.pop(lock_key, None)


# ---------------------------------------------------------------------------
# FastAPI Auth Dependency (Sets Request-Scoped shop_id ContextVar)
# ---------------------------------------------------------------------------

async def require_auth(
    request: Request,
    authorization: Optional[str] = Header(None),
    x_session_token: Optional[str] = Header(None),
) -> AsyncGenerator[int, None]:
    """
    Enforce authentication once at least one shop has registered a PIN lock,
    and bind the authenticated shop_id to the current asyncio request context.
    """
    from backend import database as db

    if not db.is_pin_configured():
        token_ctx = _CURRENT_SHOP_ID.set(1)
        try:
            yield 1
        finally:
            _CURRENT_SHOP_ID.reset(token_ctx)
        return

    token = x_session_token
    if not token and authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()

    claims = decode_session_token(token)
    if not claims:
        raise HTTPException(status_code=401, detail="Device locked. Please unlock with your PIN.")

    shop_id = int(claims.get("shop_id", 1))
    if not db.shop_exists(shop_id):
        raise HTTPException(status_code=401, detail="Shop session no longer exists. Please log in again.")

    token_ctx = _CURRENT_SHOP_ID.set(shop_id)
    try:
        yield shop_id
    finally:
        _CURRENT_SHOP_ID.reset(token_ctx)


# ---------------------------------------------------------------------------
# Input Sanitization & Upload Validation
# ---------------------------------------------------------------------------

_HTML_TAG_RE = re.compile(r"<[^>]+>")
_EICAR_SIG = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"
_MALWARE_PREFIXES = (b"MZ", b"\x7fELF", b"#!", b"<?php", b"<script", b"<html", b"PK\x03\x04")


def sanitize_text(value: Optional[str], max_len: int = 500) -> str:
    """Strip HTML tags and dangerous control chars to prevent stored XSS."""
    if not value:
        return ""
    cleaned = _HTML_TAG_RE.sub("", str(value))
    cleaned = "".join(ch for ch in cleaned if ch >= " " or ch in "\n\t")
    return cleaned.strip()[:max_len]


def _matches_magic_bytes(data: bytes, allowed_prefixes: tuple[str, ...]) -> bool:
    """Verify real binary file signatures so spoofed Content-Type headers are caught."""
    if any(p.startswith("image/") for p in allowed_prefixes):
        return (
            data.startswith(b"\xff\xd8\xff")                              # JPEG
            or data.startswith(b"\x89PNG\r\n\x1a\n")                      # PNG
            or data.startswith((b"GIF87a", b"GIF89a"))                    # GIF
            or data.startswith(b"BM")                                     # BMP
            or (data.startswith(b"RIFF") and data[8:12] == b"WEBP")       # WEBP
        )
    if any(p.startswith("audio/") for p in allowed_prefixes):
        return (
            (data.startswith(b"RIFF") and data[8:12] == b"WAVE")          # WAV (Wispr 16kHz)
            or data.startswith(b"\x1a\x45\xdf\xa3")                       # WebM / Matroska
            or data.startswith(b"OggS")                                   # OGG / Opus
            or data.startswith(b"ID3")                                    # MP3
            or (len(data) >= 2 and data[0] == 0xFF and (data[1] & 0xE0) == 0xE0)  # MP3 frame
            or (len(data) >= 8 and data[4:8] == b"ftyp")                  # M4A / MP4 audio
            or data.startswith(b"fLaC")                                   # FLAC
        )
    return True


def validate_upload_bytes(data: bytes, content_type: Optional[str], allowed_prefixes: tuple[str, ...]) -> None:
    """Validate upload size, MIME type, virus/executable signatures, and magic bytes."""
    if not data:
        raise HTTPException(status_code=400, detail="Empty file uploaded.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="File exceeds 10 MB security limit.")
    if _EICAR_SIG in data:
        raise HTTPException(status_code=400, detail="Malware / virus test signature detected and blocked.")
    lower_head = data[:128].lstrip().lower()
    if any(data.startswith(sig) for sig in _MALWARE_PREFIXES) or any(
        tok in lower_head for tok in (b"<script", b"<?php", b"#!/bin")
    ):
        raise HTTPException(status_code=400, detail="Executable or script payload blocked.")
    ct = (content_type or "").lower()
    if ct and not any(ct.startswith(p) for p in allowed_prefixes):
        raise HTTPException(status_code=400, detail="Unsupported or unsafe file type.")
    if not _matches_magic_bytes(data, allowed_prefixes):
        raise HTTPException(status_code=400, detail="File content does not match allowed image/audio format.")
