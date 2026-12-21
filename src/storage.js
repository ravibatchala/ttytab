// Synchronous render cache (localStorage) plus async storage.local helpers.

const CACHE_KEY = 'newtab.cache.v1';
const HINT_KEY = 'newtab.hint.v1';

export function readCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function writeCache(patch) {
  try {
    const next = { ...(readCache() || {}), ...patch, savedAt: Date.now() };
    localStorage.setItem(CACHE_KEY, JSON.stringify(next));
  } catch {
    // A full or disabled localStorage should never break the page.
  }
}

export function clearCache() {
  try {
    localStorage.removeItem(CACHE_KEY);
    localStorage.removeItem(HINT_KEY);
  } catch {
    // ignore
  }
}

export function readHintDismissed() {
  try {
    return localStorage.getItem(HINT_KEY) === '1';
  } catch {
    return false;
  }
}

export function dismissHint() {
  try {
    localStorage.setItem(HINT_KEY, '1');
  } catch {
    // ignore
  }
}

export async function getStored(keys) {
  try {
    return await browser.storage.local.get(keys);
  } catch {
    return {};
  }
}

export async function setStored(values) {
  try {
    await browser.storage.local.set(values);
  } catch {
    // Quota errors are surfaced by the caller when it matters.
  }
}
