// Synchronous render cache (localStorage) plus async storage.local helpers.

const CACHE_KEY = 'newtab.cache.v1';
const HINT_KEY = 'newtab.hint.v1';
const HINT_STATE_KEY = 'newtab.hints.v1';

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
    // ignore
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
