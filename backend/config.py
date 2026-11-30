"""
Kanakku AI Configuration Module
Loads environment variables, Gemini model cascade, security settings, and app defaults.
"""

import os
from dotenv import load_dotenv

load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))

# API Keys
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
WISPR_FLOW_API_KEY: str = os.getenv("WISPR_FLOW_API_KEY", "").strip()


def is_key_configured(value: str | None) -> bool:
    """Return True only when an API key env var is non-empty and not a placeholder."""
    if not value:
        return False
    v = value.strip()
    if not v:
        return False
    lower = v.lower()
    return not (
        lower.startswith("your_")
        or lower.startswith("replace_")
        or lower in ("placeholder", "changeme", "none", "null")
    )

# Ordered Gemini model cascade
DEFAULT_GEMINI_MODELS: list[str] = [
    "gemini-3.7-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-flash-lite-latest",
    "gemini-flash-latest",
    "gemini-3.6-flash",
    "gemini-3.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-3.8-flash",
]

_env_models = os.getenv("GEMINI_MODELS", "").strip()
GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", DEFAULT_GEMINI_MODELS[0])

if _env_models:
    GEMINI_MODELS: list[str] = [m.strip() for m in _env_models.split(",") if m.strip()]
else:
    GEMINI_MODELS = [GEMINI_MODEL] + [m for m in DEFAULT_GEMINI_MODELS if m != GEMINI_MODEL]

# Local Database, Cloud PostgreSQL URL & Device Key paths
_BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATABASE_URL: str = os.getenv("DATABASE_URL", "").strip()
DATABASE_PATH: str = os.getenv("DATABASE_PATH", os.path.join(_BASE_DIR, "kanakku.db"))
DEVICE_KEY_PATH: str = os.getenv("DEVICE_KEY_PATH", os.path.join(_BASE_DIR, ".device_key"))

# Security settings
_default_origins = "http://localhost:8000,http://127.0.0.1:8000,http://localhost:3000,http://127.0.0.1:3000,capacitor://localhost,https://localhost"
ALLOWED_ORIGINS: list[str] = [
    o.strip() for o in os.getenv("ALLOWED_ORIGINS", _default_origins).split(",") if o.strip()
]
MAX_UPLOAD_BYTES: int = 10 * 1024 * 1024  # 10 MB max upload limit

# Supported languages: code -> display name
SUPPORTED_LANGUAGES: dict[str, str] = {
    "ta": "Tamil",
    "hi": "Hindi",
    "te": "Telugu",
    "kn": "Kannada",
    "ml": "Malayalam",
    "en": "English",
    "bn": "Bengali",
    "mr": "Marathi",
    "gu": "Gujarati",
}

# Business / Trade Types
BUSINESS_TYPES: dict[str, str] = {
    "tailor": "Tailor Shop",
    "kirana": "Kirana / Grocery",
    "tea_stall": "Tea Stall / Food",
    "general": "General Store",
}

DEFAULT_LANGUAGE: str = "en"
DEFAULT_BUSINESS_TYPE: str = "general"
