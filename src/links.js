// Quick links: hotkey assignment, validation, jump-to-existing and opening.

import { getState, setState, showToast, subscribe } from './state.js';
import { setLinkHandler, isReservedKey, isAssignableHotkey } from './keys.js';
import { normalizeUrl, currentTabContext } from './tabdebt.js';
import { getStored, writeCache } from './storage.js';

export const WHEN_OPEN_MODES = ['jump', 'exact', 'new'];

export const DEFAULT_LINKS = [
  { id: 'github', name: 'github', url: 'https://github.com', hotkey: 'g', container: null, whenOpen: 'jump' },
  { id: 'mail', name: 'mail', url: 'https://mail.google.com', hotkey: 'm', container: null, whenOpen: 'jump' },
  { id: 'youtube', name: 'youtube', url: 'https://youtube.com', hotkey: 'y', container: null, whenOpen: 'jump' },
  { id: 'calendar', name: 'calendar', url: 'https://calendar.google.com', hotkey: 'c', container: null, whenOpen: 'jump' },
  { id: 'drive', name: 'drive', url: 'https://drive.google.com', hotkey: 'd', container: null, whenOpen: 'jump' },
  { id: 'notion', name: 'notion', url: 'https://notion.so', hotkey: 'n', container: null, whenOpen: 'jump' },
  { id: 'reddit', name: 'reddit', url: 'https://reddit.com', hotkey: 'r', container: null, whenOpen: 'jump' }
];

export const WHEN_OPEN_LABELS = {
  jump: 'if already open, jump to it',
  exact: 'jump only to the exact page',
  new: 'always open another'
};

export function normalizeLinkUrl(input) {
  let raw = String(input ?? '').trim();
  if (!raw) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(raw)) raw = `https://${raw}`;
  let u;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  if (!u.hostname || !u.hostname.includes('.')) {
    if (u.hostname !== 'localhost') return null;
  }
  const path = u.pathname.replace(/\/+$/, '');
  return `${u.origin}${path}`;
}

export function suggestHotkey(name, links = [], editingId = null) {
  const used = new Set(
    (links || []).filter((l) => l && l.id !== editingId).map((l) => String(l.hotkey || '').toLowerCase())
  );
  const free = (ch) => !used.has(ch) && isAssignableHotkey(ch);
  for (const ch of String(name ?? '').toLowerCase()) {
    if (ch >= 'a' && ch <= 'z' && free(ch)) return ch;
  }
  for (const ch of 'abcdefghijklmnopqrstuvwxyz') {
    if (free(ch)) return ch;
  }
  for (const ch of '0456789') {
    if (free(ch)) return ch;
  }
  return '';
}

function slugify(name) {
  const slug = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'link';
}

