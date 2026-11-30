import { useState, useEffect, useRef, useCallback } from 'react';
import {
  HiMicrophone,
  HiPaperAirplane,
  HiStopCircle,
  HiSpeakerWave,
  HiArrowPath,
  HiGlobeAlt,
  HiArrowUturnLeft,
  HiExclamationTriangle,
  HiWifi,
  HiCamera,
  HiSun,
  HiShare,
} from 'react-icons/hi2';
import useVoiceRecognition from '../hooks/useVoiceRecognition';
import useTextToSpeech from '../hooks/useTextToSpeech';
import { processVoice, processAudio, getChatHistory, scanBill, getDailyBriefing, getAppInfo } from '../services/api';
import { encryptLocalJson, decryptLocalJson } from '../utils/deviceVault';
import TranslationMode from './TranslationMode';

const OFFLINE_QUEUE_KEY = 'kanakku_offline_queue';

const WELCOME_MESSAGES = {
  ta: 'வணக்கம்! 🙏 நான் உங்கள் கணக்கு AI. விற்பனை, செலவு, வியாபாரி பாக்கி அல்லது தையல் அளவுகள் — எதை வேண்டுமானாலும் பேசிப் பதிவு செய்யுங்கள்!',
  hi: 'नमस्ते! 🙏 मैं आपका Kanakku AI हूँ। बिक्री, खर्चे, डीलर हिसाब या सिलाई का नाप — बोलकर दर्ज करें!',
  en: 'Hello! 🙏 I\'m Kanakku AI. Speak to record sales, expenses, dealer balances, or tailor measurements!',
  te: 'నమస్కారం! 🙏 నేను మీ Kanakku AI. అమ్మకాలు, ఖర్చులు, డీలర్ ఖాతాలు — మాట్లాడి నమోదు చేయండి!',
  kn: 'ನಮಸ್ಕಾರ! 🙏 ನಾನು ನಿಮ್ಮ Kanakku AI. ಮಾರಾಟ, ಖರ್ಚು, ಡೀಲರ್ ಬಾಕಿ — ಮಾತನಾಡಿ ದಾಖಲಿಸಿ!',
  ml: 'നമസ്കാരം! 🙏 ഞാൻ നിങ്ങളുടെ Kanakku AI ആണ്. വില്പന, ചെലവ്, അളവുകൾ — സംസാരിച്ച് രേഖപ്പെടുത്തൂ!',
};

