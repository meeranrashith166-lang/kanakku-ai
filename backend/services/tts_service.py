"""
Neural Text-to-Speech Service for Kanakku AI
Uses Microsoft Edge Neural Voices (edge-tts) so Tamil, Hindi, Telugu, Kannada,
Malayalam, and international Tourist languages sound warm and natural on every device.
"""

import io
import edge_tts

NEURAL_VOICES: dict[str, str] = {
    "ta": "ta-IN-PallaviNeural",
    "hi": "hi-IN-SwaraNeural",
    "te": "te-IN-ShrutiNeural",
    "kn": "kn-IN-SapnaNeural",
    "ml": "ml-IN-SobhanaNeural",
    "en": "en-IN-NeerjaNeural",
    "bn": "bn-IN-TanishaaNeural",
    "mr": "mr-IN-AarohiNeural",
    "gu": "gu-IN-DhwaniNeural",
    "fr": "fr-FR-DeniseNeural",
    "es": "es-ES-ElviraNeural",
    "de": "de-DE-KatjaNeural",
    "ja": "ja-JP-NanamiNeural",
    "zh": "zh-CN-XiaoxiaoNeural",
    "ar": "ar-SA-ZariyahNeural",
    "ko": "ko-KR-SunHiNeural",
}


async def synthesize_speech(text: str, language: str = "ta") -> bytes:
    """Convert text to MP3 bytes using a natural regional/international neural voice."""
    clean = (text or "").strip()
    if not clean:
        return b""

    lang_key = (language or "ta").split("-")[0].lower()
    voice = NEURAL_VOICES.get(lang_key, "en-IN-NeerjaNeural")
    communicate = edge_tts.Communicate(clean, voice=voice, rate="+4%")
    buffer = io.BytesIO()
    async for chunk in communicate.stream():
        if chunk["type"] == "audio":
            buffer.write(chunk["data"])
    return buffer.getvalue()
