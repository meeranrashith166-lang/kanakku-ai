"""
Profile Router — Business type & language onboarding/settings.
"""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from backend import database as db
from backend.config import BUSINESS_TYPES, SUPPORTED_LANGUAGES
from backend.services.security import require_auth, sanitize_text

router = APIRouter(prefix="/api/profile", tags=["profile"], dependencies=[Depends(require_auth)])


class ProfileUpdate(BaseModel):
    owner_name: Optional[str] = Field(None, max_length=100)
    shop_name: Optional[str] = Field(None, max_length=100)
    mobile_number: Optional[str] = Field(None, max_length=20)
    upi_id: Optional[str] = Field(None, max_length=80)
    business_type: Optional[str] = Field(None, max_length=30)
    primary_language: Optional[str] = Field(None, max_length=10)


@router.get("")
def get_profile():
    """Get active business profile and available trade types."""
    profile = db.get_business_profile()
    return {
        "profile": profile,
        "business_types": BUSINESS_TYPES,
        "supported_languages": SUPPORTED_LANGUAGES,
    }


@router.post("")
def update_profile(data: ProfileUpdate):
    """Update shop name, trade mode, or default language."""
    if data.business_type and data.business_type not in BUSINESS_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid business_type. Must be one of: {list(BUSINESS_TYPES.keys())}",
        )
    updated = db.update_business_profile(
        owner_name=sanitize_text(data.owner_name, 100) if data.owner_name is not None else None,
        shop_name=sanitize_text(data.shop_name, 100) if data.shop_name is not None else None,
        mobile_number=data.mobile_number,
        upi_id=data.upi_id,
        business_type=data.business_type,
        primary_language=data.primary_language,
    )
    return {"profile": updated, "message": "Profile updated successfully"}
