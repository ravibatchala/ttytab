// Tab debt: what counts as stale, what counts as a duplicate, and the live
// footer counts. Pure helpers first, browser glue at the bottom.

import { getState, setState, showToast, hideToast } from './state.js';
import { writeCache, getStored, setStored } from './storage.js';
import { registerKey } from './keys.js';
import { registerCommand } from './palette.js';
import { pruneSwept, refreshContinue } from './sessions.js';

const UNDO_WINDOW = 10000;
let pendingUndo = null;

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

// /discard unloads the same stale set, skipping tabs that are already
// discarded (unloaded) so the count only includes tabs that actually change.
export function discardableTabs(tabs, options = {}) {
  return staleTabs(tabs, options).filter((t) => !t.discarded);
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

// Footer debt parts: stale and dupes when either is non-zero, otherwise one
// dim "all clear" in their place.
export function debtFooterParts(counts = {}) {
  const stale = Math.max(0, Number.isFinite(counts.stale) ? counts.stale : 0);
  const dupes = Math.max(0, Number.isFinite(counts.dupes) ? counts.dupes : 0);
  if (stale === 0 && dupes === 0) return [{ kind: 'clear', text: 'all clear' }];
  return [
    { kind: 'count', value: stale, label: 'stale' },
    { kind: 'count', value: dupes, label: 'dupes' }
  ];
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

// --- sweep, duplicates and undo -------------------------------------------

export function armUndo(run, duration = UNDO_WINDOW) {
  if (pendingUndo) clearTimeout(pendingUndo.timer);
  const entry = { run, timer: null };
  entry.timer = setTimeout(() => {
    if (pendingUndo === entry) pendingUndo = null;
  }, duration);
  pendingUndo = entry;
}

export function hasPendingUndo() {
  return Boolean(pendingUndo);
}

export async function undoLast() {
  if (!pendingUndo) {
    showToast('nothing to undo', { duration: 2000 });
    return false;
  }
  const entry = pendingUndo;
  pendingUndo = null;
  clearTimeout(entry.timer);
  hideToast();
  try {
    await entry.run();
  } catch {
    // best effort
  }
  await refreshCounts();
  await refreshContinue();
  return true;
}

// containers.js plugs in here so undo can put swept tabs back in their
// original containers when the cookies permission is on.
let recreateContainerResolver = null;

export function setRecreateContainerResolver(fn) {
  recreateContainerResolver = typeof fn === 'function' ? fn : null;
}

async function recreateTabs(tabs, { activeFirst = false } = {}) {
  for (let i = 0; i < tabs.length; i++) {
    const tab = tabs[i];
    if (!tab || !tab.url) continue;
    const active = activeFirst && i === 0;
    let cookieStoreId = null;
    try {
      cookieStoreId = recreateContainerResolver ? recreateContainerResolver(tab.cookieStoreId) : null;
    } catch {
      cookieStoreId = null;
    }
    if (cookieStoreId) {
      try {
        await browser.tabs.create({ url: tab.url, active, cookieStoreId });
        continue;
      } catch {
        // fall back to the default container
      }
    }
    try {
      await browser.tabs.create({ url: tab.url, active });
    } catch {
      // Skip tabs that can no longer be opened.
    }
  }
}

async function saveSweptRecord(record) {
  const cfg = getState().config || {};
  const stored = await getStored('swept');
  const list = Array.isArray(stored.swept) ? stored.swept : [];
  const next = pruneSwept(
    [record, ...list],
    Date.now(),
    Number.isFinite(cfg.sweptMax) ? cfg.sweptMax : 20,
    Number.isFinite(cfg.sweptRetentionDays) ? cfg.sweptRetentionDays : 30
  );
  await setStored({ swept: next });
}

export async function sweepStale() {
  const cfg = getState().config || {};
  const ctx = await currentTabContext();
  const windowId = ctx.windowId ?? currentWindowId;
  const scope = cfg.tabScope === 'all' ? 'all' : 'window';
  let tabs = [];
  try {
    tabs = (await browser.tabs.query({})) || [];
  } catch {
    tabs = [];
  }

  const stale = staleTabs(tabs, {
    now: Date.now(),
    staleDays: Number.isFinite(cfg.staleDays) ? cfg.staleDays : 3,
    scope,
    windowId
  });

  if (!stale.length) {
    showToast('nothing stale');
    return 0;
  }

  const now = Date.now();
  const record = {
    id: `swept-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
    savedAt: now,
    lastTouchedAt: now,
    tabs: stale.map((t) => ({
      url: t.url,
      title: t.title || '',
      favIconUrl: t.favIconUrl,
      cookieStoreId: t.cookieStoreId
    }))
  };

  await saveSweptRecord(record);
  try {
    await browser.tabs.remove(stale.map((t) => t.id));
  } catch {
    // Some tabs may already be gone.
  }

  armUndo(async () => {
    await recreateTabs(record.tabs);
    const stored = await getStored('swept');
    const list = Array.isArray(stored.swept) ? stored.swept : [];
    await setStored({ swept: list.filter((s) => s && s.id !== record.id) });
  });

  showToast(`swept ${stale.length} tabs`, { undo: true, duration: UNDO_WINDOW });
  await refreshContinue();
  await refreshCounts();
  return stale.length;
}

export async function closeDuplicates() {
  const cfg = getState().config || {};
  const ctx = await currentTabContext();
  const windowId = ctx.windowId ?? currentWindowId;
  const scope = cfg.tabScope === 'all' ? 'all' : 'window';
  let tabs = [];
  try {
    tabs = (await browser.tabs.query({})) || [];
  } catch {
    tabs = [];
  }

  const toClose = [];
  for (const group of duplicateGroups(tabs, { scope, windowId })) {
    const { close } = pickDuplicateClose(group);
    for (const t of close) toClose.push(t);
  }

  if (!toClose.length) {
    showToast('no duplicates');
    return 0;
  }

  const closedTabs = toClose.map((t) => ({ url: t.url, cookieStoreId: t.cookieStoreId }));
  try {
    await browser.tabs.remove(toClose.map((t) => t.id));
  } catch {
    // Some tabs may already be gone.
  }

  armUndo(async () => {
    await recreateTabs(closedTabs);
  });

  showToast(`closed ${toClose.length} ${toClose.length === 1 ? 'duplicate' : 'duplicates'}`, {
    undo: true,
    duration: UNDO_WINDOW
  });
  await refreshCounts();
  return toClose.length;
}

// Unload stale tabs from memory without closing them. No undo: the tabs stay
// in the tab strip and reload on their next visit.
export async function discardStale() {
  const cfg = getState().config || {};
  const ctx = await currentTabContext();
  const windowId = ctx.windowId ?? currentWindowId;
  const scope = cfg.tabScope === 'all' ? 'all' : 'window';
  let tabs = [];
  try {
    tabs = (await browser.tabs.query({})) || [];
  } catch {
    tabs = [];
  }

  const discardable = discardableTabs(tabs, {
    now: Date.now(),
    staleDays: Number.isFinite(cfg.staleDays) ? cfg.staleDays : 3,
    scope,
    windowId
  });

  if (!discardable.length) {
    showToast('nothing to unload');
    return 0;
  }

  let unloaded = 0;
  for (const tab of discardable) {
    try {
      await browser.tabs.discard(tab.id);
      unloaded++;
    } catch {
      // The tab may have become active or closed in the meantime.
    }
  }
  if (!unloaded) {
    showToast('nothing to unload');
    return 0;
  }
  showToast(`unloaded ${unloaded} tabs`);
  await refreshCounts();
  return unloaded;
}

export function initTabDebtKeys() {
  registerKey({
    id: 'sweep',
    key: 's',
    display: 's',
    label: 'Sweep stale tabs',
    group: 'Tabs',
    mode: 'normal',
    run: () => sweepStale()
  });
  registerKey({
    id: 'undo',
    key: 'u',
    display: 'u',
    label: 'Undo the last sweep, duplicate close or read-later drop',
    group: 'Tabs',
    mode: 'normal',
    run: () => undoLast()
  });
  registerCommand({
    name: 'sweep',
    usage: '/sweep',
    description: 'Close stale tabs into a reversible session',
    run: () => sweepStale()
  });
  registerCommand({
    name: 'dupe',
    usage: '/dupe',
    description: 'Close duplicate tabs, keeping one per group',
    run: () => closeDuplicates()
  });
  registerCommand({
    name: 'discard',
    usage: '/discard',
    description: 'Unload stale tabs without closing them',
    run: () => discardStale()
  });
  registerKey({
    id: 'cmd-discard',
    display: '/discard',
    label: 'Unload stale tabs without closing them',
    group: 'Slash commands',
    mode: 'command'
  });
}

export async function initTabDebt() {
  currentWindowId = (await currentTabContext()).windowId;
  initTabDebtKeys();
  for (const evt of ['onCreated', 'onRemoved', 'onUpdated', 'onActivated']) {
    try {
      browser.tabs[evt].addListener(scheduleRefresh);
    } catch {
      // ignore missing event
    }
  }
  await refreshCounts();
}
