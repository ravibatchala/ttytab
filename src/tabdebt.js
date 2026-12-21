// Tab debt: what counts as stale, what counts as a duplicate, and the live
// footer counts. Pure helpers first, browser glue at the bottom.

import { getState, setState } from './state.js';
import { writeCache } from './storage.js';

const DAY = 86400000;

export function isNewTabPage(tabOrUrl) {
  const url = typeof tabOrUrl === 'string' ? tabOrUrl : tabOrUrl?.url || '';
  if (url === 'about:newtab' || url === 'about:home' || url === 'about:blank') return true;
  return url.startsWith('moz-extension://') && url.includes('/newtab/newtab.html');
}

// Strip hash, tracking params and trailing slashes so copies collapse.
export function normalizeUrl(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  let u;
  try {
    u = new URL(input);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    u.hash = '';
    return u.href;
  }
  u.hash = '';
  for (const key of [...u.searchParams.keys()]) {
    const k = key.toLowerCase();
    if (k.startsWith('utm_') || k === 'fbclid' || k === 'gclid') u.searchParams.delete(key);
  }
  const path = u.pathname.replace(/\/+$/, '');
  const query = u.searchParams.toString();
  return `${u.protocol}//${u.host}${path}${query ? `?${query}` : ''}`;
}

export function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

export function inScope(tab, { scope = 'window', windowId = null } = {}) {
  if (scope === 'window' && windowId != null) return tab.windowId === windowId;
  return true;
}

export function staleTabs(tabs, { now = Date.now(), staleDays = 3, scope = 'window', windowId = null } = {}) {
  if (!Array.isArray(tabs)) return [];
  const cutoff = now - staleDays * DAY;
  return tabs.filter((t) => {
    if (!t || isNewTabPage(t)) return false;
    if (t.active || t.pinned || t.audible) return false;
    if (!inScope(t, { scope, windowId })) return false;
    if (typeof t.lastAccessed !== 'number') return false;
    return t.lastAccessed < cutoff;
  });
}

export function duplicateGroups(tabs, { scope = 'window', windowId = null } = {}) {
  if (!Array.isArray(tabs)) return [];
  const groups = new Map();
  for (const t of tabs) {
    if (!t || isNewTabPage(t) || !isHttpUrl(t.url)) continue;
    if (!inScope(t, { scope, windowId })) continue;
    const key = normalizeUrl(t.url);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

// Keep the pinned copy, otherwise the most recently accessed one. Never
// propose closing pinned, active or audible tabs.
export function pickDuplicateClose(group) {
  const sorted = [...group].sort((a, b) => {
    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  const keep = sorted[0];
  const close = sorted.slice(1).filter((t) => !t.pinned && !t.active && !t.audible);
  return { keep, close };
}

export function counts(tabs, { now = Date.now(), staleDays = 3, scope = 'window', windowId = null } = {}) {
  const scoped = Array.isArray(tabs) ? tabs.filter((t) => t && inScope(t, { scope, windowId })) : [];
  const real = scoped.filter((t) => !isNewTabPage(t));
  const stale = staleTabs(tabs, { now, staleDays, scope, windowId }).length;
  const dupes = duplicateGroups(tabs, { scope, windowId }).reduce((sum, g) => sum + g.length - 1, 0);
  return { tabs: real.length, stale, dupes };
}

// --- browser glue ---------------------------------------------------------

let currentWindowId = null;
let throttleTimer = null;

export async function currentTabContext() {
  try {
    const self = await browser.tabs.getCurrent();
    if (self) return { tabId: self.id, windowId: self.windowId };
  } catch {
    // fall through
  }
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    if (tab) return { tabId: tab.id, windowId: tab.windowId };
  } catch {
    // ignore
  }
  return { tabId: null, windowId: null };
}

export async function refreshCounts() {
  const cfg = getState().config || {};
  let tabs = [];
  try {
    tabs = (await browser.tabs.query({})) || [];
  } catch {
    tabs = [];
  }
  if (currentWindowId == null) {
    currentWindowId = (await currentTabContext()).windowId;
  }
  const c = counts(tabs, {
    now: Date.now(),
    staleDays: Number.isFinite(cfg.staleDays) ? cfg.staleDays : 3,
    scope: cfg.tabScope === 'all' ? 'all' : 'window',
    windowId: currentWindowId
  });
  setState({ counts: c });
  writeCache({ counts: c });
  return c;
}

function scheduleRefresh() {
  if (throttleTimer) return;
  throttleTimer = setTimeout(() => {
    throttleTimer = null;
    refreshCounts();
  }, 250);
}

export async function initTabDebt() {
  currentWindowId = (await currentTabContext()).windowId;
  for (const evt of ['onCreated', 'onRemoved', 'onUpdated', 'onActivated']) {
    try {
      browser.tabs[evt].addListener(scheduleRefresh);
    } catch {
      // ignore missing event
    }
  }
  await refreshCounts();
}
