import { useState, useEffect, useCallback } from 'react';
import {
  HiShoppingCart,
  HiCalendarDays,
  HiClock,
  HiArrowPath,
  HiInboxStack,
  HiScissors,
} from 'react-icons/hi2';
import { getSales, getTodaySales } from '../services/api';

const PAYMENT_BADGES = {
  cash: { label: 'Cash', class: 'bg-emerald-100 text-emerald-700 dark:bg-primary-600/20 dark:text-primary-400' },
  credit: { label: 'Credit', class: 'bg-amber-100 text-amber-700 dark:bg-accent-500/20 dark:text-accent-400' },
  upi: { label: 'UPI', class: 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-400' },
};

export default function SalesLog({ language = 'ta', showTailorShortcut = false, onSwitchToTailor }) {
  const [sales, setSales] = useState([]);
  const [todayTotal, setTodayTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState(new Date().toISOString().split('T')[0]);

  const refresh = useCallback(() => {
    setLoading(true);
    Promise.all([
      getSales({ date: dateFilter }).catch(() => null),
      getTodaySales().catch(() => null),
    ])
      .then(([salesData, todayData]) => {
        if (salesData?.sales) setSales(salesData.sales);
        if (todayData?.total !== undefined) setTodayTotal(todayData.total);
      })
      .finally(() => setLoading(false));
  }, [dateFilter]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <HiShoppingCart className="w-6 h-6 text-primary-600 dark:text-primary-400" />
          {language === 'ta' ? 'விற்பனை கணக்கு' : 'Sales'}
        </h2>
        <div className="flex items-center gap-2">
          {showTailorShortcut && onSwitchToTailor && (
            <button
              onClick={onSwitchToTailor}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-200/70 dark:bg-white/5 hover:bg-slate-200 dark:hover:bg-white/10 text-xs text-slate-700 dark:text-white/70"
            >
              <HiScissors className="w-3.5 h-3.5" /> Tailor Sizes
            </button>
          )}
          <button onClick={refresh} className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors">
            <HiArrowPath className={`w-5 h-5 text-slate-500 dark:text-white/40 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="glass-card bg-emerald-50/70 dark:bg-gradient-to-r dark:from-primary-600/20 dark:to-primary-900/10 p-4">
        <p className="text-xs text-slate-500 dark:text-white/50 uppercase tracking-wider mb-1">Today's Revenue</p>
        <p className="text-3xl font-bold text-gradient">₹{todayTotal.toLocaleString('en-IN')}</p>
        <p className="text-xs text-slate-500 dark:text-white/40 mt-1">{sales.length} transactions on {dateFilter}</p>
      </div>

      <div className="flex items-center gap-2">
        <HiCalendarDays className="w-4 h-4 text-slate-400 dark:text-white/40" />
        <input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-sm text-slate-800 dark:text-white/80 focus:border-primary-500/50 transition-colors flex-1"
        />
      </div>

      {sales.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 space-y-3">
          <HiInboxStack className="w-14 h-14 text-slate-300 dark:text-white/10" />
          <p className="text-slate-500 dark:text-white/40 text-sm">No sales recorded for {dateFilter}</p>
          <p className="text-slate-400 dark:text-white/25 text-xs text-center">
            Speak: "2 கிலோ அரிசி 80 ரூபாய்" to log your first sale
          </p>
        </div>
      ) : (
        <div className="space-y-2 pb-4">
          {sales.map((sale) => {
            const paymentBadge = PAYMENT_BADGES[sale.payment_mode] || PAYMENT_BADGES.cash;
            const time = sale.created_at
              ? new Date(sale.created_at.replace(' ', 'T')).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '';

            return (
              <div key={sale.id} className="glass-card-hover p-4 space-y-2">
                <div className="flex items-start justify-between">
                  <div className="space-y-0.5 flex-1">
                    <h4 className="text-sm font-semibold text-slate-900 dark:text-white/90">{sale.item_name}</h4>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-white/40">
                      <span>{sale.quantity} {sale.unit}</span>
                      <span>•</span>
                      <span>₹{Number(sale.unit_price || 0).toLocaleString('en-IN')} / {sale.unit}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-sm font-bold text-primary-600 dark:text-primary-400">
                      ₹{Number(sale.total_price || 0).toLocaleString('en-IN')}
                    </p>
                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${paymentBadge.class}`}>
                      {paymentBadge.label}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs text-slate-400 dark:text-white/30">
                  <div className="flex items-center gap-1">
                    <HiClock className="w-3 h-3" />
                    <span>{time}</span>
                  </div>
                  {sale.customer_name && (
                    <span className="text-amber-600 dark:text-accent-400/70">{sale.customer_name}</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