function openWhatsApp(text, phone = '') {
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const prefix = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  const url = `https://wa.me/${prefix}?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}

function StructuredCard({ data, onUndo }) {
  if (!data) return null;

  if (data.type === 'sale_recorded') {
    return (
      <div className="mt-2 bg-emerald-50 dark:bg-primary-900/30 border border-emerald-200 dark:border-primary-700/30 rounded-xl p-3 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-emerald-700 dark:text-primary-400 text-xs font-semibold uppercase tracking-wider">✅ Sale Recorded</span>
          {onUndo && (
            <button
              onClick={onUndo}
              className="flex items-center gap-1 text-[10px] text-slate-600 dark:text-white/60 hover:text-amber-600 dark:hover:text-accent-400 bg-white dark:bg-white/5 px-2 py-0.5 rounded-full border border-slate-200 dark:border-transparent"
            >
              <HiArrowUturnLeft className="w-3 h-3" /> Undo
            </button>
          )}
        </div>
        <div className="text-sm space-y-0.5">
          {data.item && <p><span className="text-slate-500 dark:text-white/50">Item:</span> <span className="text-slate-900 dark:text-white font-medium">{data.item}</span></p>}
          {data.quantity && <p><span className="text-slate-500 dark:text-white/50">Qty:</span> <span className="text-slate-900 dark:text-white font-medium">{data.quantity}</span></p>}
          {data.amount !== undefined && (
            <p>
              <span className="text-slate-500 dark:text-white/50">Amount:</span>{' '}
              <span className="text-amber-600 dark:text-accent-400 font-bold">₹{data.amount}</span>
              {data.payment_mode && (
                <span className="ml-2 text-[10px] uppercase px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-white/70">
                  {data.payment_mode}
                </span>
              )}
            </p>
          )}
        </div>
      </div>
    );
  }

  if (data.type === 'tailor_order_created' || data.type === 'tailor_recall') {
    const mEntries = Object.entries(data.measurements || {});
    const shareText = `✂️ Kanakku AI Order Receipt\nCustomer: ${data.customer_name}\nGarment: ${data.garment_type}\nTotal: ₹${data.total_charge || 0} | Paid: ₹${data.advance_paid || 0} | Balance Due: ₹${data.balance_due || 0}${data.delivery_date ? `\nDelivery: ${data.delivery_date}` : ''}`;
    return (
      <div className="mt-2 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-500/30 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-indigo-700 dark:text-indigo-300 text-xs font-semibold uppercase tracking-wider">
            ✂️ {data.type === 'tailor_recall' ? 'Saved Measurements' : 'Tailor Order Saved'}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => openWhatsApp(shareText)}
              className="flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-600/20 hover:bg-emerald-200 dark:hover:bg-emerald-600/30 px-2 py-0.5 rounded-full"
            >
              <HiShare className="w-3 h-3" /> WhatsApp
            </button>
            {data.type === 'tailor_order_created' && onUndo && (
              <button
                onClick={onUndo}
                className="flex items-center gap-1 text-[10px] text-slate-600 dark:text-white/60 bg-white dark:bg-white/5 px-2 py-0.5 rounded-full border border-slate-200 dark:border-transparent"
              >
                <HiArrowUturnLeft className="w-3 h-3" /> Undo
              </button>
            )}
          </div>
        </div>
        <div className="text-sm">
          <p className="font-bold text-slate-900 dark:text-white">
            {data.customer_name} <span className="text-xs font-normal text-slate-500 dark:text-white/60 capitalize">({data.garment_type})</span>
          </p>
        </div>
        {mEntries.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {mEntries.map(([k, v]) => (
              <span key={k} className="text-xs bg-white dark:bg-dark-900/80 px-2 py-0.5 rounded border border-indigo-200 dark:border-white/10 text-indigo-700 dark:text-indigo-200">
                {k}: <strong className="text-slate-900 dark:text-white">{v}"</strong>
              </span>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-3 text-xs pt-1 border-t border-indigo-200/70 dark:border-white/10">
          {data.total_charge > 0 && <span className="text-slate-600 dark:text-white/60">Total: ₹{data.total_charge}</span>}
          {data.advance_paid > 0 && <span className="text-emerald-700 dark:text-primary-400">Paid: ₹{data.advance_paid}</span>}
          {data.balance_due !== undefined && <span className="text-amber-600 dark:text-accent-400 font-semibold">Bal: ₹{data.balance_due}</span>}
          {data.delivery_date && <span className="text-slate-600 dark:text-white/70">Due: {data.delivery_date}</span>}
        </div>
      </div>
    );
  }

  if (data.type === 'bill_scanned') {
    return (
      <div className="mt-2 bg-blue-50 dark:bg-blue-950/35 border border-blue-200 dark:border-blue-500/30 rounded-xl p-3 space-y-1">
        <div className="text-blue-700 dark:text-blue-300 text-xs font-semibold uppercase tracking-wider">📷 Wholesale Bill Scanned</div>
        <p className="text-sm font-semibold text-slate-900 dark:text-white">{data.dealer}</p>
        <p className="text-xs text-slate-600 dark:text-white/60">{data.items_summary}</p>
        <div className="flex gap-3 text-xs pt-1">
          <span className="text-amber-600 dark:text-accent-400 font-bold">Bill: ₹{data.total_amount}</span>
          <span className="text-red-600 dark:text-red-400 font-semibold">Baaqi: ₹{data.balance}</span>
        </div>
      </div>
    );
  }

  if (data.type === 'needs_detail') {
    return (
      <div className="mt-2 bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/30 rounded-xl p-3 space-y-1">
        <div className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400 text-xs font-semibold uppercase tracking-wider">
          <HiExclamationTriangle className="w-4 h-4" />
          <span>{data.needs_confirmation ? 'Please Confirm' : 'Needs Detail'}</span>
        </div>
        <p className="text-xs text-slate-600 dark:text-white/70">Speak the missing detail to complete this entry.</p>
      </div>
    );
  }

  if (data.type === 'balance_info') {
    const shareText = `💰 Kanakku AI Ledger Update\nDealer: ${data.dealer}\nPending Balance: ₹${Math.abs(data.balance || 0)}`;
    return (
      <div className="mt-2 bg-amber-50 dark:bg-accent-500/10 border border-amber-200 dark:border-accent-500/20 rounded-xl p-3 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-amber-700 dark:text-accent-400 text-xs font-semibold uppercase tracking-wider">💰 Dealer Balance</span>
          <button
            onClick={() => openWhatsApp(shareText)}
            className="flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-600/20 px-2 py-0.5 rounded-full"
          >
            <HiShare className="w-3 h-3" /> WhatsApp
          </button>
        </div>
        <div className="text-sm space-y-0.5">
          {data.dealer && <p><span className="text-slate-500 dark:text-white/50">Dealer:</span> <span className="text-slate-900 dark:text-white font-medium">{data.dealer}</span></p>}
          {data.balance !== undefined && (
            <p>
              <span className="text-slate-500 dark:text-white/50">Balance:</span>{' '}
              <span className={`font-bold ${data.balance > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-primary-400'}`}>
                ₹{Math.abs(data.balance)} {data.balance > 0 ? '(due)' : '(settled)'}
              </span>
            </p>
          )}
        </div>
      </div>
    );
  }

  if (data.type === 'all_balances' && data.dealers?.length) {
    return (
      <div className="mt-2 bg-amber-50 dark:bg-accent-500/10 border border-amber-200 dark:border-accent-500/20 rounded-xl p-3 space-y-1.5">
        <div className="text-amber-700 dark:text-accent-400 text-xs font-semibold uppercase tracking-wider">💰 Pending Balances</div>
        {data.dealers.map((d, i) => (
          <div key={i} className="flex justify-between text-xs">
            <span className="text-slate-700 dark:text-white/80">{d.name}</span>
            <span className="text-red-600 dark:text-red-400 font-semibold">₹{d.balance}</span>
          </div>
        ))}
      </div>
    );
  }

  if (data.type === 'expense_recorded') {
    return (
      <div className="mt-2 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700/20 rounded-xl p-3 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-red-700 dark:text-red-400 text-xs font-semibold uppercase tracking-wider">📝 Expense Recorded</span>
          {onUndo && (
            <button
              onClick={onUndo}
              className="flex items-center gap-1 text-[10px] text-slate-600 dark:text-white/60 bg-white dark:bg-white/5 px-2 py-0.5 rounded-full border border-slate-200 dark:border-transparent"
            >
              <HiArrowUturnLeft className="w-3 h-3" /> Undo
            </button>
          )}
        </div>
        <div className="text-sm space-y-0.5">
          {data.category && <p><span className="text-slate-500 dark:text-white/50">Category:</span> <span className="text-slate-900 dark:text-white font-medium capitalize">{data.category}</span></p>}
          {data.amount !== undefined && <p><span className="text-slate-500 dark:text-white/50">Amount:</span> <span className="text-red-600 dark:text-red-400 font-bold">₹{data.amount}</span></p>}
          {data.description && <p><span className="text-slate-500 dark:text-white/50">Note:</span> <span className="text-slate-700 dark:text-white/80">{data.description}</span></p>}
        </div>
      </div>
    );
  }

  if (data.type === 'summary') {
    return (
      <div className="mt-2 bg-slate-50 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl p-3 space-y-2">
        <div className="text-slate-500 dark:text-white/60 text-xs font-semibold uppercase tracking-wider">📊 Today's Summary</div>
        <div className="grid grid-cols-2 gap-2 text-sm">
          <div className="bg-emerald-50 dark:bg-primary-900/20 rounded-lg p-2 text-center">
            <p className="text-slate-500 dark:text-white/50 text-xs">Revenue</p>
            <p className="text-emerald-700 dark:text-primary-400 font-bold">₹{data.revenue}</p>
          </div>
          <div className="bg-red-50 dark:bg-red-900/20 rounded-lg p-2 text-center">
            <p className="text-slate-500 dark:text-white/50 text-xs">Expenses</p>
            <p className="text-red-600 dark:text-red-400 font-bold">₹{data.expenses}</p>
          </div>
          <div className="bg-amber-50 dark:bg-accent-500/10 rounded-lg p-2 text-center col-span-2">
            <p className="text-slate-500 dark:text-white/50 text-xs">Net Profit</p>
            <p className="text-amber-600 dark:text-accent-400 font-bold text-lg">₹{data.profit}</p>
          </div>
        </div>
      </div>
    );
  }

  if (data.type === 'undone') {
    return (
      <div className="mt-2 bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 rounded-xl p-2 text-xs text-slate-600 dark:text-white/60">
        ↩️ Last {data.undone_type} entry reverted.
      </div>
    );
  }

  return null;
}

