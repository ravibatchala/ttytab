// Command palette: fuzzy search over tabs, bookmarks and history, plus the
// command bar rows. Pure row building is separated from browser calls.

import { getState, setState } from './state.js';
import { rank } from './fuzzy.js';
import { setPaletteHooks } from './keys.js';

export const PALETTE_FOOTER = '\u2191\u2193 select \u00b7 \u23ce open \u00b7 esc back to normal';

const MAX_ROWS = 8;

const sources = {
  tabs: [],
  bookmarks: [],
  history: [],
  currentWindowId: null
};

let currentTabId = null;
let loaded = false;

// --- pure helpers ---------------------------------------------------------

export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY = 86400000;

export function ago(timestamp, now = Date.now()) {
  if (!timestamp) return '';
  const diff = Math.max(0, now - timestamp);
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < DAY) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 2 * DAY) return 'yesterday';
  if (diff < 30 * DAY) return `${Math.floor(diff / DAY)}d ago`;
  const d = new Date(timestamp);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

function isOwnNewTab(tab) {
  if (!tab || typeof tab.url !== 'string') return false;
  if (tab.id === currentTabId) return true;
  return tab.url.startsWith('moz-extension://') && tab.url.includes('/newtab/newtab.html');
}

function rankWithBonus(query, items, getItem, bonus = () => 0) {
  return rank(query, items, getItem)
    .map((r) => ({ ...r, score: r.score + bonus(r.item) }))
    .sort((a, b) => b.score - a.score || a.index - b.index);
}

export function tabRow(tab, positions) {
  return {
    tag: 'tab',
    title: tab.title || tab.url || 'untitled',
    note: domainOf(tab.url),
    positions: positions || [],
    kind: 'tab',
    payload: { id: tab.id, windowId: tab.windowId, url: tab.url }
  };
}

export function bookmarkRow(bm, positions) {
  return {
    tag: 'bm',
    title: bm.title || bm.url,
    note: 'bookmark',
    positions: positions || [],
    kind: 'url',
    payload: { url: bm.url, title: bm.title }
  };
}

export function historyRow(entry, positions, now = Date.now()) {
  return {
    tag: 'hist',
    title: entry.title || entry.url,
    note: ago(entry.lastVisitTime, now),
    positions: positions || [],
    kind: 'url',
    payload: { url: entry.url, title: entry.title }
  };
}

export function webRow(query) {
  const q = query.trim();
  const prefix = 'search the web for \u201c';
  const title = `${prefix}${q}\u201d`;
  return {
    tag: 'web',
    title,
    note: '',
    positions: Array.from({ length: q.length }, (_, i) => prefix.length + i),
    kind: 'web',
    payload: { query: q }
  };
}

export function buildRows(query, src = sources, now = Date.now()) {
  const q = String(query ?? '').trim();
  if (!q) return [];

  const rows = [];
  const budget = Math.max(0, MAX_ROWS - 1); // keep one slot for the web row

  const tabs = rankWithBonus(
    q,
    src.tabs.filter((t) => !isOwnNewTab(t)),
    (t) => ({ title: t.title || t.url || '', url: t.url || '' }),
    (t) => (t.windowId === src.currentWindowId ? 4 : 0)
  );

  const bookmarks = rank(q, src.bookmarks, (b) => ({ title: b.title || '', url: b.url || '' }));
  const history = rank(q, src.history, (h) => ({ title: h.title || '', url: h.url || '' }));

  for (const r of tabs) {
    if (rows.length >= budget) break;
    rows.push(tabRow(r.item, r.positions));
  }
  for (const r of bookmarks) {
    if (rows.length >= budget) break;
    rows.push(bookmarkRow(r.item, r.positions));
  }
  for (const r of history) {
    if (rows.length >= budget) break;
    rows.push(historyRow(r.item, r.positions, now));
  }

  rows.push(webRow(q));
  return rows;
}

// --- browser glue ---------------------------------------------------------

function flattenBookmarks(nodes, out) {
  for (const node of nodes) {
    if (node.url) out.push({ id: node.id, title: node.title || node.url, url: node.url });
    if (node.children) flattenBookmarks(node.children, out);
  }
}

async function loadTabs() {
  try {
    return (await browser.tabs.query({})) || [];
  } catch {
    return [];
  }
}

async function loadBookmarks() {
  try {
    const tree = await browser.bookmarks.getTree();
    const out = [];
    flattenBookmarks(tree, out);
    return out;
  } catch {
    return [];
  }
}

async function loadHistory() {
  try {
    return (await browser.history.search({ text: '', startTime: 0, maxResults: 500 })) || [];
  } catch {
    return [];
  }
}

