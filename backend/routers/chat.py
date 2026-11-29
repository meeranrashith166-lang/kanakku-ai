"""
Chat Router — Endpoints for chat history management.
"""

from fastapi import APIRouter, Depends, Query

from backend import database as db
from backend.services.security import require_auth

router = APIRouter(prefix="/api/chat", tags=["chat"], dependencies=[Depends(require_auth)])


@router.get("/history")
def get_history(
    limit: int = Query(50, description="Number of recent messages to return"),
):
    """Get chat history (last N messages in chronological order)."""
    messages = db.get_chat_history(limit=limit)
    return {"messages": messages, "count": len(messages)}


@router.delete("/history")
def clear_history():
    """Clear all chat history."""
    deleted = db.clear_chat_history()
    return {"message": "Chat history cleared", "deleted_count": deleted}