function MessageBubble({ message, onSpeak, isSpeaking, onUndo }) {
  const isUser = message.role === 'user';
  const cards = message.structured_cards?.length
    ? message.structured_cards
    : message.structured_data
    ? [message.structured_data]
    : [];

  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'} animate-slide-up`}>
      <div className="max-w-[88%]">
        <div
          className={`rounded-2xl px-4 py-3 shadow-sm ${
            isUser
              ? 'bg-primary-600 text-white rounded-br-md'
              : 'bg-white/95 dark:bg-dark-800/95 text-slate-800 dark:text-white/90 rounded-bl-md border border-slate-200 dark:border-white/5'
          }`}
        >
          <p className="text-sm leading-relaxed whitespace-pre-wrap">{message.text}</p>
          {cards.map((c, idx) => (
            <StructuredCard key={idx} data={c} onUndo={onUndo} />
          ))}
        </div>

        <div className={`flex items-center gap-2 mt-1 px-1 ${isUser ? 'justify-end' : 'justify-start'}`}>
          {(message.stt_source === 'wispr_flow' || message.stt_source?.startsWith('gemini_audio')) && (
            <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/20">
              {message.stt_source === 'wispr_flow' ? '🎙️ Wispr Flow' : '🎙️ Gemini Voice'}
            </span>
          )}
          <span className="text-[10px] text-slate-400 dark:text-white/30">
            {message.timestamp
              ? new Date(message.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : ''}
          </span>
          {!isUser && (
            <button
              onClick={() => onSpeak(message.text)}
              className="text-slate-400 dark:text-white/30 hover:text-primary-600 dark:hover:text-primary-400 transition-colors p-0.5"
              title="Listen"
            >
              <HiSpeakerWave className={`w-3.5 h-3.5 ${isSpeaking ? 'text-primary-500 animate-pulse' : ''}`} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ChatWindow({ language, businessType, shopName, upiId, onBusinessTypeChange, onVoiceNavigate }) {
  const [messages, setMessages] = useState([]);
  const [textInput, setTextInput] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [showTranslation, setShowTranslation] = useState(false);
  const [pendingSlotContext, setPendingSlotContext] = useState(null);
  const [briefing, setBriefing] = useState('');
  const [offlineCount, setOfflineCount] = useState(0);
  const [keyStatus, setKeyStatus] = useState({ gemini: true, wispr: true });

  useEffect(() => {
    decryptLocalJson(localStorage.getItem(OFFLINE_QUEUE_KEY), []).then((items) => {
      setOfflineCount(items.length);
    });
    getAppInfo()
      .then((info) => {
        setKeyStatus({
          gemini: !!info?.gemini_configured,
          wispr: !!info?.wispr_flow_configured,
        });
      })
      .catch(() => {});
  }, []);

  const chatEndRef = useRef(null);
  const fileInputRef = useRef(null);
  const { isListening, transcript, startListening, stopListening, resetTranscript, isSupported } =
    useVoiceRecognition(language);
  const { speak, stop: stopSpeaking, isSpeaking } = useTextToSpeech();

  useEffect(() => {
    const welcome = {
      id: 'welcome',
      role: 'assistant',
      text: WELCOME_MESSAGES[language] || WELCOME_MESSAGES.en,
      timestamp: new Date().toISOString(),
    };
    getChatHistory()
      .then((data) => {
        if (data?.messages?.length) {
          setMessages([
            welcome,
            ...data.messages.map((m, i) => ({
              id: `history-${i}`,
              role: m.role,
              text: m.text || m.message,
              structured_data: m.structured_data,
              timestamp: m.created_at,
            })),
          ]);
        } else {
          setMessages([welcome]);
        }
      })
      .catch(() => setMessages([welcome]));

    getDailyBriefing(language)
      .then((res) => {
        if (res?.briefing) setBriefing(res.briefing);
      })
      .catch(() => {});
  }, [language]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, transcript]);

  useEffect(() => {
    const syncQueue = async () => {
      try {
        const queued = await decryptLocalJson(localStorage.getItem(OFFLINE_QUEUE_KEY), []);
        if (!queued.length) return;
        const remaining = [];
        for (const item of queued) {
          try {
            await processVoice(item.text, item.language, item.businessType);
          } catch {
            remaining.push(item);
          }
        }
        localStorage.setItem(OFFLINE_QUEUE_KEY, await encryptLocalJson(remaining));
        setOfflineCount(remaining.length);
      } catch {
        // ignore
      }
    };
    window.addEventListener('online', syncQueue);
    return () => window.removeEventListener('online', syncQueue);
  }, []);

  const handleSendPayload = useCallback(
    async ({ text, audioBlob }) => {
      const cleanText = text?.trim() || '';
      if ((!cleanText && !audioBlob) || isProcessing) return;

      if (cleanText) {
        setMessages((prev) => [
          ...prev,
          { id: `user-${Date.now()}`, role: 'user', text: cleanText, timestamp: new Date().toISOString() },
        ]);
      }

      setTextInput('');
      resetTranscript();
      setIsProcessing(true);

      try {
        let response;
        if (audioBlob && audioBlob.size > 512) {
          response = await processAudio(audioBlob, language, businessType, cleanText);
        } else {
          response = await processVoice(cleanText, language, businessType, pendingSlotContext);
        }

        if (response.transcribed_text) {
          setMessages((prev) => {
            if (!cleanText) {
              return [
                ...prev,
                {
                  id: `user-${Date.now()}`,
                  role: 'user',
                  text: response.transcribed_text,
                  stt_source: response.stt_source,
                  timestamp: new Date().toISOString(),
                },
              ];
            }
            if (response.stt_source === 'wispr_flow' || response.stt_source?.startsWith('gemini_audio')) {
              const updated = [...prev];
              const lastIdx = updated.length - 1;
              if (lastIdx >= 0 && updated[lastIdx].role === 'user') {
                updated[lastIdx] = {
                  ...updated[lastIdx],
                  text: response.transcribed_text,
                  stt_source: response.stt_source,
                };
              }
              return updated;
            }
            return prev;
          });
        }

        setPendingSlotContext(response.pending_slot_context || null);
        if (response.business_type && response.business_type !== businessType && onBusinessTypeChange) {
          onBusinessTypeChange(response.business_type);
        }

        const replyText = response.response_text || response.response || 'பதிவு செய்யப்பட்டது.';
        setMessages((prev) => [
          ...prev,
          {
            id: `ai-${Date.now()}`,
            role: 'assistant',
            text: replyText,
            structured_data: response.structured_data,
            structured_cards: response.structured_cards,
            timestamp: new Date().toISOString(),
          },
        ]);

        speak(replyText, response.response_language || language);

        const navTarget = response.navigation || (response.structured_data?.type === 'navigate' ? response.structured_data : null);
        if (navTarget && onVoiceNavigate) {
          setTimeout(() => onVoiceNavigate(navTarget), 650);
        }
      } catch {
        if (cleanText) {
          try {
            const existing = await decryptLocalJson(localStorage.getItem(OFFLINE_QUEUE_KEY), []);
            existing.push({ text: cleanText, language, businessType });
            localStorage.setItem(OFFLINE_QUEUE_KEY, await encryptLocalJson(existing));
            setOfflineCount(existing.length);
          } catch {
            // ignore
          }
        }
        const errText =
          language === 'ta'
            ? 'இணையம் இல்லை — போனில் சேமிக்கப்பட்டது. இணைப்பு வந்ததும் தானாகப் பதிவாகும்.'
            : 'Network unavailable — queued locally and will sync when online.';
        setMessages((prev) => [
          ...prev,
          { id: `err-${Date.now()}`, role: 'assistant', text: errText, timestamp: new Date().toISOString() },
        ]);
      } finally {
        setIsProcessing(false);
      }
    },
    [isProcessing, language, businessType, pendingSlotContext, resetTranscript, speak, onBusinessTypeChange]
  );

  const handleBillUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || isProcessing) return;
    e.target.value = '';

    setMessages((prev) => [
      ...prev,
      { id: `user-${Date.now()}`, role: 'user', text: `📷 Scanning bill: ${file.name}`, timestamp: new Date().toISOString() },
    ]);
    setIsProcessing(true);

    try {
      const res = await scanBill(file, language);
      const replyText = res.response_text || 'பில் பதிவு செய்யப்பட்டது.';
      setMessages((prev) => [
        ...prev,
        {
          id: `ai-${Date.now()}`,
          role: 'assistant',
          text: replyText,
          structured_data: res.structured_data,
          structured_cards: res.structured_cards,
          timestamp: new Date().toISOString(),
        },
      ]);
      speak(replyText, language);
    } catch {
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, role: 'assistant', text: 'Could not scan bill image.', timestamp: new Date().toISOString() },
      ]);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleUndo = useCallback(() => {
    handleSendPayload({ text: language === 'ta' ? 'கடைசி கணக்கை நீக்கு' : 'undo last' });
  }, [handleSendPayload, language]);

  const handleMicPress = useCallback(async () => {
    if (isListening) {
      const liveText = transcript;
      const blob = await stopListening();
      if (liveText.trim() || (blob && blob.size > 512)) {
        await handleSendPayload({ text: liveText, audioBlob: blob });
      }
    } else {
      stopSpeaking();
      await startListening();
    }
  }, [isListening, stopListening, startListening, transcript, handleSendPayload, stopSpeaking]);

  const quickExamples =
    businessType === 'tailor'
      ? [
          'ராஜா சட்டை தோல் 16 மார்பு 38 கை 24 நீளம் 28 கூலி 600 அட்வான்ஸ் 200',
          'ராஜா சட்டை அளவு என்ன?',
          'சக்தி துணிக்கடைக்கு 3000 கொடுத்தேன்',
        ]
      : [
          '2 கிலோ அரிசி 80 ரூபாய், ஆட்டோ செலவு 50',
          'முருகன் கடைக்கு எவ்வளவு பாக்கி?',
          'இந்த வாரம் கடை எப்படி போகுது?',
        ];

  return (
    <div className="h-full flex flex-col relative">
      {showTranslation && (
        <TranslationMode
          language={language}
          shopName={shopName}
          upiId={upiId}
          onClose={() => setShowTranslation(false)}
        />
      )}

      {/* Proactive Daily Briefing Banner */}
      {briefing && (
        <div className="bg-emerald-50/90 dark:bg-gradient-to-r dark:from-primary-900/40 dark:via-dark-900 dark:to-accent-500/10 border-b border-emerald-200 dark:border-white/10 px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <HiSun className="w-4 h-4 text-amber-500 dark:text-accent-400 flex-shrink-0" />
            <p className="text-xs text-slate-700 dark:text-white/80 truncate">{briefing}</p>
          </div>
          <button
            onClick={() => (isSpeaking ? stopSpeaking() : speak(briefing, language))}
            className="flex-shrink-0 flex items-center gap-1 px-2.5 py-1 rounded-lg bg-primary-600/15 dark:bg-primary-600/20 text-primary-700 dark:text-primary-300 text-[11px] font-medium hover:bg-primary-600/25"
          >
            <HiSpeakerWave className={`w-3.5 h-3.5 ${isSpeaking ? 'animate-pulse' : ''}`} />
            <span>{language === 'ta' ? 'கேள்' : 'Brief'}</span>
          </button>
        </div>
      )}

      {(!keyStatus.gemini || !keyStatus.wispr) && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border-b border-amber-200 dark:border-amber-500/20 px-3 py-1 flex flex-wrap items-center gap-2 text-[11px] text-amber-800 dark:text-amber-300">
          {!keyStatus.gemini && <span>⚠️ GEMINI_API_KEY: key not set (offline mode)</span>}
          {!keyStatus.wispr && <span>🎙️ WISPR_FLOW_API_KEY: key not set (browser mic fallback)</span>}
        </div>
      )}

      {offlineCount > 0 && (
        <div className="bg-amber-100 dark:bg-amber-500/15 border-b border-amber-300 dark:border-amber-500/30 px-4 py-1.5 flex items-center justify-between text-xs text-amber-800 dark:text-amber-300">
          <span className="flex items-center gap-1.5">
            <HiWifi className="w-3.5 h-3.5" /> Offline Queue: {offlineCount} pending sync
          </span>
        </div>
      )}

      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {messages.map((msg) => (
          <MessageBubble
            key={msg.id}
            message={msg}
            onSpeak={(txt) => (isSpeaking ? stopSpeaking() : speak(txt, language))}
            isSpeaking={isSpeaking}
            onUndo={handleUndo}
          />
        ))}

        {isListening && (
          <div className="flex justify-end animate-fade-in">
            <div className="max-w-[85%] bg-primary-100 dark:bg-primary-600/30 border border-primary-300 dark:border-primary-500/30 rounded-2xl rounded-br-md px-4 py-3">
              <p className="text-sm text-primary-900 dark:text-primary-200 italic">
                {transcript || (language === 'ta' ? 'Wispr Flow கேட்கிறது...' : 'Listening via Wispr Flow...')}
              </p>
            </div>
          </div>
        )}

        {isProcessing && (
          <div className="flex justify-start animate-fade-in">
            <div className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/5 rounded-2xl rounded-bl-md px-4 py-3 flex items-center gap-2 shadow-sm">
              <HiArrowPath className="w-4 h-4 text-primary-500 animate-spin" />
              <span className="text-sm text-slate-500 dark:text-white/50">
                {language === 'ta' ? 'கணக்கு போடுகிறேன்...' : 'Thinking...'}
              </span>
            </div>
          </div>
        )}

        <div ref={chatEndRef} />
      </div>

      {/* Bottom Controls */}
      <div className="flex-shrink-0 bg-white/85 dark:bg-dark-900/85 backdrop-blur-xl border-t border-slate-200 dark:border-white/5 px-3 pb-2 pt-2">
        <div className="flex items-center justify-between gap-2 mb-2">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar flex-1">
            {quickExamples.map((ex, i) => (
              <button
                key={i}
                onClick={() => handleSendPayload({ text: ex })}
                className="flex-shrink-0 text-[11px] bg-slate-100 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-slate-700 dark:text-white/65 px-2.5 py-1 rounded-full border border-slate-200 dark:border-white/5 transition-colors"
              >
                {ex.length > 28 ? ex.slice(0, 28) + '…' : ex}
              </button>
            ))}
          </div>
          <button
            onClick={() => setShowTranslation(true)}
            className="flex-shrink-0 flex items-center gap-1 text-xs text-primary-700 dark:text-primary-400 bg-primary-100 dark:bg-primary-500/10 border border-primary-300 dark:border-primary-500/20 px-2.5 py-1 rounded-full font-medium"
          >
            <HiGlobeAlt className="w-3.5 h-3.5" />
            <span>Tourist</span>
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendPayload({ text: textInput });
          }}
          className="flex items-end gap-2"
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            onChange={handleBillUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Scan Dealer Bill"
            className="flex-shrink-0 w-11 h-11 bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 hover:border-primary-500/40 rounded-xl flex items-center justify-center text-slate-600 dark:text-white/70 hover:text-primary-600 dark:hover:text-primary-400 transition-colors"
          >
            <HiCamera className="w-5 h-5" />
          </button>

          <div className="flex-1 bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-2xl px-3.5 py-3 focus-within:border-primary-500/50 transition-colors">
            <input
              type="text"
              value={isListening ? transcript : textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                language === 'ta'
                  ? 'பேசுங்கள் (Wispr Flow) அல்லது டைப்...'
                  : 'Speak (Wispr Flow) or type...'
              }
              className="w-full bg-transparent text-slate-900 dark:text-white text-sm placeholder-slate-400 dark:placeholder-white/30 outline-none"
              disabled={isListening}
            />
          </div>

          {textInput.trim() && !isListening && (
            <button
              type="submit"
              className="flex-shrink-0 w-11 h-11 bg-primary-600 hover:bg-primary-500 rounded-xl flex items-center justify-center transition-all active:scale-90"
            >
              <HiPaperAirplane className="w-5 h-5 text-white" />
            </button>
          )}

          {/* Main 64px Pulsing Mic Button */}
          <button
            type="button"
            onClick={handleMicPress}
            disabled={!isSupported}
            className={`flex-shrink-0 w-16 h-16 rounded-full flex items-center justify-center transition-all ${
              isListening
                ? 'bg-red-500 animate-recording shadow-[0_0_30px_rgba(239,68,68,0.45)]'
                : 'bg-gradient-to-br from-primary-500 to-primary-700 shadow-[0_0_20px_rgba(16,185,129,0.35)] hover:shadow-[0_0_30px_rgba(16,185,129,0.55)] active:scale-90'
            } ${!isSupported ? 'opacity-50 cursor-not-allowed' : ''}`}
          >
            {isListening ? <HiStopCircle className="w-8 h-8 text-white" /> : <HiMicrophone className="w-8 h-8 text-white" />}
          </button>
        </form>
      </div>
    </div>
  );
}
