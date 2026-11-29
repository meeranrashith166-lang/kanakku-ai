import { useState } from 'react';
import {
  HiXMark,
  HiShieldCheck,
  HiArrowDownTray,
  HiArrowUpTray,
  HiKey,
  HiLockClosed,
  HiGlobeAlt,
  HiBuildingStorefront,
} from 'react-icons/hi2';
import {
  changeShopPin,
  downloadEncryptedBackup,
  getRawServerOrigin,
  regenerateRecoveryCode,
  restoreEncryptedBackup,
  setApiBaseUrl,
} from '../services/api';

export default function VaultSettingsModal({
  language = 'ta',
  shopName = 'கணக்கு AI கடை',
  onClose,
  onRestored,
  onSwitchShop,
}) {
  const [passphrase, setPassphrase] = useState('');
  const [newPin, setNewPin] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [serverUrl, setServerUrl] = useState(() => getRawServerOrigin());
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busy, setBusy] = useState(false);

  const isTa = language === 'ta';

  const handleDownload = async () => {
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const blob = await downloadEncryptedBackup(passphrase.trim());
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kanakku-backup-${new Date().toISOString().split('T')[0]}.kanakku`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg(isTa ? 'மறைகுறியிடப்பட்ட காப்புப் பிரதி சேமிக்கப்பட்டது!' : 'Encrypted backup (.kanakku) downloaded!');
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Backup download failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await restoreEncryptedBackup(file, passphrase.trim());
      const counts = res.restored || {};
      setStatusMsg(
        isTa
          ? `மீட்டெடுக்கப்பட்டது: ${counts.sales || 0} விற்பனை, ${counts.tailor_orders || 0} தையல், ${counts.dealers || 0} வியாபாரிகள்!`
          : `Restored: ${counts.sales || 0} sales, ${counts.tailor_orders || 0} tailor orders, ${counts.dealers || 0} dealers.`
      );
      if (onRestored) onRestored(res.profile);
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Could not restore backup. Check passphrase.');
    } finally {
      setBusy(false);
    }
  };

  const handleChangePin = async (e) => {
    e.preventDefault();
    if (!/^\d{4,6}$/.test(newPin.trim())) {
      setErrorMsg(isTa ? '4 முதல் 6 எண் PIN உள்ளிடவும்.' : 'Enter a 4 to 6 digit numeric PIN.');
      return;
    }
    setBusy(true);
    setErrorMsg('');
    setStatusMsg('');
    try {
      await changeShopPin(newPin.trim());
      setNewPin('');
      setStatusMsg(isTa ? 'PIN வெற்றிகரமாக மாற்றப்பட்டது!' : 'PIN updated successfully!');
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to update PIN.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateRecovery = async () => {
    setBusy(true);
    setErrorMsg('');
    try {
      const res = await regenerateRecoveryCode();
      setRecoveryCode(res.recovery_code || '');
      setStatusMsg(isTa ? 'புதிய 6-இலக்க மீட்பு குறியீட்டைப் பத்திரமாக எழுதி வைக்கவும்.' : 'New 6-digit recovery code generated — save it safely.');
    } catch (err) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to generate recovery code.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveServerUrl = (e) => {
    e.preventDefault();
    setApiBaseUrl(serverUrl);
    setStatusMsg(
      serverUrl.trim()
        ? isTa
          ? 'கிளவுட் சர்வர் இணைக்கப்பட்டது!'
          : 'Cloud API URL saved! Future requests route to this server.'
        : isTa
          ? 'உள்ளூர் சர்வர் (/api) மீட்டமைக்கப்பட்டது.'
          : 'Reset to default same-origin API (/api).'
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md glass-card p-5 space-y-4 max-h-[90dvh] overflow-y-auto shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <HiShieldCheck className="w-6 h-6 text-emerald-600 dark:text-primary-400" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                {isTa ? 'பாதுகாப்பு & காப்புப் பிரதி' : 'Vault, Backup & Cloud'}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-white/50 truncate">{shopName}</p>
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

        {statusMsg && (
          <div className="text-xs bg-emerald-50 dark:bg-primary-900/30 border border-emerald-200 dark:border-primary-700/40 text-emerald-800 dark:text-primary-300 px-3 py-2 rounded-xl">
            {statusMsg}
          </div>
        )}
        {errorMsg && (
          <div className="text-xs bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-500/40 text-red-700 dark:text-red-300 px-3 py-2 rounded-xl">
            {errorMsg}
          </div>
        )}

        {/* Encrypted Backup & Restore */}
        <div className="space-y-2.5 bg-slate-100/80 dark:bg-dark-800/70 p-3.5 rounded-2xl border border-slate-200 dark:border-white/10">
          <p className="text-xs font-semibold text-slate-800 dark:text-white/90">
            {isTa ? 'கணக்கு காப்புப் பிரதி (.kanakku)' : 'Encrypted Backup & Restore (.kanakku)'}
          </p>
          <input
            type="password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder={isTa ? 'கடவுச்சொல் (விருப்பம் — புதிய போனுக்கு)' : 'Optional portable passphrase (for new phone/server)'}
            className="w-full bg-white dark:bg-dark-900 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDownload}
              className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-primary-600 text-white text-xs font-semibold hover:bg-primary-500"
            >
              <HiArrowDownTray className="w-4 h-4" />
              {isTa ? 'சேமி (Export)' : 'Export Backup'}
            </button>

            <label className="flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-white dark:bg-dark-900 border border-slate-300 dark:border-white/15 text-slate-800 dark:text-white text-xs font-semibold cursor-pointer hover:bg-slate-50 dark:hover:bg-white/5">
              <HiArrowUpTray className="w-4 h-4 text-primary-600 dark:text-primary-400" />
              {isTa ? 'மீட்டெடு (Restore)' : 'Restore File'}
              <input type="file" accept=".kanakku,application/octet-stream" onChange={handleRestoreFile} className="hidden" />
            </label>
          </div>
        </div>

        {/* Recovery Code & Change PIN */}
        <div className="space-y-2.5 bg-slate-100/80 dark:bg-dark-800/70 p-3.5 rounded-2xl border border-slate-200 dark:border-white/10">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-white/90 flex items-center gap-1.5">
              <HiKey className="w-4 h-4 text-amber-500" />
              {isTa ? 'PIN மாற்றம் & மீட்பு குறியீடு' : 'PIN Change & Recovery Code'}
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={handleRegenerateRecovery}
              className="text-[11px] font-semibold text-primary-700 dark:text-primary-400 hover:underline"
            >
              {isTa ? 'புதிய குறியீடு பெறு' : 'New Recovery Code'}
            </button>
          </div>

          {recoveryCode && (
            <div className="bg-amber-50 dark:bg-amber-500/15 border border-amber-300 dark:border-amber-500/30 rounded-xl p-2.5 text-center">
              <p className="text-[10px] uppercase tracking-wider text-amber-800 dark:text-amber-300 font-semibold">
                {isTa ? 'உங்கள் 6-இலக்க மீட்பு குறியீடு' : 'Save Your 6-Digit Recovery Code'}
              </p>
              <p className="text-2xl font-mono font-extrabold tracking-[0.25em] text-slate-900 dark:text-white mt-0.5">
                {recoveryCode}
              </p>
            </div>
          )}

          <form onSubmit={handleChangePin} className="flex gap-2">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              placeholder={isTa ? 'புதிய 4 எண் PIN' : 'New 4-digit PIN'}
              className="flex-1 bg-white dark:bg-dark-900 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={busy}
              className="px-3 py-2 rounded-xl bg-slate-900 dark:bg-white/15 text-white text-xs font-semibold flex items-center gap-1"
            >
              <HiLockClosed className="w-3.5 h-3.5" />
              {isTa ? 'மாற்று' : 'Update'}
            </button>
          </form>
        </div>

        {/* Cloud Server URL for Android APK */}
        <form onSubmit={handleSaveServerUrl} className="space-y-2 bg-slate-100/80 dark:bg-dark-800/70 p-3.5 rounded-2xl border border-slate-200 dark:border-white/10">
          <label className="text-xs font-semibold text-slate-800 dark:text-white/90 flex items-center gap-1.5">
            <HiGlobeAlt className="w-4 h-4 text-blue-500" />
            {isTa ? 'கிளவுட் சர்வர் URL (Android APK)' : 'Cloud Backend URL (for Android APK)'}
          </label>
          <div className="flex gap-2">
            <input
              type="url"
              value={serverUrl}
              onChange={(e) => setServerUrl(e.target.value)}
              placeholder="https://kanakku-ai.onrender.com"
              className="flex-1 bg-white dark:bg-dark-900 border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <button type="submit" className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold">
              {isTa ? 'சேமி' : 'Save'}
            </button>
          </div>
        </form>

        {/* Switch / Register Another Shop */}
        {onSwitchShop && (
          <button
            type="button"
            onClick={onSwitchShop}
            className="w-full py-2.5 rounded-xl border border-slate-300 dark:border-white/15 text-xs font-semibold text-slate-700 dark:text-white/80 hover:bg-slate-100 dark:hover:bg-white/5 flex items-center justify-center gap-1.5"
          >
            <HiBuildingStorefront className="w-4 h-4" />
            {isTa ? 'வேறொரு கடைக்கு மாறு / புதிய கடை பதிவு' : 'Switch Shop / Register Another Shop'}
          </button>
        )}
      </div>
    </div>
  );
}
