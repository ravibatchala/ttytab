// Continue row: recently closed windows and swept sessions. Merging and
// formatting are pure; restoring talks to the sessions API.

import { getState, setState, showToast } from './state.js';
import { registerKey } from './keys.js';
import { getStored, setStored, writeCache } from './storage.js';
import { armUndo } from './undo.js';
import { registerCommand, setNamedSessionRestorer } from './palette.js';
import { formatWake, reviewDaysFor } from './readlater-core.js';
import { filterClosedSessionsByContext, tabInContext, normalizeUrl } from './ranking.js';
import { currentTabContext } from './recents.js';

const DAY = 86400000;
export const MAX_NAMED_SESSIONS = 50;
export const CONTINUE_SLOTS = [1, 2, 3];

export function formatParkedTitle(now = Date.now()) {
  const d = new Date(now);
  const pad = (n) => String(n).padStart(2, '0');
  return `parked \u00b7 ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function makeNamedSession({ name, origin = 'save', tabs = [], now = Date.now(), id = null } = {}) {
  const cleanName = String(name ?? '').trim();
  if (!cleanName) return null;
  const cleanTabs = (Array.isArray(tabs) ? tabs : [])
    .filter((t) => t && typeof t.url === 'string' && t.url)
    .map((t) => ({
      url: t.url,
      title: String(t.title || ''),
      ...(t.favIconUrl ? { favIconUrl: t.favIconUrl } : {})
    }));
  if (!cleanTabs.length) return null;
  return {
    id: id || `named-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    origin: origin === 'park' ? 'park' : 'save',
    createdAt: now,
    savedAt: now,
    lastTouchedAt: now,
    tabs: cleanTabs
  };
}

export function normalizeNamedSession(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null;
  const name = raw.name.trim();
  if (!name || !Array.isArray(raw.tabs)) return null;
  const tabs = raw.tabs
    .filter((t) => t && typeof t.url === 'string' && t.url)
    .map((t) => ({
      url: t.url,
      title: String(t.title || ''),
      ...(t.favIconUrl ? { favIconUrl: t.favIconUrl } : {})
    }));
  if (!tabs.length) return null;
  const now = Date.now();
  const pinnedSlot = Number.isInteger(raw.pinnedSlot) && CONTINUE_SLOTS.includes(raw.pinnedSlot) ? raw.pinnedSlot : 0;
  const lastRestoredAt = Number.isFinite(raw.lastRestoredAt) && raw.lastRestoredAt > 0 ? raw.lastRestoredAt : 0;
  return {
    id: raw.id,
    name,
    origin: raw.origin === 'park' ? 'park' : 'save',
    createdAt: Number.isFinite(raw.createdAt) && raw.createdAt > 0 ? raw.createdAt : now,
    savedAt: Number.isFinite(raw.savedAt) && raw.savedAt > 0 ? raw.savedAt : now,
    lastTouchedAt: Number.isFinite(raw.lastTouchedAt) && raw.lastTouchedAt > 0 ? raw.lastTouchedAt : now,
    ...(lastRestoredAt ? { lastRestoredAt } : {}),
    ...(pinnedSlot ? { pinnedSlot } : {}),
    tabs
  };
}

// A pure slot assignment: one named session per Continue slot 1..3. Pinning a
// session to an occupied slot replaces that slot's previous owner; slot 0
// clears the pin. Returns the new list plus a small summary for the toast.
export function setNamedPinSlot(list, id, slot) {
  const items = Array.isArray(list) ? list : [];
  const target = items.find((s) => s && s.id === id);
  if (!target) return { list: items, changed: false };
  const nextSlot = Number.isInteger(slot) && CONTINUE_SLOTS.includes(slot) ? slot : 0;
  const current = target.pinnedSlot || 0;
  if (current === nextSlot) {
    return { list: items, changed: false, name: target.name, slot: nextSlot, replaced: null };
  }
  const replaced = nextSlot ? items.find((s) => s && s.id !== id && s.pinnedSlot === nextSlot) : null;
  const next = items.map((s) => {
    if (!s) return s;
    if (s.id === id) {
      if (!nextSlot) {
        const { pinnedSlot: _pinnedSlot, ...rest } = s;
        return rest;
      }
      return { ...s, pinnedSlot: nextSlot };
    }
    if (nextSlot && s.pinnedSlot === nextSlot) {
      const { pinnedSlot: _pinnedSlot, ...rest } = s;
      return rest;
    }
    return s;
  });
  return {
    list: next,
    changed: true,
    name: target.name,
    slot: nextSlot,
    replaced: replaced ? replaced.name : null
  };
}

