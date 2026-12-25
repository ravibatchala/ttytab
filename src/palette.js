// Command palette: fuzzy search over tabs, bookmarks and history, inline
// calculator, URL opens and slash commands. Row building is pure.

import { getState, setState, showToast, subscribe } from './state.js';
import { rank } from './fuzzy.js';
import {
  DEFAULT_BANGS,
  validateBangsList,
  matchBang,
  bangRow,
  parseSlash,
  slashCompletion,
  urlFromQuery,
  domainOf,
  isSearchResultUrl,
  decodeCommandHash
} from './parse.js';
import { rankWithBonus, rankAll, isOwnNewTab, filterTabsByContext } from './ranking.js';
import { calcResult } from './calc.js';
import { setPaletteHooks, registerKey, openKeysOverlay } from './keys.js';
import { FOCUS, enterInsert } from './focus.js';
import { writeCache, dismissHintRow, CMDRECENTS_KEY } from './storage.js';
import {
  recentTabs,
  recentRows,
  currentTabContext,
  serializeRecents,
  DEFAULT_RECENT_TAB_COUNT,
  formatTabAge,
  tabAudioTag
} from './recents.js';

export const PALETTE_FOOTER = '\u2191\u2193 select \u00b7 \u23ce open \u00b7 esc leave typing';

const MAX_ROWS = 8;

export {
  DEFAULT_BANGS,
  validateBangsList,
  matchBang,
  bangRow,
  isSearchResultUrl,
  parseSlash,
  slashCompletion,
  urlFromQuery,
  domainOf
};

const sources = {
  tabs: [],
  bookmarks: [],
  history: [],
  currentWindowId: null
};

let currentTabId = null;
let currentIncognito = false;
let loaded = false;
let historyTimer = null;
let historySeq = 0;

// --- pure helpers ---------------------------------------------------------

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

export function tabRow(tab, positions, now = Date.now()) {
  const age = formatTabAge(tab.lastAccessed, now);
  return {
    tag: tabAudioTag(tab) || 'tab',
    title: tab.title || tab.url || 'untitled',
    note: [domainOf(tab.url), age].filter(Boolean).join(' \u00b7 '),
    positions: positions || [],
    kind: 'tab',
    payload: { id: tab.id, windowId: tab.windowId, url: tab.url, title: tab.title || '' }
  };
}

export function namedSessionRow(session, positions) {
  const n = Array.isArray(session?.tabs) ? session.tabs.length : 0;
  return {
    tag: 'ses',
    title: session?.name || 'named session',
    note: `${n} ${n === 1 ? 'tab' : 'tabs'}${session?.pinnedSlot ? ` \u00b7 slot ${session.pinnedSlot}` : ''}`,
    positions: positions || [],
    kind: 'named',
    payload: { id: session?.id }
  };
}

function soundTabs(tabs, currentId = null) {
  return (Array.isArray(tabs) ? tabs : []).filter((t) => {
    if (!t || isOwnNewTab(t, currentId)) return false;
    const muted = Boolean(t.mutedInfo ? t.mutedInfo.muted : t.muted);
    return muted || Boolean(t.audible);
  });
}

export function audioRows(tabs, currentId = null, now = Date.now()) {
  const list = soundTabs(tabs, currentId);
  if (!list.length) {
    return [{ tag: 'cmd', title: 'no tabs are playing sound', note: '', positions: [], kind: 'info', payload: {} }];
  }
  return list.map((t) => tabRow(t, [], now));
}

