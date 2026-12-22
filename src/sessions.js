// Continue row: recently closed windows and swept sessions. Merging and
// formatting are pure; restoring talks to the sessions API.

import { getState, setState } from './state.js';
import { registerKey } from './keys.js';
import { getStored, setStored, writeCache } from './storage.js';
import { formatWake, reviewDaysFor } from './readlater-core.js';

const DAY = 86400000;

export function relativeTime(timestamp, now = Date.now()) {
  if (!timestamp) return '';
  const diff = Math.max(0, now - timestamp);
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 2 * DAY) return 'yesterday';
  return `${Math.floor(diff / DAY)}d ago`;
}

export function truncateTitle(title, max = 40) {
  const t = String(title ?? '').trim() || 'untitled';
  if (t.length <= max) return t;
  return `${t.slice(0, max - 1).trimEnd()}\u2026`;
}

export function slotTitle(tabs) {
  const first = tabs[0] || {};
  const base = truncateTitle(first.title || first.url || 'untitled');
  const more = tabs.length - 1;
  return more > 0 ? `${base} + ${more} more` : base;
}

const OWN_ABOUT_URLS = new Set(['about:newtab', 'about:home', 'about:blank']);

function stripQueryHash(url) {
  return String(url).split('#')[0].split('?')[0];
}

// The page's own new tab and Firefox's built-in new tab URLs never count as
// real tabs in Continue. The extension URL is passed in from the runtime, with
// a path fallback so pure tests and older cache entries behave the same.
export function isOwnPageUrl(url, extensionUrl = '') {
  if (typeof url !== 'string' || !url) return false;
  const clean = stripQueryHash(url);
  if (OWN_ABOUT_URLS.has(clean)) return true;
  if (extensionUrl && clean === stripQueryHash(extensionUrl)) return true;
  return clean.startsWith('moz-extension://') && clean.endsWith('/newtab/newtab.html');
}

function withoutOwnPages(tabs, extensionUrl) {
  if (!Array.isArray(tabs)) return [];
  return tabs.filter((t) => t && !isOwnPageUrl(t.url, extensionUrl));
}

function runtimeNewTabUrl() {
  try {
    return browser.runtime.getURL('newtab/newtab.html');
  } catch {
    return '';
  }
}

export function pruneSwept(list, now = Date.now(), max = 20, retentionDays = 30) {
  if (!Array.isArray(list)) return [];
  const cutoff = now - retentionDays * DAY;
  return list
    .filter((s) => s && typeof s.id === 'string' && Array.isArray(s.tabs) && typeof s.createdAt === 'number')
    .filter((s) => s.createdAt >= cutoff)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, Math.max(1, max))
    .map((s) => {
      const out = {
        id: s.id,
        createdAt: s.createdAt,
        tabs: s.tabs.map((t) => ({
          url: String(t.url || ''),
          title: String(t.title || ''),
          favIconUrl: t.favIconUrl || undefined,
          cookieStoreId: t.cookieStoreId || undefined
        }))
      };
      // Read-later lifecycle fields (added in v2) survive pruning.
      for (const key of ['savedAt', 'lastTouchedAt', 'snoozedUntil']) {
        if (Number.isFinite(s[key]) && s[key] > 0) out[key] = s[key];
      }
      return out;
    });
}

function sanitizeTabs(tabs) {
  return (tabs || []).map((t) => ({
    url: String(t.url || ''),
    title: String(t.title || ''),
    favIconUrl: t.favIconUrl || undefined,
    cookieStoreId: t.cookieStoreId || undefined
  }));
}

