// Synchronous render cache (localStorage) plus async storage.local helpers.

import { currentTabContext } from './recents.js';

const CACHE_KEY = 'ttytab.cache.v1';
const HINT_KEY = 'ttytab.hint.v1';
const HINT_STATE_KEY = 'ttytab.hints.v1';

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
    localStorage.removeItem(HINT_STATE_KEY);
    localStorage.removeItem(LEADER_KEY);
    localStorage.removeItem(CMDRECENTS_KEY);
  } catch {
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
  }
}

const WELCOME_KEY = 'ttytab.welcome.v1';
const PARK_TIP_KEY = 'ttytab.tip.park.v1';
const LEADER_KEY = 'ttytab.leader.v1';

// The footer legend ("press Space, then the letter") retires once the leader
// menu has been used at least once on this profile.
export function readLeaderUsed() {
  try {
    return localStorage.getItem(LEADER_KEY) === '1';
  } catch {
    return false;
  }
}

export function markLeaderUsed() {
  try {
    localStorage.setItem(LEADER_KEY, '1');
  } catch {
  }
}

export const CMDRECENTS_KEY = 'ttytab.cmdrecents.v1';

export function readWelcomeSeen() {
  try {
    return localStorage.getItem(WELCOME_KEY) === '1';
  } catch {
    return false;
  }
}

export function markWelcomeSeen() {
  try {
    localStorage.setItem(WELCOME_KEY, '1');
  } catch {
  }
  void setStored({ welcomeSeen: true });
}

export function readParkTipDismissed() {
  try {
    return localStorage.getItem(PARK_TIP_KEY) === '1';
  } catch {
    return false;
  }
}

export function markParkTipDismissed() {
  try {
    localStorage.setItem(PARK_TIP_KEY, '1');
  } catch {
  }
  void setStored({ parkTipDismissed: true });
}

export function readHintState() {
  try {
    const raw = JSON.parse(localStorage.getItem(HINT_STATE_KEY) || 'null');
    if (!raw || typeof raw !== 'object') return { opens: 0, dismissed: false };
    return {
      opens: Number.isInteger(raw.opens) && raw.opens >= 0 ? raw.opens : 0,
      dismissed: Boolean(raw.dismissed)
    };
  } catch {
    return { opens: 0, dismissed: false };
  }
}

function writeHintState(state) {
  try {
    localStorage.setItem(HINT_STATE_KEY, JSON.stringify(state));
  } catch {
  }
}

// Count one page open for the auto hint rule and return the new state.
export function recordHintOpen() {
  const next = readHintState();
  next.opens += 1;
  writeHintState(next);
  return next;
}

export function dismissHintRow() {
  const next = readHintState();
  if (!next.dismissed) {
    next.dismissed = true;
    writeHintState(next);
  }
  return next;
}

// Pure precedence: always overrides everything; never hides; auto shows for
// the first five page opens and hides for good after a slash command.
export function hintRowVisible(showHints, opens = 0, dismissed = false) {
  if (showHints === 'always') return true;
  if (showHints === 'never') return false;
  return !dismissed && Number(opens) <= 5;
}

// Private Browsing isolation: Firefox's default spanning mode gives an
// extension access to both private and regular tabs, while storage.local is
// shared between them. Private-window page data therefore lives under a
// `priv:` key prefix; regular windows keep the original keys. Config, links,
// bangs and sync stay shared (only DATA_STORAGE_KEYS are namespaced).
export const PRIVATE_DATA_PREFIX = 'priv:';
export const DATA_STORAGE_KEYS = [
  'swept',
  'namedSessions',
  'savedPages',
  'readArchive',
  'readLaterEpoch',
  'ownClosed',
  'continueDismissed'
];
const PRIVATE_KEYS = new Set(DATA_STORAGE_KEYS);

export function allDataStorageKeys(extra = []) {
  const out = [];
  for (const key of extra) {
    out.push(key);
    if (PRIVATE_KEYS.has(key)) out.push(`${PRIVATE_DATA_PREFIX}${key}`);
  }
  return out;
}

async function storageContext() {
  try {
    const ctx = await currentTabContext();
    return Boolean(ctx && ctx.incognito);
  } catch {
    return false;
  }
}

function storedKey(key, incognito) {
  return incognito && PRIVATE_KEYS.has(key) ? `${PRIVATE_DATA_PREFIX}${key}` : key;
}

export async function getStored(keys) {
  try {
    const incognito = await storageContext();
    const list = Array.isArray(keys) ? keys : [keys];
    const actual = [...new Set(list.map((k) => storedKey(k, incognito)))];
    const raw = await browser.storage.local.get(actual);
    const out = {};
    for (const key of list) out[key] = raw[storedKey(key, incognito)];
    return out;
  } catch {
    return {};
  }
}

export async function setStored(values) {
  try {
    const incognito = await storageContext();
    const mapped = {};
    for (const [key, value] of Object.entries(values || {})) {
      mapped[storedKey(key, incognito)] = value;
    }
    await browser.storage.local.set(mapped);
  } catch {
    // Quota errors are surfaced by the caller when it matters.
  }
}

// Strict variant for actions that must not close tabs unless the write
// succeeded. Returns true only when browser.storage.local.set resolved.
export async function setStoredChecked(values) {
  try {
    const incognito = await storageContext();
    const mapped = {};
    for (const [key, value] of Object.entries(values || {})) {
      mapped[storedKey(key, incognito)] = value;
    }
    await browser.storage.local.set(mapped);
    return true;
  } catch {
    return false;
  }
}
