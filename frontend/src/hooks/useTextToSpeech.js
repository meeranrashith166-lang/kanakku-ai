import { useState, useCallback, useRef, useEffect } from 'react';
import { getApiBaseUrl, getSessionToken } from '../services/api';

const LANG_VOICE_MAP = {
  ta: 'ta-IN',
  hi: 'hi-IN',
  en: 'en-IN',
  te: 'te-IN',
  kn: 'kn-IN',
  ml: 'ml-IN',
  fr: 'fr-FR',
  es: 'es-ES',
  de: 'de-DE',
  ja: 'ja-JP',
  zh: 'zh-CN',
  ar: 'ar-SA',
  ko: 'ko-KR',
};

export default function useTextToSpeech() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);

  const stop = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    window.speechSynthesis?.cancel();
    setIsSpeaking(false);
  }, []);

  useEffect(() => {
    return () => stop();
  }, [stop]);

  const fallbackBrowserSpeak = useCallback((text, language, onEnded) => {
    if (!window.speechSynthesis || !text) {
      setIsSpeaking(false);
      if (onEnded) onEnded();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const targetLang = LANG_VOICE_MAP[language] || language || 'ta-IN';
    utterance.lang = targetLang;
    utterance.rate = 0.95;

    const voices = window.speechSynthesis.getVoices() || [];
    const prefix = targetLang.split('-')[0];
    const match = voices.find((v) => v.lang === targetLang) || voices.find((v) => v.lang.startsWith(prefix));
    if (match) utterance.voice = match;

    utterance.onend = () => {
      setIsSpeaking(false);
      if (onEnded) onEnded();
    };
    utterance.onerror = () => {
      setIsSpeaking(false);
      if (onEnded) onEnded();
    };
    setIsSpeaking(true);
    window.speechSynthesis.speak(utterance);
  }, []);

  const speak = useCallback(
    async (text, language = 'ta', onEnded = null) => {
      if (!text?.trim()) {
        if (onEnded) onEnded();
        return;
      }
      stop();
      setIsSpeaking(true);

      const cleanText = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim();
      if (!cleanText) {
        setIsSpeaking(false);
        if (onEnded) onEnded();
        return;
      }

      try {
        const token = getSessionToken();
        if (token) {
          const res = await fetch(`${getApiBaseUrl()}/voice/tts`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Session-Token': token,
            },
            body: JSON.stringify({ text: cleanText, language }),
          });

          if (res.status === 200) {
            const blob = await res.blob();
            if (blob.size > 200) {
              const url = URL.createObjectURL(blob);
              audioUrlRef.current = url;
              const audio = new Audio(url);
              audioRef.current = audio;
              audio.onended = () => {
                stop();
                if (onEnded) onEnded();
              };
              audio.onerror = () => {
                stop();
                fallbackBrowserSpeak(cleanText, language, onEnded);
              };
              await audio.play();
              return;
            }
          }
        }
      } catch {
        // Fallback to browser TTS
      }

      fallbackBrowserSpeak(cleanText, language, onEnded);
    },
    [stop, fallbackBrowserSpeak]
  );

  return { speak, stop, isSpeaking };
}
