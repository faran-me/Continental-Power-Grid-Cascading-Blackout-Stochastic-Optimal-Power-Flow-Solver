// ---------------------------------------------------------------------------
// storage.js — tiny localStorage wrapper (no backend). Safe JSON, namespacing.
// ---------------------------------------------------------------------------
const PREFIX = 'gridsentinel.';

export function storageGet(key, fallback = null) {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    return JSON.parse(raw);
  } catch { return fallback; }
}

export function storageSet(key, value) {
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); return true; }
  catch { return false; }
}

export function storageRemove(key) { try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ } }

export function storageClear() {
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(PREFIX)) keys.push(k); }
    keys.forEach((k) => localStorage.removeItem(k));
  } catch { /* ignore */ }
}
