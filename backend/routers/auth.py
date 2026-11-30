"""
Auth & Multi-Shop Vault Router — Simple PIN Lock, Forgotten-PIN Recovery Code,
Multi-Shop Isolation, and Encrypted Backup/Restore (.kanakku).
"""

import json
import re
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
from pydantic import BaseModel, Field

from backend import database as db
from backend.config import BUSINESS_TYPES, MAX_UPLOAD_BYTES
from backend.services.security import (
    _EICAR_SIG,
    _MALWARE_PREFIXES,
    check_pin_lockout,
    clear_pin_failures,
    create_session_token,
    decrypt_portable_backup,
    encrypt_portable_backup,
    generate_recovery_code,
    get_client_ip,
    hash_pin,
    record_pin_failure,
    require_auth,
    sanitize_text,
    verify_pin,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

_PIN_RE = re.compile(r"^\d{4,6}$")
_RECOVERY_RE = re.compile(r"^\d{6}$")
_MOBILE_RE = re.compile(r"^\+?\d{10,15}$")


class RegisterRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=6)
    owner_name: Optional[str] = Field(None, max_length=100)
    shop_name: Optional[str] = Field(None, max_length=100)
    mobile_number: str = Field(..., min_length=10, max_length=16)
    upi_id: Optional[str] = Field(None, max_length=80)
    business_type: str = "tailor"
    primary_language: str = "en"
    biometric_enabled: bool = False


class LoginRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=6)
    mobile_number: Optional[str] = Field(None, max_length=16)
    shop_id: Optional[int] = None


class ResetPinRequest(BaseModel):
    mobile_number: str = Field(..., min_length=10, max_length=16)
    recovery_code: str = Field(..., min_length=6, max_length=6)
    new_pin: str = Field(..., min_length=4, max_length=6)


class ChangePinRequest(BaseModel):
    pin: str = Field(..., min_length=4, max_length=6)


@router.get("/status")
def auth_status(shop_id: Optional[int] = Query(None)):
    """Check registration & storage status without leaking other tenants' PII."""
    total_shops = db.count_registered_shops()
    target_id = shop_id if (shop_id and total_shops > 0 and db.shop_exists(shop_id)) else (1 if total_shops == 1 else None)

    if total_shops == 0:
        profile = db.get_business_profile(shop_id=1)
        return {
            "is_registered": False,
            "total_shops": 0,
            "multi_shop": False,
            "biometric_enabled": False,
            "device_only": not db.IS_POSTGRES,
            "storage_engine": "postgresql" if db.IS_POSTGRES else "sqlite",
            "shop_name": profile.get("shop_name", "கணக்கு AI கடை"),
            "business_type": profile.get("business_type", "general"),
            "primary_language": profile.get("primary_language", "en"),
        }

    if target_id and (total_shops == 1 or shop_id is not None):
        cfg = db.get_shop_auth_by_id(target_id)
        profile = db.get_business_profile(shop_id=target_id)
        return {
            "is_registered": cfg is not None,
            "total_shops": total_shops,
            "multi_shop": total_shops > 1,
            "shop_id": target_id,
            "biometric_enabled": bool(cfg.get("biometric_enabled")) if cfg else False,
            "device_only": not db.IS_POSTGRES,
            "storage_engine": "postgresql" if db.IS_POSTGRES else "sqlite",
            "shop_name": profile.get("shop_name", "கணக்கு AI கடை") if total_shops == 1 else "Kanakku AI Shop",
            "business_type": profile.get("business_type", "general"),
            "primary_language": profile.get("primary_language", "en"),
        }

    return {
        "is_registered": True,
        "total_shops": total_shops,
        "multi_shop": True,
        "shop_id": None,
        "biometric_enabled": False,
        "device_only": not db.IS_POSTGRES,
        "storage_engine": "postgresql" if db.IS_POSTGRES else "sqlite",
        "shop_name": "Kanakku AI",
        "business_type": "general",
        "primary_language": "en",
    }


