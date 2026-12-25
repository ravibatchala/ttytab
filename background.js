// First-run defaults, upgrade migrations and the address-bar (omnibox)
// command line for the fixed `tt` keyword. The pure parsing/ranking rules live
// in src/parse.js and src/ranking.js so the page and background share them.

import {
  DEFAULT_BANGS,
  OMNIBOX_HINT,
  withXBang,
  parseOmniboxInput,
  encodeTabContent,
  encodeOpenContent,
  encodeCmdContent,
  encodeSearchContent,
  decodeOmniboxContent,
  commandHash,
  escapeOmniboxText,
  omniboxDescription
} from './src/parse.js';
import { rankAll, filterTabsByContext } from './src/ranking.js';
import { recentTabs } from './src/recents.js';

const DEFAULT_LINKS = [
  { id: 'github', name: 'github', url: 'https://github.com', hotkey: 'g', whenOpen: 'jump' },
  { id: 'mail', name: 'mail', url: 'https://mail.google.com', hotkey: 'm', whenOpen: 'jump' },
  { id: 'youtube', name: 'youtube', url: 'https://youtube.com', hotkey: 'y', whenOpen: 'jump' },
  { id: 'calendar', name: 'calendar', url: 'https://calendar.google.com', hotkey: 'c', whenOpen: 'jump' },
  { id: 'drive', name: 'drive', url: 'https://drive.google.com', hotkey: 'd', whenOpen: 'jump' },
  { id: 'notion', name: 'notion', url: 'https://notion.so', hotkey: 'n', whenOpen: 'jump' },
  { id: 'reddit', name: 'reddit', url: 'https://reddit.com', hotkey: 'r', whenOpen: 'jump' }
];

const DEFAULT_CONFIG = {
  theme: 'auto',
  clock12h: false,
  staleDays: 3,
  tabScope: 'window',
  jumpToExisting: true,
  sweptMax: 20,
  sweptRetentionDays: 30,
  links: DEFAULT_LINKS
};

browser.runtime.onInstalled.addListener(async ({ reason }) => {
  if (reason === 'install') {
    try {
      const stored = await browser.storage.local.get('config');
      if (!stored.config) await browser.storage.local.set({ config: DEFAULT_CONFIG });
    } catch {
    }
  }
  if (reason === 'update' || reason === 'install') {
    try {
      const stored = await browser.storage.local.get('config');
      if (stored.config && Array.isArray(stored.config.bangs)) {
        const bangs = withXBang(stored.config.bangs);
        if (bangs !== stored.config.bangs) {
          await browser.storage.local.set({ config: { ...stored.config, bangs } });
        }
      }
    } catch {
    }
  }
});

// --- toolbar button and extension shortcuts ------------------------------

function openTtytabPage(hash = '') {
  try {
    return browser.tabs.create({ url: `${browser.runtime.getURL('ttytab/ttytab.html')}${hash}` });
  } catch {
    return Promise.resolve(null);
  }
}

try {
  if (browser.action && browser.action.onClicked && typeof browser.action.onClicked.addListener === 'function') {
    browser.action.onClicked.addListener(() => openTtytabPage());
  }
} catch {
  // Toolbar action is optional in some builds.
}

try {
  if (browser.commands && browser.commands.onCommand && typeof browser.commands.onCommand.addListener === 'function') {
    browser.commands.onCommand.addListener((command) => {
      if (command === 'open-ttytab') return openTtytabPage();
      if (command === 'open-saved') return openTtytabPage('#saved');
      return undefined;
    });
  }
} catch {
  // Manifest commands are optional.
}

// --- address-bar command line (tt keyword) -------------------------------

async function activeTab() {
  try {
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
    return tab || null;
  } catch {
    return null;
  }
}

async function configForOmnibox() {
  try {
    const stored = await browser.storage.local.get('config');
    return stored.config || {};
  } catch {
    return {};
  }
}

function describeItem(item) {
  return omniboxDescription(item);
}

function flattenBookmarks(nodes, out) {
  for (const node of nodes || []) {
    if (node && node.url) out.push({ id: node.id, title: node.title || node.url, url: node.url });
    if (node && node.children) flattenBookmarks(node.children, out);
  }
}

const BOOKMARKS_TTL_MS = 5000;
let bookmarksCache = { at: 0, items: [] };

function invalidateBookmarksCache() {
  bookmarksCache = { at: 0, items: [] };
}

async function bookmarksForSuggestions() {
  const now = Date.now();
  if (bookmarksCache.at && now - bookmarksCache.at < BOOKMARKS_TTL_MS) return bookmarksCache.items;
  let tree = [];
  try {
    tree = (await browser.bookmarks.getTree()) || [];
  } catch {
    tree = [];
  }
  const items = [];
  flattenBookmarks(tree, items);
  bookmarksCache = { at: Date.now(), items };
  return items;
}

