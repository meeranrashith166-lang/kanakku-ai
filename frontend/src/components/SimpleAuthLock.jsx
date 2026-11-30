import { useState, useEffect, useCallback, useRef } from 'react';
import {
  HiLockClosed,
  HiShieldCheck,
  HiSpeakerWave,
  HiMicrophone,
  HiStopCircle,
  HiBackspace,
  HiFingerPrint,
  HiPhone,
  HiUser,
  HiLanguage,
  HiKey,
  HiPlusCircle,
} from 'react-icons/hi2';
import {
  getSavedShopMeta,
  loginWithPin,
  registerShop,
  resetPinWithRecovery,
} from '../services/api';
import useVoiceRecognition from '../hooks/useVoiceRecognition';
import useTextToSpeech from '../hooks/useTextToSpeech';
import { deriveVaultKey } from '../utils/deviceVault';

const LANGUAGES = [
  { code: 'en', label: 'English', sub: 'English', greet: 'Welcome! Say your name or shop name now.' },
  { code: 'ta', label: 'தமிழ்', sub: 'Tamil', greet: 'வணக்கம்! உங்கள் பெயர் அல்லது கடை பெயரை இப்போது சொல்லுங்கள்.' },
  { code: 'hi', label: 'हिन्दी', sub: 'Hindi', greet: 'नमस्ते! अब अपना नाम या दुकान का नाम बोलें।' },
  { code: 'te', label: 'తెలుగు', sub: 'Telugu', greet: 'నమస్కారం! ఇప్పుడు మీ పేరు లేదా దుకాణం పేరు చెప్పండి.' },
  { code: 'kn', label: 'ಕನ್ನಡ', sub: 'Kannada', greet: 'ನಮಸ್ಕಾರ! ಈಗ ನಿಮ್ಮ ಹೆಸರು ಅಥವಾ ಅಂಗಡಿ ಹೆಸರು ಹೇಳಿ.' },
  { code: 'ml', label: 'മലയാളം', sub: 'Malayalam', greet: 'നമസ്കാരം! ഇപ്പോൾ നിങ്ങളുടെ പേരോ കടയുടെ പേരോ പറയുക.' },
];

const TRADES = [
  { id: 'tailor', emoji: '✂️', en: 'Tailor', ta: 'தையல் கடை' },
  { id: 'kirana', emoji: '🛒', en: 'Kirana', ta: 'மளிகை கடை' },
  { id: 'tea_stall', emoji: '☕', en: 'Tea Stall', ta: 'டீ கடை' },
  { id: 'general', emoji: '🏪', en: 'General', ta: 'பொது கடை' },
];

const NUMBER_WORD_MAP = {
  zero: '0', oh: '0', o: '0',
  one: '1', two: '2', three: '3', four: '4', five: '5',
  six: '6', seven: '7', eight: '8', nine: '9',
  ஒன்று: '1', ஒன்னு: '1', இரண்டு: '2', ரெண்டு: '2', மூன்று: '3', மூனு: '3',
  நான்கு: '4', நாலு: '4', ஐந்து: '5', அஞ்சு: '5', ஆறு: '6', ஏழு: '7',
  எட்டு: '8', ஒன்பது: '9', பூஜ்ஜியம்: '0',
  एक: '1', दो: '2', तीन: '3', चार: '4', पाँच: '5', पांच: '5',
  छह: '6', सात: '7', आठ: '8', नौ: '9', शून्य: '0',
};

function extractSpokenDigits(text) {
  if (!text) return '';
  const tokens = text.toLowerCase().trim().split(/[\s,.-]+/);
  let mapped = '';
  for (const tok of tokens) {
    if (NUMBER_WORD_MAP[tok] !== undefined) {
      mapped += NUMBER_WORD_MAP[tok];
    } else {
      mapped += tok.replace(/\D/g, '');
    }
  }
  return mapped || text.replace(/\D/g, '');
}

