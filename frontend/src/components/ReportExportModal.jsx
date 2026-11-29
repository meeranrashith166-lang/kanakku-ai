import { useState } from 'react';
import {
  HiXMark,
  HiDocumentArrowDown,
  HiTableCells,
  HiDocumentText,
  HiCodeBracket,
  HiGlobeAlt,
  HiCheckCircle,
} from 'react-icons/hi2';
import { exportReport } from '../services/api';

const PERIODS = [
  { id: 'all', en: 'All Time', ta: 'முழுவதும்' },
  { id: 'daily', en: 'Today', ta: 'இன்று' },
  { id: 'weekly', en: 'Last 7 Days', ta: '7 நாட்கள்' },
  { id: 'monthly', en: 'This Month', ta: 'இந்த மாதம்' },
];

const SCOPES = [
  { id: 'all', en: 'Full Report', ta: 'அனைத்து தரவு' },
  { id: 'sales', en: 'Sales', ta: 'விற்பனை' },
  { id: 'expenses', en: 'Expenses', ta: 'செலவு' },
  { id: 'dealers', en: 'Dealers', ta: 'பாக்கி' },
  { id: 'tailor', en: 'Tailor', ta: 'தையல்' },
];

const FORMATS = [
  { id: 'pdf', label: 'PDF Statement', ext: '.pdf', icon: HiDocumentArrowDown, accent: 'bg-red-600 hover:bg-red-500 text-white' },
  { id: 'xlsx', label: 'Excel Workbook', ext: '.xlsx', icon: HiTableCells, accent: 'bg-emerald-600 hover:bg-emerald-500 text-white' },
  { id: 'csv', label: 'CSV Spreadsheet', ext: '.csv', icon: HiTableCells, accent: 'bg-teal-600 hover:bg-teal-500 text-white' },
  { id: 'html', label: 'Printable A4 / Web', ext: '.html', icon: HiGlobeAlt, accent: 'bg-blue-600 hover:bg-blue-500 text-white' },
  { id: 'txt', label: 'Text / WhatsApp', ext: '.txt', icon: HiDocumentText, accent: 'bg-amber-600 hover:bg-amber-500 text-white' },
  { id: 'json', label: 'Structured JSON', ext: '.json', icon: HiCodeBracket, accent: 'bg-slate-700 hover:bg-slate-600 text-white' },
];

export default function ReportExportModal({ language = 'ta', defaultScope = 'all', onClose }) {
  const [period, setPeriod] = useState('all');
  const [scope, setScope] = useState(defaultScope || 'all');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [busyFormat, setBusyFormat] = useState('');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const isTa = language === 'ta';

  const handleDownload = async (fmtObj) => {
    setBusyFormat(fmtObj.id);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const res = await exportReport({
        format: fmtObj.id,
        period,
        scope,
        startDate,
        endDate,
      });
      const disp = res.headers?.['content-disposition'] || '';
      const match = disp.match(/filename="([^"]+)"/);
      const filename = match ? match[1] : `kanakku-${scope}-${period}${fmtObj.ext}`;
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setStatusMsg(isTa ? `${filename} பதிவிறக்கம் செய்யப்பட்டது!` : `Downloaded ${filename}`);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Could not generate report.');
    } finally {
      setBusyFormat('');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md glass-card p-5 space-y-4 max-h-[90dvh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <HiDocumentArrowDown className="w-6 h-6 text-primary-600 dark:text-primary-400" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {isTa ? 'அறிக்கை பதிவிறக்கம்' : 'Download Business Report'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-white/50">
                {isTa ? 'PDF, Excel, CSV, HTML, Text, JSON' : 'Export your shop data anytime in any format'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 dark:text-white/60"
          >
            <HiXMark className="w-5 h-5" />
          </button>
        </div>

        {/* Period Filter */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-white/50">
            {isTa ? 'கால அளவு' : 'Time Period'}
          </p>
          <div className="grid grid-cols-4 gap-1.5">
            {PERIODS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPeriod(p.id);
                  setStartDate('');
                  setEndDate('');
                }}
                className={`py-2 px-1.5 rounded-xl border text-[11px] font-semibold transition-all ${
                  period === p.id && !startDate && !endDate
                    ? 'bg-primary-100 dark:bg-primary-600/25 border-primary-500 text-primary-800 dark:text-white'
                    : 'bg-white dark:bg-dark-800 border-slate-200 dark:border-white/10 text-slate-700 dark:text-white/75'
                }`}
              >
                {isTa ? p.ta : p.en}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Start date"
              className="bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="End date"
              className="bg-slate-100 dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Data Scope Filter */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-white/50">
            {isTa ? 'தரவு வகை' : 'Data Included'}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {SCOPES.map((sc) => (
              <button
                key={sc.id}
                type="button"
                onClick={() => setScope(sc.id)}
                className={`px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all ${
                  scope === sc.id
                    ? 'bg-amber-100 dark:bg-accent-500/20 border-amber-500 text-amber-900 dark:text-accent-300'
                    : 'bg-white dark:bg-dark-800 border-slate-200 dark:border-white/10 text-slate-700 dark:text-white/75'
                }`}
              >
                {isTa ? sc.ta : sc.en}
              </button>
            ))}
          </div>
        </div>

        {/* Format Buttons */}
        <div className="space-y-1.5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-white/50">
            {isTa ? 'கோப்பு வடிவத்தைத் தேர்ந்தெடுக்கவும்' : 'Choose Format'}
          </p>
          <div className="grid grid-cols-2 gap-2">
            {FORMATS.map((fmt) => {
              const Icon = fmt.icon;
              const isBusy = busyFormat === fmt.id;
              return (
                <button
                  key={fmt.id}
                  type="button"
                  disabled={!!busyFormat}
                  onClick={() => handleDownload(fmt)}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-semibold shadow-sm transition-all active:scale-95 ${fmt.accent} ${
                    busyFormat && !isBusy ? 'opacity-60' : ''
                  }`}
                >
                  <span className="flex items-center gap-1.5 truncate">
                    <Icon className="w-4 h-4 flex-shrink-0" />
                    <span className="truncate">{isBusy ? '...' : fmt.label}</span>
                  </span>
                  <span className="text-[10px] opacity-80 ml-1">{fmt.ext}</span>
                </button>
              );
            })}
          </div>
        </div>

        {statusMsg && (
          <div className="text-xs bg-emerald-50 dark:bg-primary-900/30 border border-emerald-200 dark:border-primary-700/40 text-emerald-800 dark:text-primary-300 px-3 py-2 rounded-xl flex items-center gap-1.5">
            <HiCheckCircle className="w-4 h-4 flex-shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}
        {errorMsg && (
          <div className="text-xs bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-300 px-3 py-2 rounded-xl">
            {errorMsg}
          </div>
        )}
      </div>
    </div>
  );
}
