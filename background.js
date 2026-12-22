// First-run defaults, upgrade migrations and the address-bar (omnibox)
// command line for the fixed `tt` keyword. The pure parsing/ranking rules live
// in src/parse.js and src/ranking.js so the page and background share them.

import {
  DEFAULT_BANGS,
  OMNIBOX_HINT,
  withXBang,
  parseOmniboxInput,
  encodeTabContent,
  encodeUrlContent,
  encodeCmdContent,
  encodeSearchContent,
  decodeOmniboxContent,
  commandHash,
  escapeOmniboxText
} from './src/parse.js';
import { rankAll } from './src/ranking.js';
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
      // ignore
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
      // Migration is best effort.
    }
  }
});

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
  const title = String(item?.title || item?.url || '').trim();
  const url = String(item?.url || '').trim();
  if (title && url && title !== url) return `${title} — ${url}`;
  return title || url;
}

function flattenBookmarks(nodes, out) {
  for (const node of nodes || []) {
    if (node && node.url) out.push({ id: node.id, title: node.title || node.url, url: node.url });
    if (node && node.children) flattenBookmarks(node.children, out);
  }
}

let suggestSeq = 0;

async function suggestionsFor(text, seq) {
  const cfg = await configForOmnibox();
  const bangs = Array.isArray(cfg.bangs) && cfg.bangs.length ? cfg.bangs : DEFAULT_BANGS;
  const parsed = parseOmniboxInput(text, bangs, cfg.bangsEnabled !== false);
  const active = await activeTab();
  const currentId = active?.id ?? null;
  const currentWindowId = active?.windowId ?? null;

  if (parsed.kind === 'empty') {
    let tabs = [];
    try {
      tabs = (await browser.tabs.query({})) || [];
    } catch {
      tabs = [];
    }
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
    return [
      {
        content: encodeUrlContent(parsed.url),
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

  let tabs = [];
  let tree = [];
  let history = [];
  try {
    [tabs, tree, history] = await Promise.all([
      browser.tabs.query({}),
      browser.bookmarks.getTree(),
      browser.history.search({ text: parsed.text, startTime: 0, maxResults: 100 })
    ]);
  } catch {
    tabs = [];
    tree = [];
    history = [];
  }
  if (seq !== suggestSeq) return [];
  const bookmarks = [];
  flattenBookmarks(tree, bookmarks);
  const ranked = rankAll(
    parsed.text,
    { tabs: tabs || [], bookmarks, history: history || [], namedSessions: [] },
    {
      maxResults: 5,
      currentId,
      currentWindowId,
      filterSearchResults: true,
      historyCapWhenStrong: 3
    }
  );
  const rows = [];
  for (const r of ranked.tabs) {
    rows.push({ content: encodeTabContent(r.item.id), description: escapeOmniboxText(describeItem(r.item)) });
  }
  for (const r of ranked.bookmarks) {
    rows.push({ content: encodeUrlContent(r.item.url), description: escapeOmniboxText(describeItem(r.item)) });
  }
  for (const r of ranked.history) {
    rows.push({ content: encodeUrlContent(r.item.url), description: escapeOmniboxText(describeItem(r.item)) });
  }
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
    const base = browser.runtime.getURL('newtab/newtab.html');
    return url === base || url.startsWith(`${base}#`) || url.startsWith(`${base}?`);
  } catch {
    return false;
  }
}

async function enterTab(id) {
  const target = await browser.tabs.get(Number(id));
  const typed = await activeTab();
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
  if (disposition === 'newForegroundTab') {
    await browser.tabs.create({ url, active: true });
    return;
  }
  if (disposition === 'newBackgroundTab') {
    await browser.tabs.create({ url, active: false });
    return;
  }
  const current = await activeTab();
  if (current && current.id != null) await browser.tabs.update(current.id, { url });
  else await browser.tabs.create({ url, active: true });
}

async function searchWithDisposition(query, disposition) {
  const q = String(query ?? '');
  if (!q) return;
  if (disposition === 'newForegroundTab' || disposition === 'newBackgroundTab') {
    const tab = await browser.tabs.create({ active: disposition === 'newForegroundTab' });
    try {
      await browser.search.search({ query: q, tabId: tab.id });
    } catch {
      // The browser's search service is best effort here.
    }
    return;
  }
  const current = await activeTab();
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
    if (decoded.type === 'url') {
      const url = String(decoded.url || '');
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
      const pageUrl = `${browser.runtime.getURL('newtab/newtab.html')}${commandHash(text)}`;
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
    // ignore
  }
}

resetDefaultSuggestion();
browser.omnibox.onInputStarted.addListener(() => {
  resetDefaultSuggestion();
});
browser.omnibox.onInputCancelled.addListener(() => {
  resetDefaultSuggestion();
});
browser.omnibox.onInputChanged.addListener((text, suggest) => {
  const seq = ++suggestSeq;
  suggestionsFor(text, seq)
    .then((list) => {
      if (seq !== suggestSeq) return;
      suggest(list);
    })
    .catch(() => {
      if (seq === suggestSeq) suggest([]);
    });
});
browser.omnibox.onInputEntered.addListener((text, disposition) => {
  void handleInputEntered(text, disposition);
});
