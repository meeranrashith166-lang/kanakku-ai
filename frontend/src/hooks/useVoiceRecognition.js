import { useState, useEffect, useRef, useCallback } from 'react';

const LANG_MAP = {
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
};

/**
 * Resample Float32 PCM chunks from AudioContext sampleRate to 16kHz mono PCM WAV
 * as required by the Wispr Flow Voice Interface API.
 */
function encodeWav16k(chunks, inputSampleRate) {
  let totalLen = 0;
  for (const c of chunks) totalLen += c.length;
  if (totalLen === 0) return null;

  const merged = new Float32Array(totalLen);
  let offset = 0;
  for (const c of chunks) {
    merged.set(c, offset);
    offset += c.length;
  }

  const targetRate = 16000;
  const ratio = inputSampleRate / targetRate;
  const newLen = Math.max(1, Math.round(merged.length / ratio));
  const resampled = new Int16Array(newLen);
  for (let i = 0; i < newLen; i++) {
    const srcIdx = Math.min(merged.length - 1, Math.round(i * ratio));
    const sample = Math.max(-1, Math.min(1, merged[srcIdx]));
    resampled[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }

  const wavBuffer = new ArrayBuffer(44 + resampled.length * 2);
  const view = new DataView(wavBuffer);
  const writeStr = (pos, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(pos + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + resampled.length * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);          // PCM
  view.setUint16(22, 1, true);          // Mono
  view.setUint32(24, targetRate, true); // 16kHz
  view.setUint32(28, targetRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, resampled.length * 2, true);

  let byteOffset = 44;
  for (let i = 0; i < resampled.length; i++) {
    view.setInt16(byteOffset, resampled[i], true);
    byteOffset += 2;
  }
  return new Blob([wavBuffer], { type: 'audio/wav' });
}

/**
 * Dual-mode Voice Recognition hook:
 * 1. Records 16kHz Mono PCM WAV via Web Audio for Wispr Flow API
 * 2. Runs Web Speech API simultaneously for live transcript preview & fallback
 */
export default function useVoiceRecognition(language = 'ta') {
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [audioBlob, setAudioBlob] = useState(null);
  const [error, setError] = useState(null);
  const [isSupported, setIsSupported] = useState(false);

  const recognitionRef = useRef(null);
  const audioCtxRef = useRef(null);
  const processorRef = useRef(null);
  const pcmChunksRef = useRef([]);
  const streamRef = useRef(null);
  const shouldListenRef = useRef(false);

  useEffect(() => {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const hasMedia = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    setIsSupported(!!SpeechRecognition || hasMedia);

    if (!SpeechRecognition) return;

    const recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = LANG_MAP[language] || 'ta-IN';
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      let finalTranscript = '';
      let interimTranscript = '';
      for (let i = 0; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) {
          finalTranscript += result[0].transcript;
        } else {
          interimTranscript += result[0].transcript;
        }
      }
      setTranscript((finalTranscript + ' ' + interimTranscript).trim());
    };

    recognition.onerror = (event) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      setError(event.error);
      if (event.error === 'not-allowed') {
        shouldListenRef.current = false;
        setIsListening(false);
      }
    };

    recognition.onend = () => {
      if (shouldListenRef.current) {
        try {
          recognition.start();
        } catch {
          // ignore
        }
      }
    };

    recognitionRef.current = recognition;
    return () => {
      shouldListenRef.current = false;
      try {
        recognition.abort();
      } catch {
        // ignore
      }
    };
  }, [language]);

  useEffect(() => {
    if (recognitionRef.current) {
      recognitionRef.current.lang = LANG_MAP[language] || 'ta-IN';
    }
  }, [language]);

  const startListening = useCallback(async () => {
    setTranscript('');
    setAudioBlob(null);
    setError(null);

    const hasSpeech = !!recognitionRef.current;
    const hasMedia = !!navigator.mediaDevices?.getUserMedia;
    if (!hasSpeech && !hasMedia) {
      setError('mic_unsupported');
      return;
    }

    shouldListenRef.current = true;
    setIsListening(true);

    // Start Web Speech synchronously inside the user-click gesture before awaiting getUserMedia
    let speechStarted = false;
    if (hasSpeech) {
      try {
        recognitionRef.current.start();
        speechStarted = true;
      } catch (err) {
        if (err?.name === 'InvalidStateError') {
          speechStarted = true;
        }
      }
    }

    if (hasMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (!shouldListenRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        pcmChunksRef.current = [];
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            await ctx.resume().catch(() => {});
          }
          const source = ctx.createMediaStreamSource(stream);
          const processor = ctx.createScriptProcessor(4096, 1, 1);
          processor.onaudioprocess = (e) => {
            if (shouldListenRef.current) {
              pcmChunksRef.current.push(new Float32Array(e.inputBuffer.getChannelData(0)));
            }
          };
          source.connect(processor);
          processor.connect(ctx.destination);
          audioCtxRef.current = ctx;
          processorRef.current = processor;
        }
      } catch (err) {
        console.warn('16kHz WAV capture unavailable:', err);
        const denied = err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError';
        if (denied || !speechStarted) {
          setError(denied ? 'not-allowed' : err?.name || 'mic_error');
          if (!speechStarted || denied) {
            shouldListenRef.current = false;
            setIsListening(false);
          }
        }
      }
    }
  }, []);

  const stopListening = useCallback(async () => {
    shouldListenRef.current = false;
    setIsListening(false);

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
    }

    let wavBlob = null;
    if (audioCtxRef.current) {
      const rate = audioCtxRef.current.sampleRate || 48000;
      wavBlob = encodeWav16k(pcmChunksRef.current, rate);
      setAudioBlob(wavBlob);
      try {
        processorRef.current?.disconnect();
        await audioCtxRef.current.close();
      } catch {
        // ignore
      }
      audioCtxRef.current = null;
      processorRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    return wavBlob;
  }, []);

  const resetTranscript = useCallback(() => {
    setTranscript('');
    setAudioBlob(null);
  }, []);

  return {
    isListening,
    transcript,
    audioBlob,
    startListening,
    stopListening,
    resetTranscript,
    isSupported,
    error,
  };
}
