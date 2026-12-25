// Pure palette ranking shared by the new-tab page and the address-bar
// command line. Results are grouped in a fixed source order (open tabs, then
// bookmarks, then history, then named sessions); the fuzzy score orders rows
// only inside each source. URLs are deduplicated across sources, and history
// is capped when a tab or bookmark matched.

import { rank } from './fuzzy.js';
import { isSearchResultUrl } from './parse.js';

const URL_CACHE_MAX = 5000;
const normalizedUrlCache = new Map();

function computeNormalizedUrl(input) {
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

// Strip hash, tracking params and trailing slashes so copies collapse.
export function normalizeUrl(input) {
  if (typeof input !== 'string' || !input.trim()) return null;
  if (normalizedUrlCache.has(input)) return normalizedUrlCache.get(input);
  const result = computeNormalizedUrl(input);
  if (normalizedUrlCache.size >= URL_CACHE_MAX) normalizedUrlCache.clear();
  normalizedUrlCache.set(input, result);
  return result;
}

export function isOwnNewTab(tab, currentId = null) {
  if (!tab) return false;
  if (currentId != null && tab.id === currentId) return true;
  return (
    typeof tab.url === 'string' &&
    tab.url.startsWith('moz-extension://') &&
    tab.url.includes('/ttytab/ttytab.html')
  );
}

// Private-window isolation: an extension allowed in private windows runs in
// Firefox's default "spanning" mode, so tabs.query({}) returns both normal and
// private tabs. Every tab list is filtered to the page's own context so a
// regular new tab can never see private tabs (and vice versa).
export function tabInContext(tab, incognito) {
  return Boolean(tab && tab.incognito === true) === Boolean(incognito);
}

export function filterTabsByContext(tabs, incognito) {
  return (Array.isArray(tabs) ? tabs : []).filter((tab) => tabInContext(tab, incognito));
}

function closedSessionIncognito(session) {
  if (!session || typeof session !== 'object') return null;
  if (session.tab) return Boolean(session.tab.incognito);
  if (session.window) {
    if (typeof session.window.incognito === 'boolean') return session.window.incognito;
    if (Array.isArray(session.window.tabs) && session.window.tabs.length) {
      return Boolean(session.window.tabs[0] && session.window.tabs[0].incognito);
    }
  }
  return null;
}

export function filterClosedSessionsByContext(sessions, incognito) {
  return (Array.isArray(sessions) ? sessions : []).filter((session) => {
    const flag = closedSessionIncognito(session);
    // Fixtures/ancient records without the flag are treated as non-private.
    return flag == null ? !incognito : flag === Boolean(incognito);
  });
}

export function rankWithBonus(query, items, getItem, bonus = () => 0) {
  return rank(query, items, getItem)
    .map((r) => ({ ...r, score: r.score + bonus(r.item) }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

// Rank all palette sources for a default (non-scoped, non-slash) search.
// `maxResults` is the number of source rows allowed (the caller reserves any
// extra special/web rows under its own cap).
export function rankAll(query, sources = {}, options = {}) {
  const q = String(query ?? '').trim();
  const maxResults = Number.isInteger(options.maxResults) ? Math.max(0, options.maxResults) : 7;
  if (!q || maxResults <= 0) {
    return { tabs: [], bookmarks: [], history: [], namedSessions: [], seen: new Set() };
  }
  const tabs = Array.isArray(sources.tabs) ? sources.tabs : [];
  const bookmarks = Array.isArray(sources.bookmarks) ? sources.bookmarks : [];
  const history = Array.isArray(sources.history) ? sources.history : [];
  const namedSessions = Array.isArray(sources.namedSessions) ? sources.namedSessions : [];
  const currentId = options.currentId ?? null;
  const currentWindowId = options.currentWindowId ?? null;
  const historyCapWhenStrong = Number.isInteger(options.historyCapWhenStrong)
    ? Math.max(0, options.historyCapWhenStrong)
    : 3;

  const tabRanked = rankWithBonus(
    q,
    tabs.filter((t) => !isOwnNewTab(t, currentId)),
    (t) => ({ title: t.title || t.url || '', url: t.url || '' }),
    (t) => (t.windowId === currentWindowId ? 4 : 0)
  );
  const bookmarkRanked = rank(q, bookmarks, (b) => ({ title: b.title || '', url: b.url || '' }));
  const historyCandidates = options.filterSearchResults === false
    ? history
    : history.filter((h) => !h || !h.url || !isSearchResultUrl(h.url));
  const historyRanked = rank(q, historyCandidates, (h) => ({ title: h.title || '', url: h.url || '' }));
  const namedRanked = rank(q, namedSessions, (s) => ({ title: s.name || '', url: '' }));

  const seen = new Set();
  const outTabs = [];
  for (const r of tabRanked) {
    const norm = normalizeUrl(r.item.url);
    if (norm && seen.has(norm)) continue;
    if (norm) seen.add(norm);
    if (outTabs.length < maxResults) outTabs.push(r);
  }
  let slots = Math.max(0, maxResults - outTabs.length);

  const outBookmarks = [];
  for (const r of bookmarkRanked) {
    const norm = normalizeUrl(r.item.url);
    if (norm && seen.has(norm)) continue;
    if (norm) seen.add(norm);
    if (outBookmarks.length < slots) outBookmarks.push(r);
  }
  slots = Math.max(0, slots - outBookmarks.length);

  const outHistory = [];
  const historyLimit = outTabs.length > 0 || outBookmarks.length > 0 ? Math.min(slots, historyCapWhenStrong) : slots;
  for (const r of historyRanked) {
    if (outHistory.length >= historyLimit) break;
    const norm = normalizeUrl(r.item.url);
    if (norm && seen.has(norm)) continue;
    if (norm) seen.add(norm);
    outHistory.push(r);
  }
  slots = Math.max(0, slots - outHistory.length);

  const outNamed = namedRanked.slice(0, slots);
  return { tabs: outTabs, bookmarks: outBookmarks, history: outHistory, namedSessions: outNamed, seen };
}
