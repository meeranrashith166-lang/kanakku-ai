import { useState, useEffect, useCallback } from 'react';
import {
  HiScissors,
  HiMagnifyingGlass,
  HiArrowPath,
  HiSpeakerWave,
  HiCheckCircle,
  HiCurrencyRupee,
  HiCalendarDays,
  HiShoppingCart,
  HiShare,
} from 'react-icons/hi2';
import {
  getTailorOrders,
  updateTailorOrder,
  collectTailorBalance,
} from '../services/api';
import useTextToSpeech from '../hooks/useTextToSpeech';

const MEASUREMENT_LABELS = {
  shoulder: { en: 'Shoulder', ta: 'தோல்' },
  chest: { en: 'Chest', ta: 'மார்பு' },
  waist: { en: 'Waist', ta: 'இடுப்பு' },
  hip: { en: 'Hip', ta: 'சீட்' },
  sleeve: { en: 'Sleeve', ta: 'கை' },
  length: { en: 'Length', ta: 'நீளம்' },
  neck: { en: 'Neck', ta: 'கழுத்து' },
};

const STATUS_CONFIG = {
  pending: { label: 'Pending', ta: 'நிலுவை', badge: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-400', next: 'stitched', nextLabel: 'Mark Stitched' },
  stitched: { label: 'Stitched', ta: 'தைத்தது', badge: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-400', next: 'delivered', nextLabel: 'Deliver' },
  delivered: { label: 'Delivered', ta: 'வழங்கியது', badge: 'bg-emerald-100 text-emerald-700 dark:bg-primary-600/20 dark:text-primary-400', next: null, nextLabel: null },
};

export default function TailorOrders({ language = 'ta', onSwitchToSales }) {
  const [orders, setOrders] = useState([]);
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState({ pending_count: 0, total_balance_due: 0 });
  const { speak } = useTextToSpeech();

  const fetchOrders = useCallback(() => {
    setLoading(true);
    getTailorOrders({
      status: statusFilter !== 'all' ? statusFilter : undefined,
      q: searchQuery.trim() || undefined,
    })
      .then((res) => {
        setOrders(res?.orders || []);
        setStats({
          pending_count: res?.pending_count || 0,
          total_balance_due: res?.total_balance_due || 0,
        });
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [statusFilter, searchQuery]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  const handleAdvanceStatus = async (order) => {
    const cfg = STATUS_CONFIG[order.status];
    if (!cfg?.next) return;
    await updateTailorOrder(order.id, { status: cfg.next });
    fetchOrders();
  };

  const handleCollectBalance = async (order) => {
    await collectTailorBalance(order.id);
    fetchOrders();
  };

  const handleSpeakMeasurements = (order) => {
    const m = order.measurements || {};
    const parts = Object.entries(m).map(([k, v]) => {
      const label = language === 'ta' ? (MEASUREMENT_LABELS[k]?.ta || k) : (MEASUREMENT_LABELS[k]?.en || k);
      return `${label} ${v}`;
    });
    const text =
      language === 'ta'
        ? `${order.customer_name} ${order.garment_type} அளவுகள்: ${parts.join(', ')}. பாக்கி ₹${order.balance_due}.`
        : `${order.customer_name} ${order.garment_type} measurements: ${parts.join(', ')}. Balance due ₹${order.balance_due}.`;
    speak(text, language);
  };

  const handleShareWhatsApp = (order) => {
    const text = `✂️ Kanakku AI Tailor Order\nCustomer: ${order.customer_name}\nGarment: ${order.garment_type}\nStatus: ${order.status.toUpperCase()}${order.delivery_date ? `\nDelivery: ${order.delivery_date}` : ''}\nTotal: ₹${order.total_charge} | Paid: ₹${order.advance_paid} | Balance Due: ₹${order.balance_due}`;
    const phone = String(order.customer_phone || '').replace(/\D/g, '');
    const prefix = phone.length === 10 ? `91${phone}` : phone;
    window.open(`https://wa.me/${prefix}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <HiScissors className="w-6 h-6 text-primary-600 dark:text-primary-400" />
          {language === 'ta' ? 'தையல் அளவுகள்' : 'Tailor Orders'}
        </h2>
        <div className="flex items-center gap-2">
          {onSwitchToSales && (
            <button
              onClick={onSwitchToSales}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-200/70 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-xs text-slate-700 dark:text-white/70"
            >
              <HiShoppingCart className="w-3.5 h-3.5" /> Sales
            </button>
          )}
          <button onClick={fetchOrders} className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors">
            <HiArrowPath className={`w-5 h-5 text-slate-500 dark:text-white/40 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="glass-card p-3.5 bg-emerald-50/70 dark:bg-gradient-to-br dark:from-primary-600/15 dark:to-primary-900/10">
          <p className="text-[11px] text-slate-500 dark:text-white/50 uppercase">Pending Orders</p>
          <p className="text-2xl font-bold text-primary-600 dark:text-primary-400">{stats.pending_count}</p>
        </div>
        <div className="glass-card p-3.5 bg-amber-50/70 dark:bg-gradient-to-br dark:from-accent-500/15 dark:to-accent-700/10">
          <p className="text-[11px] text-slate-500 dark:text-white/50 uppercase">Balance Receivable</p>
          <p className="text-2xl font-bold text-amber-600 dark:text-accent-400">₹{stats.total_balance_due.toLocaleString('en-IN')}</p>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex items-center gap-2 bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2">
          <HiMagnifyingGlass className="w-4 h-4 text-slate-400 dark:text-white/40" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={language === 'ta' ? 'வாடிக்கையாளர் பெயர் தேடுக...' : 'Search customer name...'}
            className="bg-transparent text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-white/30 outline-none flex-1"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto pb-1">
          {['all', 'pending', 'stitched', 'delivered'].map((st) => (
            <button
              key={st}
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-full text-xs font-medium capitalize transition-all ${
                statusFilter === st
                  ? 'bg-primary-600 text-white'
                  : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-white/50 hover:bg-slate-200 dark:hover:bg-white/10'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {orders.length === 0 ? (
        <div className="glass-card p-6 text-center space-y-2">
          <HiScissors className="w-10 h-10 text-slate-300 dark:text-white/15 mx-auto" />
          <p className="text-sm text-slate-500 dark:text-white/50">
            {language === 'ta' ? 'தையல் ஆர்டர்கள் இன்னும் இல்லை.' : 'No tailor measurement cards yet.'}
          </p>
          <p className="text-xs text-primary-600 dark:text-primary-400/80">
            Speak: "ராஜா சட்டை - தோல் 16, மார்பு 38, நீளம் 28, கூலி 600, அட்வான்ஸ் 200"
          </p>
        </div>
      ) : (
        <div className="space-y-3 pb-4">
          {orders.map((order) => {
            const cfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
            const mEntries = Object.entries(order.measurements || {});
            return (
              <div key={order.id} className="glass-card-hover p-4 space-y-3">
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-2">
                      <h4 className="font-bold text-slate-900 dark:text-white text-base">{order.customer_name}</h4>
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/10 text-slate-700 dark:text-white/80 capitalize">
                        {order.garment_type}
                      </span>
                    </div>
                    {order.delivery_date && (
                      <p className="text-xs text-slate-500 dark:text-white/40 flex items-center gap-1 mt-1">
                        <HiCalendarDays className="w-3.5 h-3.5 text-amber-500 dark:text-accent-400" />
                        Due: {order.delivery_date}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleShareWhatsApp(order)}
                      className="p-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-600/15 hover:bg-emerald-200 dark:hover:bg-emerald-600/25 text-emerald-700 dark:text-emerald-400"
                      title="Share on WhatsApp"
                    >
                      <HiShare className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleSpeakMeasurements(order)}
                      className="p-1.5 rounded-lg bg-slate-100 dark:bg-white/5 hover:bg-primary-100 dark:hover:bg-primary-600/20 text-primary-600 dark:text-primary-400"
                      title="Read measurements aloud"
                    >
                      <HiSpeakerWave className="w-4 h-4" />
                    </button>
                    <span className={`text-[11px] px-2.5 py-0.5 rounded-full font-medium ${cfg.badge}`}>
                      {language === 'ta' ? cfg.ta : cfg.label}
                    </span>
                  </div>
                </div>

                {mEntries.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {mEntries.map(([key, val]) => (
                      <span
                        key={key}
                        className="text-xs bg-slate-100 dark:bg-dark-900/80 border border-slate-200 dark:border-white/10 rounded-lg px-2.5 py-1 text-slate-800 dark:text-white/85"
                      >
                        <span className="text-slate-500 dark:text-white/40">
                          {language === 'ta' ? (MEASUREMENT_LABELS[key]?.ta || key) : (MEASUREMENT_LABELS[key]?.en || key)}:
                        </span>{' '}
                        <span className="font-semibold text-primary-700 dark:text-primary-300">{val}"</span>
                      </span>
                    ))}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 border-t border-slate-200 dark:border-white/5 text-xs">
                  <div className="space-x-3">
                    <span className="text-slate-500 dark:text-white/50">Total: ₹{order.total_charge}</span>
                    <span className="text-emerald-700 dark:text-primary-400">Paid: ₹{order.advance_paid}</span>
                    <span className={order.balance_due > 0 ? 'text-red-600 dark:text-red-400 font-semibold' : 'text-emerald-700 dark:text-primary-400'}>
                      Bal: ₹{order.balance_due}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {order.balance_due > 0 && (
                      <button
                        onClick={() => handleCollectBalance(order)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-accent-500/20 text-amber-700 dark:text-accent-400 font-medium"
                      >
                        <HiCurrencyRupee className="w-3.5 h-3.5" /> Collect
                      </button>
                    )}
                    {cfg.next && (
                      <button
                        onClick={() => handleAdvanceStatus(order)}
                        className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-100 dark:bg-primary-600/20 text-emerald-700 dark:text-primary-400 font-medium"
                      >
                        <HiCheckCircle className="w-3.5 h-3.5" /> {cfg.nextLabel}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
