import { useState, useCallback, useEffect } from 'react';
import {
  HiChatBubbleLeftRight,
  HiShoppingCart,
  HiScissors,
  HiUsers,
  HiCurrencyRupee,
  HiChartBar,
  HiLanguage,
  HiChevronDown,
  HiBuildingStorefront,
  HiSun,
  HiMoon,
  HiArrowDownTray,
  HiLockClosed,
  HiShieldCheck,
  HiDocumentArrowDown,
} from 'react-icons/hi2';

import ChatWindow from './components/ChatWindow';
import Dashboard from './components/Dashboard';
import SalesLog from './components/SalesLog';
import TailorOrders from './components/TailorOrders';
import DealerTracker from './components/DealerTracker';
import ExpenseTracker from './components/ExpenseTracker';
import SimpleAuthLock from './components/SimpleAuthLock';
import VaultSettingsModal from './components/VaultSettingsModal';
import ReportExportModal from './components/ReportExportModal';
import {
  getProfile,
  updateProfile,
  getAuthStatus,
  getSavedShopMeta,
  getSessionToken,
  setSessionToken,
} from './services/api';

const LANGUAGES = [
  { code: 'ta', label: 'தமிழ்', name: 'Tamil' },
  { code: 'hi', label: 'हिन्दी', name: 'Hindi' },
  { code: 'en', label: 'English', name: 'English' },
  { code: 'te', label: 'తెలుగు', name: 'Telugu' },
  { code: 'kn', label: 'ಕನ್ನಡ', name: 'Kannada' },
  { code: 'ml', label: 'മലയാളം', name: 'Malayalam' },
];

const BUSINESS_MODES = [
  { id: 'tailor', label: 'Tailor', taLabel: 'தையல்', emoji: '✂️' },
  { id: 'kirana', label: 'Kirana', taLabel: 'மளிகை', emoji: '🛒' },
  { id: 'tea_stall', label: 'Tea Stall', taLabel: 'டீ கடை', emoji: '☕' },
  { id: 'general', label: 'General', taLabel: 'பொது', emoji: '🏪' },
];

