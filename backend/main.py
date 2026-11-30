"""
Kanakku AI (கணக்கு AI) — Voice-first AI Financial Companion & Trade Assistant

Main FastAPI application entry point with hardened CORS, security headers,
rate limiting, field encryption, and local PIN/biometric authentication.
"""

import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles

from backend.config import (
    ALLOWED_ORIGINS,
    DEFAULT_LANGUAGE,
    GEMINI_API_KEY,
    GEMINI_MODELS,
    SUPPORTED_LANGUAGES,
    WISPR_FLOW_API_KEY,
    is_key_configured,
)
from backend.database import IS_POSTGRES, init_db
from backend.routers import analytics, auth, chat, dealers, expenses, profile, recordings, sales, tailor, voice
from backend.services.ai_engine import get_ai_status
from backend.services.security import check_rate_limit, get_client_ip
from backend.services.wispr_flow import warmup_wispr_flow


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Initialize database and warm up Wispr Flow on startup."""
    init_db()
    await warmup_wispr_flow()
    yield


app = FastAPI(
    title="Kanakku AI API",
    description="Voice-first AI financial companion & trade assistant for small Indian businesses.",
    version="2.0.0",
    lifespan=lifespan,
)

# Hardened CORS — restricted to explicit local/app origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "X-Session-Token"],
)


@app.middleware("http")
async def security_and_rate_limit_middleware(request: Request, call_next):
    """Apply proxy-aware sliding-window rate limits and OWASP HTTP security headers."""
    client_ip = get_client_ip(request)
    if request.url.path.startswith("/api/"):
        try:
            check_rate_limit(f"api:{client_ip}", max_requests=180, window_seconds=60)
        except Exception as exc:
            status_code = getattr(exc, "status_code", 429)
            detail = getattr(exc, "detail", "Too many requests")
            return JSONResponse(status_code=status_code, content={"detail": detail})

    response = await call_next(request)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Permissions-Policy"] = "microphone=(self), camera=(self), geolocation=(), payment=()"
    if request.headers.get("x-forwarded-proto") == "https":
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "img-src 'self' data: blob:; "
        "media-src 'self' blob:; "
        "style-src 'self' 'unsafe-inline'; "
        "script-src 'self' 'unsafe-inline'; "
        "connect-src 'self' https://platform-api.wisprflow.ai https://api.wisprflow.com; "
        "frame-ancestors 'none'; "
        "object-src 'none';"
    )
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return response


# Register routers
app.include_router(auth.router)
app.include_router(voice.router)
app.include_router(profile.router)
app.include_router(tailor.router)
app.include_router(sales.router)
app.include_router(dealers.router)
app.include_router(expenses.router)
app.include_router(analytics.router)
app.include_router(chat.router)
app.include_router(recordings.router)

_frontend_dir = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "frontend", "dist")


@app.get("/api/info", tags=["root"])
def app_info():
    """Application metadata endpoint."""
    gemini_ok = is_key_configured(GEMINI_API_KEY)
    wispr_ok = is_key_configured(WISPR_FLOW_API_KEY)
    return {
        "app": "Kanakku AI (கணக்கு AI)",
        "version": "2.0.0",
        "description": "Voice-first AI financial companion & trade assistant for small businesses",
        "supported_languages": SUPPORTED_LANGUAGES,
        "default_language": DEFAULT_LANGUAGE,
        "gemini_configured": gemini_ok,
        "gemini_models": GEMINI_MODELS,
        "ai_status": get_ai_status(),
        "wispr_flow_configured": wispr_ok,
        "key_status": {
            "gemini": "configured" if gemini_ok else "key not set",
            "wispr_flow": "configured" if wispr_ok else "key not set",
        },
        "storage_engine": "postgresql" if IS_POSTGRES else "sqlite",
        "docs": "/docs",
    }


@app.get("/health", tags=["root"])
def health_check():
    """Health-check endpoint."""
    return {
        "status": "healthy",
        "storage_engine": "postgresql" if IS_POSTGRES else "sqlite",
    }


if os.path.isdir(_frontend_dir):
    app.mount("/", StaticFiles(directory=_frontend_dir, html=True), name="frontend")
else:
    @app.get("/", tags=["root"])
    def root():
        """Fallback root endpoint when frontend build is absent."""
        return app_info()