export function muteRows(tabs, currentId = null, now = Date.now()) {
  const list = soundTabs(tabs, currentId);
  if (!list.length) {
    return [{ tag: 'cmd', title: 'no tabs are playing sound', note: '', positions: [], kind: 'info', payload: {} }];
  }
  return list.map((t) => ({ ...tabRow(t, [], now), kind: 'mute' }));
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
  {
    name: 'help',
    aliases: ['?', 'keys'],
    usage: '/help',
    description: 'Show the full keymap and command list',
    run: () => {
      openKeysOverlay();
    }
  },
  { name: 'tabs', usage: '/tabs <q>', description: 'Search open tabs only', scoped: 'tabs', takesArg: true },
  { name: 'hist', usage: '/hist <q>', description: 'Search history only', scoped: 'hist', takesArg: true },
  { name: 'bm', usage: '/bm <q>', description: 'Search bookmarks only', scoped: 'bm', takesArg: true },
  {
    name: 'audio',
    usage: '/audio',
    description: 'List audible or muted tabs; Enter jumps to the tab',
    build: (arg, src, now) => audioRows(src.tabs, src.currentId, now)
  },
  {
    name: 'close',
    usage: '/close',
    description: 'Close the highlighted open tab',
    run: async () => {
      const row = getLastHighlightedRow();
      if (!row || row.kind !== 'tab' || !row.payload) {
        showToast('select an open tab first');
        return;
      }
      try {
        await browser.tabs.remove(row.payload.id);
        showToast(`closed ${row.title || 'tab'}`);
      } catch {
        showToast('tab is already closed');
      }
    }
  },
  {
    name: 'copy',
    usage: '/copy [all]',
    description: 'Copy the highlighted row or all window tabs as Markdown links',
    takesArg: true,
    preview: (arg) => (String(arg ?? '').trim().toLowerCase() === 'all' ? 'copy all links' : 'copy highlighted row'),
    run: (arg) => copyCommand(arg)
  }
];

export function registerCommand(cmd) {
  if (!cmd || !cmd.name) return;
  const name = cmd.name.toLowerCase();
  const entry = { ...cmd, name };
  const i = commands.findIndex((c) => c.name === name);
  if (i >= 0) commands[i] = entry;
  else commands.push(entry);
}

export const CMD_RECENTS_MAX = 8;

// Recently run commands float to the top of slash suggestions; the rest keep
// their declared order.
export function orderCommands(list, recent = []) {
  const items = Array.isArray(list) ? list : [];
  if (!Array.isArray(recent) || !recent.length) return items.slice();
  const rank = new Map();
  for (const name of recent) {
    if (typeof name === 'string' && !rank.has(name)) rank.set(name, rank.size);
  }
  const used = items.filter((c) => rank.has(c.name)).sort((a, b) => rank.get(a.name) - rank.get(b.name));
  const rest = items.filter((c) => !rank.has(c.name));
  return [...used, ...rest];
}

