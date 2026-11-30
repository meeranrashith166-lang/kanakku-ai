"""
Recordings Vault Router — Encrypted, category-separated voice recordings & transcripts per shop.
"""

from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Response

from backend import database as db
from backend.services.security import get_current_shop_id, require_auth

router = APIRouter(prefix="/api/recordings", tags=["recordings"], dependencies=[Depends(require_auth)])


@router.get("")
def list_recordings(
    category: Optional[str] = Query(None, description="Filter by category: sales, tailor, dealers, expenses, translator, summary, general"),
    limit: int = Query(80, ge=1, le=200),
):
    """List encrypted recordings safely decrypted only for the authenticated shop."""
    return db.get_voice_recordings(category=category, limit=limit, shop_id=get_current_shop_id())


@router.get("/{recording_id}/audio")
def stream_recording_audio(recording_id: int):
    """Decrypt and stream the original voice clip cleanly for playback."""
    res = db.get_voice_recording_audio(recording_id=recording_id, shop_id=get_current_shop_id())
    if not res:
        raise HTTPException(status_code=404, detail="Audio recording not found")
    audio_bytes, mime_type = res
    return Response(
        content=audio_bytes,
        media_type=mime_type,
        headers={"Cache-Control": "no-store"},
    )


@router.delete("/{recording_id}")
def remove_recording(recording_id: int):
    """Delete a saved recording belonging to the active shop."""
    if not db.delete_voice_recording(recording_id=recording_id, shop_id=get_current_shop_id()):
        raise HTTPException(status_code=404, detail="Recording not found")
    return {"message": "Recording deleted", "id": recording_id}
