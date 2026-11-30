import axios from 'axios';

const SESSION_TOKEN_KEY = 'kanakku_session_token';
const GUEST_DEMO_KEY = 'kanakku_guest_unlocked';
const SHOP_META_KEY = 'kanakku_shop_meta';
const CUSTOM_API_URL_KEY = 'kanakku_api_url';

export const getApiBaseUrl = () => {
  try {
    const custom = (localStorage.getItem(CUSTOM_API_URL_KEY) || '').trim();
    if (custom) {
      const cleaned = custom.replace(/\/+$/, '');
      return cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
    }
  } catch {
    // ignore
  }
  const envUrl = (import.meta.env?.VITE_API_URL || '').trim();
  if (envUrl) {
    const cleaned = envUrl.replace(/\/+$/, '');
    return cleaned.endsWith('/api') ? cleaned : `${cleaned}/api`;
  }
  return '/api';
};

export const setApiBaseUrl = (url) => {
  try {
    const trimmed = (url || '').trim().replace(/\/+$/, '');
    if (trimmed) {
      localStorage.setItem(CUSTOM_API_URL_KEY, trimmed);
    } else {
      localStorage.removeItem(CUSTOM_API_URL_KEY);
    }
    API.defaults.baseURL = getApiBaseUrl();
  } catch {
    // ignore
  }
};

export const getRawServerOrigin = () => {
  try {
    return (localStorage.getItem(CUSTOM_API_URL_KEY) || import.meta.env?.VITE_API_URL || '').trim();
  } catch {
    return '';
  }
};

export const getSavedShopMeta = () => {
  try {
    const raw = localStorage.getItem(SHOP_META_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

export const setSavedShopMeta = (meta) => {
  try {
    if (meta && Object.keys(meta).length) {
      localStorage.setItem(SHOP_META_KEY, JSON.stringify(meta));
    } else {
      localStorage.removeItem(SHOP_META_KEY);
    }
  } catch {
    // ignore
  }
};

export const getSessionToken = () => {
  try {
    return localStorage.getItem(SESSION_TOKEN_KEY) || '';
  } catch {
    return '';
  }
};

export const setSessionToken = (token) => {
  try {
    if (token) {
      localStorage.setItem(SESSION_TOKEN_KEY, token);
      localStorage.removeItem(GUEST_DEMO_KEY);
    } else {
      localStorage.removeItem(SESSION_TOKEN_KEY);
    }
  } catch {
    // ignore
  }
};

export const isGuestUnlocked = () => {
  try {
    return localStorage.getItem(GUEST_DEMO_KEY) === '1';
  } catch {
    return false;
  }
};

export const setGuestUnlocked = (val) => {
  try {
    if (val) {
      localStorage.setItem(GUEST_DEMO_KEY, '1');
    } else {
      localStorage.removeItem(GUEST_DEMO_KEY);
    }
  } catch {
    // ignore
  }
};

export const performLogout = () => {
  setSessionToken('');
  setGuestUnlocked(false);
};

const API = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

API.interceptors.request.use((config) => {
  config.baseURL = getApiBaseUrl();
  const token = getSessionToken();
  if (token) {
    config.headers['X-Session-Token'] = token;
  }
  return config;
});

API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      setSessionToken('');
      window.dispatchEvent(new Event('kanakku-locked'));
    }
    console.error('API Error:', error.response?.data || error.message);
    return Promise.reject(error);
  }
);

export const getAppInfo = () => API.get('/info').then((r) => r.data);

export const getAuthStatus = (shopId = null) =>
  API.get('/auth/status', { params: shopId ? { shop_id: shopId } : {} }).then((r) => r.data);

export const registerShop = (payload) =>
  API.post('/auth/register', payload).then((r) => {
    if (r.data?.token) setSessionToken(r.data.token);
    if (r.data?.profile) {
      setSavedShopMeta({
        shop_id: r.data.shop_id || r.data.profile.id,
        shop_name: r.data.profile.shop_name,
        mobile_number: r.data.profile.mobile_number,
      });
    }
    return r.data;
  });

export const loginWithPin = (pin, mobileNumber = null, shopId = null) =>
  API.post('/auth/login', {
    pin,
    mobile_number: mobileNumber || undefined,
    shop_id: shopId || undefined,
  }).then((r) => {
    if (r.data?.token) setSessionToken(r.data.token);
    if (r.data?.profile) {
      setSavedShopMeta({
        shop_id: r.data.shop_id || r.data.profile.id,
        shop_name: r.data.profile.shop_name,
        mobile_number: r.data.profile.mobile_number,
      });
    }
    return r.data;
  });

export const resetPinWithRecovery = (payload) =>
  API.post('/auth/reset-pin', payload).then((r) => {
    if (r.data?.token) setSessionToken(r.data.token);
    if (r.data?.profile) {
      setSavedShopMeta({
        shop_id: r.data.shop_id || r.data.profile.id,
        shop_name: r.data.profile.shop_name,
        mobile_number: r.data.profile.mobile_number,
      });
    }
    return r.data;
  });

export const changeShopPin = (pin) =>
  API.post('/auth/change-pin', { pin }).then((r) => {
    if (r.data?.token) setSessionToken(r.data.token);
    return r.data;
  });

export const regenerateRecoveryCode = () =>
  API.post('/auth/regenerate-recovery').then((r) => r.data);