export async function loadNamedSessions() {
  const stored = await getStored('namedSessions');
  const list = Array.isArray(stored.namedSessions) ? stored.namedSessions : [];
  const parsed = [];
  const used = new Set();
  for (const raw of list) {
    const session = normalizeNamedSession(raw);
    if (!session) continue;
    if (session.pinnedSlot) used.add(session.pinnedSlot);
    // Migrate the interim boolean pin from pre-release builds to the first
    // free fixed slot; a collision simply leaves the later record unpinned.
    parsed.push({ session, legacyPinned: Boolean(raw && raw.pinned && !session.pinnedSlot) });
  }
  for (const entry of parsed) {
    if (!entry.legacyPinned) continue;
    const free = CONTINUE_SLOTS.find((n) => !used.has(n));
    if (!free) continue;
    entry.session.pinnedSlot = free;
    used.add(free);
  }
  return parsed.map((entry) => entry.session);
}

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
          favIconUrl: t.favIconUrl || undefined
        }))
      };
      // Read-later lifecycle fields (added in v2) survive pruning.
      for (const key of ['savedAt', 'lastTouchedAt', 'snoozedUntil']) {
        if (Number.isFinite(s[key]) && s[key] > 0) out[key] = s[key];
      }
      if (typeof s.title === 'string' && s.title) out.title = s.title;
      return out;
    });
}

function sanitizeTabs(tabs) {
  return (tabs || []).map((t) => ({
    url: String(t.url || ''),
    title: String(t.title || ''),
    favIconUrl: t.favIconUrl || undefined
  }));
}

function decorateSlot(candidate, now) {
  const tabs = sanitizeTabs(candidate.tabs);
  const n = tabs.length;
  const rel = relativeTime(candidate.time, now);
  if (candidate.kind === 'swept') {
    const tabWord = `${n} stale ${n === 1 ? 'tab' : 'tabs'}`;
    if (candidate.title) {
      return {
        kind: 'swept',
        id: candidate.id,
        time: candidate.time,
        tabs,
        title: candidate.title,
        meta: `${n} ${n === 1 ? 'tab' : 'tabs'} \u00b7 ${rel}`,
        minor: `${candidate.title} \u00b7 ${rel}`,
        action: 'restore',
        tag: 'swept'
      };
    }
    return {
      kind: 'swept',
      id: candidate.id,
      time: candidate.time,
      tabs,
      title: `swept \u00b7 ${tabWord}`,
      meta: `${tabWord} \u00b7 swept ${rel}`,
      minor: `swept \u00b7 ${tabWord} \u00b7 ${rel}`,
      action: 'restore',
      tag: 'swept'
    };
  }
  if (candidate.kind === 'named') {
    return {
      kind: 'named',
      id: candidate.id,
      time: candidate.time,
      tabs,
      ...(candidate.pinnedSlot ? { pinnedSlot: candidate.pinnedSlot } : {}),
      title: candidate.title,
      meta: `${n} ${n === 1 ? 'tab' : 'tabs'} \u00b7 ${rel}`,
      minor: `${candidate.title} \u00b7 ${rel}`,
      action: 'restore all',
      tag: candidate.origin === 'park' ? 'parked' : 'saved'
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
      action: isSwept ? 'restore' : 'open',
      tag: 'snoozed'
    };
  }
  const title = slotTitle(tabs);
  return {
    kind: 'closed',
    sessionId: candidate.id,
    time: candidate.time,
    tabs,
    title,
    meta: `${n} ${n === 1 ? 'tab' : 'tabs'} \u00b7 ${rel}`,
    minor: title,
    action: 'restore all',
    tag: 'closed'
  };
}

const CONTINUE_DISMISS_RETENTION_MS = 30 * DAY;
const CONTINUE_DISMISS_MAX = 100;