function readRecentCommands() {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = JSON.parse(localStorage.getItem(CMDRECENTS_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((n) => typeof n === 'string' && n) : [];
  } catch {
    return [];
  }
}

function rememberCommand(name) {
  if (typeof name !== 'string' || !name) return;
  try {
    if (typeof localStorage === 'undefined') return;
    const current = readRecentCommands();
    const next = [name, ...current.filter((n) => n !== name)].slice(0, CMD_RECENTS_MAX);
    localStorage.setItem(CMDRECENTS_KEY, JSON.stringify(next));
  } catch {
    // A disabled localStorage only loses command recents.
  }
}

function findCommand(name) {
  const key = String(name ?? '').toLowerCase();
  return commands.find((c) => c.name === key || (Array.isArray(c.aliases) && c.aliases.includes(key))) || null;
}

export function getCommands() {
  return commands.slice();
}

// Recent tabs on an empty input open only while the prompt is in INSERT;
// boot-seeded rows stay hidden until the user enters INSERT.
export function shouldOpenPalette(query, rowCount, focus) {
  const q = String(query ?? '').trim();
  return rowCount > 0 && (Boolean(q) || focus === FOCUS.INSERT);
}

function commandListRows(typed, now, src) {
  const prefixStart = 1;
  const typedRows = orderCommands(commands, readRecentCommands())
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
              title: typeof c.preview === 'function' ? c.preview('') : c.usage,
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
      rows.push(tabRow(r.item, r.positions, now));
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

  const exact = findCommand(name);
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
          title: typeof exact.preview === 'function' ? exact.preview(arg) : exact.usage,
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

function buildRowsRaw(query, src = sources, now = Date.now(), currentId = currentTabId, options = {}) {
  const raw = String(query ?? '');
  const q = raw.trim();
  if (!q) return [];

  // Keep trailing whitespace so `/tabs ` can be told apart from `/tabs`.
  if (q.startsWith('/')) return buildSlashRows(raw.replace(/^\s+/, ''), { ...src, currentId }, now);

  const bang = matchBang(q, options.bangs, options.bangsEnabled !== false);
  const rows = [];
  if (bang) {
    rows.push(bangRow(bang.bang, bang.term));
  } else {
    const calc = calcResult(q);
    if (calc !== null) rows.push(calcRow(calc));
    const href = urlFromQuery(q);
    if (href) rows.push(urlRow(q, href));
  }

  const maxResults = Math.max(0, MAX_ROWS - 1 - rows.length); // web row takes the last slot
  const ranked = rankAll(
    q,
    {
      tabs: src.tabs || [],
      bookmarks: src.bookmarks || [],
      history: src.history || [],
      namedSessions: options.namedSessions || []
    },
    {
      maxResults,
      currentId,
      currentWindowId: src.currentWindowId,
      filterSearchResults: true
    }
  );
  for (const r of ranked.tabs) rows.push(tabRow(r.item, r.positions, now));
  for (const r of ranked.bookmarks) rows.push(bookmarkRow(r.item, r.positions));
  for (const r of ranked.history) rows.push(historyRow(r.item, r.positions, now));
  for (const r of ranked.namedSessions) rows.push(namedSessionRow(r.item, r.positions));

  rows.push(webRow(q));
  return rows;
}

export function buildRows(query, src = sources, now = Date.now(), currentId = currentTabId, options = {}) {
  return buildRowsRaw(query, src, now, currentId, options);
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
let lastHighlightRow = null;

export function getLastHighlightedRow() {
  return lastHighlightRow;
}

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
    rows = buildRows(st.query, sources, Date.now(), currentTabId, {
      bangs: st.config?.bangs,
      bangsEnabled: st.config?.bangsEnabled,
      namedSessions: st.namedSessions || []
    });
  }
  const paletteOpen = shouldOpenPalette(st.query, rows.length, st.focus);
  let selected = resetSelection ? 0 : st.selected;
  if (selected >= rows.length) selected = Math.max(rows.length - 1, 0);
  if (!q.startsWith('/') && rows.length && rows[selected]) lastHighlightRow = rows[selected];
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

let lastQuery = '';

export function setQuery(value) {
  const q = value ?? '';
  if (getState().query === q) return;
  setState({ query: q });
  update({ resetSelection: true });
  clearTimeout(historyTimer);
  historySeq++;
  const trimmed = q.trim();
  if (trimmed) lastQuery = trimmed;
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
  }
}

export async function openUrl(url, newTab = false) {
  if (newTab) {
    try {
      const context = await currentTabContext();
      const props = { url, active: true };
      if (context.windowId != null) props.windowId = context.windowId;
      await browser.tabs.create(props);
      await closeSelf();
    } catch {
    }
    return;
  }
  const id = await targetTabId();
  if (id == null) return;
  try {
    await browser.tabs.update(id, { url });
  } catch {
  }
}

export async function openTabResult(payload) {
  try {
    const target = await browser.tabs.get(payload.id);
    if (Boolean(target && target.incognito) !== Boolean(currentIncognito)) return;
    await browser.tabs.update(payload.id, { active: true });
    if (payload.windowId != null) await browser.windows.update(payload.windowId, { focused: true });
    await closeSelf();
  } catch {
  }
}

export async function searchWeb(query, newTab = false) {
  if (newTab) {
    try {
      const context = await currentTabContext();
      // Start on about:blank: creating a default tab would load the extension
      // chrome_url_overrides handler and race the search navigation.
      const props = { url: 'about:blank', active: false };
      if (context.windowId != null) props.windowId = context.windowId;
      const tab = await browser.tabs.create(props);
      await browser.search.search({ query, tabId: tab.id });
      await browser.tabs.update(tab.id, { active: true });
      await closeSelf();
    } catch {
    }
    return;
  }
  const tabId = await targetTabId();
  try {
    await browser.search.search(tabId == null ? { query } : { query, tabId });
  } catch {
  }
}

// --- /copy ----------------------------------------------------------------

export function escapeMarkdownTitle(title) {
  return String(title ?? '')
    .replace(/\r\n|[\r\n]+/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\[/g, '\\[')
    .replace(/\]/g, '\\]')
    .trim();
}

export function encodeMarkdownUrl(url) {
  return String(url ?? '')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29');
}

export function formatMarkdownLink(title, url) {
  return `[${escapeMarkdownTitle(title)}](${encodeMarkdownUrl(url)})`;
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function formatCopyAll(tabs) {
  return (Array.isArray(tabs) ? tabs : [])
    .filter((t) => t && typeof t.url === 'string' && t.url)
    .map((t) => `- ${formatMarkdownLink(t.title || hostnameOf(t.url) || t.url, t.url)}`)
    .join('\n');
}

async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall through to the hidden textarea copy command.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.append(area);
    const prev = document.activeElement;
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (prev && typeof prev.focus === 'function') prev.focus();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function copyableLink(row) {
  if (!row || !row.payload) return null;
  if (row.kind !== 'tab' && row.kind !== 'url') return null;
  const url = row.payload.url;
  if (typeof url !== 'string' || !url) return null;
  const rawTitle =
    row.kind === 'tab'
      ? row.payload.title || ''
      : row.payload.title || (row.kind === 'url' && row.title && row.title !== url ? row.title : '');
  const title = String(rawTitle || '').trim() || hostnameOf(url) || url;
  return { title, url };
}

async function currentWindowTabsForCopy() {
  let windowId = sources.currentWindowId;
  if (windowId == null) {
    try {
      const self = await browser.tabs.getCurrent();
      if (self) windowId = self.windowId;
    } catch {
    }
  }
  if (windowId == null) {
    try {
      const [active] = await browser.tabs.query({ active: true, currentWindow: true });
      if (active) windowId = active.windowId;
    } catch {
    }
  }
  let tabs = [];
  try {
    tabs = (await browser.tabs.query({})) || [];
  } catch {
    tabs = [];
  }
  return filterTabsByContext(tabs, currentIncognito)
    .filter((t) => t && t.url && (windowId == null || t.windowId === windowId))
    .filter((t) => !t.url.startsWith('about:') && !isOwnNewTab(t, null))
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
}

async function copyCommand(rawArg = '') {
  const arg = String(rawArg ?? '').trim();
  if (arg && arg.toLowerCase() !== 'all') {
    showToast('usage: /copy or /copy all', { duration: 2500 });
    return 0;
  }
  if (arg) {
    const tabs = await currentWindowTabsForCopy();
    const text = formatCopyAll(tabs);
    const ok = await writeClipboard(text);
    if (!ok) {
      showToast('could not copy');
      return 0;
    }
    showToast(`copied ${tabs.length} ${tabs.length === 1 ? 'link' : 'links'}`);
    return tabs.length;
  }
  const st = getState();
  const current = st.rows[st.selected];
  const row = current && current.kind !== 'run' && current.kind !== 'cmd' ? current : lastHighlightRow;
  const link = copyableLink(row);
  if (!link) {
    showToast('nothing to copy');
    return 0;
  }
  const ok = await writeClipboard(formatMarkdownLink(link.title, link.url));
  if (!ok) {
    showToast('could not copy');
    return 0;
  }
  showToast('copied 1 link');
  return 1;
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
  const cmd = findCommand(name);
  if (!cmd || typeof cmd.run !== 'function') return;
  rememberCommand(cmd.name);
  dismissHintRow();
  if (!getState().hintDismissed) setState({ hintDismissed: true });
  await cmd.run(arg);
  if (cmd.keepOpen) return;
  // Commands act on the page, not on the query: clear the prompt and leave insert.
  const input = document.getElementById('prompt');
  if (input) input.value = '';
  setState({ query: '' });
  update({ resetSelection: true });
  if (input && document.activeElement === input) input.blur();
}

let namedRestorer = null;

export function setNamedSessionRestorer(fn) {
  namedRestorer = typeof fn === 'function' ? fn : null;
}

export async function openRow(row, { newTab = false } = {}) {
  if (!row) return;
  switch (row.kind) {
    case 'tab':
      await openTabResult(row.payload);
      break;
    case 'mute':
      await toggleTabMuteById(row.payload.id);
      break;
    case 'named':
      if (namedRestorer && row.payload && row.payload.id) await namedRestorer(row.payload.id);
      break;
    case 'url':
      await openUrl(row.payload.url, newTab);
      break;
    case 'web':
      await searchWeb(row.payload.query, newTab);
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

async function toggleTabMuteById(id) {
  try {
    const tab = await browser.tabs.get(id);
    const muted = Boolean(tab && tab.mutedInfo && tab.mutedInfo.muted);
    await browser.tabs.update(tab.id, { muted: !muted });
    const idx = sources.tabs.findIndex((t) => t && t.id === tab.id);
    if (idx >= 0) {
      sources.tabs[idx] = {
        ...sources.tabs[idx],
        mutedInfo: { muted: !muted },
        audible: !muted ? false : sources.tabs[idx].audible
      };
    }
    refresh();
    return true;
  } catch {
    showToast('could not toggle mute');
    return false;
  }
}

async function toggleSelectedMute() {
  const st = getState();
  const row = st.rows[st.selected];
  if (!row || row.kind !== 'tab' || !row.payload || row.payload.id == null) return false;
  return toggleTabMuteById(row.payload.id);
}

export async function initPalette() {
  setPaletteHooks({
    move: moveSelection,
    open: openSelected,
    clear: clearQuery,
    toggleMute: toggleSelectedMute,
    complete: (text) => fillPrompt(text),
    recall: () => {
      if (!lastQuery) return false;
      fillPrompt(lastQuery);
      return true;
    }
  });
  registerKey({
    id: 'cmd-help',
    display: '/help',
    label: 'Show the full keymap and command list',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-tabs',
    display: '/tabs',
    label: 'Search open tabs only',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-hist',
    display: '/hist',
    label: 'Search history only',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-bm',
    display: '/bm',
    label: 'Search bookmarks only',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-audio',
    display: '/audio',
    label: 'List audible or muted tabs',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-close',
    display: '/close',
    label: 'Close the highlighted open tab',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-copy',
    display: '/copy',
    label: 'Copy the highlighted row or all tabs as Markdown links',
    group: 'Slash commands',
    mode: 'command'
  });

  const input = document.getElementById('prompt');
  if (input) {
    input.addEventListener('input', () => setQuery(input.value));
  }

  const context = await currentTabContext();
  currentTabId = context.tabId;
  currentIncognito = context.incognito;
  sources.currentWindowId = context.windowId;

  const [tabs, bookmarks, history] = await Promise.all([loadTabs(), loadBookmarks(), loadHistory()]);
  sources.tabs = filterTabsByContext(tabs, currentIncognito);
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
      if (tab && tab.id != null && Boolean(tab.incognito) === currentIncognito) {
        sources.tabs = [...sources.tabs.filter((t) => t.id !== tab.id), tab];
        refreshIfNeeded();
      }
    });
    browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
      if (!tab || Boolean(tab.incognito) !== currentIncognito) return;
      const idx = sources.tabs.findIndex((t) => t.id === tabId);
      if (idx >= 0) sources.tabs[idx] = { ...sources.tabs[idx], ...tab };
      else sources.tabs.push(tab);
      const info = changeInfo || {};
      if (info.title || info.url || info.audible !== undefined || info.mutedInfo) refreshIfNeeded();
    });
  } catch {
  }

  let lastFocus = getState().focus;
  subscribe((state) => {
    if (state.focus === lastFocus) return;
    lastFocus = state.focus;
    if (state.focus === FOCUS.INSERT) {
      update({ resetSelection: false });
    } else if (state.paletteOpen && !String(state.query ?? '').trim()) {
      setState({ paletteOpen: false, paletteFoot: '' });
    }
  });

  update({ resetSelection: false });
  applyCommandHash();
  window.addEventListener('hashchange', applyCommandHash);
}

function applyCommandHash() {
  if (typeof location === 'undefined' || typeof history === 'undefined') return false;
  const text = decodeCommandHash(location.hash);
  if (!text) return false;
  history.replaceState(null, '', location.pathname + location.search);
  enterInsert();
  fillPrompt(`/${text}`);
  return true;
}

function refreshIfNeeded() {
  if (loaded) refresh();
}
