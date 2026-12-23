// Recent tabs for the empty prompt. Pure selection helpers plus the small
// cache serializer used by the boot path; palette.js owns the live list.

export const DEFAULT_RECENT_TAB_COUNT = 5;
export const MIN_RECENT_TAB_COUNT = 3;
export const MAX_RECENT_TAB_COUNT = 8;

// The page's own tab/window context. Cached per page: a document cannot move
// between normal and private browsing. private flag comes from Tab.incognito
// (Firefox's spanning-mode property) with Window.incognito as a fallback.
let pageContextPromise = null;

async function readPageContext() {
  try {
    const self = await browser.tabs.getCurrent();
    if (self) {
      return {
        tabId: self.id ?? null,
        windowId: self.windowId ?? null,
        incognito: Boolean(self.incognito)
      };
    }
  } catch {
    // Fall through to active-tab / window probes.
  }
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab) {
      return {
        tabId: tab.id ?? null,
        windowId: tab.windowId ?? null,
        incognito: Boolean(tab.incognito)
      };
    }
  } catch {
    // Fall through to window probe.
  }
  try {
    const win = await browser.windows.getCurrent();
    if (win) return { tabId: null, windowId: win.id ?? null, incognito: Boolean(win.incognito) };
  } catch {
    // No browser context (pure tests).
  }
  return { tabId: null, windowId: null, incognito: false };
}

export function currentTabContext() {
  if (!pageContextPromise) pageContextPromise = readPageContext();
  return pageContextPromise;
}

export function isOwnNewTabUrl(url) {
  return (
    typeof url === 'string' &&
    url.startsWith('moz-extension://') &&
    url.includes('/newtab/newtab.html')
  );
}

export function formatTabAge(lastAccessed, now = Date.now()) {
  if (!Number.isFinite(lastAccessed) || lastAccessed <= 0) return '';
  const diff = Math.max(0, now - lastAccessed);
  if (diff < 60000) return 'now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h`;
  const days = Math.floor(diff / 86400000);
  return days >= 99 ? '99d+' : `${days}d`;
}

// Text tags for audible and muted tabs (never music symbols).
export function tabAudioTag(tab) {
  if (!tab) return '';
  const muted = Boolean(tab.mutedInfo ? tab.mutedInfo.muted : tab.muted);
  if (muted) return '[muted]';
  if (tab.audible) return '[snd]';
  return '';
}

// Newest lastAccessed first, tabs in the current window ahead of the rest,
// pinned tabs included, the extension's own new-tab pages and the current tab
// excluded.
export function recentTabs(tabs, { currentWindowId = null, currentTabId = null, limit = DEFAULT_RECENT_TAB_COUNT } = {}) {
  const max = Math.min(MAX_RECENT_TAB_COUNT, Math.max(MIN_RECENT_TAB_COUNT, Math.floor(Number(limit) || DEFAULT_RECENT_TAB_COUNT)));
  const candidates = [];
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    if (!tab || tab.id == null) continue;
    if (currentTabId != null && tab.id === currentTabId) continue;
    if (isOwnNewTabUrl(tab.url)) continue;
    candidates.push(tab);
  }
  candidates.sort((a, b) => {
    const aw = currentWindowId != null && a.windowId === currentWindowId ? 1 : 0;
    const bw = currentWindowId != null && b.windowId === currentWindowId ? 1 : 0;
    if (aw !== bw) return bw - aw;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  return candidates.slice(0, max);
}

// One palette row per tab, in the same shape tabRow produces so selection,
// clicking and Enter all reuse the existing tab-open path.
export function recentRows(tabs, options = {}) {
  const now = options.now ?? Date.now();
  return recentTabs(tabs, options).map((tab) => {
    const age = formatTabAge(tab.lastAccessed, now);
    const domain = domainOfUrl(tab.url);
    return {
      tag: tabAudioTag(tab) || 'tab',
      title: tab.title || tab.url || 'untitled',
      note: [domain, age].filter(Boolean).join(' \u00b7 '),
      positions: [],
      kind: 'tab',
      payload: {
        id: tab.id,
        windowId: tab.windowId,
        url: tab.url,
        title: tab.title || ''
      }
    };
  });
}

function domainOfUrl(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Trim a tab down to what the cache needs; localStorage is user-writable so
// readCacheEntries validates every field again.
export function serializeRecents(tabs) {
  return (Array.isArray(tabs) ? tabs : [])
    .filter((t) => t && typeof t === 'object' && t.id != null)
    .map((t) => ({
      id: t.id,
      windowId: t.windowId ?? null,
      title: typeof t.title === 'string' ? t.title : '',
      url: typeof t.url === 'string' ? t.url : '',
      lastAccessed: Number.isFinite(t.lastAccessed) ? t.lastAccessed : 0,
      pinned: Boolean(t.pinned),
      audible: Boolean(t.audible),
      muted: Boolean(t.mutedInfo ? t.mutedInfo.muted : t.muted)
    }));
}

export function readCacheEntries(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (t) =>
        t &&
        typeof t === 'object' &&
        t.id != null &&
        (typeof t.id === 'number' || typeof t.id === 'string') &&
        typeof t.url === 'string' &&
        t.url.length > 0 &&
        !isOwnNewTabUrl(t.url)
    )
    .map((t) => ({
      id: t.id,
      windowId: t.windowId ?? null,
      title: typeof t.title === 'string' ? t.title.slice(0, 500) : '',
      url: t.url.slice(0, 4096),
      lastAccessed: Number.isFinite(t.lastAccessed) ? t.lastAccessed : 0,
      pinned: Boolean(t.pinned),
      audible: Boolean(t.audible),
      muted: Boolean(t.mutedInfo ? t.mutedInfo.muted : t.muted)
    }));
}