export const downloadEncryptedBackup = (passphrase = '') =>
  API.get('/auth/backup', {
    params: passphrase ? { passphrase } : {},
    responseType: 'blob',
  }).then((r) => r.data);

export const restoreEncryptedBackup = (file, passphrase = '') => {
  const formData = new FormData();
  formData.append('backup', file);
  if (passphrase) formData.append('passphrase', passphrase);
  return API.post('/auth/restore', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then((r) => r.data);
};

export const processVoice = (text, language = 'ta', businessType = null, pendingSlotContext = null) =>
  API.post('/voice/process', {
    text,
    language,
    business_type: businessType,
    pending_slot_context: pendingSlotContext,
  }).then((r) => r.data);

export const processAudio = (audioBlob, language = 'ta', businessType = null, fallbackText = '') => {
  const formData = new FormData();
  formData.append('audio', audioBlob, 'recording.wav');
  formData.append('language', language);
  if (businessType) formData.append('business_type', businessType);
  if (fallbackText) formData.append('fallback_text', fallbackText);
  return API.post('/voice/process-audio', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then((r) => r.data);
};

export const translateText = (text, sourceLang = 'auto', targetLang = 'ta') =>
  API.post('/voice/translate', {
    text,
    source_language: sourceLang,
    target_language: targetLang,
  }).then((r) => r.data);

export const touristTranslate = ({
  audioBlob = null,
  text = '',
  fallbackText = '',
  sourceLang = 'auto',
  targetLang = 'ta',
}) => {
  const formData = new FormData();
  if (audioBlob) formData.append('audio', audioBlob, 'tourist.wav');
  if (text) formData.append('text', text);
  if (fallbackText) formData.append('fallback_text', fallbackText);
  formData.append('source_language', sourceLang);
  formData.append('target_language', targetLang);
  return API.post('/voice/tourist-translate', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then((r) => r.data);
};

export const scanBill = (imageFile, language = 'ta') => {
  const formData = new FormData();
  formData.append('image', imageFile);
  formData.append('language', language);
  return API.post('/voice/scan-bill', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then((r) => r.data);
};

export const getDailyBriefing = (language = 'ta') =>
  API.get('/analytics/briefing', { params: { language } }).then((r) => r.data);

export const getProfile = () =>
  API.get('/profile').then((r) => r.data);

export const updateProfile = (payload) =>
  API.post('/profile', payload).then((r) => r.data);

export const getTailorOrders = (params = {}) =>
  API.get('/tailor/orders', { params }).then((r) => r.data);

export const createTailorOrder = (payload) =>
  API.post('/tailor/orders', payload).then((r) => r.data);

export const updateTailorOrder = (id, payload) =>
  API.patch(`/tailor/orders/${id}`, payload).then((r) => r.data);

export const collectTailorBalance = (id, amount = null) =>
  API.post(`/tailor/orders/${id}/collect`, { amount }).then((r) => r.data);

export const getSales = (params = {}) =>
  API.get('/sales', { params }).then((r) => r.data);

export const createSale = (payload) =>
  API.post('/sales', payload).then((r) => r.data);

export const deleteSale = (id) =>
  API.delete(`/sales/${id}`).then((r) => r.data);

export const getTodaySales = () =>
  API.get('/sales/today').then((r) => r.data);

export const getDealers = () =>
  API.get('/dealers').then((r) => r.data);

export const createDealer = (payload) =>
  API.post('/dealers', payload).then((r) => r.data);

export const getDealerDetails = (id) =>
  API.get(`/dealers/${id}`).then((r) => r.data);

export const addDealerTransaction = (id, payload) =>
  API.post(`/dealers/${id}/transactions`, payload).then((r) => r.data);

export const getExpenses = (params = {}) =>
  API.get('/expenses', { params }).then((r) => r.data);

export const getExpenseSummary = () =>
  API.get('/expenses/summary').then((r) => r.data);

export const getDashboard = () =>
  API.get('/analytics/dashboard').then((r) => r.data);

export const getAdvisor = (language = 'ta') =>
  API.get('/analytics/advisor', { params: { language } }).then((r) => r.data);

export const getTrends = () =>
  API.get('/analytics/trends').then((r) => r.data);

export const exportReport = ({
  format = 'pdf',
  period = 'all',
  scope = 'all',
  startDate = '',
  endDate = '',
} = {}) =>
  API.get('/analytics/export', {
    params: {
      format,
      period,
      scope,
      ...(startDate ? { start_date: startDate } : {}),
      ...(endDate ? { end_date: endDate } : {}),
    },
    responseType: 'blob',
  });

export const getChatHistory = () =>
  API.get('/chat/history').then((r) => r.data);

export const clearChatHistory = () =>
  API.delete('/chat/history').then((r) => r.data);

export const getRecordings = (category = 'all', limit = 80) =>
  API.get('/recordings', {
    params: { ...(category && category !== 'all' ? { category } : {}), limit },
  }).then((r) => r.data);

export const getRecordingAudioBlob = (recordingId) =>
  API.get(`/recordings/${recordingId}/audio`, { responseType: 'blob' }).then((r) => r.data);

export const deleteRecording = (recordingId) =>
  API.delete(`/recordings/${recordingId}`).then((r) => r.data);

export default API;
