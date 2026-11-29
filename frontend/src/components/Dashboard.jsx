import { useState, useEffect, useCallback } from 'react';
import {
  HiBanknotes,
  HiShoppingBag,
  HiUsers,
  HiArrowPath,
  HiSparkles,
  HiSpeakerWave,
  HiScissors,
  HiDocumentArrowDown,
} from 'react-icons/hi2';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { getDashboard, getAdvisor } from '../services/api';
import useTextToSpeech from '../hooks/useTextToSpeech';
import ReportExportModal from './ReportExportModal';

function StatCard({ title, value, icon: Icon, color = 'primary' }) {
  const colorMap = {
    primary: 'bg-emerald-50/70 dark:bg-gradient-to-br dark:from-primary-600/20 dark:to-primary-900/20 border-emerald-200 dark:border-primary-700/20',
    red: 'bg-red-50/70 dark:bg-gradient-to-br dark:from-red-600/20 dark:to-red-900/20 border-red-200 dark:border-red-700/20',
  };

  return (
    <div className={`glass-card ${colorMap[color]} p-4 space-y-2`}>
      <div className="flex items-center justify-between">
        <span className="text-slate-500 dark:text-white/50 text-xs font-medium uppercase tracking-wider">{title}</span>
        <Icon className="w-5 h-5 text-slate-300 dark:text-white/20" />
      </div>
      <p className="text-2xl font-bold text-slate-900 dark:text-white">₹{Number(value || 0).toLocaleString('en-IN')}</p>
    </div>
  );
}

function CustomTooltip({ active, payload, label }) {
  if (active && payload?.length) {
    return (
      <div className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 shadow-xl">
        <p className="text-xs text-slate-500 dark:text-white/50 mb-1">{label}</p>
        {payload.map((entry, i) => (
          <p key={i} className="text-sm font-medium" style={{ color: entry.color }}>
            {entry.name}: ₹{Number(entry.value || 0).toLocaleString('en-IN')}
          </p>
        ))}
      </div>
    );
  }
  return null;
}

