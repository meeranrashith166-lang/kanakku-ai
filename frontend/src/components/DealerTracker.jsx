import { useState, useEffect, useCallback } from 'react';
import {
  HiUsers,
  HiChevronDown,
  HiChevronUp,
  HiPlus,
  HiPhone,
  HiArrowPath,
  HiXMark,
  HiCurrencyRupee,
  HiShare,
} from 'react-icons/hi2';
import {
  getDealers,
  getDealerDetails,
  createDealer,
  addDealerTransaction,
} from '../services/api';

function DealerCard({ dealer, isExpanded, onToggle, onOpenTxn }) {
  const balanceColor =
    dealer.balance > 0
      ? 'text-red-600 dark:text-red-400'
      : dealer.balance < 0
      ? 'text-emerald-700 dark:text-primary-400'
      : 'text-slate-400 dark:text-white/40';
  const balanceLabel =
    dealer.balance > 0
      ? `₹${Number(dealer.balance).toLocaleString('en-IN')} due`
      : dealer.balance < 0
      ? `₹${Math.abs(Number(dealer.balance)).toLocaleString('en-IN')} advance`
      : 'Settled ✓';

  return (
    <div className="glass-card-hover overflow-hidden">
      <button onClick={onToggle} className="w-full p-4 flex items-center justify-between text-left">
        <div className="flex items-center gap-3 flex-1">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center text-sm font-bold ${
              dealer.balance > 0
                ? 'bg-red-100 text-red-600 dark:bg-red-500/20 dark:text-red-400'
                : dealer.balance === 0
                ? 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-white/40'
                : 'bg-emerald-100 text-emerald-700 dark:bg-primary-600/20 dark:text-primary-400'
            }`}
          >
            {dealer.name.charAt(0).toUpperCase()}
          </div>
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-white/90">{dealer.name}</h4>
            <p className={`text-xs font-medium ${balanceColor}`}>{balanceLabel}</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {dealer.phone && (
            <a
              href={`tel:${dealer.phone}`}
              onClick={(e) => e.stopPropagation()}
              className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 transition-colors"
            >
              <HiPhone className="w-4 h-4 text-primary-600 dark:text-primary-400" />
            </a>
          )}
          {isExpanded ? <HiChevronUp className="w-5 h-5 text-slate-400 dark:text-white/30" /> : <HiChevronDown className="w-5 h-5 text-slate-400 dark:text-white/30" />}
        </div>
      </button>

      {isExpanded && (
        <div className="px-4 pb-4 animate-fade-in space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="bg-slate-100 dark:bg-white/5 rounded-xl p-2.5 text-center">
              <p className="text-[10px] text-slate-500 dark:text-white/40 uppercase">Credit</p>
              <p className="text-xs font-bold text-amber-600 dark:text-accent-400">₹{Number(dealer.total_credit || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-slate-100 dark:bg-white/5 rounded-xl p-2.5 text-center">
              <p className="text-[10px] text-slate-500 dark:text-white/40 uppercase">Paid</p>
              <p className="text-xs font-bold text-emerald-700 dark:text-primary-400">₹{Number(dealer.total_paid || 0).toLocaleString('en-IN')}</p>
            </div>
            <div className="bg-slate-100 dark:bg-white/5 rounded-xl p-2.5 text-center">
              <p className="text-[10px] text-slate-500 dark:text-white/40 uppercase">Balance</p>
              <p className={`text-xs font-bold ${balanceColor}`}>
                ₹{Math.abs(Number(dealer.balance || 0)).toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => onOpenTxn(dealer)}
              className="flex-1 py-2 rounded-xl bg-primary-100 dark:bg-primary-600/20 border border-primary-300 dark:border-primary-500/30 text-primary-700 dark:text-primary-300 text-xs font-semibold flex items-center justify-center gap-1.5"
            >
              <HiCurrencyRupee className="w-4 h-4" /> Pay / Credit
            </button>
            <button
              onClick={() => {
                const text = `💰 Kanakku AI Ledger Summary\nDealer: ${dealer.name}\nTotal Credit: ₹${dealer.total_credit || 0}\nPaid: ₹${dealer.total_paid || 0}\nBalance Due: ₹${Math.abs(dealer.balance || 0)}`;
                const p = String(dealer.phone || '').replace(/\D/g, '');
                const prefix = p.length === 10 ? `91${p}` : p;
                window.open(`https://wa.me/${prefix}?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
              }}
              className="px-3 py-2 rounded-xl bg-emerald-100 dark:bg-emerald-600/20 border border-emerald-300 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-semibold flex items-center gap-1"
            >
              <HiShare className="w-4 h-4" /> WhatsApp
            </button>
          </div>

          <div className="space-y-1.5">
            <p className="text-[10px] text-slate-400 dark:text-white/40 uppercase tracking-wider font-medium">Recent Transactions</p>
            {(!dealer.transactions || dealer.transactions.length === 0) ? (
              <p className="text-xs text-slate-400 dark:text-white/30">No transactions yet.</p>
            ) : (
              dealer.transactions.map((tx, i) => {
                const isPayment = (tx.transaction_type || tx.type) === 'payment';
                const txDate = tx.created_at ? tx.created_at.split(' ')[0] : tx.date || '';
                return (
                  <div key={tx.id || i} className="flex items-center justify-between py-1.5 border-b border-slate-200 dark:border-white/5 last:border-0">
                    <div>
                      <p className="text-xs text-slate-700 dark:text-white/75">{tx.description || (isPayment ? 'Payment' : 'Stock credit')}</p>
                      <p className="text-[10px] text-slate-400 dark:text-white/30">{txDate}</p>
                    </div>
                    <span className={`text-xs font-semibold ${isPayment ? 'text-emerald-700 dark:text-primary-400' : 'text-red-600 dark:text-red-400'}`}>
                      {isPayment ? '-' : '+'}₹{Math.abs(Number(tx.amount || 0)).toLocaleString('en-IN')}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function DealerTracker({ language = 'ta' }) {
  const [dealers, setDealers] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [txnDealer, setTxnDealer] = useState(null);
  const [txnForm, setTxnForm] = useState({ amount: '', transaction_type: 'payment', description: '' });
  const [loading, setLoading] = useState(true);
  const [newDealer, setNewDealer] = useState({ name: '', phone: '' });

  const refresh = useCallback(() => {
    setLoading(true);
    getDealers()
      .then((res) => setDealers(res?.dealers || []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const handleToggle = (id) => {
    if (expandedId === id) {
      setExpandedId(null);
    } else {
      setExpandedId(id);
      getDealerDetails(id)
        .then((res) => {
          if (res?.dealer) {
            setDealers((prev) =>
              prev.map((d) => (d.id === id ? { ...res.dealer, transactions: res.transactions || [] } : d))
            );
          }
        })
        .catch(() => {});
    }
  };

  const handleAddDealer = async () => {
    if (!newDealer.name.trim()) return;
    try {
      await createDealer({ name: newDealer.name.trim(), phone: newDealer.phone.trim() || null });
      setNewDealer({ name: '', phone: '' });
      setShowAddModal(false);
      refresh();
    } catch {
      // ignore duplicate
    }
  };

  const handleSaveTxn = async () => {
    const amt = parseFloat(txnForm.amount);
    if (!txnDealer || isNaN(amt) || amt <= 0) return;
    await addDealerTransaction(txnDealer.id, {
      amount: amt,
      transaction_type: txnForm.transaction_type,
      description: txnForm.description.trim() || null,
    });
    setTxnDealer(null);
    setTxnForm({ amount: '', transaction_type: 'payment', description: '' });
    refresh();
  };

  const totalOwed = dealers.reduce((sum, d) => sum + Math.max(0, Number(d.balance || 0)), 0);

  return (
    <div className="h-full overflow-y-auto px-4 py-4 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <HiUsers className="w-6 h-6 text-primary-600 dark:text-primary-400" />
          {language === 'ta' ? 'வியாபாரி பாக்கி' : 'Dealers'}
        </h2>
        <div className="flex items-center gap-2">
          <button onClick={refresh} className="p-2 rounded-xl hover:bg-slate-200/70 dark:hover:bg-white/5 transition-colors">
            <HiArrowPath className={`w-5 h-5 text-slate-500 dark:text-white/40 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button onClick={() => setShowAddModal(true)} className="btn-primary flex items-center gap-1.5 !px-3 !py-2 text-sm">
            <HiPlus className="w-4 h-4" /> Add
          </button>
        </div>
      </div>

      <div className="glass-card bg-red-50/70 dark:bg-gradient-to-r dark:from-red-600/10 dark:to-red-900/5 border-red-200 dark:border-red-700/15 p-4">
        <p className="text-xs text-slate-500 dark:text-white/50 uppercase tracking-wider mb-1">Total Outstanding</p>
        <p className="text-2xl font-bold text-red-600 dark:text-red-400">₹{totalOwed.toLocaleString('en-IN')}</p>
        <p className="text-xs text-slate-500 dark:text-white/30 mt-1">{dealers.filter((d) => d.balance > 0).length} dealers with pending balance</p>
      </div>

      {dealers.length === 0 ? (
        <div className="glass-card p-6 text-center text-slate-500 dark:text-white/40 text-sm">
          No dealers yet. Speak: "சக்தி துணிக்கடையில 8000க்கு துணி வாங்குனேன், 3000 கொடுத்தாச்சு"
        </div>
      ) : (
        <div className="space-y-2 pb-4">
          {[...dealers]
            .sort((a, b) => b.balance - a.balance)
            .map((dealer) => (
              <DealerCard
                key={dealer.id}
                dealer={dealer}
                isExpanded={expandedId === dealer.id}
                onToggle={() => handleToggle(dealer.id)}
                onOpenTxn={(d) => setTxnDealer(d)}
              />
            ))}
        </div>
      )}

      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-2xl w-full max-w-md p-6 space-y-4 animate-slide-up shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Add Dealer</h3>
              <button onClick={() => setShowAddModal(false)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10">
                <HiXMark className="w-5 h-5 text-slate-500 dark:text-white/50" />
              </button>
            </div>
            <div className="space-y-3">
              <input
                type="text"
                value={newDealer.name}
                onChange={(e) => setNewDealer({ ...newDealer, name: e.target.value })}
                placeholder="Dealer / Supplier name"
                className="w-full bg-slate-100 dark:bg-dark-900 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-white/30"
              />
              <input
                type="tel"
                value={newDealer.phone}
                onChange={(e) => setNewDealer({ ...newDealer, phone: e.target.value })}
                placeholder="Phone number (optional)"
                className="w-full bg-slate-100 dark:bg-dark-900 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-white/30"
              />
            </div>
            <div className="flex gap-2">
              <button onClick={() => setShowAddModal(false)} className="btn-ghost flex-1">Cancel</button>
              <button onClick={handleAddDealer} className="btn-primary flex-1">Save</button>
            </div>
          </div>
        </div>
      )}

      {txnDealer && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-2xl w-full max-w-md p-6 space-y-4 animate-slide-up shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">{txnDealer.name}</h3>
              <button onClick={() => setTxnDealer(null)} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10">
                <HiXMark className="w-5 h-5 text-slate-500 dark:text-white/50" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {['payment', 'credit'].map((t) => (
                <button
                  key={t}
                  onClick={() => setTxnForm({ ...txnForm, transaction_type: t })}
                  className={`py-2 rounded-xl text-xs font-semibold capitalize border ${
                    txnForm.transaction_type === t
                      ? 'bg-primary-100 dark:bg-primary-600/20 border-primary-500 text-primary-700 dark:text-primary-300'
                      : 'bg-slate-100 dark:bg-dark-900 border-slate-200 dark:border-white/10 text-slate-600 dark:text-white/50'
                  }`}
                >
                  {t === 'payment' ? 'Paid to Dealer' : 'Bought on Credit'}
                </button>
              ))}
            </div>
            <input
              type="number"
              value={txnForm.amount}
              onChange={(e) => setTxnForm({ ...txnForm, amount: e.target.value })}
              placeholder="Amount (₹)"
              className="w-full bg-slate-100 dark:bg-dark-900 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-white/30"
            />
            <input
              type="text"
              value={txnForm.description}
              onChange={(e) => setTxnForm({ ...txnForm, description: e.target.value })}
              placeholder="Note (optional)"
              className="w-full bg-slate-100 dark:bg-dark-900 border border-slate-200 dark:border-white/10 rounded-xl px-4 py-3 text-sm text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-white/30"
            />
            <div className="flex gap-2">
              <button onClick={() => setTxnDealer(null)} className="btn-ghost flex-1">Cancel</button>
              <button onClick={handleSaveTxn} className="btn-primary flex-1">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