@router.post("/register")
def register_shopkeeper(data: RegisterRequest, request: Request):
    """
    Simple guided registration for shopkeepers (supports multiple isolated shops):
    Language -> User/Org Name + Mobile Number -> 4-6 digit numeric PIN.
    Generates a one-time 6-digit Recovery Code for forgotten-PIN resets.
    """
    if not _PIN_RE.match(data.pin):
        raise HTTPException(status_code=400, detail="PIN must be 4 to 6 digits.")
    clean_mobile = re.sub(r"[\s\-()]", "", data.mobile_number)
    if not _MOBILE_RE.match(clean_mobile):
        raise HTTPException(status_code=400, detail="Enter a valid 10-digit mobile number.")
    if data.business_type not in BUSINESS_TYPES:
        raise HTTPException(status_code=400, detail="Invalid business type.")

    pin_hash, pin_salt = hash_pin(data.pin)
    recovery_code = generate_recovery_code()
    rec_hash, rec_salt = hash_pin(recovery_code)

    clean_owner = sanitize_text(data.owner_name, 100) or ""
    clean_shop = sanitize_text(data.shop_name, 100) or clean_owner or "என் கடை"

    try:
        profile = db.register_shop(
            owner_name=clean_owner,
            shop_name=clean_shop,
            mobile_number=clean_mobile,
            upi_id=data.upi_id,
            business_type=data.business_type,
            primary_language=data.primary_language,
            pin_hash=pin_hash,
            pin_salt=pin_salt,
            recovery_hash=rec_hash,
            recovery_salt=rec_salt,
            biometric_enabled=data.biometric_enabled,
        )
    except ValueError as exc:
        if "DUPLICATE_MOBILE" in str(exc):
            raise HTTPException(
                status_code=409,
                detail="This mobile number is already registered. Please log in with your PIN or reset PIN.",
            )
        raise

    token = create_session_token(shop_id=int(profile["id"]))
    return {
        "message": "Registered & encrypted",
        "token": token,
        "shop_id": int(profile["id"]),
        "recovery_code": recovery_code,
        "profile": profile,
    }


@router.post("/login")
def unlock_with_pin(data: LoginRequest, request: Request):
    """Unlock the targeted shop vault using PIN (+ mobile/shop_id when multi-shop)."""
    ip = get_client_ip(request)
    if not _PIN_RE.match(data.pin):
        raise HTTPException(status_code=400, detail="PIN must be 4 to 6 digits.")

    cfg = None
    if data.mobile_number and data.mobile_number.strip():
        clean_mobile = re.sub(r"[\s\-()]", "", data.mobile_number)
        cfg = db.get_shop_auth_by_mobile(clean_mobile)
        lock_key = f"login:{ip}:{clean_mobile[-10:]}"
    elif data.shop_id:
        cfg = db.get_shop_auth_by_id(int(data.shop_id))
        lock_key = f"login:{ip}:shop:{int(data.shop_id)}"
    else:
        total = db.count_registered_shops()
        if total == 0:
            raise HTTPException(status_code=404, detail="No shop registered yet.")
        if total > 1:
            raise HTTPException(status_code=400, detail="Multiple shops exist. Enter your mobile number and PIN.")
        cfg = db.get_shop_auth_by_id(1)
        lock_key = f"login:{ip}:shop:1"

    check_pin_lockout(lock_key)

    if not cfg:
        record_pin_failure(lock_key)
        raise HTTPException(status_code=401, detail="Shop not found or wrong PIN.")

    if not verify_pin(data.pin, cfg["pin_hash"], cfg["pin_salt"]):
        remaining = record_pin_failure(lock_key)
        raise HTTPException(
            status_code=401,
            detail=f"Wrong PIN. {remaining} attempts left before 60s lock." if remaining > 0 else "Too many wrong PIN attempts. Locked for 60s.",
        )

    clear_pin_failures(lock_key)
    shop_id = int(cfg["id"])
    token = create_session_token(shop_id=shop_id)
    return {
        "message": "Unlocked",
        "token": token,
        "shop_id": shop_id,
        "profile": db.get_business_profile(shop_id=shop_id),
    }


