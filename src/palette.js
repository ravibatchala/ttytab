// Command palette: fuzzy search over tabs, bookmarks and history, inline
// calculator, URL opens and slash commands. Row building is pure.

import { getState, setState, showToast } from './state.js';
import { rank } from './fuzzy.js';
import { calcResult } from './calc.js';
import { setPaletteHooks } from './keys.js';
import { writeCache } from './storage.js';
import { recentTabs, recentRows, serializeRecents, DEFAULT_RECENT_TAB_COUNT } from './recents.js';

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
let historyTimer = null;
let historySeq = 0;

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

// Accept explicit http(s) URLs, localhost, and domain-like strings.
export function urlFromQuery(query) {
  const q = String(query ?? '').trim();
  if (!q || /\s/.test(q)) return null;
  if (/^https?:\/\//i.test(q)) {
    try {
      return new URL(q).href;
    } catch {
      return null;
    }
  }
  try {
    if (/^localhost(:\d+)?(\/.*)?$/i.test(q)) return new URL(`http://${q}`).href;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(q)) return new URL(`https://${q}`).href;
  } catch {
    return null;
  }
  return null;
}

function isOwnNewTab(tab, currentId = currentTabId) {
  if (!tab) return false;
  if (currentId != null && tab.id === currentId) return true;
  return (
    typeof tab.url === 'string' &&
    tab.url.startsWith('moz-extension://') &&
    tab.url.includes('/newtab/newtab.html')
  );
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
    payload: { id: tab.id, windowId: tab.windowId, url: tab.url, cookieStoreId: tab.cookieStoreId || null }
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

export function calcRow(formatted) {
  return {
    tag: '=',
    title: formatted,
    note: 'copy result',
    positions: [],
    kind: 'calc',
    payload: { value: formatted }
  };
}

export function urlRow(query, href) {
  const title = `open ${href}`;
  const idx = title.indexOf(query.trim());
  const positions = idx >= 0 ? Array.from({ length: query.trim().length }, (_, i) => idx + i) : [];
  return {
    tag: 'url',
    title,
    note: '',
    positions,
    kind: 'url',
    payload: { url: href }
  };
}

// --- slash commands -------------------------------------------------------

const commands = [
  { name: 'tabs', usage: '/tabs <q>', description: 'Search open tabs only', scoped: 'tabs', takesArg: true },
  { name: 'hist', usage: '/hist <q>', description: 'Search history only', scoped: 'hist', takesArg: true },
  { name: 'bm', usage: '/bm <q>', description: 'Search bookmarks only', scoped: 'bm', takesArg: true }
];

export function registerCommand(cmd) {
  if (!cmd || !cmd.name) return;
  const name = cmd.name.toLowerCase();
  const entry = { ...cmd, name };
  const i = commands.findIndex((c) => c.name === name);
  if (i >= 0) commands[i] = entry;
  else commands.push(entry);
}

export function getCommands() {
  return commands.slice();
}

export function parseSlash(raw) {
  const trimmed = String(raw ?? '').replace(/^\s+/, '');
  if (!trimmed.startsWith('/')) return null;
  const rest = trimmed.slice(1);
  const m = /^(\S*)\s*([\s\S]*)$/.exec(rest);
  const name = (m ? m[1] : '').toLowerCase();
  const arg = m ? m[2].trim() : '';
  return { name, arg, hasArg: Boolean(m && (m[2].length > 0 || /\s/.test(rest))) };
}

function commandListRows(typed, now, src) {
  const prefixStart = 1;
  const typedRows = commands
    .filter((c) => c.name.startsWith(typed))
    .map((c) => {
      const positions = Array.from({ length: typed.length }, (_, i) => prefixStart + i);
      const acceptsArg = Boolean(c.scoped || c.build || c.takesArg);
      const exact = c.name === typed;
      if (exact) {
        if (c.build) {
          return { kind: 'build', cmd: c, positions };
        }
        if (c.run) {
          return {
            row: {
              tag: 'cmd',
              title: c.usage,
              note: c.description || '',
              positions,
              kind: 'run',
              payload: { name: c.name, arg: '' }
            }
          };
        }
        return {
          row: {
            tag: 'cmd',
            title: c.usage,
            note: c.description || '',
            positions,
            kind: 'fill',
            payload: { text: `/${c.name} ` }
          }
        };
      }
      return {
        row: {
          tag: 'cmd',
          title: c.usage,
          note: c.description || '',
          positions,
          kind: 'fill',
          payload: { text: acceptsArg ? `/${c.name} ` : `/${c.name}` }
        }
      };
    });
  return typedRows;
}

function scopedRows(src, scoped, arg, now) {
  if (!arg) return [];
  const rows = [];
  if (scoped === 'tabs') {
    const ranked = rankWithBonus(
      arg,
      src.tabs.filter((t) => !isOwnNewTab(t, src.currentId)),
      (t) => ({ title: t.title || t.url || '', url: t.url || '' }),
      (t) => (t.windowId === src.currentWindowId ? 4 : 0)
    );
    for (const r of ranked) {
      if (rows.length >= MAX_ROWS) break;
      rows.push(tabRow(r.item, r.positions));
    }
  } else if (scoped === 'bm') {
    for (const r of rank(arg, src.bookmarks, (b) => ({ title: b.title || '', url: b.url || '' }))) {
      if (rows.length >= MAX_ROWS) break;
      rows.push(bookmarkRow(r.item, r.positions));
    }
  } else if (scoped === 'hist') {
    for (const r of rank(arg, src.history, (h) => ({ title: h.title || '', url: h.url || '' }))) {
      if (rows.length >= MAX_ROWS) break;
      rows.push(historyRow(r.item, r.positions, now));
    }
  }
  return rows;
}

function buildSlashRows(raw, src, now) {
  const parsed = parseSlash(raw);
  if (!parsed) return [];
  const { name, arg, hasArg } = parsed;

  if (!name) {
    return commandListRows('', now, src).map((e) => e.row).filter(Boolean);
  }

  const exact = commands.find((c) => c.name === name);
  if (exact && hasArg) {
    if (exact.scoped) {
      if (!arg) {
        return [{ tag: 'cmd', title: exact.usage, note: 'type to search', positions: [], kind: 'info', payload: {} }];
      }
      const rows = scopedRows(src, exact.scoped, arg, now);
      if (!rows.length) {
        return [{ tag: 'cmd', title: 'no matches', note: exact.usage, positions: [], kind: 'info', payload: {} }];
      }
      return rows;
    }
    if (exact.build) {
      const rows = exact.build(arg, src, now) || [];
      return rows.slice(0, MAX_ROWS);
    }
    if (exact.run) {
      return [
        {
          tag: 'cmd',
          title: exact.usage,
          note: exact.description || '',
          positions: [],
          kind: 'run',
          payload: { name: exact.name, arg }
        }
      ];
    }
  }

  const entries = commandListRows(name, now, src);
  const rows = [];
  for (const entry of entries) {
    if (entry.kind === 'build') {
      const built = entry.cmd.build('', src, now) || [];
      rows.push(...built);
      continue;
    }
    if (entry.row) rows.push(entry.row);
  }

  if (!rows.length) {
    return [{ tag: 'cmd', title: `unknown command /${name}`, note: '', positions: [], kind: 'info', payload: {} }];
  }
  return rows.slice(0, MAX_ROWS);
}

let rowDecorator = null;

// containers.js plugs in here to add a container dot to tab rows.
export function setRowDecorator(fn) {
  rowDecorator = typeof fn === 'function' ? fn : null;
}

function buildRowsRaw(query, src = sources, now = Date.now(), currentId = currentTabId) {
  const raw = String(query ?? '');
  const q = raw.trim();
  if (!q) return [];

  // Keep trailing whitespace so `/tabs ` can be told apart from `/tabs`.
  if (q.startsWith('/')) return buildSlashRows(raw.replace(/^\s+/, ''), { ...src, currentId }, now);

  const extras = [];
  const calc = calcResult(q);
  if (calc !== null) extras.push(calcRow(calc));
  const href = urlFromQuery(q);
  if (href) extras.push(urlRow(q, href));

  const budget = Math.max(0, MAX_ROWS - 1 - extras.length); // web row takes the last slot
  const rows = [...extras];

  const tabs = rankWithBonus(
    q,
    src.tabs.filter((t) => !isOwnNewTab(t, currentId)),
    (t) => ({ title: t.title || t.url || '', url: t.url || '' }),
    (t) => (t.windowId === src.currentWindowId ? 4 : 0)
  );

  for (const r of tabs) {
    if (rows.length >= extras.length + budget) break;
    rows.push(tabRow(r.item, r.positions));
  }
  for (const r of rank(q, src.bookmarks, (b) => ({ title: b.title || '', url: b.url || '' }))) {
    if (rows.length >= extras.length + budget) break;
    rows.push(bookmarkRow(r.item, r.positions));
  }
  for (const r of rank(q, src.history, (h) => ({ title: h.title || '', url: h.url || '' }))) {
    if (rows.length >= extras.length + budget) break;
    rows.push(historyRow(r.item, r.positions, now));
  }

  rows.push(webRow(q));
  return rows;
}

export function buildRows(query, src = sources, now = Date.now(), currentId = currentTabId) {
  const rows = buildRowsRaw(query, src, now, currentId);
  if (!rowDecorator) return rows;
  return rows.map((row) => {
    try {
      return rowDecorator(row) || row;
    } catch {
      return row;
    }
  });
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

let lastRecentsSig = '';

function update({ resetSelection = true } = {}) {
  const st = getState();
  const q = String(st.query ?? '').trim();
  let rows;
  let rowsLabel = '';
  if (!q) {
    // Until the live tab list has loaded, keep whatever boot painted from
    // the synchronous cache instead of flashing an empty palette.
    if (!loaded) return;
    const limit = st.config?.recentTabCount ?? DEFAULT_RECENT_TAB_COUNT;
    const recent = recentTabs(sources.tabs, {
      currentWindowId: sources.currentWindowId,
      currentTabId,
      limit
    });
    rows = recentRows(sources.tabs, {
      currentWindowId: sources.currentWindowId,
      currentTabId,
      limit
    });
    rowsLabel = rows.length ? 'recent tabs' : '';
    const sig = JSON.stringify(serializeRecents(recent));
    if (sig !== lastRecentsSig) {
      lastRecentsSig = sig;
      writeCache({ recents: serializeRecents(recent) });
    }
  } else {
    rows = buildRows(st.query, sources);
  }
  const paletteOpen = rows.length > 0;
  let selected = resetSelection ? 0 : st.selected;
  if (selected >= rows.length) selected = Math.max(rows.length - 1, 0);
  setState({
    rows,
    rowsLabel,
    paletteOpen,
    selected,
    paletteFoot: paletteOpen ? PALETTE_FOOTER : ''
  });
}

export function refresh() {
  update({ resetSelection: false });
}

function scheduleHistorySearch(q) {
  clearTimeout(historyTimer);
  const seq = ++historySeq;
  historyTimer = setTimeout(async () => {
    let items = [];
    try {
      items = (await browser.history.search({ text: q, startTime: 0, maxResults: 50 })) || [];
    } catch {
      items = [];
    }
    if (seq !== historySeq) return;
    if (getState().query.trim() !== q) return;
    mergeHistory(items);
    update({ resetSelection: false });
  }, 60);
}

export function setQuery(value) {
  const q = value ?? '';
  if (getState().query === q) return;
  setState({ query: q });
  update({ resetSelection: true });
  clearTimeout(historyTimer);
  historySeq++;
  const trimmed = q.trim();
  if (trimmed && !trimmed.startsWith('/')) scheduleHistorySearch(trimmed);
}

export function fillPrompt(text) {
  const input = document.getElementById('prompt');
  if (input) {
    input.value = text;
    input.focus();
    input.setSelectionRange(text.length, text.length);
  }
  setState({ query: text });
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

async function copyResult(value) {
  try {
    await navigator.clipboard.writeText(value);
    showToast(`copied ${value}`);
  } catch {
    showToast('could not copy');
  }
}

export async function runCommand(name, arg = '') {
  const cmd = commands.find((c) => c.name === name);
  if (!cmd || typeof cmd.run !== 'function') return;
  await cmd.run(arg);
  if (cmd.keepOpen) return;
  // Commands act on the page, not on the query: clear the prompt and leave insert.
  const input = document.getElementById('prompt');
  if (input) input.value = '';
  setState({ query: '' });
  update({ resetSelection: true });
  if (input && document.activeElement === input) input.blur();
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
    case 'calc':
      await copyResult(row.payload.value);
      break;
    case 'fill':
      fillPrompt(row.payload.text);
      break;
    case 'run':
      await runCommand(row.payload.name, row.payload.arg);
      break;
    default:
      // info and build placeholders do nothing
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

  update({ resetSelection: false });
}

function refreshIfNeeded() {
  if (loaded) refresh();
}