export function makeLinkId(name, links = []) {
  const base = slugify(name);
  const taken = new Set((links || []).map((l) => l.id));
  if (!taken.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${base}-${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}

// Returns { ok, errors: {name?, url?, hotkey?}, link }. Pure and shared by the
// quick-link editor and raw JSON validation.
export function validateLinkInput(input, allLinks = [], editingId = null) {
  const errors = {};
  const name = String(input?.name ?? '').trim();
  const urlRaw = String(input?.url ?? '').trim();
  const hotkey = String(input?.hotkey ?? '').trim().toLowerCase();
  const container = input?.container ? String(input.container) : null;
  const whenOpen = input?.whenOpen == null ? 'jump' : String(input.whenOpen);

  if (!name) errors.name = 'name is required';
  else if (name.length > 40) errors.name = 'name is too long';

  const url = normalizeLinkUrl(urlRaw);
  if (!url) errors.url = 'enter a valid http(s) url';

  if (!hotkey) errors.hotkey = 'pick a hotkey';
  else if (isReservedKey(hotkey)) errors.hotkey = `"${hotkey}" is reserved`;
  else if (!/^[a-z0-9]$/.test(hotkey) || !isAssignableHotkey(hotkey)) {
    errors.hotkey = 'use one letter a-z or digit 0 or 4-9';
  } else if (allLinks.some((l) => l && l.id !== editingId && String(l.hotkey).toLowerCase() === hotkey)) {
    errors.hotkey = `"${hotkey}" is already used`;
  }

  if (!WHEN_OPEN_MODES.includes(whenOpen)) errors.whenOpen = 'must be jump, exact or new';

  const ok = Object.keys(errors).length === 0;
  if (!ok) return { ok, errors, link: null };

  return {
    ok,
    errors,
    link: {
      id: editingId && allLinks.some((l) => l.id === editingId) ? editingId : makeLinkId(name, allLinks),
      name,
      url,
      hotkey,
      container,
      whenOpen
    }
  };
}

// The visible label for a quick link. When a link is named after its own
// hotkey (for example name "x" with hotkey "x"), show the name once.
export function quickLinkParts(link) {
  const key = String(link?.hotkey ?? '').toLowerCase();
  const name = String(link?.name ?? '');
  if (name.trim().toLowerCase() === key.trim().toLowerCase()) {
    return [{ className: 'ql-key ql-name', text: name }];
  }
  return [
    { className: 'ql-key', text: key },
    { className: 'ql-name', text: name }
  ];
}

export function linkForHotkey(links, key) {
  const k = String(key ?? '').toLowerCase();
  if (!k) return null;
  return (links || []).find((l) => l && String(l.hotkey).toLowerCase() === k) || null;
}

function prefixMatches(url, target) {
  if (url === target) return true;
  if (!url.startsWith(target)) return false;
  const next = url[target.length];
  return next === '/' || next === '?';
}

// Find an existing tab that already serves this link. jump (default) matches
// the origin, plus the path prefix when the link has a non-root path; exact
// only matches the same normalised URL; new never matches. Current window
// wins, then most recently accessed. With a container target, only tabs in
// that cookie store match.
export function findJumpTarget(link, tabs, currentWindowId = null, cookieStoreId = null, mode = null) {
  const target = normalizeLinkUrl(link?.url);
  if (!target) return null;
  const whenOpen = mode || link?.whenOpen || 'jump';
  if (whenOpen === 'new') return null;
  const exactTarget = normalizeUrl(link.url);
  const candidates = [];
  for (const tab of tabs || []) {
    if (!tab || !tab.url) continue;
    if (cookieStoreId && (tab.cookieStoreId || 'firefox-default') !== cookieStoreId) continue;
    const norm = normalizeUrl(tab.url);
    if (!norm) continue;
    const matches = whenOpen === 'exact' ? norm === exactTarget : prefixMatches(norm, target);
    if (!matches) continue;
    candidates.push(tab);
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const aw = a.windowId === currentWindowId ? 1 : 0;
    const bw = b.windowId === currentWindowId ? 1 : 0;
    if (aw !== bw) return bw - aw;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  return candidates[0];
}

// A link gets the dim dot when a matching tab is already open. "new" links
// never match, so they never show a dot.
export function linkHasOpenTab(link, tabs, currentWindowId = null, cookieStoreId = null) {
  if (!link || (link.whenOpen || 'jump') === 'new') return false;
  return Boolean(findJumpTarget(link, tabs, currentWindowId, cookieStoreId, link.whenOpen || 'jump'));
}

export function openLinkIdsFor(links, tabs, currentWindowId = null, containerResolver = null) {
  const ids = [];
  for (const link of links || []) {
    let cookieStoreId = null;
    if (link && link.container && typeof containerResolver === 'function') {
      try {
        cookieStoreId = containerResolver(link) || null;
      } catch {
        cookieStoreId = null;
      }
    }
    if (linkHasOpenTab(link, tabs, currentWindowId, cookieStoreId)) ids.push(link.id);
  }
  return ids;
}

// --- opening --------------------------------------------------------------

let linkContainerResolver = null;

// containers.js plugs in here: returns a cookieStoreId when the link should
// open in a container, otherwise null.
export function setLinkContainerResolver(fn) {
  linkContainerResolver = typeof fn === 'function' ? fn : null;
}

function containerForLink(link) {
  if (!link || !link.container) return null;
  try {
    return linkContainerResolver ? linkContainerResolver(link) || null : null;
  } catch {
    return null;
  }
}

async function createTabIn(options, cookieStoreId) {
  try {
    if (cookieStoreId) return await browser.tabs.create({ ...options, cookieStoreId });
  } catch {
    // cookies permission missing or the container is gone: fall back below
  }
  return browser.tabs.create(options);
}

async function openInContainerTab(url, cookieStoreId, sourceTabId) {
  // tabs.create makes the new tab active, so close the caller's tab by id.
  try {
    await browser.tabs.create({ url, active: true, cookieStoreId });
  } catch {
    return false;
  }
  if (sourceTabId != null) {
    try {
      await browser.tabs.remove(sourceTabId);
    } catch {
      // already gone
    }
  }
  return true;
}

export async function openLink(link, { forceFresh = false, background = false } = {}) {
  if (!link || !link.url) return;
  const cfg = getState().config || {};
  const ctx = await currentTabContext();
  const cookieStoreId = containerForLink(link);

  if (background) {
    try {
      await createTabIn({ url: link.url, active: false }, cookieStoreId);
    } catch {
      // ignore
    }
    return;
  }

  const whenOpen = link.whenOpen || 'jump';
  const jump = !forceFresh && whenOpen !== 'new';
  if (jump) {
    let tabs = [];
    try {
      tabs = (await browser.tabs.query({})) || [];
    } catch {
      tabs = [];
    }
    const target = findJumpTarget(link, tabs, ctx.windowId, cookieStoreId, whenOpen);
    if (target && target.id !== ctx.tabId) {
      try {
        await browser.tabs.update(target.id, { active: true });
        if (target.windowId != null) await browser.windows.update(target.windowId, { focused: true });
        if (ctx.tabId != null) await browser.tabs.remove(ctx.tabId);
      } catch {
        // The tab vanished between query and update.
      }
      return;
    }
  }

  if (cookieStoreId) {
    // tabs.update cannot move a tab into another container, so open a fresh
    // tab in it and close this one.
    if (await openInContainerTab(link.url, cookieStoreId, ctx.tabId)) return;
  }

  if (ctx.tabId == null) return;
  try {
    await browser.tabs.update(ctx.tabId, { url: link.url });
  } catch {
    // ignore
  }
}

let addHandler = null;

export function setAddLinkHandler(fn) {
  addHandler = fn;
}

export function requestAddLink() {
  if (typeof addHandler === 'function') addHandler();
  else showToast('quick links are edited in config');
}

export async function loadLinks() {
  // config.js owns loading state.config; only fill in links early if needed.
  if (getState().config) return;
  const stored = await getStored('config');
  const links = stored.config && Array.isArray(stored.config.links) ? stored.config.links : DEFAULT_LINKS;
  const prev = getState().config || {};
  setState({ config: { ...prev, links } });
  writeCache({ links });
}

let openLinksTimer = null;
let lastTabList = null;
let lastLinksSig = '';

function linksShape(links) {
  return JSON.stringify((links || []).map((l) => [l && l.id, l && l.url, l && l.whenOpen, l && l.container]));
}

async function refreshOpenLinks() {
  try {
    lastTabList = (await browser.tabs.query({})) || [];
  } catch {
    lastTabList = [];
  }
  const links = getState().config?.links || [];
  lastLinksSig = linksShape(links);
  const ids = openLinkIdsFor(links, lastTabList, null, containerForLink);
  const prev = getState().openLinkIds || [];
  if (ids.join('\u0000') !== prev.join('\u0000')) setState({ openLinkIds: ids });
}

function scheduleOpenLinks() {
  if (openLinksTimer) return;
  openLinksTimer = setTimeout(() => {
    openLinksTimer = null;
    refreshOpenLinks();
  }, 150);
}

export function initLinks() {
  setLinkHandler((key, opts = {}) => {
    const link = linkForHotkey(getState().config?.links, key);
    if (!link) return false;
    openLink(link, { forceFresh: Boolean(opts.shift) });
    return true;
  });
  for (const evt of ['onCreated', 'onRemoved', 'onUpdated', 'onActivated']) {
    try {
      browser.tabs[evt].addListener(scheduleOpenLinks);
    } catch {
      // ignore missing event
    }
  }
  subscribe((state) => {
    const sig = linksShape(state.config?.links);
    if (sig === lastLinksSig || !lastTabList) return;
    lastLinksSig = sig;
    const ids = openLinkIdsFor(state.config?.links || [], lastTabList, null, containerForLink);
    const prev = state.openLinkIds || [];
    if (ids.join('\u0000') !== prev.join('\u0000')) setState({ openLinkIds: ids });
  });
  loadLinks();
  refreshOpenLinks();
}