@router.post("/reset-pin")
def reset_forgotten_pin(data: ResetPinRequest, request: Request):
    """Reset a forgotten PIN using registered mobile number + 6-digit recovery code."""
    ip = get_client_ip(request)
    clean_mobile = re.sub(r"[\s\-()]", "", data.mobile_number)
    if not _MOBILE_RE.match(clean_mobile):
        raise HTTPException(status_code=400, detail="Enter a valid 10-digit mobile number.")
    if not _RECOVERY_RE.match(data.recovery_code.strip()):
        raise HTTPException(status_code=400, detail="Recovery code must be 6 digits.")
    if not _PIN_RE.match(data.new_pin):
        raise HTTPException(status_code=400, detail="New PIN must be 4 to 6 digits.")

    lock_key = f"reset:{ip}:{clean_mobile[-10:]}"
    check_pin_lockout(lock_key)

    cfg = db.get_shop_auth_by_mobile(clean_mobile)
    if not cfg or not cfg.get("recovery_hash"):
        record_pin_failure(lock_key)
        raise HTTPException(status_code=401, detail="Mobile number or recovery code is invalid.")

    if not verify_pin(data.recovery_code.strip(), cfg["recovery_hash"], cfg["recovery_salt"]):
        remaining = record_pin_failure(lock_key)
        raise HTTPException(
            status_code=401,
            detail=f"Invalid recovery code. {remaining} attempts left." if remaining > 0 else "Too many attempts. Locked for 60s.",
        )

    clear_pin_failures(lock_key)
    shop_id = int(cfg["id"])
    new_pin_hash, new_pin_salt = hash_pin(data.new_pin)
    next_recovery = generate_recovery_code()
    next_rec_hash, next_rec_salt = hash_pin(next_recovery)

    db.set_auth_pin(
        new_pin_hash,
        new_pin_salt,
        biometric_enabled=bool(cfg.get("biometric_enabled")),
        shop_id=shop_id,
        recovery_hash=next_rec_hash,
        recovery_salt=next_rec_salt,
    )
    token = create_session_token(shop_id=shop_id)
    return {
        "message": "PIN reset successfully",
        "token": token,
        "shop_id": shop_id,
        "recovery_code": next_recovery,
        "profile": db.get_business_profile(shop_id=shop_id),
    }


@router.post("/change-pin")
def change_pin(data: ChangePinRequest, shop_id: int = Depends(require_auth)):
    """Change the PIN for the currently unlocked shop."""
    if not _PIN_RE.match(data.pin):
        raise HTTPException(status_code=400, detail="PIN must be 4 to 6 digits.")
    pin_hash, pin_salt = hash_pin(data.pin)
    cfg = db.get_shop_auth_by_id(shop_id)
    bio = bool(cfg.get("biometric_enabled")) if cfg else False
    db.set_auth_pin(pin_hash, pin_salt, biometric_enabled=bio, shop_id=shop_id)
    return {"message": "PIN updated successfully", "token": create_session_token(shop_id=shop_id)}


@router.post("/regenerate-recovery")
def regenerate_recovery(shop_id: int = Depends(require_auth)):
    """Generate a fresh 6-digit recovery code for the currently unlocked shop."""
    cfg = db.get_shop_auth_by_id(shop_id)
    if not cfg:
        raise HTTPException(status_code=404, detail="Shop not registered yet.")
    new_code = generate_recovery_code()
    rec_hash, rec_salt = hash_pin(new_code)
    db.set_auth_pin(
        cfg["pin_hash"],
        cfg["pin_salt"],
        biometric_enabled=bool(cfg.get("biometric_enabled")),
        shop_id=shop_id,
        recovery_hash=rec_hash,
        recovery_salt=rec_salt,
    )
    return {"recovery_code": new_code, "message": "New recovery code generated. Save it safely."}


@router.get("/backup")
def download_encrypted_backup(
    passphrase: Optional[str] = Query(None, max_length=64),
    shop_id: int = Depends(require_auth),
):
    """Export an encrypted snapshot (.kanakku) of only the active shop's records."""
    snapshot = db.export_shop_snapshot(shop_id=shop_id)
    payload_json = json.dumps(snapshot, ensure_ascii=False, default=str)
    encrypted_blob = encrypt_portable_backup(payload_json, passphrase=passphrase)
    return Response(
        content=encrypted_blob,
        media_type="application/octet-stream",
        headers={"Content-Disposition": 'attachment; filename="kanakku-local-backup.kanakku"'},
    )


@router.post("/restore")
async def restore_encrypted_backup(
    backup: UploadFile = File(...),
    passphrase: Optional[str] = Form(None),
    shop_id: int = Depends(require_auth),
):
    """Restore an encrypted .kanakku backup snapshot into the active unlocked shop."""
    raw = await backup.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty backup file uploaded.")
    if len(raw) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Backup file exceeds 10 MB limit.")
    if _EICAR_SIG in raw or any(raw.startswith(sig) for sig in _MALWARE_PREFIXES):
        raise HTTPException(status_code=400, detail="Malware or executable payload blocked.")

    try:
        blob_text = raw.decode("utf-8")
        plain_json = decrypt_portable_backup(blob_text, passphrase=passphrase)
        snapshot = json.loads(plain_json)
    except (UnicodeDecodeError, ValueError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    result = db.restore_shop_snapshot(snapshot, shop_id=shop_id)
    return {
        "message": "Backup restored successfully",
        "shop_id": shop_id,
        "restored": result["restored"],
        "profile": db.get_business_profile(shop_id=shop_id),
    }