function decorateSlot(candidate, now) {
  const tabs = sanitizeTabs(candidate.tabs);
  const n = tabs.length;
  const rel = relativeTime(candidate.time, now);
  if (candidate.kind === 'swept') {
    return {
      kind: 'swept',
      id: candidate.id,
      time: candidate.time,
      tabs,
      title: `swept \u00b7 ${n} stale tabs`,
      meta: `${n} tabs \u00b7 swept ${rel}`,
      minor: `swept \u00b7 ${n} stale tabs \u00b7 ${rel}`,
      action: 'restore'
    };
  }
  if (candidate.kind === 'snoozed') {
    const wake = formatWake(candidate.until, now);
    const isSwept = candidate.sourceKind === 'swept';
    const base = isSwept ? `${n} stale ${n === 1 ? 'tab' : 'tabs'}` : slotTitle(tabs);
    const title = `snoozed \u00b7 ${base}`;
    const minor = isSwept ? `${title} \u00b7 until ${wake}` : `${truncateTitle(title)} \u00b7 until ${wake}`;
    return {
      kind: 'snoozed',
      id: candidate.id,
      sourceKind: candidate.sourceKind,
      time: candidate.time,
      until: candidate.until,
      tabs,
      title,
      meta: `snoozed until ${wake}`,
      minor,
      action: isSwept ? 'restore' : 'open'
    };
  }
  const title = slotTitle(tabs);
  return {
    kind: 'closed',
    sessionId: candidate.id,
    time: candidate.time,
    tabs,
    title,
    meta: `${n} ${n === 1 ? 'tab' : 'tabs'} \u00b7 closed ${rel}`,
    minor: title,
    action: 'restore all'
  };
}

// recentClosed comes straight from sessions.getRecentlyClosed; swept from storage.
export function buildContinue(recentClosed = [], swept = [], now = Date.now(), limit = 3, options = {}) {
  const extensionUrl = typeof options === 'string' ? options : options?.extensionUrl || '';
  const multi = [];
  const singles = [];

  for (const s of recentClosed) {
    if (!s) continue;
    const time = s.lastModified || now;
    // Firefox exposes the restore handle as sessionId on the window or tab;
    // older fixtures and Chrome-style data carry it as a top-level id.
    if (s.window && Array.isArray(s.window.tabs)) {
      const tabs = withoutOwnPages(s.window.tabs, extensionUrl);
      if (!tabs.length) continue;
      const sessionId = s.window.sessionId || s.id;
      if (!sessionId) continue;
      const candidate = { kind: 'closed', id: String(sessionId), tabs, time };
      if (tabs.length >= 2) multi.push(candidate);
      else singles.push(candidate);
    } else if (s.tab) {
      const tabs = withoutOwnPages([s.tab], extensionUrl);
      if (!tabs.length) continue;
      const sessionId = s.tab.sessionId || s.id;
      if (!sessionId) continue;
      singles.push({ kind: 'closed', id: String(sessionId), tabs, time });
    }
  }

  // Prefer closed windows; only fall back to single tabs when there are few.
  const candidates = [...multi];
  if (multi.length < 3) candidates.push(...singles);
  for (const s of swept) {
    if (!s || !Array.isArray(s.tabs)) continue;
    const tabs = withoutOwnPages(s.tabs, extensionUrl);
    if (!tabs.length) continue;
    // A snooze marker in the past means the snooze is due: the item wakes up
    // and shows here as a "snoozed · …" reminder until it is opened or kept.
    // While the snooze is still in the future the session stays hidden.
    const until = Number.isFinite(s.snoozedUntil) ? s.snoozedUntil : 0;
    if (until > 0) {
      if (until <= now) {
        candidates.push({ kind: 'snoozed', sourceKind: 'swept', id: s.id, tabs, time: until, until });
      }
      continue;
    }
    candidates.push({ kind: 'swept', id: s.id, tabs, time: s.createdAt || 0 });
  }
  // Saved pages wake up the same way once their snooze time has passed.
  for (const page of Array.isArray(options.savedPages) ? options.savedPages : []) {
    if (!page || typeof page.url !== 'string' || !page.url) continue;
    const until = Number.isFinite(page.snoozedUntil) ? page.snoozedUntil : 0;
    if (!(until > 0 && until <= now)) continue;
    candidates.push({
      kind: 'snoozed',
      sourceKind: 'page',
      id: page.id,
      tabs: [{ url: page.url, title: page.title || page.url }],
      time: until,
      until
    });
  }

  candidates.sort((a, b) => b.time - a.time);
  return candidates.slice(0, Math.max(0, limit)).map((c) => decorateSlot(c, now));
}

// --- browser glue ---------------------------------------------------------

function configLimits() {
  const cfg = getState().config || {};
  return {
    max: Number.isFinite(cfg.sweptMax) ? cfg.sweptMax : 20,
    retentionDays: Number.isFinite(cfg.sweptRetentionDays) ? cfg.sweptRetentionDays : 30
  };
}

