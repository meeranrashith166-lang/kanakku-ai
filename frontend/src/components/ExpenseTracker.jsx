import { useState, useEffect, useCallback } from 'react';
import {
  HiCurrencyRupee,
  HiBuildingStorefront,
  HiBolt,
  HiTruck,
  HiShoppingBag,
  HiUserGroup,
  HiWrenchScrewdriver,
  HiEllipsisHorizontalCircle,
  HiArrowPath,
} from 'react-icons/hi2';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, Legend } from 'recharts';
import { getExpenses, getExpenseSummary } from '../services/api';

const CATEGORY_CONFIG = {
  rent: { icon: HiBuildingStorefront, color: '#10b981', label: 'Rent' },
  electricity: { icon: HiBolt, color: '#f59e0b', label: 'Electricity' },
  stock: { icon: HiShoppingBag, color: '#3b82f6', label: 'Stock' },
  transport: { icon: HiTruck, color: '#8b5cf6', label: 'Transport' },
  salary: { icon: HiUserGroup, color: '#ec4899', label: 'Salary' },
  maintenance: { icon: HiWrenchScrewdriver, color: '#14b8a6', label: 'Maintenance' },
  misc: { icon: HiEllipsisHorizontalCircle, color: '#6b7280', label: 'Miscellaneous' },
};

function CustomPieTooltip({ active, payload }) {
  if (active && payload?.length) {
    const data = payload[0];
    const cfg = CATEGORY_CONFIG[data.payload.category] || CATEGORY_CONFIG.misc;
    return (
      <div className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 shadow-xl">
        <p className="text-sm font-medium text-slate-900 dark:text-white">{cfg.label}</p>
        <p className="text-xs font-semibold" style={{ color: cfg.color }}>
          ₹{Number(data.value || 0).toLocaleString('en-IN')}
        </p>
      </div>
    );
  }
  return null;
}

function CustomLegend({ payload }) {
  return (
    <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 mt-2">
      {payload?.map((entry, i) => (
        <div key={i} className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />
          <span className="text-[10px] text-slate-500 dark:text-white/50">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export default function ExpenseTracker({ language = 'ta' }) {
  const [data, setData] = useState({ monthly_total: 0, by_category: [], recent: [] });
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState(null);

  const refresh = useCallback(() => {
    setLoading(true);
    Promise.all([
      getExpenses().catch(() => null),
      getExpenseSummary().catch(() => null),
    ])
      .then(([expensesRes, summaryRes]) => {
        setData({
          monthly_total: summaryRes?.monthly_total ?? summaryRes?.grand_total ?? 0,
          by_category: summaryRes?.by_category || [],
          recent: expensesRes?.expenses || [],
        });
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const pieData = data.by_category.map((item) => ({
    ...item,
    name: CATEGORY_CONFIG[item.category]?.label || item.category,
    fill: CATEGORY_CONFIG[item.category]?.color || '#6b7280',
  }));

  const filteredExpenses = activeCategory
    ? data.recent.filter((e) => e.category === activeCategory)
    : data.recent;

  return (
    <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <HiCurrencyRupee className="w-6 h-6 text-primary-600 dark:text-primary-400" />
          {language === 'ta' ? 'செலவுகள்' : 'Expenses'}
        </h2>
        <button onClick={refresh} className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors">
          <HiArrowPath className={`w-5 h-5 text-slate-500 dark:text-white/40 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <div className="glass-card bg-red-50/70 dark:bg-gradient-to-r dark:from-red-600/10 dark:to-red-900/5 border-red-200 dark:border-red-700/15 p-4">
        <p className="text-xs text-slate-500 dark:text-white/50 uppercase tracking-wider mb-1">Total Expenses</p>
        <p className="text-3xl font-bold text-red-600 dark:text-red-400">₹{Number(data.monthly_total || 0).toLocaleString('en-IN')}</p>
        <p className="text-xs text-slate-500 dark:text-white/30 mt-1">{data.recent.length} entries recorded</p>
      </div>

      {pieData.length > 0 && (
        <div className="glass-card p-4">
          <h3 className="text-sm font-semibold text-slate-600 dark:text-white/70 uppercase tracking-wider mb-2">By Category</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={pieData}
                  cx="50%"
                  cy="45%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={3}
                  dataKey="amount"
                  nameKey="name"
                  stroke="none"
                >
                  {pieData.map((entry, i) => (
                    <Cell key={i} fill={entry.fill} opacity={0.85} />
                  ))}
                </Pie>
                <Tooltip content={<CustomPieTooltip />} />
                <Legend content={<CustomLegend />} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <div className="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1 no-scrollbar">
        <button
          onClick={() => setActiveCategory(null)}
          className={`flex-shrink-0 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
            activeCategory === null ? 'bg-primary-600 text-white' : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-white/50'
          }`}
        >
          All
        </button>
        {Object.entries(CATEGORY_CONFIG).map(([key, cfg]) => {
          const Icon = cfg.icon;
          return (
            <button
              key={key}
              onClick={() => setActiveCategory(activeCategory === key ? null : key)}
              className={`flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
                activeCategory === key ? 'font-semibold' : 'bg-slate-200/70 dark:bg-white/5 text-slate-600 dark:text-white/50'
              }`}
              style={activeCategory === key ? { backgroundColor: cfg.color + '26', color: cfg.color } : {}}
            >
              <Icon className="w-3.5 h-3.5" />
              {cfg.label}
            </button>
          );
        })}
      </div>

      {filteredExpenses.length === 0 ? (
        <div className="glass-card p-6 text-center text-slate-500 dark:text-white/40 text-sm">
          No expenses recorded yet. Speak: "ஆட்டோ செலவு 50 ரூபாய்"
        </div>
      ) : (
        <div className="space-y-2 pb-4">
          {filteredExpenses.map((expense) => {
            const cfg = CATEGORY_CONFIG[expense.category] || CATEGORY_CONFIG.misc;
            const Icon = cfg.icon;
            const dateStr = expense.created_at ? expense.created_at.split(' ')[0] : '';
            return (
              <div key={expense.id} className="glass-card-hover p-4 flex items-center gap-3">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0"
                  style={{ backgroundColor: cfg.color + '20' }}
                >
                  <Icon className="w-5 h-5" style={{ color: cfg.color }} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white/90 truncate">
                    {expense.description || cfg.label}
                  </p>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-white/40">
                    <span>{cfg.label}</span>
                    {dateStr && (
                      <>
                        <span>•</span>
                        <span>{dateStr}</span>
                      </>
                    )}
                  </div>
                </div>
                <span className="text-sm font-bold text-red-600 dark:text-red-400 flex-shrink-0">
                  ₹{Number(expense.amount || 0).toLocaleString('en-IN')}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