export default function Dashboard({ language = 'ta', theme = 'dark' }) {
  const [data, setData] = useState({
    business_type: 'general',
    today: { revenue: 0, expenses: 0, profit: 0, sales_count: 0 },
    weekly_revenue: [],
    top_items: [],
    dealer_balances: [],
    tailor: { pending_count: 0, due_today_count: 0, balance_receivable: 0 },
  });
  const [loading, setLoading] = useState(true);
  const [advice, setAdvice] = useState('');
  const [loadingAdvice, setLoadingAdvice] = useState(false);
  const [showExport, setShowExport] = useState(false);
  const { speak, stop, isSpeaking } = useTextToSpeech();

  const fetchDashboard = useCallback(() => {
    setLoading(true);
    getDashboard()
      .then((res) => {
        if (res && res.today) setData(res);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  const handleAskAdvisor = async () => {
    setLoadingAdvice(true);
    try {
      const res = await getAdvisor(language);
      if (res?.advice) {
        setAdvice(res.advice);
        speak(res.advice, language);
      }
    } catch {
      setAdvice(
        language === 'ta'
          ? 'தற்போது ஆலோசனை பெற முடியவில்லை.'
          : 'Unable to fetch business advice right now.'
      );
    } finally {
      setLoadingAdvice(false);
    }
  };

  const axisTickColor = theme === 'dark' ? 'rgba(255,255,255,0.4)' : '#64748b';
  const gridColor = theme === 'dark' ? 'rgba(255,255,255,0.06)' : 'rgba(15,23,42,0.08)';

  return (
    <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
      {showExport && (
        <ReportExportModal language={language} onClose={() => setShowExport(false)} />
      )}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          {language === 'ta' ? 'கணக்கு & ஆலோசகர்' : 'Dashboard & Advisor'}
        </h2>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowExport(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-white text-xs font-semibold shadow-sm transition-all"
          >
            <HiDocumentArrowDown className="w-4 h-4" />
            <span>{language === 'ta' ? 'அறிக்கை' : 'Export'}</span>
          </button>
          <button onClick={fetchDashboard} className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors">
            <HiArrowPath className={`w-5 h-5 text-slate-500 dark:text-white/40 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* AI Business Companion Card */}
      <div className="glass-card bg-emerald-50/70 dark:bg-gradient-to-br dark:from-primary-600/20 dark:via-dark-800 dark:to-accent-500/10 border-emerald-200 dark:border-primary-500/25 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <HiSparkles className="w-5 h-5 text-amber-500 dark:text-accent-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {language === 'ta' ? 'கணக்கு AI வணிக ஆலோசகர்' : 'Kanakku AI Business Companion'}
            </h3>
          </div>
          <button
            onClick={handleAskAdvisor}
            disabled={loadingAdvice}
            className="px-3 py-1.5 rounded-xl bg-primary-600 hover:bg-primary-500 text-xs font-semibold text-white flex items-center gap-1.5 transition-all"
          >
            {loadingAdvice ? (
              <HiArrowPath className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <HiSpeakerWave className="w-3.5 h-3.5" />
            )}
            <span>{language === 'ta' ? 'ஆலோசனை கேள்' : 'Get Advice'}</span>
          </button>
        </div>

        {advice ? (
          <div className="bg-white/90 dark:bg-dark-900/60 border border-slate-200 dark:border-white/5 rounded-xl p-3 text-sm text-slate-800 dark:text-white/90 leading-relaxed flex items-start justify-between gap-2">
            <p>{advice}</p>
            <button
              onClick={() => (isSpeaking ? stop() : speak(advice, language))}
              className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/5 text-primary-600 dark:text-primary-400 flex-shrink-0"
            >
              <HiSpeakerWave className={`w-4 h-4 ${isSpeaking ? 'animate-pulse' : ''}`} />
            </button>
          </div>
        ) : (
          <p className="text-xs text-slate-600 dark:text-white/50">
            {language === 'ta'
              ? 'உங்கள் இன்றைய விற்பனை, லாபம் மற்றும் வியாபாரி பாக்கி அடிப்படையில் வளர்ச்சி ஆலோசனைகளைப் பெற தட்டவும்.'
              : 'Tap to hear friendly profit, restocking, and cashflow suggestions based on your store records.'}
          </p>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <StatCard title="Revenue" value={data.today.revenue} icon={HiBanknotes} color="primary" />
        <StatCard title="Expenses" value={data.today.expenses} icon={HiShoppingBag} color="red" />
      </div>

      <div className="glass-card bg-amber-50/70 dark:bg-gradient-to-br dark:from-accent-500/10 dark:to-accent-700/10 border-amber-200 dark:border-accent-500/15 p-4 space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-slate-500 dark:text-white/50 text-xs font-medium uppercase tracking-wider">Today's Net Profit</span>
          <span className="text-xs text-primary-700 dark:text-primary-400 bg-emerald-100 dark:bg-primary-400/10 px-2 py-0.5 rounded-full font-medium">
            {data.today.sales_count} sales
          </span>
        </div>
        <p className="text-3xl font-bold text-gradient">
          ₹{Number(data.today.profit || 0).toLocaleString('en-IN')}
        </p>
      </div>

      {(data.business_type === 'tailor' || data.tailor?.pending_count > 0) && (
        <div className="glass-card p-4 flex items-center justify-between border-indigo-200 dark:border-indigo-500/20 bg-indigo-50/70 dark:bg-indigo-950/20">
          <div className="flex items-center gap-3">
            <HiScissors className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">Tailor Orders</p>
              <p className="text-xs text-slate-500 dark:text-white/50">
                {data.tailor?.pending_count || 0} pending • {data.tailor?.due_today_count || 0} due today
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500 dark:text-white/40">Receivable</p>
            <p className="text-sm font-bold text-amber-600 dark:text-accent-400">
              ₹{Number(data.tailor?.balance_receivable || 0).toLocaleString('en-IN')}
            </p>
          </div>
        </div>
      )}

      <div className="glass-card p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-600 dark:text-white/70 uppercase tracking-wider">7-Day Revenue vs Expenses</h3>
        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.weekly_revenue} margin={{ top: 5, right: 5, left: -20, bottom: 0 }}>
              <defs>
                <linearGradient id="revenueGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                  <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                </linearGradient>
                <linearGradient id="expenseGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: axisTickColor }} axisLine={false} tickLine={false} />
              <YAxis tick={{ fontSize: 10, fill: axisTickColor }} axisLine={false} tickLine={false} />
              <Tooltip content={<CustomTooltip />} />
              <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#10b981" strokeWidth={2} fill="url(#revenueGradient)" />
              <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#f59e0b" strokeWidth={2} fill="url(#expenseGradient)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="glass-card p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-600 dark:text-white/70 uppercase tracking-wider">Top Items</h3>
        {data.top_items.length === 0 ? (
          <p className="text-xs text-slate-400 dark:text-white/40">No sales recorded yet.</p>
        ) : (
          <div className="space-y-2">
            {data.top_items.map((item, i) => (
              <div key={i} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/5 last:border-0">
                <div className="flex items-center gap-3">
                  <span className="w-6 h-6 rounded-lg bg-emerald-100 dark:bg-primary-600/20 text-primary-700 dark:text-primary-400 text-xs font-bold flex items-center justify-center">
                    {i + 1}
                  </span>
                  <div>
                    <p className="text-sm font-medium text-slate-900 dark:text-white/90">{item.name}</p>
                    <p className="text-xs text-slate-500 dark:text-white/40">{item.quantity} {item.unit || 'sold'}</p>
                  </div>
                </div>
                <span className="text-sm font-semibold text-primary-600 dark:text-primary-400">
                  ₹{Number(item.revenue || 0).toLocaleString('en-IN')}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="glass-card p-4 space-y-3 mb-4">
        <h3 className="text-sm font-semibold text-slate-600 dark:text-white/70 uppercase tracking-wider flex items-center gap-2">
          <HiUsers className="w-4 h-4" /> Dealer Balances
        </h3>
        {data.dealer_balances.length === 0 ? (
          <p className="text-xs text-slate-400 dark:text-white/40">All dealer accounts settled.</p>
        ) : (
          <div className="space-y-2">
            {data.dealer_balances.map((dealer, i) => (
              <div key={i} className="flex items-center justify-between py-2 border-b border-slate-200 dark:border-white/5 last:border-0">
                <span className="text-sm text-slate-800 dark:text-white/80">{dealer.name}</span>
                <span className={`text-sm font-semibold ${dealer.balance > 0 ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-primary-400'}`}>
                  {dealer.balance > 0
                    ? `₹${Number(dealer.balance).toLocaleString('en-IN')} due`
                    : `₹${Math.abs(Number(dealer.balance)).toLocaleString('en-IN')} settled`}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