function formatSec(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export default function SimpleAuthLock({
  mode: initialMode = 'login', // 'register' | 'login'
  multiShop = false,
  storageEngine = 'sqlite',
  language = 'en',
  onLanguageChange,
  initialShopName = 'Kanakku AI Shop',
  initialBusinessType = 'tailor',
  biometricEnabled = false,
  onSuccess,
  onSkip,
}) {
  const savedMeta = getSavedShopMeta();

  // activeMode: 'register' | 'login' | 'forgot'
  const [activeMode, setActiveMode] = useState(initialMode);
  // Step 1: Language -> Step 2: Name + Mobile + Trade -> Step 3: PIN -> Step 4: Recovery Code Card
  const [step, setStep] = useState(initialMode === 'register' ? 1 : 3);
  const [selectedLang, setSelectedLang] = useState(language || 'en');
  const [businessType, setBusinessType] = useState(initialBusinessType || 'tailor');
  const [ownerName, setOwnerName] = useState('');
  const [shopName, setShopName] = useState(
    initialShopName === 'கணக்கு AI கடை' || initialShopName === 'Kanakku AI Shop' ? '' : initialShopName
  );
  const [mobileNumber, setMobileNumber] = useState(savedMeta.mobile_number || '');
  const [upiId, setUpiId] = useState('');
  const [pin, setPin] = useState('');
  const [recoveryCodeInput, setRecoveryCodeInput] = useState('');
  const [newPinInput, setNewPinInput] = useState('');
  const [issuedRecoveryCode, setIssuedRecoveryCode] = useState('');
  const [pendingAuthResult, setPendingAuthResult] = useState(null);
  const [showMobileOnLogin, setShowMobileOnLogin] = useState(multiShop || !!savedMeta.mobile_number);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [voiceTarget, setVoiceTarget] = useState(null);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const manualMicAttemptRef = useRef(false);
  const stepRef = useRef(step);
  const modeRef = useRef(activeMode);
  const nameInputRef = useRef(null);
  const mobileInputRef = useRef(null);
  const upiInputRef = useRef(null);
  const autoAdvanceTimerRef = useRef(null);

  useEffect(() => {
    stepRef.current = step;
    modeRef.current = activeMode;
  }, [step, activeMode]);

  const {
    isListening,
    transcript,
    startListening,
    stopListening,
    resetTranscript,
    error: micError,
    isSupported: micSupported,
  } = useVoiceRecognition(selectedLang);
  const { speak, stop } = useTextToSpeech();
  const isTa = selectedLang === 'ta';

  useEffect(() => {
    if (!isListening) {
      setRecordSeconds(0);
      return;
    }
    const timer = setInterval(() => {
      setRecordSeconds((s) => s + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isListening]);

  useEffect(() => {
    if (!micError) return;
    // Only surface a blocking error banner if the user explicitly tapped a mic button;
    // silent auto-mic attempts before a user gesture in strict browsers stay unobtrusive.
    if (manualMicAttemptRef.current) {
      if (micError === 'not-allowed') {
        setError(
          isTa
            ? 'மைக் அனுமதி மறுக்கப்பட்டது. பிரவுசர் மேல் பூட்டு (🔒) ஐகானில் Microphone Allow செய்யவும்.'
            : 'Microphone blocked. Click the lock (🔒) icon in your browser bar and allow Microphone.'
        );
      } else if (micError === 'mic_unsupported') {
        setError(
          isTa
            ? 'இந்த பிரவுசரில் மைக் ஆதரவு இல்லை. Chrome-ல் திறக்கவும்.'
            : 'Microphone capture is not supported in this browser. Please open in Chrome.'
        );
      } else {
        setError(isTa ? `மைக் பிழை: ${micError}` : `Microphone error: ${micError}`);
      }
    }
    manualMicAttemptRef.current = false;
    setVoiceTarget(null);
  }, [micError, isTa]);

  useEffect(() => {
    setActiveMode(initialMode);
    setStep(initialMode === 'register' ? 1 : 3);
    setPin('');
    setError('');
  }, [initialMode]);

  const startAutoMic = useCallback(
    async (target) => {
      manualMicAttemptRef.current = false;
      resetTranscript();
      setVoiceTarget(target);
      await startListening();
    },
    [resetTranscript, startListening]
  );

  // Immediately speak welcome guidance & attempt auto-mic when registration page opens
  useEffect(() => {
    if (initialMode !== 'register') return;
    let cancelled = false;
    const welcomeText = 'Welcome to Kanakku AI! Choose your language, or say English to begin registration.';

    const kickoff = () => {
      if (cancelled || modeRef.current !== 'register' || stepRef.current !== 1) return;
      speak(welcomeText, selectedLang, () => {
        if (!cancelled && modeRef.current === 'register' && stepRef.current === 1) {
          startAutoMic('language');
        }
      });
    };

    const timer = setTimeout(kickoff, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
    };
    // Run once on initial registration mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialMode]);

  const handleToggleMic = useCallback(
    async (target) => {
      stop(); // Stop any voice guide TTS before starting microphone
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
      setError('');
      manualMicAttemptRef.current = true;
      if (isListening && voiceTarget === target) {
        await stopListening();
        setVoiceTarget(null);
        return;
      }
      if (isListening) {
        await stopListening();
      }
      resetTranscript();
      setVoiceTarget(target);
      await startListening();
    },
    [isListening, voiceTarget, stop, stopListening, resetTranscript, startListening]
  );

  const handlePickLanguage = useCallback(
    (langObj) => {
      if (autoAdvanceTimerRef.current) clearTimeout(autoAdvanceTimerRef.current);
      setSelectedLang(langObj.code);
      if (onLanguageChange) onLanguageChange(langObj.code);
      stop();
      setStep(2);
      setTimeout(() => nameInputRef.current?.focus(), 100);
      // Speak instruction immediately in the selected language, then auto-open mic for name/shop recording!
      speak(langObj.greet, langObj.code, () => {
        if (modeRef.current === 'register' && stepRef.current === 2) {
          startAutoMic('name');
        }
      });
    },
    [onLanguageChange, stop, speak, startAutoMic]
  );

  const handleDetailsNext = useCallback(
    (overrideMobile = null) => {
      if (autoAdvanceTimerRef.current) {
        clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
      const rawMob = typeof overrideMobile === 'string' ? overrideMobile : mobileNumber;
      const cleanMobile = rawMob.replace(/\D/g, '');
      if (cleanMobile.length < 10) {
        setError(isTa ? 'சரியான 10 இலக்க மொபைல் எண்ணை உள்ளிடவும்.' : 'Please enter a valid 10-digit mobile number.');
        mobileInputRef.current?.focus();
        return;
      }
      setError('');
      if (isListening) {
        stopListening();
        setVoiceTarget(null);
      }
      setStep(3);
      speak(
        isTa ? 'இப்போது 4 எண் PIN அமைக்கவும். பேசியும் சொல்லலாம்.' : 'Now set your 4-digit PIN. Say 4 digits or tap the keypad.',
        selectedLang,
        () => {
          if (modeRef.current === 'register' && stepRef.current === 3) {
            startAutoMic('pin_entry');
          }
        }
      );
    },
    [mobileNumber, isTa, isListening, stopListening, speak, selectedLang, startAutoMic]
  );

  const handleDigit = (d) => {
    if (pin.length >= 4 || loading) return;
    if (isListening) {
      stopListening();
      setVoiceTarget(null);
    }
    setError('');
    const next = pin + d;
    setPin(next);
    if (next.length === 4) {
      submitPin(next);
    }
  };

  const handleBackspace = () => {
    setError('');
    setPin((prev) => prev.slice(0, -1));
  };

  const submitPin = useCallback(
    async (finalPin) => {
      setLoading(true);
      setError('');
      try {
        await deriveVaultKey(finalPin);
        if (activeMode === 'register') {
          const cleanMobile = mobileNumber.replace(/\D/g, '');
          const fallbackName = TRADES.find((t) => t.id === businessType)?.ta || 'என் கடை';
          const resolvedShop = shopName.trim() || ownerName.trim() || fallbackName;
          const res = await registerShop({
            pin: finalPin,
            owner_name: ownerName.trim() || resolvedShop,
            shop_name: resolvedShop,
            mobile_number: cleanMobile,
            upi_id: upiId.trim() || `${cleanMobile}@upi`,
            business_type: businessType,
            primary_language: selectedLang,
            biometric_enabled: !!window.PublicKeyCredential,
          });
          if (res?.recovery_code) {
            setIssuedRecoveryCode(res.recovery_code);
            setPendingAuthResult(res);
            setStep(4);
            speak(
              isTa
                ? `கடை பதிவு முடிந்தது! உங்கள் 6 இலக்க மீட்பு எண் ${res.recovery_code.split('').join(' ')}. இதை நோட்டில் எழுதி வையுங்கள்.`
                : `Registration complete. Save your 6-digit recovery code ${res.recovery_code}.`,
              selectedLang
            );
          } else {
            onSuccess(res);
          }
        } else {
          const cleanMobile = mobileNumber.replace(/\D/g, '');
          const res = await loginWithPin(
            finalPin,
            cleanMobile.length >= 10 ? cleanMobile : null,
            savedMeta.shop_id || null
          );
          onSuccess(res);
        }
      } catch (err) {
        const msg = err?.response?.data?.detail || 'Wrong PIN. Try again.';
        setError(msg);
        setPin('');
        speak(isTa ? 'தவறான PIN எண். மீண்டும் முயற்சிக்கவும்.' : msg, selectedLang);
      } finally {
        setLoading(false);
      }
    },
    [activeMode, mobileNumber, businessType, shopName, ownerName, upiId, selectedLang, savedMeta.shop_id, onSuccess, speak, isTa]
  );

  useEffect(() => {
    if (!transcript || !voiceTarget) return;
    const clean = transcript.trim();
    if (!clean) return;

    if (autoAdvanceTimerRef.current) {
      clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }

    if (voiceTarget === 'language') {
      const lower = clean.toLowerCase();
      const langKeywords = {
        en: ['english', 'ஆங்கிலம்', 'inglish'],
        ta: ['tamil', 'தமிழ்', 'thamizh', 'tamizh'],
        hi: ['hindi', 'हिन्दी', 'हिंदी', 'hindhi'],
        te: ['telugu', 'తెలుగు', 'தெலுங்கு'],
        kn: ['kannada', 'ಕನ್ನಡ', 'கன்னடம்'],
        ml: ['malayalam', 'മലയാളം', 'மலையாளம்'],
      };
      const matchedCode = Object.keys(langKeywords).find((code) =>
        langKeywords[code].some((kw) => lower.includes(kw))
      );
      if (matchedCode) {
        const langObj = LANGUAGES.find((l) => l.code === matchedCode);
        if (langObj) {
          stopListening().then(() => {
            setVoiceTarget(null);
            handlePickLanguage(langObj);
          });
        }
      }
      return;
    }

    if (voiceTarget === 'name') {
      // Allow speaking both name and mobile in one sentence e.g. "Murugan Tailors 9876543210"
      let extractedPhone = '';
      const phoneMatch = clean.match(/(\+?\d[\d\s-]{8,14}\d)/);
      if (phoneMatch) {
        extractedPhone = phoneMatch[1].replace(/\D/g, '').slice(0, 15);
        const namePart = clean.replace(phoneMatch[1], '').trim();
        if (namePart) {
          setOwnerName(namePart);
          setShopName(namePart);
        }
        if (extractedPhone.length >= 10) setMobileNumber(extractedPhone);
      } else {
        setOwnerName(clean);
        setShopName(clean);
      }

      // Auto-advance after speech pauses cleanly -> switch to Mobile (or UPI if mobile already provided)
      if (activeMode === 'register' && step === 2) {
        autoAdvanceTimerRef.current = setTimeout(async () => {
          if (modeRef.current !== 'register' || stepRef.current !== 2) return;
          await stopListening();
          setVoiceTarget(null);
          if (extractedPhone.length >= 10 || mobileNumber.replace(/\D/g, '').length >= 10) {
            upiInputRef.current?.focus();
            speak(
              isTa ? 'பெயர் பதிவு. இப்போது UPI ID சொல்லுங்கள், அல்லது skip சொல்லுங்கள்.' : 'Got it. Say your UPI ID, or say skip for PIN.',
              selectedLang,
              () => {
                if (modeRef.current === 'register' && stepRef.current === 2) startAutoMic('upi');
              }
            );
          } else {
            mobileInputRef.current?.focus();
            speak(
              isTa ? 'பெயர் பதிவு. இப்போது 10 இலக்க மொபைல் எண்ணைச் சொல்லுங்கள்.' : 'Got it. Now say your 10-digit mobile number.',
              selectedLang,
              () => {
                if (modeRef.current === 'register' && stepRef.current === 2) startAutoMic('mobile');
              }
            );
          }
        }, 1400);
      }
    } else if (voiceTarget === 'mobile' || voiceTarget === 'login_mobile' || voiceTarget === 'forgot_mobile') {
      const digits = extractSpokenDigits(clean).slice(0, 15);
      if (digits) setMobileNumber(digits);

      if (voiceTarget === 'mobile' && activeMode === 'register' && step === 2 && digits.length >= 10) {
        autoAdvanceTimerRef.current = setTimeout(async () => {
          if (modeRef.current !== 'register' || stepRef.current !== 2) return;
          await stopListening();
          setVoiceTarget(null);
          upiInputRef.current?.focus();
          speak(
            isTa ? 'மொபைல் எண் பதிவு. இப்போது UPI ID சொல்லுங்கள், அல்லது skip சொல்லுங்கள்.' : 'Mobile saved. Say your UPI ID, or say skip for PIN.',
            selectedLang,
            () => {
              if (modeRef.current === 'register' && stepRef.current === 2) startAutoMic('upi');
            }
          );
        }, 750);
      }
    } else if (voiceTarget === 'upi') {
      const lowerUpi = clean.toLowerCase();
      if (/^(skip|next|done|no|none|pin|வேண்டாம்|அடுத்து)$/i.test(lowerUpi)) {
        if (activeMode === 'register' && step === 2) {
          stopListening().then(() => {
            setVoiceTarget(null);
            handleDetailsNext();
          });
        }
        return;
      }
      const cleanUpi = lowerUpi
        .replace(/\s+(at|அட்)\s+/g, '@')
        .replace(/\s+(dot|டாட்)\s+/g, '.')
        .replace(/\s+/g, '');
      setUpiId(cleanUpi);

      if (activeMode === 'register' && step === 2 && cleanUpi.length >= 4) {
        autoAdvanceTimerRef.current = setTimeout(async () => {
          if (modeRef.current !== 'register' || stepRef.current !== 2) return;
          await stopListening();
          setVoiceTarget(null);
          handleDetailsNext();
        }, 1400);
      }
    } else if (voiceTarget === 'forgot_code') {
      const codeDigits = extractSpokenDigits(clean).slice(0, 6);
      if (codeDigits) setRecoveryCodeInput(codeDigits);
    } else if (voiceTarget === 'pin_entry') {
      const pinDigits = extractSpokenDigits(clean).slice(0, 4);
      if (pinDigits) {
        setPin(pinDigits);
        if (pinDigits.length === 4 && !loading) {
          stopListening().then(() => {
            setVoiceTarget(null);
            submitPin(pinDigits);
          });
        }
      }
    }
  }, [
    transcript,
    voiceTarget,
    activeMode,
    step,
    mobileNumber,
    isTa,
    selectedLang,
    loading,
    stopListening,
    submitPin,
    handlePickLanguage,
    handleDetailsNext,
    startAutoMic,
    speak,
  ]);

  const handleResetPin = async (e) => {
    e.preventDefault();
    const cleanMobile = mobileNumber.replace(/\D/g, '');
    if (cleanMobile.length < 10) {
      setError(isTa ? '10 இலக்க மொபைல் எண்ணை உள்ளிடவும்.' : 'Enter your registered 10-digit mobile number.');
      return;
    }
    if (!/^\d{6}$/.test(recoveryCodeInput.trim())) {
      setError(isTa ? '6-இலக்க மீட்பு குறியீட்டை உள்ளிடவும்.' : 'Enter your 6-digit recovery code.');
      return;
    }
    if (!/^\d{4,6}$/.test(newPinInput.trim())) {
      setError(isTa ? 'புதிய 4 எண் PIN உள்ளிடவும்.' : 'Enter a new 4-digit PIN.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const res = await resetPinWithRecovery({
        mobile_number: cleanMobile,
        recovery_code: recoveryCodeInput.trim(),
        new_pin: newPinInput.trim(),
      });
      await deriveVaultKey(newPinInput.trim());
      if (res?.recovery_code) {
        setIssuedRecoveryCode(res.recovery_code);
        setPendingAuthResult(res);
        setStep(4);
      } else {
        onSuccess(res);
      }
    } catch (err) {
      setError(err?.response?.data?.detail || 'Could not reset PIN. Check mobile number & recovery code.');
    } finally {
      setLoading(false);
    }
  };

  const guideText =
    activeMode === 'forgot'
      ? isTa
        ? 'மொபைல் எண் மற்றும் 6 இலக்க மீட்பு குறியீட்டை உள்ளிட்டு புதிய PIN அமைக்கவும்.'
        : 'Enter your mobile number, 6-digit recovery code, and a new 4-digit PIN.'
      : step === 1
        ? 'உங்கள் மொழியைத் தேர்வு செய்யுங்கள் / Choose your language'
        : step === 2
          ? isTa
            ? 'உங்கள் பெயர் அல்லது கடை பெயர் மற்றும் மொபைல் எண்ணை உள்ளிடவும்.'
            : 'Enter your name or organization name and mobile number.'
          : step === 4
            ? isTa
              ? 'இந்த 6 இலக்க மீட்பு குறியீட்டைப் பத்திரமாக எழுதி வைக்கவும்.'
              : 'Save this 6-digit recovery code safely in case you forget your PIN.'
            : isTa
              ? 'உங்கள் கணக்குகளைப் பாதுகாக்க 4 எண் PIN அழுத்தவும்.'
              : 'Enter your 4-digit PIN.';

  return (
    <div className="fixed inset-0 z-50 bg-slate-50 dark:bg-dark-950 flex flex-col items-center justify-center p-4 max-w-md mx-auto overflow-y-auto">
      <div className="w-full glass-card p-5 space-y-4 shadow-2xl my-auto">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <img
              src="/kanakku-icon.jpg"
              alt="Kanakku AI"
              className="w-11 h-11 rounded-xl object-cover border border-slate-200 dark:border-white/10"
            />
            <div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                {activeMode === 'register'
                  ? isTa
                    ? 'கணக்கு AI பதிவு'
                    : 'Kanakku AI Setup'
                  : activeMode === 'forgot'
                    ? isTa
                      ? 'PIN மீட்பு'
                      : 'Reset PIN'
                    : savedMeta.shop_name || initialShopName || 'Kanakku AI'}
              </h2>
              <p className="text-[11px] text-emerald-700 dark:text-primary-400 flex items-center gap-1 font-medium">
                <HiShieldCheck className="w-3.5 h-3.5" />
                {storageEngine === 'postgresql'
                  ? isTa
                    ? 'கிளவுட் + தனி கடை பாதுகாப்பு'
                    : 'Encrypted Cloud Vault (Isolated Shop)'
                  : isTa
                    ? 'உங்கள் போனில் மட்டும் பாதுகாப்பாக'
                    : 'AES-Encrypted Local Vault'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stop();
              speak(guideText, selectedLang);
            }}
            className="p-2.5 rounded-full bg-primary-100 dark:bg-primary-600/20 text-primary-700 dark:text-primary-300"
            title="Hear voice guide"
          >
            <HiSpeakerWave className="w-5 h-5" />
          </button>
        </div>

        {/* Step Indicator */}
        {activeMode === 'register' && step <= 3 && (
          <div className="flex items-center gap-1.5">
            {[1, 2, 3].map((s) => (
              <div
                key={s}
                className={`h-1.5 flex-1 rounded-full transition-all ${s <= step ? 'bg-primary-500' : 'bg-slate-200 dark:bg-white/10'}`}
              />
            ))}
          </div>
        )}

        {/* Live Microphone Recording Indicator Banner */}
        {isListening && (
          <div className="rounded-xl bg-red-50 dark:bg-red-500/15 border border-red-300 dark:border-red-500/40 px-3 py-2.5 flex items-center justify-between gap-2 animate-fade-in">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="relative flex h-3 w-3 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-3 w-3 bg-red-600" />
              </span>
              <div className="flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                <span className="w-0.5 h-2 bg-red-500 rounded-full animate-pulse" />
                <span className="w-0.5 h-3.5 bg-red-600 rounded-full animate-pulse" />
                <span className="w-0.5 h-2.5 bg-red-500 rounded-full animate-pulse" />
                <span className="w-0.5 h-3 bg-red-600 rounded-full animate-pulse" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-bold text-red-700 dark:text-red-300 flex items-center gap-1.5">
                  <span>{isTa ? 'ஒலிப்பதிவு ஆகிறது...' : 'Recording... Speak now'}</span>
                  <span className="font-mono text-[11px] bg-red-100 dark:bg-red-900/50 px-1.5 py-0.5 rounded">
                    {formatSec(recordSeconds)}
                  </span>
                </p>
                <p className="text-[11px] text-red-600/80 dark:text-red-200/80 truncate">
                  {transcript
                    ? `"${transcript}"`
                    : voiceTarget === 'pin_entry'
                      ? isTa
                        ? '4 எண் PIN-ஐத் தெளிவாகச் சொல்லுங்கள்'
                        : 'Say your 4-digit PIN clearly'
                      : isTa
                        ? 'தெளிவாகப் பேசுங்கள் (முடிந்ததும் நிறுத்து அழுத்தவும்)'
                        : 'Listening via microphone... tap Stop when done'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleToggleMic(voiceTarget)}
              className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-bold shrink-0 flex items-center gap-1"
            >
              <HiStopCircle className="w-3.5 h-3.5" />
              {isTa ? 'நிறுத்து' : 'Stop'}
            </button>
          </div>
        )}

        {/* STEP 4: Recovery Code Card after Register / Reset */}
        {step === 4 && issuedRecoveryCode && (
          <div className="space-y-4 text-center">
            <div className="bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/30 rounded-2xl p-4 space-y-2">
              <HiKey className="w-7 h-7 text-amber-600 dark:text-amber-400 mx-auto" />
              <p className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                {isTa ? 'மீட்பு குறியீடு — பத்திரமாக எழுதி வைக்கவும்' : 'Save Your 6-Digit Recovery Code'}
              </p>
              <p className="text-3xl font-mono font-extrabold tracking-[0.25em] text-slate-900 dark:text-white py-1">
                {issuedRecoveryCode}
              </p>
              <p className="text-[11px] text-slate-600 dark:text-white/70">
                {isTa
                  ? 'PIN மறந்துவிட்டால் இந்த 6 இலக்க எண்ணால் புதிய PIN அமைக்கலாம்.'
                  : 'Keep this code safe in a notebook or screenshot. Use it if you ever forget your PIN.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setStep(3);
                setIssuedRecoveryCode('');
                if (pendingAuthResult) onSuccess(pendingAuthResult);
              }}
              className="btn-primary w-full py-3 text-sm font-bold"
            >
              {isTa ? 'குறித்துவிட்டேன் → கடைக்குள் செல்லவும்' : 'I Saved It → Open My Shop'}
            </button>
          </div>
        )}

        {/* FORGOT PIN RECOVERY FLOW */}
        {step !== 4 && activeMode === 'forgot' && (
          <form onSubmit={handleResetPin} className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="flex-1 flex items-center gap-2 bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5">
                <HiPhone className="w-4 h-4 text-slate-400 shrink-0" />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={15}
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder={isTa ? 'பதிவு செய்த மொபைல் எண் *' : 'Registered Mobile Number *'}
                  className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400"
                />
              </div>
              <button
                type="button"
                onClick={() => handleToggleMic('forgot_mobile')}
                title={isTa ? 'மொபைல் எண்ணைப் பேச' : 'Speak mobile number'}
                className={`w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0 transition-all ${
                  isListening && voiceTarget === 'forgot_mobile'
                    ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                    : 'bg-primary-600 hover:bg-primary-500'
                }`}
              >
                {isListening && voiceTarget === 'forgot_mobile' ? <HiStopCircle className="w-5 h-5" /> : <HiMicrophone className="w-5 h-5" />}
              </button>
            </div>

            <div className="flex items-center gap-2">
              <div className="flex-1 flex items-center gap-2 bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5">
                <HiKey className="w-4 h-4 text-amber-500 shrink-0" />
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={6}
                  value={recoveryCodeInput}
                  onChange={(e) => setRecoveryCodeInput(e.target.value.replace(/\D/g, ''))}
                  placeholder={isTa ? '6-இலக்க மீட்பு குறியீடு *' : '6-Digit Recovery Code *'}
                  className="w-full bg-transparent text-sm font-mono text-slate-900 dark:text-white placeholder-slate-400"
                />
              </div>
              <button
                type="button"
                onClick={() => handleToggleMic('forgot_code')}
                title={isTa ? 'மீட்பு குறியீட்டைப் பேச' : 'Speak 6-digit recovery code'}
                className={`w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0 transition-all ${
                  isListening && voiceTarget === 'forgot_code'
                    ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                    : 'bg-primary-600 hover:bg-primary-500'
                }`}
              >
                {isListening && voiceTarget === 'forgot_code' ? <HiStopCircle className="w-5 h-5" /> : <HiMicrophone className="w-5 h-5" />}
              </button>
            </div>

            <div className="flex items-center gap-2 bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5">
              <HiLockClosed className="w-4 h-4 text-primary-500" />
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPinInput}
                onChange={(e) => setNewPinInput(e.target.value.replace(/\D/g, ''))}
                placeholder={isTa ? 'புதிய 4 எண் PIN *' : 'New 4-Digit PIN *'}
                className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400"
              />
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setActiveMode('login');
                  setStep(3);
                }}
                className="btn-ghost px-3 py-2.5 text-xs"
              >
                ← {isTa ? 'பின்' : 'Back'}
              </button>
              <button type="submit" disabled={loading} className="btn-primary flex-1 text-sm font-bold">
                {loading ? '...' : isTa ? 'புதிய PIN அமை' : 'Reset PIN & Unlock'}
              </button>
            </div>
          </form>
        )}

        {/* STEP 1: Language Selection First */}
        {activeMode === 'register' && step === 1 && (
          <div className="space-y-3">
            <div className="text-center space-y-1.5">
              <HiLanguage className="w-7 h-7 text-primary-500 mx-auto" />
              <p className="text-sm font-semibold text-slate-800 dark:text-white">
                மொழியைத் தேர்ந்தெடுக்கவும் / Select Language
              </p>
              <button
                type="button"
                onClick={() => handleToggleMic('language')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold text-white transition-all ${
                  isListening && voiceTarget === 'language'
                    ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                    : 'bg-primary-600 hover:bg-primary-500'
                }`}
              >
                {isListening && voiceTarget === 'language' ? (
                  <>
                    <HiStopCircle className="w-4 h-4" />
                    <span>{isTa ? 'மொழி சொல்லுங்கள்...' : 'Listening for Language...'}</span>
                  </>
                ) : (
                  <>
                    <HiMicrophone className="w-4 h-4" />
                    <span>{isTa ? 'பேசி பதிவு தொடங்க' : 'Speak to Start Setup'}</span>
                  </>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {LANGUAGES.map((lang) => (
                <button
                  key={lang.code}
                  type="button"
                  onClick={() => handlePickLanguage(lang)}
                  className={`p-3.5 rounded-2xl border text-left transition-all active:scale-95 ${selectedLang === lang.code
                      ? 'bg-primary-100 dark:bg-primary-600/25 border-primary-500 text-primary-900 dark:text-white'
                      : 'bg-white dark:bg-dark-800 border-slate-200 dark:border-white/10 text-slate-800 dark:text-white/85'
                    }`}
                >
                  <div className="text-base font-bold">{lang.label}</div>
                  <div className="text-xs text-slate-500 dark:text-white/50">{lang.sub}</div>
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between pt-1">
              {multiShop && (
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setActiveMode('login');
                    setStep(3);
                  }}
                  className="text-xs text-primary-600 dark:text-primary-400 font-semibold hover:underline"
                >
                  {isTa ? 'ஏற்கனவே பதிவு உள்ளதா? PIN உள்நுழைவு →' : 'Existing Shop? Sign In →'}
                </button>
              )}
              {onSkip && (
                <button
                  type="button"
                  onClick={onSkip}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-white/10 text-xs font-semibold text-slate-700 dark:text-white/80 hover:bg-slate-200 dark:hover:bg-white/15 ml-auto"
                >
                  {isTa ? 'பின்னர் பதிவு (Demo →)' : 'Continue Without PIN →'}
                </button>
              )}
            </div>
          </div>
        )}

        {/* STEP 2: User Name / Organization Name + Mobile Number + Trade */}
        {activeMode === 'register' && step === 2 && (
          <div className="space-y-3">
            <div className="grid grid-cols-4 gap-1.5">
              {TRADES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setBusinessType(t.id)}
                  className={`p-2 rounded-xl border text-center transition-all ${businessType === t.id
                      ? 'bg-primary-100 dark:bg-primary-600/25 border-primary-500 text-primary-900 dark:text-white'
                      : 'bg-white dark:bg-dark-800 border-slate-200 dark:border-white/10 text-slate-700 dark:text-white/75'
                    }`}
                >
                  <div className="text-lg">{t.emoji}</div>
                  <div className="text-[10px] font-semibold truncate">{isTa ? t.ta : t.en}</div>
                </button>
              ))}
            </div>

            <div className="space-y-2.5">
              <div className="flex items-center gap-2">
                <div
                  className={`flex-1 flex items-center gap-2 bg-slate-100 dark:bg-dark-800 border rounded-xl px-3 py-2.5 transition-all ${
                    isListening && voiceTarget === 'name'
                      ? 'border-red-400 ring-2 ring-red-500/40'
                      : 'border-slate-200 dark:border-white/10'
                  }`}
                >
                  <HiUser className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    ref={nameInputRef}
                    type="text"
                    value={ownerName}
                    onChange={(e) => {
                      setOwnerName(e.target.value);
                      setShopName(e.target.value);
                    }}
                    placeholder={isTa ? 'பெயர் / கடை பெயர் (பேசிச் சொல்லலாம்)' : 'Your Name / Shop Name'}
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleMic('name')}
                  title={isTa ? 'பெயரைப் பேசிப் பதிவு செய்ய' : 'Speak shop name'}
                  className={`w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0 transition-all ${
                    isListening && voiceTarget === 'name'
                      ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                      : 'bg-primary-600 hover:bg-primary-500'
                  }`}
                >
                  {isListening && voiceTarget === 'name' ? <HiStopCircle className="w-5 h-5" /> : <HiMicrophone className="w-5 h-5" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <div
                  className={`flex-1 flex items-center gap-2 bg-slate-100 dark:bg-dark-800 border rounded-xl px-3 py-2.5 transition-all ${
                    isListening && voiceTarget === 'mobile'
                      ? 'border-red-400 ring-2 ring-red-500/40'
                      : 'border-slate-200 dark:border-white/10'
                  }`}
                >
                  <HiPhone className="w-4 h-4 text-slate-400 shrink-0" />
                  <input
                    ref={mobileInputRef}
                    type="tel"
                    inputMode="numeric"
                    maxLength={15}
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder={isTa ? 'மொபைல் எண் (10 இலக்கம்) *' : 'Mobile Number (10 digits) *'}
                    className="w-full bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleMic('mobile')}
                  title={isTa ? 'மொபைல் எண்ணைப் பேச' : 'Speak mobile number'}
                  className={`w-11 h-11 rounded-xl flex items-center justify-center text-white shrink-0 transition-all ${
                    isListening && voiceTarget === 'mobile'
                      ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                      : 'bg-primary-600 hover:bg-primary-500'
                  }`}
                >
                  {isListening && voiceTarget === 'mobile' ? <HiStopCircle className="w-5 h-5" /> : <HiMicrophone className="w-5 h-5" />}
                </button>
              </div>

              <div className="flex items-center gap-2">
                <input
                  ref={upiInputRef}
                  type="text"
                  value={upiId}
                  onChange={(e) => setUpiId(e.target.value)}
                  placeholder={isTa ? 'UPI ID (விருப்பம் — skip சொல்லலாம்)' : 'UPI ID (optional — or say "skip")'}
                  className={`flex-1 bg-slate-100 dark:bg-dark-800 border rounded-xl px-3 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 transition-all ${
                    isListening && voiceTarget === 'upi'
                      ? 'border-red-400 ring-2 ring-red-500/40'
                      : 'border-slate-200 dark:border-white/10'
                  }`}
                />
                <button
                  type="button"
                  onClick={() => handleToggleMic('upi')}
                  title={isTa ? 'UPI ID-ஐப் பேச' : 'Speak UPI ID'}
                  className={`w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0 transition-all ${
                    isListening && voiceTarget === 'upi'
                      ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                      : 'bg-slate-600 hover:bg-slate-500'
                  }`}
                >
                  {isListening && voiceTarget === 'upi' ? <HiStopCircle className="w-4 h-4" /> : <HiMicrophone className="w-4 h-4" />}
                </button>
              </div>
              {!micSupported && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  {isTa ? 'மைக் பதிவு Chrome பிரவுசரில் சிறப்பாக வேலை செய்யும்.' : 'Voice recording works best in Chrome/Edge.'}
                </p>
              )}
            </div>

            {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}

            <div className="flex gap-2">
              <button type="button" onClick={() => setStep(1)} className="btn-ghost px-3 py-2.5 text-xs">
                ← {isTa ? 'மொழி' : 'Back'}
              </button>
              <button type="button" onClick={handleDetailsNext} className="btn-primary flex-1 text-sm font-bold">
                {isTa ? 'அடுத்து: PIN பூட்டு →' : 'Next: Set 4-Digit PIN →'}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3 / LOGIN: 4-Digit Numeric PIN Keypad */}
        {step !== 4 && activeMode !== 'forgot' && (activeMode === 'login' || step === 3) && (
          <div className="space-y-3.5">
            {activeMode === 'login' && (showMobileOnLogin || multiShop) && (
              <div className="flex items-center gap-2">
                <div className="flex-1 flex items-center gap-2 bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2">
                  <HiPhone className="w-4 h-4 text-slate-400 flex-shrink-0" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={15}
                    value={mobileNumber}
                    onChange={(e) => setMobileNumber(e.target.value)}
                    placeholder={isTa ? 'மொபைல் எண் (கடை அடையாளம்)' : 'Mobile number (identifies your shop)'}
                    className="w-full bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleMic('login_mobile')}
                  title={isTa ? 'மொபைல் எண்ணைப் பேச' : 'Speak mobile number'}
                  className={`w-9 h-9 rounded-xl flex items-center justify-center text-white shrink-0 transition-all ${
                    isListening && voiceTarget === 'login_mobile'
                      ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                      : 'bg-primary-600 hover:bg-primary-500'
                  }`}
                >
                  {isListening && voiceTarget === 'login_mobile' ? (
                    <HiStopCircle className="w-4 h-4" />
                  ) : (
                    <HiMicrophone className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}

            <div className="text-center space-y-2">
              <div className="flex items-center justify-center gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-white/70">
                  <HiLockClosed className="w-4 h-4 text-primary-600 dark:text-primary-400" />
                  <span>
                    {activeMode === 'register'
                      ? isTa
                        ? 'புதிய 4 எண் PIN அமைக்கவும்'
                        : 'Choose 4-Digit PIN'
                      : isTa
                        ? '4 எண் PIN அழுத்தவும்'
                        : 'Enter 4-Digit PIN'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleToggleMic('pin_entry')}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold text-white transition-all ${
                    isListening && voiceTarget === 'pin_entry'
                      ? 'bg-red-500 ring-4 ring-red-500/30 animate-pulse'
                      : 'bg-primary-600 hover:bg-primary-500'
                  }`}
                >
                  {isListening && voiceTarget === 'pin_entry' ? (
                    <>
                      <HiStopCircle className="w-3.5 h-3.5" />
                      <span>{isTa ? 'பதிவு...' : 'Stop'}</span>
                    </>
                  ) : (
                    <>
                      <HiMicrophone className="w-3.5 h-3.5" />
                      <span>{isTa ? 'PIN பேச' : 'Speak PIN'}</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex justify-center gap-4 py-1.5">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className={`w-5 h-5 rounded-full border-2 transition-all ${i < pin.length
                        ? 'bg-primary-500 border-primary-500 scale-110'
                        : 'border-slate-300 dark:border-white/25 bg-transparent'
                      }`}
                  />
                ))}
              </div>

              {error && <p className="text-xs text-red-600 dark:text-red-400 font-medium">{error}</p>}
            </div>

            <div className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => handleDigit(digit)}
                  disabled={loading}
                  className="h-14 rounded-2xl bg-slate-100 dark:bg-dark-800 hover:bg-primary-100 dark:hover:bg-primary-600/20 border border-slate-200 dark:border-white/10 text-xl font-bold text-slate-900 dark:text-white active:scale-95 transition-all"
                >
                  {digit}
                </button>
              ))}

              {biometricEnabled && activeMode === 'login' ? (
                <button
                  type="button"
                  onClick={() => setError(isTa ? 'உங்கள் 4 எண் PIN அழுத்தவும்' : 'Enter your 4-digit PIN')}
                  className="h-14 rounded-2xl bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 flex items-center justify-center text-primary-600 dark:text-primary-400"
                >
                  <HiFingerPrint className="w-6 h-6" />
                </button>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={() => handleDigit('0')}
                disabled={loading}
                className="h-14 rounded-2xl bg-slate-100 dark:bg-dark-800 hover:bg-primary-100 dark:hover:bg-primary-600/20 border border-slate-200 dark:border-white/10 text-xl font-bold text-slate-900 dark:text-white active:scale-95 transition-all"
              >
                0
              </button>

              <button
                type="button"
                onClick={handleBackspace}
                className="h-14 rounded-2xl bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 flex items-center justify-center text-slate-600 dark:text-white/70 active:scale-95"
              >
                <HiBackspace className="w-6 h-6" />
              </button>
            </div>

            {activeMode === 'register' ? (
              <button
                type="button"
                onClick={() => {
                  setPin('');
                  setStep(2);
                }}
                className="w-full text-xs text-slate-500 dark:text-white/40 hover:underline pt-1"
              >
                ← Back to Shop Details
              </button>
            ) : (
              <div className="flex items-center justify-between pt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setPin('');
                    setActiveMode('forgot');
                  }}
                  className="text-amber-700 dark:text-amber-400 font-semibold hover:underline"
                >
                  {isTa ? 'PIN மறந்துவிட்டதா?' : 'Forgot PIN?'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setPin('');
                    setMobileNumber('');
                    setActiveMode('register');
                    setStep(1);
                  }}
                  className="text-primary-700 dark:text-primary-400 font-semibold hover:underline flex items-center gap-1"
                >
                  <HiPlusCircle className="w-3.5 h-3.5" />
                  {isTa ? 'புதிய கடை பதிவு' : 'New Shop'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