export async function loadSwept() {
  const { max, retentionDays } = configLimits();
  const stored = await getStored('swept');
  return pruneSwept(stored.swept || [], Date.now(), max, retentionDays);
}

export async function refreshContinue() {
  let recent = [];
  try {
    recent = (await browser.sessions.getRecentlyClosed({ maxResults: 25 })) || [];
  } catch {
    recent = [];
  }
  const swept = await loadSwept();
  const st = getState();
  const slots = buildContinue(recent, swept, Date.now(), 3, {
    extensionUrl: runtimeNewTabUrl(),
    savedPages: Array.isArray(st.savedPages) ? st.savedPages : [],
    reviewDays: reviewDaysFor(st.config)
  });
  setState({ continueSlots: slots, swept });
  // Only the display fields are cached; tab lists stay in storage.local.
  writeCache({
    continueSlots: slots.map((s) => ({
      kind: s.kind,
      id: s.id,
      sessionId: s.sessionId,
      sourceKind: s.sourceKind,
      title: s.title,
      meta: s.meta,
      minor: s.minor,
      action: s.action
    }))
  });
}

// containers.js plugs in here: returns a cookieStoreId when swept tabs should
// return to their original containers, otherwise null.
let sweptContainerResolver = null;

export function setSweptContainerResolver(fn) {
  sweptContainerResolver = typeof fn === 'function' ? fn : null;
}

function restoredContainer(cookieStoreId) {
  try {
    return sweptContainerResolver ? sweptContainerResolver(cookieStoreId) || null : null;
  } catch {
    return null;
  }
}

export async function restoreSwept(id, { keepRecord = false } = {}) {
  const stored = await getStored('swept');
  const list = Array.isArray(stored.swept) ? stored.swept : [];
  const record = list.find((s) => s && s.id === id);
  if (!record) {
    await refreshContinue();
    return;
  }
  const tabs = record.tabs.filter((t) => t && t.url);
  for (let i = 0; i < tabs.length; i++) {
    const active = i === 0;
    const cookieStoreId = restoredContainer(tabs[i].cookieStoreId);
    if (cookieStoreId) {
      try {
        await browser.tabs.create({ url: tabs[i].url, active, cookieStoreId });
        continue;
      } catch {
        // Without the cookies permission or a live container, fall through to
        // the default container.
      }
    }
    try {
      await browser.tabs.create({ url: tabs[i].url, active });
    } catch {
      // Skip tabs that can no longer be opened.
    }
  }
  // keepAfterOpening keeps the read-later record for another review period;
  // the default drops it from the swept list once the tabs are back.
  if (!keepRecord) {
    await setStored({ swept: list.filter((s) => s && s.id !== id) });
  }
  await refreshContinue();
}

// readlater.js plugs in here to wake and open/restore a snoozed Continue card
// without sessions.js importing the read-later module.
let snoozedRestorer = null;

export function setSnoozedRestorer(fn) {
  snoozedRestorer = typeof fn === 'function' ? fn : null;
}

export async function restoreSlot(index) {
  const slot = getState().continueSlots[index];
  if (!slot) return;
  if (slot.kind === 'snoozed') {
    if (snoozedRestorer) {
      try {
        await snoozedRestorer(slot);
      } catch {
        // Item vanished or storage hiccup: refresh below.
      }
    }
    await refreshContinue();
    return;
  }
  if (slot.kind === 'closed') {
    if (!slot.sessionId) return; // painted from cache, not hydrated yet
    try {
      await browser.sessions.restore(slot.sessionId);
    } catch {
      // Session is gone; the list refreshes below.
    }
    await refreshContinue();
    return;
  }
  if (slot.kind === 'swept') {
    await restoreSwept(slot.id);
  }
}

export function sessionKeymapEntries() {
  return [0, 1, 2].map((i) => ({
    id: `continue-${i + 1}`,
    key: String(i + 1),
    display: String(i + 1),
    label: `Restore continue slot ${i + 1}`,
    group: 'Continue',
    mode: 'normal',
    run: () => restoreSlot(i)
  }));
}

export async function initSessions() {
  for (const entry of sessionKeymapEntries()) registerKey(entry);

  window.addEventListener('focus', () => {
    if (document.hasFocus()) refreshContinue();
  });

  await refreshContinue();
}
