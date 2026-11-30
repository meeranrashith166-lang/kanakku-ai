import { useState, useEffect, useCallback, useRef } from 'react';
import {
  HiLockClosed,
  HiPlay,
  HiStop,
  HiSpeakerWave,
  HiTrash,
  HiArrowPath,
  HiShieldCheck,
  HiMicrophone,
} from 'react-icons/hi2';
import {
  deleteRecording,
  getRecordingAudioBlob,
  getRecordings,
} from '../services/api';
import useTextToSpeech from '../hooks/useTextToSpeech';

const CATEGORIES = [
  { id: 'all', en: 'All', ta: 'அனைத்தும்', badge: 'bg-slate-200 text-slate-800 dark:bg-white/10 dark:text-white' },
  { id: 'sales', en: 'Sales', ta: 'விற்பனை', badge: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300' },
  { id: 'tailor', en: 'Tailor', ta: 'தையல்', badge: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300' },
  { id: 'dealers', en: 'Dealers', ta: 'பாக்கி', badge: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300' },
  { id: 'expenses', en: 'Expenses', ta: 'செலவு', badge: 'bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300' },
  { id: 'translator', en: 'Translator', ta: 'மொழிபெயர்ப்பு', badge: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-500/20 dark:text-cyan-300' },
  { id: 'summary', en: 'Summary', ta: 'கணக்கு', badge: 'bg-purple-100 text-purple-800 dark:bg-purple-500/20 dark:text-purple-300' },
];

export default function RecordingsVault({ language = 'ta' }) {
  const [category, setCategory] = useState('all');
  const [recordings, setRecordings] = useState([]);
  const [counts, setCounts] = useState({ all: 0 });
  const [loading, setLoading] = useState(true);
  const [playingId, setPlayingId] = useState(null);
  const [audioErr, setAudioErr] = useState('');

  const audioRef = useRef(null);
  const audioUrlRef = useRef(null);
  const { speak, stop: stopTts, isSpeaking } = useTextToSpeech();
  const isTa = language === 'ta';

  const stopAudio = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    setPlayingId(null);
  }, []);

  useEffect(() => () => stopAudio(), [stopAudio]);

  const fetchRecordings = useCallback(() => {
    setLoading(true);
    getRecordings(category)
      .then((res) => {
        setRecordings(res?.recordings || []);
        setCounts(res?.counts || { all: 0 });
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [category]);

  useEffect(() => {
    fetchRecordings();
  }, [fetchRecordings]);

  const handlePlayAudio = async (rec) => {
    if (playingId === rec.id) {
      stopAudio();
      return;
    }
    stopAudio();
    stopTts();
    setAudioErr('');
    try {
      const blob = await getRecordingAudioBlob(rec.id);
      const url = URL.createObjectURL(blob);
      audioUrlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      setPlayingId(rec.id);
      audio.onended = () => stopAudio();
      audio.onerror = () => {
        stopAudio();
        setAudioErr('Audio playback not supported on this browser; reading transcript aloud.');
        if (rec.transcript) speak(rec.transcript, rec.language || language);
      };
      await audio.play();
    } catch {
      setAudioErr('Audio clip unavailable.');
    }
  };

  const handleDelete = async (id) => {
    if (playingId === id) stopAudio();
    try {
      await deleteRecording(id);
      fetchRecordings();
    } catch {
      // ignore
    }
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <HiMicrophone className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            <span>{isTa ? 'பாதுகாப்பான குரல் பதிவுகள்' : 'Voice Recordings Vault'}</span>
          </h2>
          <p className="text-[11px] text-emerald-700 dark:text-primary-400 flex items-center gap-1 mt-0.5">
            <HiShieldCheck className="w-3.5 h-3.5" />
            {isTa
              ? 'ஒவ்வொரு கடைக்கும் தனித்தனியாக & மறைகுறியாக்கப்பட்டது'
              : 'Separated by category & AES-encrypted per shop'}
          </p>
        </div>
        <button
          type="button"
          onClick={fetchRecordings}
          className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors"
        >
          <HiArrowPath className={`w-5 h-5 text-slate-500 dark:text-white/40 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Category Separation Chips */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {CATEGORIES.map((c) => {
          const cnt = counts[c.id] || 0;
          const active = category === c.id;
          return (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold border transition-all ${
                active
                  ? 'bg-primary-600 text-white border-primary-600 shadow-sm'
                  : 'bg-white dark:bg-dark-800 text-slate-700 dark:text-white/75 border-slate-200 dark:border-white/10'
              }`}
            >
              {isTa ? c.ta : c.en} ({cnt})
            </button>
          );
        })}
      </div>

      {audioErr && (
        <div className="text-xs bg-amber-50 dark:bg-amber-500/15 border border-amber-200 dark:border-amber-500/30 text-amber-800 dark:text-amber-300 px-3 py-2 rounded-xl">
          {audioErr}
        </div>
      )}

      {/* Recordings List */}
      {recordings.length === 0 && !loading ? (
        <div className="glass-card p-8 text-center space-y-2">
          <HiLockClosed className="w-8 h-8 text-slate-300 dark:text-white/25 mx-auto" />
          <p className="text-sm font-medium text-slate-600 dark:text-white/60">
            {isTa
              ? 'இந்தப் பிரிவில் இன்னும் குரல் பதிவுகள் இல்லை.'
              : 'No saved voice recordings in this category yet.'}
          </p>
          <p className="text-xs text-slate-400 dark:text-white/40">
            {isTa
              ? 'மைக் அழுத்திப் பேசும்போது, ஒவ்வொரு ஆடியோவும் பாதுகாப்பாக இங்கே சேமிக்கப்படும்.'
              : 'Every time you use the mic, your encrypted audio & clear summary appear here automatically.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3 pb-6">
          {recordings.map((rec) => {
            const catMeta = CATEGORIES.find((c) => c.id === rec.category) || CATEGORIES[0];
            const isPlaying = playingId === rec.id;
            return (
              <div key={rec.id} className="glass-card p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${catMeta.badge}`}>
                      {isTa ? catMeta.ta : catMeta.en}
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-white/60 flex items-center gap-1">
                      <HiLockClosed className="w-3 h-3 text-emerald-600 dark:text-primary-400" />
                      Encrypted
                    </span>
                    {rec.stt_source && (
                      <span className="text-[10px] text-slate-400 dark:text-white/40">
                        {rec.stt_source.split(' ')[0]}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 dark:text-white/40 flex-shrink-0">
                    {rec.created_at ? new Date(rec.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' }) : ''}
                  </span>
                </div>

                {/* Clear Understandable Breakdown */}
                <div className="space-y-1.5 text-sm">
                  {rec.transcript && (
                    <div className="bg-slate-100/80 dark:bg-dark-800/80 rounded-xl px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-white/45 font-semibold">
                        {isTa ? 'நீங்கள் பேசியது' : 'You Spoke'}
                      </p>
                      <p className="text-slate-900 dark:text-white font-medium">{rec.transcript}</p>
                    </div>
                  )}
                  {rec.ai_reply && (
                    <div className="bg-emerald-50/70 dark:bg-primary-900/20 border border-emerald-200/70 dark:border-primary-700/20 rounded-xl px-3 py-2">
                      <p className="text-[10px] uppercase tracking-wider text-emerald-700 dark:text-primary-400 font-semibold">
                        {isTa ? 'கணக்கு AI பதிவு / பதில்' : 'Kanakku AI Saved / Replied'}
                      </p>
                      <p className="text-slate-800 dark:text-white/90 text-xs leading-relaxed">{rec.ai_reply}</p>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="flex items-center justify-between pt-1">
                  <div className="flex items-center gap-2">
                    {rec.has_audio && (
                      <button
                        type="button"
                        onClick={() => handlePlayAudio(rec)}
                        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all ${
                          isPlaying
                            ? 'bg-red-600 text-white'
                            : 'bg-primary-600 hover:bg-primary-500 text-white'
                        }`}
                      >
                        {isPlaying ? <HiStop className="w-3.5 h-3.5" /> : <HiPlay className="w-3.5 h-3.5" />}
                        <span>{isPlaying ? (isTa ? 'நிறுத்து' : 'Stop') : (isTa ? 'குரல் கேள்' : 'Play Audio')}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => (isSpeaking ? stopTts() : speak(rec.ai_reply || rec.transcript, rec.language || language))}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 text-xs text-slate-700 dark:text-white/75"
                    >
                      <HiSpeakerWave className="w-3.5 h-3.5 text-primary-600 dark:text-primary-400" />
                      <span>{isTa ? 'படி' : 'Read'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleDelete(rec.id)}
                    title="Delete recording"
                    className="p-1.5 rounded-xl text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
                  >
                    <HiTrash className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