export default function App() {
  const [activePage, setActivePage] = useState('chat');
  const [language, setLanguage] = useState('ta');
  const [businessType, setBusinessType] = useState('tailor');
  const [shopName, setShopName] = useState('கணக்கு AI கடை');
  const [upiId, setUpiId] = useState('');
  const [showLangDropdown, setShowLangDropdown] = useState(false);
  const [showModeDropdown, setShowModeDropdown] = useState(false);

  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('kanakku_theme') || 'dark';
    } catch {
      return 'dark';
    }
  });
  const [installPrompt, setInstallPrompt] = useState(null);
  const [showVaultModal, setShowVaultModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [forceRegisterMode, setForceRegisterMode] = useState(false);
  const [authState, setAuthState] = useState({
    checked: false,
    isRegistered: false,
    isUnlocked: false,
    biometricEnabled: false,
    multiShop: false,
    storageEngine: 'sqlite',
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem('kanakku_theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  useEffect(() => {
    const handleBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  useEffect(() => {
    const checkAuthAndProfile = () => {
      const savedMeta = getSavedShopMeta();
      getAuthStatus(savedMeta.shop_id || null)
        .then((st) => {
          const hasToken = !!getSessionToken();
          setBusinessType(st.business_type || 'tailor');
          setShopName(savedMeta.shop_name || st.shop_name || 'கணக்கு AI கடை');
          if (st.primary_language) setLanguage(st.primary_language);
          setAuthState({
            checked: true,
            isRegistered: !!st.is_registered,
            // Show main screen immediately on fresh unconfigured startup; lock only once a shop registers a PIN
            isUnlocked: st.is_registered ? hasToken : true,
            biometricEnabled: !!st.biometric_enabled,
            multiShop: !!st.multi_shop,
            storageEngine: st.storage_engine || 'sqlite',
          });
        })
        .catch(() => {
          setAuthState((prev) => ({ ...prev, checked: true, isUnlocked: true }));
        });
    };
    checkAuthAndProfile();

    const handleLocked = () => {
      setAuthState((prev) => ({ ...prev, isRegistered: true, isUnlocked: false }));
    };
    window.addEventListener('kanakku-locked', handleLocked);
    return () => window.removeEventListener('kanakku-locked', handleLocked);
  }, []);

  useEffect(() => {
    if (!authState.isUnlocked) return;
    getProfile()
      .then((res) => {
        if (res?.profile) {
          setBusinessType(res.profile.business_type || 'general');
          setShopName(res.profile.shop_name || 'கணக்கு AI கடை');
          setUpiId(res.profile.upi_id || '');
          if (res.profile.primary_language) {
            setLanguage(res.profile.primary_language);
          }
        }
      })
      .catch(() => {});
  }, [authState.isUnlocked]);

  const handleAuthSuccess = (res) => {
    setForceRegisterMode(false);
    if (res?.profile) {
      setShopName(res.profile.shop_name || shopName);
      setUpiId(res.profile.upi_id || '');
      setBusinessType(res.profile.business_type || businessType);
      if (res.profile.primary_language) setLanguage(res.profile.primary_language);
    }
    setAuthState((prev) => ({ ...prev, checked: true, isRegistered: true, isUnlocked: true }));
  };

  const handleLockApp = () => {
    setForceRegisterMode(false);
    setSessionToken('');
    if (authState.isRegistered) {
      setAuthState((prev) => ({ ...prev, isUnlocked: false }));
    }
  };

  const handleSwitchShop = () => {
    setShowVaultModal(false);
    setSessionToken('');
    setForceRegisterMode(true);
    setAuthState((prev) => ({ ...prev, isUnlocked: false }));
  };

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const result = await installPrompt.userChoice;
    if (result?.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const handleSelectLanguage = (code) => {
    setLanguage(code);
    setShowLangDropdown(false);
    updateProfile({ primary_language: code }).catch(() => {});
  };

  const handleSelectMode = (modeId) => {
    setBusinessType(modeId);
    setShowModeDropdown(false);
    updateProfile({ business_type: modeId }).catch(() => {});
  };

  const currentLang = LANGUAGES.find((l) => l.code === language) || LANGUAGES[0];
  const currentMode = BUSINESS_MODES.find((m) => m.id === businessType) || BUSINESS_MODES[3];

  const navItems = [
    { id: 'chat', label: language === 'ta' ? 'பேசு' : 'Chat', icon: HiChatBubbleLeftRight },
    ...(businessType === 'tailor'
      ? [{ id: 'tailor', label: language === 'ta' ? 'அளவுகள்' : 'Tailor', icon: HiScissors }]
      : []),
    { id: 'sales', label: language === 'ta' ? 'விற்பனை' : 'Sales', icon: HiShoppingCart },
    { id: 'dealers', label: language === 'ta' ? 'பாக்கி' : 'Dealers', icon: HiUsers },
    { id: 'expenses', label: language === 'ta' ? 'செலவு' : 'Expenses', icon: HiCurrencyRupee },
    { id: 'dashboard', label: language === 'ta' ? 'கணக்கு' : 'Advisor', icon: HiChartBar },
  ];

  const renderPage = useCallback(() => {
    switch (activePage) {
      case 'chat':
        return (
          <ChatWindow
            language={language}
            businessType={businessType}
            shopName={shopName}
            upiId={upiId}
            onBusinessTypeChange={handleSelectMode}
            theme={theme}
          />
        );
      case 'tailor':
        return <TailorOrders language={language} onSwitchToSales={() => setActivePage('sales')} />;
      case 'sales':
        return (
          <SalesLog
            language={language}
            showTailorShortcut={businessType === 'tailor'}
            onSwitchToTailor={() => setActivePage('tailor')}
          />
        );
      case 'dealers':
        return <DealerTracker language={language} />;
      case 'expenses':
        return <ExpenseTracker language={language} />;
      case 'dashboard':
        return <Dashboard language={language} theme={theme} />;
      default:
        return (
          <ChatWindow
            language={language}
            businessType={businessType}
            onBusinessTypeChange={handleSelectMode}
            theme={theme}
          />
        );
    }
  }, [activePage, language, businessType, theme]);

  return (
    <div className="h-[100dvh] bg-slate-100 dark:bg-dark-950 flex justify-center overflow-hidden transition-colors duration-200">
      {/* Simple PIN / Voice Onboarding & Lock Screen */}
      {authState.checked && !authState.isUnlocked && (
        <SimpleAuthLock
          mode={forceRegisterMode ? 'register' : authState.isRegistered ? 'login' : 'register'}
          multiShop={authState.multiShop}
          storageEngine={authState.storageEngine}
          language={language}
          onLanguageChange={(code) => setLanguage(code)}
          initialShopName={shopName}
          initialBusinessType={businessType}
          biometricEnabled={authState.biometricEnabled}
          onSuccess={handleAuthSuccess}
          onSkip={() => {
            sessionStorage.setItem('kanakku_skip_reg', '1');
            setAuthState((prev) => ({ ...prev, isUnlocked: true }));
          }}
        />
      )}

      {/* Multi-Format Report Export Modal (accessible anytime) */}
      {showReportModal && (
        <ReportExportModal
          language={language}
          defaultScope={
            activePage === 'sales' || activePage === 'expenses' || activePage === 'dealers' || activePage === 'tailor'
              ? activePage
              : 'all'
          }
          onClose={() => setShowReportModal(false)}
        />
      )}

      {/* Vault, Portable Backup/Restore, PIN & Cloud URL Settings Modal */}
      {showVaultModal && (
        <VaultSettingsModal
          language={language}
          shopName={shopName}
          onClose={() => setShowVaultModal(false)}
          onRestored={(profile) => {
            if (profile) {
              setShopName(profile.shop_name || shopName);
              setUpiId(profile.upi_id || '');
              setBusinessType(profile.business_type || businessType);
            }
          }}
          onSwitchShop={handleSwitchShop}
        />
      )}

      {/* Mobile App Container */}
      <div className="w-full max-w-md h-full flex flex-col bg-slate-50 dark:bg-dark-950 sm:border-x border-slate-200 dark:border-white/10 relative overflow-hidden shadow-2xl">
        {/* Background Brand Logo Watermark */}
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden"
        >
          <div className="w-72 h-72 rounded-full bg-primary-500/10 dark:bg-primary-500/10 blur-3xl absolute" />
          <img
            src="/kanakku-icon.jpg"
            alt=""
            className="w-60 h-60 rounded-[2.5rem] object-cover opacity-[0.06] dark:opacity-[0.07]"
          />
        </div>

        {/* Header */}
        <header className="flex-shrink-0 bg-white/85 dark:bg-dark-900/85 backdrop-blur-xl border-b border-slate-200 dark:border-white/5 px-3 py-2.5 flex items-center justify-between z-30">
          <button
            onClick={() => setActivePage('chat')}
            className="flex items-center gap-2 min-w-0 text-left"
          >
            <img
              src="/kanakku-icon.jpg"
              alt="Kanakku AI"
              className="w-8 h-8 rounded-lg object-cover border border-slate-200 dark:border-white/10 shadow-sm flex-shrink-0"
            />
            <div className="min-w-0">
              <h1 className="text-base font-bold leading-tight truncate">
                <span className="text-gradient">Kanakku</span>{' '}
                <span className="text-slate-900 dark:text-white">AI</span>
              </h1>
              <p className="text-[10px] text-slate-500 dark:text-white/40 truncate">{shopName}</p>
            </div>
          </button>

          <div className="flex items-center gap-1.5">
            {/* Install App Button (shown when installable as mobile PWA) */}
            {installPrompt && (
              <button
                onClick={handleInstallApp}
                title="Install Mobile App"
                className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-primary-600 text-white text-[11px] font-semibold shadow-sm hover:bg-primary-500"
              >
                <HiArrowDownTray className="w-3.5 h-3.5" />
                <span className="hidden xs:inline">App</span>
              </button>
            )}

            {/* Multi-Format Report Download (PDF, Excel, CSV, HTML, Text, JSON) */}
            <button
              onClick={() => setShowReportModal(true)}
              title="Download Report (PDF, Excel, CSV, JSON, HTML, Text)"
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-primary-600 dark:text-primary-400 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
            >
              <HiDocumentArrowDown className="w-4 h-4" />
            </button>

            {/* Vault, Backup & Cloud Sync Settings */}
            <button
              onClick={() => setShowVaultModal(true)}
              title="Vault, Encrypted Backup & Recovery"
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-emerald-600 dark:text-primary-400 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
            >
              <HiShieldCheck className="w-4 h-4" />
            </button>

            {/* Lock / Setup PIN */}
            <button
              onClick={() => {
                if (authState.isRegistered) {
                  handleLockApp();
                } else {
                  setAuthState((prev) => ({ ...prev, isUnlocked: false }));
                }
              }}
              title={authState.isRegistered ? 'Lock Shop Vault' : 'Set 4-Digit PIN Lock'}
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-white/80 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
            >
              <HiLockClosed className="w-4 h-4" />
            </button>

            {/* Theme Toggle (Light / Dark) */}
            <button
              onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
              title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="p-2 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-amber-500 dark:text-amber-400 hover:bg-slate-200 dark:hover:bg-white/10 transition-colors"
            >
              {theme === 'dark' ? <HiSun className="w-4 h-4" /> : <HiMoon className="w-4 h-4 text-slate-700" />}
            </button>

            {/* Business Type Selector */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowModeDropdown(!showModeDropdown);
                  setShowLangDropdown(false);
                }}
                className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 hover:bg-slate-200 dark:hover:bg-white/10 transition-all text-xs"
              >
                <span>{currentMode.emoji}</span>
                <span className="text-slate-800 dark:text-white/85">
                  {language === 'ta' ? currentMode.taLabel : currentMode.label}
                </span>
                <HiChevronDown className="w-3 h-3 text-slate-400 dark:text-white/40" />
              </button>

              {showModeDropdown && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowModeDropdown(false)} />
                  <div className="absolute right-0 top-full mt-1 w-44 bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl shadow-2xl z-50 py-1 animate-fade-in">
                    <div className="px-3 py-1.5 text-[10px] uppercase tracking-wider text-slate-400 dark:text-white/40 flex items-center gap-1">
                      <HiBuildingStorefront className="w-3 h-3" /> Business Mode
                    </div>
                    {BUSINESS_MODES.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => handleSelectMode(m.id)}
                        className={`w-full text-left px-3 py-2 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-white/5 text-sm ${
                          businessType === m.id ? 'text-primary-600 dark:text-primary-400 font-semibold' : 'text-slate-700 dark:text-white/80'
                        }`}
                      >
                        <span>{m.emoji} {m.label}</span>
                        <span className="text-xs text-slate-400 dark:text-white/40">{m.taLabel}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>

            {/* Language Selector */}
            <div className="relative">
              <button
                onClick={() => {
                  setShowLangDropdown(!showLangDropdown);
                  setShowModeDropdown(false);
                }}
                className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 hover:bg-slate-200 dark:hover:bg-white/10 transition-all text-xs"
              >
                <HiLanguage className="text-primary-600 dark:text-primary-400 w-3.5 h-3.5" />
                <span className="text-slate-800 dark:text-white/90">{currentLang.label}</span>
              </button>

              {showLangDropdown && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setShowLangDropdown(false)} />
                  <div className="absolute right-0 top-full mt-1 w-44 bg-white dark:bg-dark-800 border border-slate-200 dark:border-white/10 rounded-xl shadow-2xl z-50 py-1 animate-fade-in">
                    {LANGUAGES.map((lang) => (
                      <button
                        key={lang.code}
                        onClick={() => handleSelectLanguage(lang.code)}
                        className={`w-full text-left px-4 py-2.5 flex items-center justify-between hover:bg-slate-100 dark:hover:bg-white/5 transition-colors ${
                          language === lang.code ? 'text-primary-600 dark:text-primary-400 font-semibold' : 'text-slate-700 dark:text-white/80'
                        }`}
                      >
                        <span className="font-medium">{lang.label}</span>
                        <span className="text-xs text-slate-400 dark:text-white/40">{lang.name}</span>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 overflow-hidden relative z-10">{renderPage()}</main>

        {/* Easy Bottom Navigation */}
        <nav className="flex-shrink-0 bg-white/90 dark:bg-dark-900/90 backdrop-blur-xl border-t border-slate-200 dark:border-white/5 safe-bottom z-30">
          <div className="flex items-center justify-around px-1 py-1.5">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = activePage === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActivePage(item.id)}
                  className={`flex flex-col items-center gap-0.5 py-1.5 px-2.5 rounded-xl transition-all ${
                    isActive
                      ? 'bg-primary-500/15 text-primary-700 dark:text-primary-400 font-semibold'
                      : 'text-slate-500 dark:text-white/45 hover:text-slate-800 dark:hover:text-white/75'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[10px] leading-tight">{item.label}</span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
