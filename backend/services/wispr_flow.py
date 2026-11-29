"""
Wispr Flow API Integration Service for Kanakku AI
Follows Wispr Flow Voice Interface API spec:
- 16kHz mono PCM WAV audio (base64 encoded)
- Filler cleanup, self-correction handling, and 100+ language / auto-detect support
"""

import base64
from typing import Optional

import httpx

from backend.config import WISPR_FLOW_API_KEY

# Official Wispr Flow Developer Platform endpoints
WISPR_FLOW_WARMUP_URL = "https://platform-api.wisprflow.ai/api/v1/dash/warmup_dash"
WISPR_FLOW_ENDPOINTS = [
    "https://platform-api.wisprflow.ai/api/v1/dash/api",
    "https://platform-api.wisprflow.ai/api/v1/dash/client_api",
    "https://api.wisprflow.com/v1/transcribe",
]


async def warmup_wispr_flow() -> bool:
    """Ping Wispr Flow warmup endpoint on startup to minimize first-request cold-start latency."""
    if not WISPR_FLOW_API_KEY or WISPR_FLOW_API_KEY == "your_wispr_flow_api_key_here":
        return False
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(
                WISPR_FLOW_WARMUP_URL,
                headers={"Authorization": f"Bearer {WISPR_FLOW_API_KEY}"},
            )
            return resp.status_code < 500
    except Exception:
        return False

_LANG_MAP: dict[str, str] = {
    "ta": "ta",
    "hi": "hi",
    "te": "te",
    "kn": "kn",
    "ml": "ml",
    "en": "en",
    "bn": "bn",
    "mr": "mr",
    "gu": "gu",
}


async def transcribe_audio(
    audio_base64: str,
    language: str = "ta",
    mime_type: str = "audio/wav",
    context_terms: Optional[list[str]] = None,
) -> dict:
    """
    Send base64-encoded 16kHz WAV audio to Wispr Flow for noise-resilient transcription.
    Returns dict: { text, confidence_ok, source, error }.
    """
    if not WISPR_FLOW_API_KEY or WISPR_FLOW_API_KEY == "your_wispr_flow_api_key_here":
        return {
            "text": "",
            "confidence_ok": False,
            "source": "unconfigured",
            "error": "WISPR_FLOW_API_KEY not configured",
        }

    lang_code = _LANG_MAP.get(language, "en")
    lang_list = [] if language == "auto" else [lang_code, "en"]

    payload = {
        "audio": audio_base64,
        "context": {
            "app": {"name": "Kanakku AI", "type": "other"},
            "dictionary_context": context_terms
            or [
                "arisi", "sakkarai", "rooba", "baaqi", "udhari", "kooli",
                "thol", "marbu", "iduppu", "neelam", "blouse", "churidar",
                "GPay", "UPI", "Kanakku AI",
            ],
        },
    }
    if lang_list:
        payload["language"] = lang_list

    headers = {
        "Authorization": f"Bearer {WISPR_FLOW_API_KEY}",
        "Content-Type": "application/json",
    }

    for url in WISPR_FLOW_ENDPOINTS:
        try:
            async with httpx.AsyncClient(timeout=25.0) as client:
                response = await client.post(url, json=payload, headers=headers)
                if response.status_code in (404, 405):
                    continue
                response.raise_for_status()
                data = response.json()

                transcript = ""
                if isinstance(data, dict):
                    if "text" in data:
                        transcript = str(data["text"])
                    elif "transcript" in data:
                        transcript = str(data["transcript"])
                    elif "results" in data and isinstance(data["results"], list):
                        for result in data["results"]:
                            alts = result.get("alternatives") or []
                            if alts:
                                transcript += alts[0].get("transcript", "")

                cleaned = transcript.strip()
                if cleaned:
                    return {
                        "text": cleaned,
                        "confidence_ok": len(cleaned) >= 2,
                        "source": "wispr_flow",
                        "error": None,
                    }
        except httpx.HTTPStatusError as exc:
            print(f"[WisprFlow] HTTP {exc.response.status_code} on {url}: {exc.response.text[:160]}")
        except httpx.RequestError as exc:
            print(f"[WisprFlow] Request error on {url}: {exc}")
        except Exception as exc:
            print(f"[WisprFlow] Unexpected error on {url}: {exc}")

    return {
        "text": "",
        "confidence_ok": False,
        "source": "wispr_flow_error",
        "error": "Wispr Flow transcription unavailable",
    }


async def transcribe_audio_bytes(
    audio_bytes: bytes,
    language: str = "ta",
    mime_type: str = "audio/wav",
    context_terms: Optional[list[str]] = None,
) -> dict:
    """Encode raw audio bytes to base64 and transcribe via Wispr Flow."""
    if not audio_bytes or len(audio_bytes) < 512:
        return {
            "text": "",
            "confidence_ok": False,
            "source": "too_short",
            "error": "Audio too short or silent",
        }
    audio_b64 = base64.b64encode(audio_bytes).decode("utf-8")
    return await transcribe_audio(
        audio_base64=audio_b64,
        language=language,
        mime_type=mime_type,
        context_terms=context_terms,
    )