export function mergeHistory(items) {
  const byUrl = new Map(sources.history.map((h) => [h.url, h]));
  for (const item of items) {
    if (!item || !item.url) continue;
    const prev = byUrl.get(item.url);
    if (!prev || (item.lastVisitTime || 0) > (prev.lastVisitTime || 0)) {
      byUrl.set(item.url, {
        url: item.url,
        title: item.title || prev?.title || '',
        lastVisitTime: item.lastVisitTime || prev?.lastVisitTime || 0
      });
    }
  }
  sources.history = [...byUrl.values()];
}

function update({ resetSelection = true } = {}) {
  const st = getState();
  const rows = buildRows(st.query, sources);
  const paletteOpen = st.query.trim().length > 0;
  let selected = resetSelection ? 0 : st.selected;
  if (selected >= rows.length) selected = Math.max(rows.length - 1, 0);
  setState({
    rows,
    paletteOpen,
    selected,
    paletteFoot: paletteOpen ? PALETTE_FOOTER : ''
  });
}

export function refresh() {
  update({ resetSelection: false });
}

export function setQuery(value) {
  const q = value ?? '';
  if (getState().query === q) return;
  setState({ query: q });
  update({ resetSelection: true });
}

export function clearQuery() {
  const input = document.getElementById('prompt');
  if (input) input.value = '';
  setQuery('');
}

export function moveSelection(delta) {
  const st = getState();
  if (!st.rows.length) return;
  const next = Math.min(Math.max(st.selected + delta, 0), st.rows.length - 1);
  if (next !== st.selected) setState({ selected: next });
}

async function targetTabId() {
  if (currentTabId != null) return currentTabId;
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab ? tab.id : null;
  } catch {
    return null;
  }
}

async function closeSelf() {
  const id = await targetTabId();
  if (id == null) return;
  try {
    await browser.tabs.remove(id);
  } catch {
    // already gone
  }
}

export async function openUrl(url, newTab = false) {
  if (newTab) {
    try {
      await browser.tabs.create({ url, active: true });
      await closeSelf();
    } catch {
      // ignore
    }
    return;
  }
  const id = await targetTabId();
  if (id == null) return;
  try {
    await browser.tabs.update(id, { url });
  } catch {
    // ignore
  }
}

export async function openTabResult(payload) {
  try {
    await browser.tabs.update(payload.id, { active: true });
    if (payload.windowId != null) await browser.windows.update(payload.windowId, { focused: true });
    await closeSelf();
  } catch {
    // tab vanished
  }
}

export async function searchWeb(query) {
  const tabId = await targetTabId();
  try {
    await browser.search.search(tabId == null ? { query } : { query, tabId });
  } catch {
    // ignore
  }
}

export async function openRow(row, { newTab = false } = {}) {
  if (!row) return;
  switch (row.kind) {
    case 'tab':
      await openTabResult(row.payload);
      break;
    case 'url':
      await openUrl(row.payload.url, newTab);
      break;
    case 'web':
      await searchWeb(row.payload.query);
      break;
    default:
      break;
  }
}

export function openSelected({ newTab = false } = {}) {
  const st = getState();
  const row = st.rows[st.selected];
  if (!row) return;
  openRow(row, { newTab });
}

export function clickRow(index) {
  const row = getState().rows[index];
  if (!row) return;
  openRow(row, { newTab: false });
}

export async function initPalette() {
  setPaletteHooks({ move: moveSelection, open: openSelected, clear: clearQuery });

  const input = document.getElementById('prompt');
  if (input) {
    input.addEventListener('input', () => setQuery(input.value));
  }

  try {
    const self = await browser.tabs.getCurrent();
    if (self) {
      currentTabId = self.id;
      sources.currentWindowId = self.windowId;
    }
  } catch {
    // tabs.getCurrent is unavailable in some contexts; fall back lazily
  }

  const [tabs, bookmarks, history] = await Promise.all([loadTabs(), loadBookmarks(), loadHistory()]);
  sources.tabs = tabs;
  sources.bookmarks = bookmarks;
  mergeHistory(history);
  loaded = true;

  // Keep the tab list warm while the page stays open.
  try {
    browser.tabs.onRemoved.addListener((tabId) => {
      sources.tabs = sources.tabs.filter((t) => t.id !== tabId);
      refreshIfNeeded();
    });
    browser.tabs.onCreated.addListener((tab) => {
      if (tab && tab.id != null) {
        sources.tabs = [...sources.tabs.filter((t) => t.id !== tab.id), tab];
        refreshIfNeeded();
      }
    });
    browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (!tab) return;
      const idx = sources.tabs.findIndex((t) => t.id === tabId);
      if (idx >= 0) sources.tabs[idx] = { ...sources.tabs[idx], ...tab };
      else sources.tabs.push(tab);
      refreshIfNeeded();
    });
  } catch {
    // listener registration is best effort
  }

  if (getState().query.trim()) update({ resetSelection: false });
}

function refreshIfNeeded() {
  if (loaded && getState().paletteOpen) refresh();
}