// Locally dismissed Continue rows, newest first, kept for 30 days / max 100.
// Keys are `closed:<sessionId>`, `swept:<id>` or `named:<id>`. Closed entries
// are only hidden here; Firefox's own recently-closed menu is untouched.
export function pruneContinueDismissed(list, now = Date.now()) {
  const cutoff = now - CONTINUE_DISMISS_RETENTION_MS;
  const entries = (Array.isArray(list) ? list : [])
    .filter(
      (entry) =>
        entry &&
        typeof entry.key === 'string' &&
        entry.key &&
        Number.isFinite(entry.at) &&
        entry.at > 0 &&
        entry.at >= cutoff
    )
    .sort((a, b) => b.at - a.at);
  const seen = new Set();
  const out = [];
  for (const entry of entries) {
    if (seen.has(entry.key)) continue;
    seen.add(entry.key);
    out.push({ key: entry.key, at: entry.at });
    if (out.length >= CONTINUE_DISMISS_MAX) break;
  }
  return out;
}

// recentClosed comes straight from sessions.getRecentlyClosed; swept from storage.
export function buildContinue(recentClosed = [], swept = [], now = Date.now(), limit = 3, options = {}) {
  const extensionUrl = typeof options === 'string' ? options : options?.extensionUrl || '';
  const dismissedKeys = new Set(
    (Array.isArray(options?.dismissed) ? options.dismissed : [])
      .map((entry) => (typeof entry === 'string' ? entry : entry && entry.key))
      .filter(Boolean)
  );
  const multi = [];
  const singles = [];

  // /park <name> and sweep close tabs via tabs.remove, which Firefox also
  // records as recently closed single tabs. Suppress those own-close entries
  // (URLs match a swept/named-park snapshot within a short window around its
  // creation) so Continue shows the named/swept session instead of tab names.
  const ownClosedUrls = new Map();
  const addOwnClosed = (tabs, at) => {
    if (!Array.isArray(tabs) || !Number.isFinite(at)) return;
    for (const tab of tabs) {
      const norm = normalizeUrl(tab && tab.url);
      if (!norm) continue;
      if (!ownClosedUrls.has(norm)) ownClosedUrls.set(norm, []);
      ownClosedUrls.get(norm).push(at);
    }
  };
  for (const session of Array.isArray(swept) ? swept : []) {
    if (session) addOwnClosed(session.tabs, session.createdAt);
  }
  const namedOption = Array.isArray(options.namedSessions) ? options.namedSessions : [];
  for (const session of namedOption) {
    if (session && session.origin === 'park') addOwnClosed(session.tabs, session.createdAt);
  }
  for (const marker of Array.isArray(options.ownClosed) ? options.ownClosed : []) {
    if (!marker || !Number.isFinite(marker.at) || !Array.isArray(marker.urls)) continue;
    for (const url of marker.urls) {
      if (!ownClosedUrls.has(url)) ownClosedUrls.set(url, []);
      ownClosedUrls.get(url).push(marker.at);
    }
  }
  const isOwnCloseEntry = (tabs, time) => {
    if (!ownClosedUrls.size || !tabs.length) return false;
    return tabs.every((tab) => {
      const times = ownClosedUrls.get(normalizeUrl(tab.url));
      return Boolean(times && times.some((at) => time >= at - 1000 && time <= at + 30000));
    });
  };

  for (const s of recentClosed) {
    if (!s) continue;
    const time = s.lastModified || now;
    // Firefox exposes the restore handle as sessionId on the window or tab;
    // older fixtures and Chrome-style data carry it as a top-level id.
    if (s.window && Array.isArray(s.window.tabs)) {
      const tabs = withoutOwnPages(s.window.tabs, extensionUrl);
      if (!tabs.length) continue;
      if (isOwnCloseEntry(tabs, time)) continue;
      const sessionId = s.window.sessionId || s.id;
      if (!sessionId) continue;
      if (dismissedKeys.has(`closed:${String(sessionId)}`)) continue;
      const candidate = { kind: 'closed', id: String(sessionId), tabs, time };
      if (tabs.length >= 2) multi.push(candidate);
      else singles.push(candidate);
    } else if (s.tab) {
      const tabs = withoutOwnPages([s.tab], extensionUrl);
      if (!tabs.length) continue;
      if (isOwnCloseEntry(tabs, time)) continue;
      const sessionId = s.tab.sessionId || s.id;
      if (!sessionId) continue;
      if (dismissedKeys.has(`closed:${String(sessionId)}`)) continue;
      singles.push({ kind: 'closed', id: String(sessionId), tabs, time });
    }
  }

  // Prefer closed windows; only fall back to single tabs when there are few.
  const candidates = [...multi];
  if (multi.length < 3) candidates.push(...singles);
  for (const s of swept) {
    if (!s || !Array.isArray(s.tabs)) continue;
    if (dismissedKeys.has(`swept:${String(s.id)}`)) continue;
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
    candidates.push({
      kind: 'swept',
      id: s.id,
      tabs,
      time: s.createdAt || 0,
      ...(typeof s.title === 'string' && s.title ? { title: s.title } : {})
    });
  }
  // /park <name> named sessions appear in Continue by recency until the
  // session is reopened once; a pinned named session always reserves its
  // fixed Continue slot 1, 2 or 3. Reopened sessions stay saved in the drawer
  // and palette (lastRestoredAt), as do unpinned /save sessions.
  const pinnedBySlot = new Map();
  for (const s of Array.isArray(options.namedSessions) ? options.namedSessions : []) {
    if (!s || !Array.isArray(s.tabs)) continue;
    if (dismissedKeys.has(`named:${String(s.id)}`)) continue;
    const slot = Number.isInteger(s.pinnedSlot) && CONTINUE_SLOTS.includes(s.pinnedSlot) ? s.pinnedSlot : 0;
    const restored = Number.isFinite(s.lastRestoredAt) && s.lastRestoredAt > 0;
    if (!slot && (s.origin !== 'park' || restored)) continue;
    const tabs = withoutOwnPages(s.tabs, extensionUrl);
    if (!tabs.length) continue;
    const candidate = {
      kind: 'named',
      id: s.id,
      origin: s.origin === 'park' ? 'park' : 'save',
      tabs,
      time: Number.isFinite(s.createdAt) ? s.createdAt : 0,
      title: s.name || 'named session',
      ...(slot ? { pinnedSlot: slot } : {})
    };
    if (slot) {
      if (!pinnedBySlot.has(slot)) pinnedBySlot.set(slot, candidate);
    } else {
      candidates.push(candidate);
    }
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

  // Fixed Continue slots 1..3: a pinned named session owns its slot, and the
  // remaining slots fill in order with the newest other candidates. Each slot
  // carries its real 1-based slot number so gaps never renumber a pin.
  const output = [];
  let next = 0;
  const maxSlot = Math.min(CONTINUE_SLOTS.length, Math.max(0, limit));
  for (let slot = 1; slot <= maxSlot; slot++) {
    const candidate = pinnedBySlot.has(slot) ? pinnedBySlot.get(slot) : next < candidates.length ? candidates[next++] : null;
    if (candidate) output.push({ ...decorateSlot(candidate, now), slot });
  }
  return output;
}

// --- browser glue ---------------------------------------------------------

function configLimits() {
  const cfg = getState().config || {};
  return {
    max: Number.isFinite(cfg.sweptMax) ? cfg.sweptMax : 20,
    retentionDays: Number.isFinite(cfg.sweptRetentionDays) ? cfg.sweptRetentionDays : 30
  };
}

const OWN_CLOSED_RETENTION_MS = 7 * DAY;
const OWN_CLOSED_MAX = 100;

// Batches of tabs the extension itself closed (park/sweep/dupe/undo). Firefox
// also records those tabs in sessions.getRecentlyClosed; URL + close-time
// markers let Continue ignore only entries created by our own close, even
// after reloads, without hiding later manual closes of the same URL.
export async function markOwnClosedTabs(tabs, at = Date.now()) {
  const urls = [
    ...new Set(
      (Array.isArray(tabs) ? tabs : [])
        .map((tab) => normalizeUrl(tab && tab.url))
        .filter(Boolean)
    )
  ];
  if (!urls.length) return false;
  const stored = await getStored('ownClosed');
  const list = Array.isArray(stored.ownClosed) ? stored.ownClosed : [];
  const cutoff = at - OWN_CLOSED_RETENTION_MS;
  const cleaned = list
    .filter((entry) => entry && Number.isFinite(entry.at) && entry.at >= cutoff && Array.isArray(entry.urls))
    .filter((entry) => entry.urls.some((url) => typeof url === 'string' && url))
    .slice(0, OWN_CLOSED_MAX - 1);
  await setStored({ ownClosed: [{ at, urls }, ...cleaned] });
  return true;
}

export async function loadOwnClosed(now = Date.now()) {
  const stored = await getStored('ownClosed');
  const list = Array.isArray(stored.ownClosed) ? stored.ownClosed : [];
  const cutoff = now - OWN_CLOSED_RETENTION_MS;
  return list
    .filter((entry) => entry && Number.isFinite(entry.at) && entry.at >= cutoff && Array.isArray(entry.urls))
    .map((entry) => ({ at: entry.at, urls: entry.urls.filter((url) => typeof url === 'string' && url) }))
    .filter((entry) => entry.urls.length);
}

export async function loadContinueDismissed(now = Date.now()) {
  const stored = await getStored('continueDismissed');
  return pruneContinueDismissed(stored.continueDismissed, now);
}

export async function markContinueDismissed(key, at = Date.now()) {
  if (typeof key !== 'string' || !key) return false;
  const stored = await getStored('continueDismissed');
  const list = Array.isArray(stored.continueDismissed) ? stored.continueDismissed : [];
  await setStored({ continueDismissed: pruneContinueDismissed([{ key, at }, ...list], at) });
  return true;
}

export async function clearContinueDismissed(key) {
  if (typeof key !== 'string' || !key) return false;
  const stored = await getStored('continueDismissed');
  const list = Array.isArray(stored.continueDismissed) ? stored.continueDismissed : [];
  const next = pruneContinueDismissed(list.filter((entry) => entry && entry.key !== key));
  await setStored({ continueDismissed: next });
  return true;
}

export async function loadSwept() {
  const { max, retentionDays } = configLimits();
  const stored = await getStored('swept');
  return pruneSwept(stored.swept || [], Date.now(), max, retentionDays);
}

export async function refreshContinue() {
  const context = await currentTabContext();
  let recent = [];
  try {
    recent = (await browser.sessions.getRecentlyClosed({ maxResults: 25 })) || [];
  } catch {
    recent = [];
  }
  recent = filterClosedSessionsByContext(recent, context.incognito);
  const swept = await loadSwept();
  const namedSessions = await loadNamedSessions();
  const ownClosed = await loadOwnClosed();
  const dismissed = await loadContinueDismissed();
  const st = getState();
  const slots = buildContinue(recent, swept, Date.now(), 3, {
    extensionUrl: runtimeNewTabUrl(),
    savedPages: Array.isArray(st.savedPages) ? st.savedPages : [],
    namedSessions,
    ownClosed,
    dismissed,
    reviewDays: reviewDaysFor(st.config)
  });
  setState({ continueSlots: slots, swept, namedSessions });
  // Only the display fields are cached; tab lists stay in storage.local.
  writeCache({
    continueSlots: slots.map((s) => ({
      kind: s.kind,
      id: s.id,
      sessionId: s.sessionId,
      sourceKind: s.sourceKind,
      slot: s.slot,
      tag: s.tag,
      ...(s.pinnedSlot ? { pinnedSlot: s.pinnedSlot } : {}),
      title: s.title,
      meta: s.meta,
      minor: s.minor,
      action: s.action
    }))
  });
}

export async function restoreSwept(id, { keepRecord = false } = {}) {
  const stored = await getStored('swept');
  const list = Array.isArray(stored.swept) ? stored.swept : [];
  const record = list.find((s) => s && s.id === id);
  if (!record) {
    await refreshContinue();
    return;
  }
  const context = await currentTabContext();
  const tabs = record.tabs.filter((t) => t && t.url);
  const createdIds = [];
  for (let i = 0; i < tabs.length; i++) {
    const active = i === 0;
    const props = { url: tabs[i].url, active };
    if (context.windowId != null) props.windowId = context.windowId;
    try {
      const created = await browser.tabs.create(props);
      if (created && created.id != null) createdIds.push(created.id);
    } catch {
      // Skip tabs that can no longer be opened.
    }
  }
  // keepAfterOpening keeps the read-later record for another review period;
  // the default drops it from the swept list once the tabs are back, with a
  // unified undo that closes the new tabs and puts the session back.
  if (!keepRecord) {
    await setStored({ swept: list.filter((s) => s && s.id !== id) });
    armUndo({
      label: `restored ${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'}`,
      undoFn: async () => {
        await markOwnClosedTabs(tabs);
        for (const tabId of createdIds) {
          try {
            await browser.tabs.remove(tabId);
          } catch {
            // Tab already closed.
          }
        }
        const stored = await getStored('swept');
        const current = Array.isArray(stored.swept) ? stored.swept : [];
        if (!current.some((s) => s && s.id === record.id)) {
          await setStored({ swept: [record, ...current] });
        }
        await refreshContinue();
      }
    });
  }
  await refreshContinue();
}

// Restoring a named session opens its tabs and keeps the session record.
// Reopening records lastRestoredAt so an unpinned /park session leaves
// Continue (it stays in the saved drawer and palette); pinned sessions stay.
export async function restoreNamedSession(id) {
  const list = await loadNamedSessions();
  const record = list.find((s) => s && s.id === id);
  if (!record) {
    await refreshContinue();
    return false;
  }
  const context = await currentTabContext();
  let opened = 0;
  for (let i = 0; i < record.tabs.length; i++) {
    const tab = record.tabs[i];
    const props = { url: tab.url, active: i === 0 };
    if (context.windowId != null) props.windowId = context.windowId;
    try {
      await browser.tabs.create(props);
      opened += 1;
    } catch {
      // Skip tabs that can no longer be opened.
    }
  }
  if (opened > 0) {
    const restoredAt = Date.now();
    try {
      await setStored({
        namedSessions: list.map((s) => (s && s.id === id ? { ...s, lastRestoredAt: restoredAt } : s))
      });
    } catch {
      // The tabs are open even if marking the restored session fails.
    }
  }
  await refreshContinue();
  return true;
}

async function currentWindowTabs() {
  const context = await currentTabContext();
  const windowId = context.windowId;
  let tabs = [];
  try {
    tabs = (await browser.tabs.query({})) || [];
  } catch {
    tabs = [];
  }
  return (Array.isArray(tabs) ? tabs : [])
    .filter((t) => t && tabInContext(t, context.incognito) && (windowId == null || t.windowId === windowId))
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

function parksCandidate(tab) {
  return Boolean(tab && tab.url && !tab.pinned && !isOwnPageUrl(tab.url, runtimeNewTabUrl()));
}

function snapshotTabs(tabs) {
  return tabs.map((t) => ({
    url: t.url,
    title: String(t.title || ''),
    ...(t.favIconUrl ? { favIconUrl: t.favIconUrl } : {})
  }));
}

async function recreateParkedTabs(tabs) {
  const context = await currentTabContext();
  for (const tab of tabs) {
    if (!tab || !tab.url) continue;
    const props = { url: tab.url, active: false };
    if (context.windowId != null) props.windowId = context.windowId;
    try {
      await browser.tabs.create(props);
    } catch {
      // Skip tabs that can no longer be opened.
    }
  }
}

async function removeNamedSessionRecord(id) {
  const list = await loadNamedSessions();
  const next = list.filter((s) => s && s.id !== id);
  if (next.length === list.length) return false;
  await setStored({ namedSessions: next });
  return true;
}

export async function parkTabs(rawName = '') {
  const name = String(rawName ?? '').trim();
  const tabs = await currentWindowTabs();
  const candidates = tabs.filter(parksCandidate);
  if (!candidates.length) {
    showToast('nothing to park');
    return 0;
  }
  const now = Date.now();
  const snapshot = snapshotTabs(candidates);
  let record;
  if (name) {
    const named = await loadNamedSessions();
    if (named.length >= MAX_NAMED_SESSIONS) {
      showToast(`named session limit reached (${MAX_NAMED_SESSIONS})`);
      return 0;
    }
    record = makeNamedSession({ name, origin: 'park', tabs: snapshot, now });
    if (!record) {
      showToast('nothing to park');
      return 0;
    }
    await setStored({ namedSessions: [record, ...named] });
  } else {
    record = {
      id: `swept-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt: now,
      savedAt: now,
      lastTouchedAt: now,
      title: formatParkedTitle(now),
      tabs: snapshot
    };
    const cfg = getState().config || {};
    const stored = await getStored('swept');
    const list = Array.isArray(stored.swept) ? stored.swept : [];
    const next = pruneSwept(
      [record, ...list],
      now,
      Number.isFinite(cfg.sweptMax) ? cfg.sweptMax : 20,
      Number.isFinite(cfg.sweptRetentionDays) ? cfg.sweptRetentionDays : 30
    );
    await setStored({ swept: next });
  }
  await markOwnClosedTabs(candidates);
  try {
    await browser.tabs.remove(candidates.map((t) => t.id));
  } catch {
    // Some tabs may already be gone.
  }
  const parkedCount = `${snapshot.length} ${snapshot.length === 1 ? 'tab' : 'tabs'}`;
  armUndo({
    label: name ? `parked ${parkedCount} as '${name}'` : `parked ${parkedCount}`,
    undoFn: async () => {
      await recreateParkedTabs(snapshot);
      if (name) await removeNamedSessionRecord(record.id);
      else {
        const stored = await getStored('swept');
        const list = Array.isArray(stored.swept) ? stored.swept : [];
        await setStored({ swept: list.filter((s) => s && s.id !== record.id) });
      }
      await refreshContinue();
    }
  });
  await refreshContinue();
  return snapshot.length;
}

export async function saveNamedSession(rawName = '') {
  const name = String(rawName ?? '').trim();
  if (!name) {
    showToast('usage: /save <name>');
    return null;
  }
  const tabs = await currentWindowTabs();
  const candidates = tabs.filter(parksCandidate);
  if (!candidates.length) {
    showToast('nothing to save');
    return null;
  }
  const named = await loadNamedSessions();
  if (named.length >= MAX_NAMED_SESSIONS) {
    showToast(`named session limit reached (${MAX_NAMED_SESSIONS})`);
    return null;
  }
  const record = makeNamedSession({ name, origin: 'save', tabs: snapshotTabs(candidates), now: Date.now() });
  if (!record) {
    showToast('nothing to save');
    return null;
  }
  await setStored({ namedSessions: [record, ...named] });
  await refreshContinue();
  showToast(`saved ${record.tabs.length} ${record.tabs.length === 1 ? 'tab' : 'tabs'} as '${name}'`);
  return record;
}

// Pin/star a named session to a fixed Continue slot 1, 2 or 3 (including
// /save sessions); slot 0 or null unpins it. Pinning an occupied slot replaces
// that slot's previous session, so every slot has at most one owner.
export async function setNamedPin(id, slot = 0) {
  const list = await loadNamedSessions();
  const res = setNamedPinSlot(list, id, slot);
  if (!res.changed) return false;
  await setStored({ namedSessions: res.list });
  // Pinning a session is an explicit choice to show it in Continue, so it
  // also clears any earlier "removed from Continue" marker.
  if (res.slot) await clearContinueDismissed(`named:${String(id)}`);
  await refreshContinue();
  if (res.slot) {
    showToast(`pinned '${res.name}' to slot ${res.slot}${res.replaced ? ` (replaced '${res.replaced}')` : ''}`);
  } else {
    showToast(`unpinned '${res.name}'`);
  }
  return true;
}

export async function renameNamedSession(id, rawName) {
  const name = String(rawName ?? '').trim().slice(0, 40);
  const list = await loadNamedSessions();
  const target = list.find((s) => s && s.id === id);
  if (!target) return { ok: false, empty: false };
  if (!name) return { ok: false, empty: true };
  if (target.name === name) return { ok: true, empty: false, unchanged: true };
  await setStored({ namedSessions: list.map((s) => (s && s.id === id ? { ...s, name } : s)) });
  await refreshContinue();
  showToast(`renamed to '${name}'`);
  return { ok: true, empty: false, name };
}

export async function removeNamedSession(id) {
  const changed = await removeNamedSessionRecord(id);
  if (!changed) return false;
  await refreshContinue();
  showToast('removed named session');
  return true;
}

// readlater.js plugs in here to wake and open/restore a snoozed Continue card
// without sessions.js importing the read-later module.
let snoozedRestorer = null;

export function setSnoozedRestorer(fn) {
  snoozedRestorer = typeof fn === 'function' ? fn : null;
}

// readlater.js plugs in here to dismiss a due snooze card while keeping the
// item saved (clears snooze/resets timer). Returns an undo function or null.
let snoozedDismisser = null;

export function setSnoozedDismisser(fn) {
  snoozedDismisser = typeof fn === 'function' ? fn : null;
}

export async function restoreSlot(index) {
  const list = getState().continueSlots || [];
  const wanted = Number(index) + 1;
  const slot = list.find((s) => s && Number(s.slot) === wanted) || list[index];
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
  if (slot.kind === 'named') {
    await restoreNamedSession(slot.id);
    return;
  }
  if (slot.kind === 'swept') {
    await restoreSwept(slot.id);
  }
}

// Remove one Continue row: closes/swept/named rows get a local dismissal
// marker (saved data and Firefox's own recent list stay intact); a pinned
// named session is unpinned as well; a snoozed due reminder is settled in
// read later without deleting it. Every branch arms unified undo.
export async function dismissContinueSlot(index) {
  const list = getState().continueSlots || [];
  const wanted = Number(index) + 1;
  const slot = list.find((s) => s && Number(s.slot) === wanted) || list[index];
  if (!slot) return false;

  if (slot.kind === 'snoozed') {
    if (!snoozedDismisser) return false;
    let undoItem = null;
    try {
      undoItem = await snoozedDismisser(slot);
    } catch {
      undoItem = null;
    }
    if (typeof undoItem !== 'function') {
      await refreshContinue();
      return false;
    }
    armUndo({
      label: 'removed from Continue',
      undoFn: async () => {
        await undoItem();
        await refreshContinue();
      }
    });
    return true;
  }

  let key = '';
  let prevPin = 0;
  const now = Date.now();
  if (slot.kind === 'closed') {
    if (!slot.sessionId) return false;
    key = `closed:${String(slot.sessionId)}`;
  } else if (slot.kind === 'swept') {
    if (!slot.id) return false;
    key = `swept:${String(slot.id)}`;
  } else if (slot.kind === 'named') {
    if (!slot.id) return false;
    const id = String(slot.id);
    const named = await loadNamedSessions();
    const target = named.find((s) => s && s.id === id);
    if (!target) {
      await refreshContinue();
      return false;
    }
    prevPin = target.pinnedSlot || 0;
    if (prevPin) {
      const unpinned = named.map((s) => {
        if (!s || s.id !== id) return s;
        const { pinnedSlot: _pinnedSlot, ...rest } = s;
        return rest;
      });
      await setStored({ namedSessions: unpinned });
    }
    key = `named:${id}`;
  } else {
    return false;
  }

  await markContinueDismissed(key, now);
  await refreshContinue();
  armUndo({
    label: 'removed from Continue',
    undoFn: async () => {
      await clearContinueDismissed(key);
      if (prevPin) {
        const cur = await loadNamedSessions();
        const id = key.slice('named:'.length);
        const occupied = cur.some((s) => s && s.id !== id && s.pinnedSlot === prevPin);
        if (!occupied) {
          await setStored({
            namedSessions: cur.map((s) => (s && s.id === id ? { ...s, pinnedSlot: prevPin } : s))
          });
        }
      }
      await refreshContinue();
    }
  });
  return true;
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
  setNamedSessionRestorer(restoreNamedSession);
  registerCommand({
    name: 'park',
    usage: '/park [name]',
    description: 'Close unpinned tabs into a session (named park shows in Continue)',
    takesArg: true,
    preview: (arg) => (String(arg ?? '').trim() ? `park as '${String(arg).trim()}'` : '/park [name]'),
    run: (arg) => parkTabs(arg)
  });
  registerKey({
    id: 'cmd-park',
    display: '/park',
    label: 'Close unpinned tabs into a session (Continue)',
    group: 'Slash commands',
    mode: 'command'
  });
  registerCommand({
    name: 'save',
    usage: '/save <name>',
    description: 'Keep tabs open and store them as a named session',
    takesArg: true,
    preview: (arg) => (String(arg ?? '').trim() ? `save as '${String(arg).trim()}'` : '/save <name>'),
    run: (arg) => saveNamedSession(arg)
  });
  registerKey({
    id: 'cmd-save',
    display: '/save',
    label: 'Store tabs as a named session without closing them',
    group: 'Slash commands',
    mode: 'command'
  });

  window.addEventListener('focus', () => {
    if (document.hasFocus()) refreshContinue();
  });

  await refreshContinue();
}
