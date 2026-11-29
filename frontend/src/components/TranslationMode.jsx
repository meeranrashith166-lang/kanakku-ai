import { useState, useCallback, useEffect } from 'react';
import QRCode from 'qrcode';
import {
  HiXMark,
  HiMicrophone,
  HiStopCircle,
  HiArrowsRightLeft,
  HiSpeakerWave,
  HiLanguage,
  HiPaperAirplane,
  HiQrCode,
  HiCheckCircle,
} from 'react-icons/hi2';
import useVoiceRecognition from '../hooks/useVoiceRecognition';
import useTextToSpeech from '../hooks/useTextToSpeech';
import { touristTranslate, createSale } from '../services/api';

const TOURIST_LANGUAGES = [
  { code: 'auto', label: '🌍 Auto-Detect (தானாக அறியும்)' },
  { code: 'en', label: 'English' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'fr', label: 'Français (French)' },
  { code: 'es', label: 'Español (Spanish)' },
  { code: 'de', label: 'Deutsch (German)' },
  { code: 'ja', label: '日本語 (Japanese)' },
  { code: 'zh', label: '中文 (Chinese)' },
  { code: 'ar', label: 'العربية (Arabic)' },
  { code: 'ko', label: '한국어 (Korean)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'ml', label: 'മലയാളം (Malayalam)' },
  { code: 'ta', label: 'தமிழ் (Tamil)' },
];

const SHOPKEEPER_LANGUAGES = [
  { code: 'ta', label: 'தமிழ் (Tamil)' },
  { code: 'hi', label: 'हिन्दी (Hindi)' },
  { code: 'te', label: 'తెలుగు (Telugu)' },
  { code: 'kn', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'ml', label: 'മലയാളം (Malayalam)' },
  { code: 'en', label: 'English' },
];

const LANG_NAMES = {
  auto: 'Auto-Detect',
  ta: 'Tamil',
  hi: 'Hindi',
  en: 'English',
  te: 'Telugu',
  kn: 'Kannada',
  ml: 'Malayalam',
  fr: 'French',
  es: 'Spanish',
  de: 'German',
  ja: 'Japanese',
  zh: 'Chinese',
  ar: 'Arabic',
  ko: 'Korean',
};

export default function TranslationMode({
  language = 'ta',
  shopName = 'Kanakku AI Store',
  upiId = '',
  onClose,
}) {
  const [shopkeeperLang, setShopkeeperLang] = useState(language || 'ta');
  const [touristLang, setTouristLang] = useState('auto');
  const [detectedLang, setDetectedLang] = useState(null);
  const [autoTurnReply, setAutoTurnReply] = useState(true);

  const [touristText, setTouristText] = useState('');
  const [translatedForShopkeeper, setTranslatedForShopkeeper] = useState('');

  const [shopkeeperText, setShopkeeperText] = useState('');
  const [translatedForTourist, setTranslatedForTourist] = useState('');
  const [shopkeeperInput, setShopkeeperInput] = useState('');

  // Payment QR integration for seamless tourist checkout
  const [quoteAmount, setQuoteAmount] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [showQrModal, setShowQrModal] = useState(false);
  const [saleLogged, setSaleLogged] = useState(false);

  const [activeSide, setActiveSide] = useState(null);
  const [turnHint, setTurnHint] = useState('tourist'); // 'tourist' | 'shopkeeper'
  const [isTranslating, setIsTranslating] = useState(false);
  const [keyNotSetNotice, setKeyNotSetNotice] = useState('');

  const shopkeeperVoice = useVoiceRecognition(shopkeeperLang);
  const touristVoice = useVoiceRecognition(touristLang === 'auto' ? 'en' : touristLang);
  const tts = useTextToSpeech();

  const replyTargetLang =
    touristLang !== 'auto'
      ? touristLang
      : detectedLang?.code || 'en';

  // Extract price automatically when shopkeeper quotes an amount (e.g. "450 rupees")
  useEffect(() => {
    const match = (shopkeeperText || '').match(/(\d{2,6})/);
    if (match) {
      setQuoteAmount(match[1]);
      setSaleLogged(false);
    }
  }, [shopkeeperText]);

  const handleOpenPayQr = async () => {
    const amt = parseFloat(quoteAmount);
    if (!amt || amt <= 0) return;
    const pa = upiId || 'shop@upi';
    const upiUri = `upi://pay?pa=${encodeURIComponent(pa)}&pn=${encodeURIComponent(shopName)}&am=${amt}&cu=INR&tn=${encodeURIComponent('Kanakku AI Purchase')}`;
    const dataUrl = await QRCode.toDataURL(upiUri, { width: 220, margin: 1 });
    setQrDataUrl(dataUrl);
    setShowQrModal(true);
  };

  const handleConfirmSale = async () => {
    const amt = parseFloat(quoteAmount);
    if (!amt || amt <= 0) return;
    await createSale({
      item_name: touristText ? `Tourist: ${touristText.slice(0, 35)}` : 'Tourist Sale',
      quantity: 1,
      unit: 'piece',
      unit_price: amt,
      total_price: amt,
      payment_mode: 'upi',
      language: shopkeeperLang,
    });
    setSaleLogged(true);
  };

  const handleTouristRecord = useCallback(async () => {
    if (touristVoice.isListening) {
      const liveText = touristVoice.transcript;
      const audioBlob = await touristVoice.stopListening();
      setActiveSide(null);

      if (!liveText.trim() && (!audioBlob || audioBlob.size <= 512)) return;

      setIsTranslating(true);
      try {
        const res = await touristTranslate({
          audioBlob,
          fallbackText: liveText,
          sourceLang: touristLang,
          targetLang: shopkeeperLang,
        });

        const orig = res.original_text || liveText;
        const translated = res.translated_text || orig;
        const detCode = res.detected_language || (touristLang === 'auto' ? 'en' : touristLang);
        const detName = res.detected_language_name || LANG_NAMES[detCode] || detCode.toUpperCase();

        setTouristText(orig);
        setTranslatedForShopkeeper(translated);
        setDetectedLang({ code: detCode, name: detName });
        setKeyNotSetNotice(res.key_not_set ? res.notice || 'GEMINI_API_KEY key not set' : '');
        setTurnHint('shopkeeper');

        if (translated) {
          // Speak translated question to shopkeeper, then automatically prompt & open shopkeeper mic
          tts.speak(translated, shopkeeperLang, () => {
            if (autoTurnReply) {
              shopkeeperVoice.resetTranscript();
              shopkeeperVoice.startListening();
              setActiveSide('shopkeeper');
            }
          });
        }
      } catch {
        setTouristText(liveText);
        setTranslatedForShopkeeper(liveText);
      } finally {
        setIsTranslating(false);
      }
    } else {
      await shopkeeperVoice.stopListening();
      tts.stop();
      touristVoice.resetTranscript();
      await touristVoice.startListening();
      setActiveSide('tourist');
    }
  }, [touristVoice, shopkeeperVoice, touristLang, shopkeeperLang, tts, autoTurnReply]);

  const sendShopkeeperReply = useCallback(
    async ({ text = '', audioBlob = null }) => {
      if (!text.trim() && (!audioBlob || audioBlob.size <= 512)) return;

      setIsTranslating(true);
      try {
        const res = await touristTranslate({
          audioBlob,
          text: audioBlob ? '' : text,
          fallbackText: text,
          sourceLang: shopkeeperLang,
          targetLang: replyTargetLang,
        });

        const orig = res.original_text || text;
        const translated = res.translated_text || orig;

        setShopkeeperText(orig);
        setTranslatedForTourist(translated);
        setShopkeeperInput('');
        setKeyNotSetNotice(res.key_not_set ? res.notice || 'GEMINI_API_KEY key not set' : '');
        setTurnHint('tourist');

        if (translated) {
          tts.speak(translated, replyTargetLang);
        }
      } catch {
        setShopkeeperText(text);
        setTranslatedForTourist(text);
      } finally {
        setIsTranslating(false);
      }
    },
    [shopkeeperLang, replyTargetLang, tts]
  );

  const handleShopkeeperRecord = useCallback(async () => {
    if (shopkeeperVoice.isListening) {
      const liveText = shopkeeperVoice.transcript;
      const audioBlob = await shopkeeperVoice.stopListening();
      setActiveSide(null);
      await sendShopkeeperReply({ text: liveText, audioBlob });
    } else {
      await touristVoice.stopListening();
      tts.stop();
      shopkeeperVoice.resetTranscript();
      await shopkeeperVoice.startListening();
      setActiveSide('shopkeeper');
    }
  }, [shopkeeperVoice, touristVoice, tts, sendShopkeeperReply]);

  return (
    <div className="fixed inset-0 bg-slate-50/95 dark:bg-dark-950/95 backdrop-blur-xl z-50 flex flex-col max-w-md mx-auto animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-white/5">
        <div className="flex items-center gap-2">
          <HiArrowsRightLeft className="w-5 h-5 text-primary-600 dark:text-primary-400" />
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Tourist Voice Translator</h2>
            <p className="text-[10px] text-slate-500 dark:text-white/40">Auto-detects language • Auto-switches to shopkeeper</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setAutoTurnReply(!autoTurnReply)}
            className={`text-[10px] px-2 py-1 rounded-lg border font-medium ${
              autoTurnReply
                ? 'bg-primary-100 dark:bg-primary-600/20 border-primary-400 text-primary-700 dark:text-primary-300'
                : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-500'
            }`}
          >
            Auto-Turn: {autoTurnReply ? 'ON' : 'OFF'}
          </button>
          <button onClick={onClose} className="p-2 rounded-xl hover:bg-slate-200 dark:hover:bg-white/10 transition-colors">
            <HiXMark className="w-5 h-5 text-slate-600 dark:text-white/60" />
          </button>
        </div>
      </div>

      {/* Language Selectors */}
      <div className="px-4 py-2 border-b border-slate-200 dark:border-white/5 grid grid-cols-2 gap-2">
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-amber-600 dark:text-accent-400 uppercase tracking-wider flex items-center gap-1">
            <HiLanguage className="w-3 h-3" /> Tourist
          </span>
          <select
            value={touristLang}
            onChange={(e) => setTouristLang(e.target.value)}
            className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            {TOURIST_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>{lang.label}</option>
            ))}
          </select>
        </div>
        <div className="flex flex-col gap-1">
          <span className="text-[10px] text-primary-600 dark:text-primary-400 uppercase tracking-wider flex items-center gap-1">
            <HiLanguage className="w-3 h-3" /> Shopkeeper
          </span>
          <select
            value={shopkeeperLang}
            onChange={(e) => setShopkeeperLang(e.target.value)}
            className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
          >
            {SHOPKEEPER_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>{lang.label}</option>
            ))}
          </select>
        </div>
      </div>

      {keyNotSetNotice && (
        <div className="bg-amber-50 dark:bg-amber-500/15 border-b border-amber-200 dark:border-amber-500/30 px-4 py-1.5 text-xs text-amber-800 dark:text-amber-300">
          ⚠️ {keyNotSetNotice}
        </div>
      )}

      <div className="flex-1 flex flex-col overflow-hidden">
        {/* Tourist Panel */}
        <div className={`flex-1 flex flex-col p-3.5 border-b border-slate-200 dark:border-white/10 overflow-y-auto ${activeSide === 'tourist' ? 'bg-amber-50 dark:bg-accent-500/5' : ''}`}>
          <div className="flex items-center justify-between mb-1.5">
            <div className="flex items-center gap-2">
              <p className="text-xs text-amber-600 dark:text-accent-400 uppercase tracking-wider font-semibold">🌍 Tourist</p>
              {detectedLang && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-100 dark:bg-accent-500/20 text-amber-800 dark:text-accent-300 border border-amber-300 dark:border-accent-500/30">
                  Detected: {detectedLang.name}
                </span>
              )}
            </div>
            {translatedForTourist && (
              <button
                onClick={() => tts.speak(translatedForTourist, replyTargetLang)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-200/70 dark:bg-white/5 text-xs text-amber-700 dark:text-accent-300"
              >
                <HiSpeakerWave className={`w-4 h-4 ${tts.isSpeaking ? 'animate-pulse' : ''}`} />
                <span>Speak ({LANG_NAMES[replyTargetLang] || replyTargetLang})</span>
              </button>
            )}
          </div>

          <div className="flex-1 flex flex-col justify-center space-y-2">
            {touristText && (
              <div className="bg-amber-50 dark:bg-accent-500/15 border border-amber-200 dark:border-accent-500/20 rounded-xl p-2.5">
                <p className="text-[10px] text-amber-700 dark:text-accent-300/70 uppercase mb-0.5">Tourist Said</p>
                <p className="text-sm text-slate-900 dark:text-white">{touristText}</p>
              </div>
            )}
            {translatedForTourist && (
              <div className="bg-emerald-50 dark:bg-primary-600/15 border border-emerald-200 dark:border-primary-500/30 rounded-xl p-2.5">
                <p className="text-[10px] text-emerald-700 dark:text-primary-300/80 uppercase mb-0.5">
                  Reply to Tourist ({LANG_NAMES[replyTargetLang] || replyTargetLang})
                </p>
                <p className="text-sm text-slate-900 dark:text-white font-medium">{translatedForTourist}</p>
              </div>
            )}
            {activeSide === 'tourist' && (
              <div className="bg-amber-100/70 dark:bg-accent-500/10 border border-amber-300 dark:border-accent-500/20 rounded-xl p-2.5 text-sm text-amber-900 dark:text-accent-200 italic">
                {touristVoice.transcript || 'Listening in any language...'}
              </div>
            )}
            {!touristText && !translatedForTourist && activeSide !== 'tourist' && (
              <p className="text-center text-slate-400 dark:text-white/25 text-xs">
                Tap tourist mic — speak in English, Hindi, French, Japanese, or any language
              </p>
            )}
          </div>

          <div className="flex justify-center mt-2">
            <button
              onClick={handleTouristRecord}
              className={`w-14 h-14 flex items-center justify-center rounded-full transition-all ${
                touristVoice.isListening ? 'bg-red-500 animate-recording' : 'bg-amber-500 hover:bg-amber-400'
              }`}
            >
              {touristVoice.isListening ? <HiStopCircle className="w-6 h-6 text-white" /> : <HiMicrophone className="w-6 h-6 text-white" />}
            </button>
          </div>
        </div>

        {/* Shopkeeper Panel */}
        <div className={`flex-1 flex flex-col p-3.5 overflow-y-auto ${activeSide === 'shopkeeper' ? 'bg-emerald-50 dark:bg-primary-900/10' : ''}`}>
          <div className="flex items-center justify-between mb-1.5">
            <p className="text-xs text-primary-700 dark:text-primary-400 uppercase tracking-wider font-semibold">
              🏪 Shopkeeper ({LANG_NAMES[shopkeeperLang] || shopkeeperLang})
            </p>
            {translatedForShopkeeper && (
              <button
                onClick={() => tts.speak(translatedForShopkeeper, shopkeeperLang)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-200/70 dark:bg-white/5 text-xs text-primary-700 dark:text-primary-300"
              >
                <HiSpeakerWave className={`w-4 h-4 ${tts.isSpeaking ? 'animate-pulse' : ''}`} />
                <span>Speak</span>
              </button>
            )}
          </div>

          <div className="flex-1 flex flex-col justify-center space-y-2">
            {translatedForShopkeeper && (
              <div className="bg-amber-50 dark:bg-accent-500/15 border border-amber-200 dark:border-accent-500/30 rounded-xl p-2.5">
                <p className="text-[10px] text-amber-700 dark:text-accent-300/80 uppercase mb-0.5">
                  Tourist Asked ({LANG_NAMES[shopkeeperLang] || shopkeeperLang})
                </p>
                <p className="text-sm text-slate-900 dark:text-white font-semibold">{translatedForShopkeeper}</p>
              </div>
            )}
            {shopkeeperText && (
              <div className="bg-emerald-50 dark:bg-primary-600/20 border border-emerald-200 dark:border-primary-500/20 rounded-xl p-2.5">
                <p className="text-[10px] text-emerald-700 dark:text-primary-300/70 uppercase mb-0.5">You Said</p>
                <p className="text-sm text-slate-900 dark:text-primary-100">{shopkeeperText}</p>
              </div>
            )}
            {activeSide === 'shopkeeper' && (
              <div className="bg-emerald-100/70 dark:bg-primary-600/10 border border-emerald-300 dark:border-primary-500/20 rounded-xl p-2.5 text-sm text-emerald-900 dark:text-primary-200 italic">
                {shopkeeperVoice.transcript || 'உங்கள் முறை — தமிழில் பதில் சொல்லுங்கள்...'}
              </div>
            )}
            {!shopkeeperText && !translatedForShopkeeper && activeSide !== 'shopkeeper' && (
              <p className="text-center text-slate-400 dark:text-white/25 text-xs">
                {turnHint === 'shopkeeper'
                  ? '🎤 இப்போது நீங்கள் தமிழில் பதில் சொல்லுங்கள்'
                  : 'பதில் சொல்ல மைக்கை அழுத்தவும் (தமிழில் பேசுங்கள்)'}
              </p>
            )}
          </div>

          {/* Payment Quote & UPI QR Bar */}
          <div className="flex items-center gap-1.5 mt-2 mb-1.5">
            <input
              type="number"
              value={quoteAmount}
              onChange={(e) => {
                setQuoteAmount(e.target.value);
                setSaleLogged(false);
              }}
              placeholder="₹ Price"
              className="w-24 bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="button"
              onClick={handleOpenPayQr}
              disabled={!quoteAmount}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-100 dark:bg-indigo-600/20 text-indigo-700 dark:text-indigo-300 text-xs font-semibold disabled:opacity-40"
            >
              <HiQrCode className="w-4 h-4" /> Pay QR
            </button>
            <button
              type="button"
              onClick={handleConfirmSale}
              disabled={!quoteAmount || saleLogged}
              className="flex-1 flex items-center justify-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-100 dark:bg-primary-600/20 text-emerald-700 dark:text-primary-300 text-xs font-semibold disabled:opacity-50"
            >
              <HiCheckCircle className="w-4 h-4" /> {saleLogged ? 'Sale Logged ✓' : 'Log Sale'}
            </button>
          </div>

          <div className="flex items-center gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendShopkeeperReply({ text: shopkeeperInput });
              }}
              className="flex-1 flex items-center gap-2 bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2"
            >
              <input
                type="text"
                value={shopkeeperInput}
                onChange={(e) => setShopkeeperInput(e.target.value)}
                placeholder={shopkeeperLang === 'ta' ? 'தமிழில் பதில் டைப் செய்யவும்...' : 'Type reply...'}
                className="bg-transparent text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-white/30 outline-none flex-1"
              />
              {shopkeeperInput.trim() && (
                <button type="submit" className="text-primary-600 dark:text-primary-400">
                  <HiPaperAirplane className="w-4 h-4" />
                </button>
              )}
            </form>

            <button
              onClick={handleShopkeeperRecord}
              className={`w-14 h-14 rounded-full flex items-center justify-center flex-shrink-0 transition-all ${
                shopkeeperVoice.isListening ? 'bg-red-500 animate-recording' : 'bg-primary-600 hover:bg-primary-500'
              }`}
            >
              {shopkeeperVoice.isListening ? <HiStopCircle className="w-6 h-6 text-white" /> : <HiMicrophone className="w-6 h-6 text-white" />}
            </button>
          </div>
        </div>
      </div>

      {/* Scannable UPI Payment QR Modal */}
      {showQrModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-5">
          <div className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-2xl p-6 max-w-xs w-full text-center space-y-3 shadow-2xl">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Scan to Pay ₹{quoteAmount}</h3>
            <p className="text-xs text-slate-500 dark:text-white/50">{shopName}</p>
            {qrDataUrl && <img src={qrDataUrl} alt="UPI QR" className="mx-auto rounded-xl border border-slate-200" />}
            <div className="flex gap-2">
              <button onClick={() => setShowQrModal(false)} className="btn-ghost flex-1 text-xs">Close</button>
              <button
                onClick={async () => {
                  await handleConfirmSale();
                  setShowQrModal(false);
                }}
                className="btn-primary flex-1 text-xs"
              >
                Paid ✓ Log Sale
              </button>
            </div>
          </div>
        </div>
      )}

      {isTranslating && (
        <div className="text-center py-1.5 text-xs text-amber-600 dark:text-accent-400 bg-white dark:bg-dark-900 border-t border-slate-200 dark:border-white/5">
          Detecting language & translating...
        </div>
      )}
    </div>
  );
}
