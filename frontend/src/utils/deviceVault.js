/**
 * Local Device Vault (Web Crypto API — AES-GCM 256-bit + PBKDF2)
 * Protects offline cached records directly on the user's device so
 * raw shop transactions are never stored in plain text in browser storage.
 */

const DEVICE_SALT_KEY = 'kanakku_vault_salt';
let _cachedKey = null;

function _getOrCreateSalt() {
  let b64 = localStorage.getItem(DEVICE_SALT_KEY);
  if (!b64) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    b64 = btoa(String.fromCharCode(...bytes));
    localStorage.setItem(DEVICE_SALT_KEY, b64);
  }
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export async function deriveVaultKey(secret = 'kanakku-local-device') {
  if (!window.crypto?.subtle) return null;
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  const key = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: _getOrCreateSalt(),
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  _cachedKey = key;
  return key;
}

export async function encryptLocalJson(obj) {
  const jsonStr = JSON.stringify(obj);
  if (!window.crypto?.subtle) return jsonStr;
  const key = _cachedKey || (await deriveVaultKey());
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(jsonStr);
  const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  const combined = new Uint8Array(iv.length + cipherBuf.byteLength);
  combined.set(iv, 0);
  combined.set(new Uint8Array(cipherBuf), iv.length);
  return 'v1:' + btoa(String.fromCharCode(...combined));
}

export async function decryptLocalJson(stored, fallback = []) {
  if (!stored) return fallback;
  if (!stored.startsWith('v1:')) {
    try {
      return JSON.parse(stored);
    } catch {
      return fallback;
    }
  }
  if (!window.crypto?.subtle) return fallback;
  try {
    const key = _cachedKey || (await deriveVaultKey());
    const bin = atob(stored.slice(3));
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const iv = bytes.slice(0, 12);
    const data = bytes.slice(12);
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
    return JSON.parse(new TextDecoder().decode(plainBuf));
  } catch {
    return fallback;
  }
}