for (const eventName of ['onCreated', 'onChanged', 'onRemoved', 'onMoved', 'onImportBegan', 'onImportEnded']) {
  try {
    if (browser.bookmarks && browser.bookmarks[eventName] && typeof browser.bookmarks[eventName].addListener === 'function') {
      browser.bookmarks[eventName].addListener(invalidateBookmarksCache);
    }
  } catch {
    // Bookmark invalidation listeners are best effort.
  }
}

async function safeCall(fn, fallback) {
  try {
    const value = await fn();
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

let suggestSeq = 0;
let suggestTimer = null;

// Short-lived map from an opaque `open:<n>` suggestion token to its URL.
// Memory handles the common immediate pick; storage.session covers an event
// page restart between suggestions appearing and the user pressing Enter.
const OMNI_OPEN_KEY = 'ttytab.omnibox.open.v1';
let openTargets = {};

function rememberOpenTargets(targets) {
  openTargets = targets;
  try {
    if (browser.storage && browser.storage.session && typeof browser.storage.session.set === 'function') {
      void browser.storage.session.set({ [OMNI_OPEN_KEY]: targets }).catch(() => {});
    }
  } catch {
    // Session storage is only a restart bridge; memory is enough normally.
  }
}

async function resolveOpenTarget(token) {
  if (token != null && Object.prototype.hasOwnProperty.call(openTargets, token)) return openTargets[token];
  try {
    if (browser.storage && browser.storage.session && typeof browser.storage.session.get === 'function') {
      const stored = await browser.storage.session.get(OMNI_OPEN_KEY);
      const targets = stored && stored[OMNI_OPEN_KEY];
      if (targets && token != null && Object.prototype.hasOwnProperty.call(targets, token)) return targets[token];
    }
  } catch {
  }
  return '';
}

function nextOpenContent(url, targets) {
  const token = String(Object.keys(targets).length + 1);
  targets[token] = url;
  return encodeOpenContent(token);
}

function cancelPendingSuggestions() {
  if (suggestTimer !== null) {
    clearTimeout(suggestTimer);
    suggestTimer = null;
  }
}

async function suggestionsFor(text, seq) {
  const cfg = await configForOmnibox();
  const bangs = Array.isArray(cfg.bangs) && cfg.bangs.length ? cfg.bangs : DEFAULT_BANGS;
  const parsed = parseOmniboxInput(text, bangs, cfg.bangsEnabled !== false);
  const active = await activeTab();
  const currentId = active?.id ?? null;
  const currentWindowId = active?.windowId ?? null;
  const incognito = Boolean(active?.incognito);

  if (parsed.kind === 'empty') {
    let tabs = [];
    try {
      tabs = (await browser.tabs.query({})) || [];
    } catch {
      tabs = [];
    }
    tabs = filterTabsByContext(tabs, incognito);
    if (seq !== suggestSeq) return [];
    const recent = recentTabs(tabs, {
      currentWindowId,
      currentTabId: currentId,
      limit: 5
    });
    return recent.map((tab) => ({
      content: encodeTabContent(tab.id),
      description: escapeOmniboxText(describeItem(tab))
    }));
  }
  if (parsed.kind === 'bang') {
    const targets = {};
    const content = nextOpenContent(parsed.url, targets);
    rememberOpenTargets(targets);
    return [
      {
        content,
        description: escapeOmniboxText(parsed.title)
      }
    ];
  }
  if (parsed.kind === 'command') {
    return [
      {
        content: encodeCmdContent(parsed.command),
        description: escapeOmniboxText(parsed.title)
      }
    ];
  }

  const [rawTabs, bookmarks, history] = await Promise.all([
    safeCall(() => browser.tabs.query({}), []),
    bookmarksForSuggestions(),
    safeCall(() => browser.history.search({ text: parsed.text, startTime: 0, maxResults: 100 }), [])
  ]);
  if (seq !== suggestSeq) return [];
  const tabs = filterTabsByContext(rawTabs, incognito);
  const ranked = rankAll(
    parsed.text,
    { tabs, bookmarks, history, namedSessions: [] },
    {
      maxResults: 5,
      currentId,
      currentWindowId,
      filterSearchResults: true,
      historyCapWhenStrong: 3
    }
  );
  const rows = [];
  const targets = {};
  for (const r of ranked.tabs) {
    rows.push({ content: encodeTabContent(r.item.id), description: escapeOmniboxText(describeItem(r.item)) });
  }
  for (const r of ranked.bookmarks) {
    rows.push({ content: nextOpenContent(r.item.url, targets), description: escapeOmniboxText(describeItem(r.item)) });
  }
  for (const r of ranked.history) {
    rows.push({ content: nextOpenContent(r.item.url, targets), description: escapeOmniboxText(describeItem(r.item)) });
  }
  rememberOpenTargets(targets);
  const list = rows.slice(0, 5);
  list.push({
    content: encodeSearchContent(parsed.text),
    description: `Search the web for '${parsed.text}'`
  });
  return list.slice(0, 6);
}

function isBlankTab(tab) {
  const url = String(tab?.url || '');
  if (url === 'about:newtab' || url === 'about:blank') return true;
  try {
    const base = browser.runtime.getURL('ttytab/ttytab.html');
    return url === base || url.startsWith(`${base}#`) || url.startsWith(`${base}?`);
  } catch {
    return false;
  }
}

async function enterTab(id) {
  const target = await browser.tabs.get(Number(id));
  const typed = await activeTab();
  // Suggestions are filtered by context, but guard again: a normal omnibox
  // session must never activate a private tab (or vice versa).
  if (Boolean(target.incognito) !== Boolean(typed?.incognito)) return;
  await browser.tabs.update(target.id, { active: true });
  if (target.windowId != null) await browser.windows.update(target.windowId, { focused: true });
  if (typed && typed.id !== target.id && isBlankTab(typed)) {
    try {
      await browser.tabs.remove(typed.id);
    } catch {
      // Typed tab already gone.
    }
  }
}

async function openUrlWithDisposition(url, disposition) {
  const current = await activeTab();
  if (disposition === 'newForegroundTab' || disposition === 'newBackgroundTab') {
    const props = { url, active: disposition === 'newForegroundTab' };
    if (current && current.windowId != null) props.windowId = current.windowId;
    await browser.tabs.create(props);
    return;
  }
  if (current && current.id != null) await browser.tabs.update(current.id, { url });
  else await browser.tabs.create({ url, active: true });
}

async function searchWithDisposition(query, disposition) {
  const q = String(query ?? '');
  if (!q) return;
  const current = await activeTab();
  if (disposition === 'newForegroundTab' || disposition === 'newBackgroundTab') {
    const foreground = disposition === 'newForegroundTab';
    const props = { url: 'about:blank', active: false };
    if (current && current.windowId != null) props.windowId = current.windowId;
    const tab = await browser.tabs.create(props);
    try {
      await browser.search.search({ query: q, tabId: tab.id });
      if (foreground) await browser.tabs.update(tab.id, { active: true });
    } catch {
      // The browser's search service is best effort here.
      if (foreground) {
        try {
          await browser.tabs.update(tab.id, { active: true });
        } catch {
          // Tab vanished.
        }
      }
    }
    return;
  }
  if (current && current.id != null) await browser.search.search({ query: q, tabId: current.id });
  else await browser.search.search({ query: q });
}

async function handleInputEntered(rawContent, disposition) {
  const decoded = decodeOmniboxContent(rawContent);
  try {
    if (decoded.type === 'tab') {
      await enterTab(decoded.id);
      return;
    }
    if (decoded.type === 'url' || decoded.type === 'open') {
      const url = decoded.type === 'open' ? await resolveOpenTarget(decoded.token) : String(decoded.url || '');
      let parsedUrl;
      try {
        parsedUrl = new URL(url);
      } catch {
        return;
      }
      if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') return;
      await openUrlWithDisposition(url, disposition);
      return;
    }
    if (decoded.type === 'cmd') {
      const text = String(decoded.text || '').trim();
      if (!text) return;
      const pageUrl = `${browser.runtime.getURL('ttytab/ttytab.html')}${commandHash(text)}`;
      const current = await activeTab();
      if (current && current.id != null) await browser.tabs.update(current.id, { url: pageUrl });
      else await browser.tabs.create({ url: pageUrl, active: true });
      return;
    }
    await searchWithDisposition(decoded.text, disposition);
  } catch {
    // An address-bar action must never throw an unhandled rejection.
  }
}

function resetDefaultSuggestion() {
  try {
    browser.omnibox.setDefaultSuggestion({ description: escapeOmniboxText(OMNIBOX_HINT) });
  } catch {
  }
}

resetDefaultSuggestion();
browser.omnibox.onInputStarted.addListener(() => {
  cancelPendingSuggestions();
  suggestSeq += 1;
  resetDefaultSuggestion();
});
browser.omnibox.onInputCancelled.addListener(() => {
  cancelPendingSuggestions();
  suggestSeq += 1;
  resetDefaultSuggestion();
});
// A short debounce keeps fast typing from querying tabs/history on every
// keystroke; the seq guard drops any late response from an older query.
const SUGGESTION_DEBOUNCE_MS = 80;
browser.omnibox.onInputChanged.addListener((text, suggest) => {
  const seq = ++suggestSeq;
  cancelPendingSuggestions();
  suggestTimer = setTimeout(() => {
    suggestTimer = null;
    if (seq !== suggestSeq) return;
    suggestionsFor(text, seq)
      .then((list) => {
        if (seq !== suggestSeq) return;
        suggest(list);
      })
      .catch(() => {
        if (seq === suggestSeq) suggest([]);
      });
  }, SUGGESTION_DEBOUNCE_MS);
});
browser.omnibox.onInputEntered.addListener((text, disposition) => {
  cancelPendingSuggestions();
  suggestSeq += 1;
  void handleInputEntered(text, disposition);
});
