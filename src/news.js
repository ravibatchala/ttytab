// Optional news headlines: user-supplied RSS/Atom feeds, fetched with host
// permission, parsed as text, cached for 30 minutes and shown 4 at a time.

import { getState, showToast } from './state.js';
import { registerCommand, refresh as refreshPalette } from './palette.js';
import { registerConfigSection, rereadConfigDialog, updateConfig } from './config.js';
import { getStored, setStored } from './storage.js';
import { relativeTime } from './sessions.js';
import { normalizeUrl } from './tabdebt.js';

export const NEWS_TTL = 30 * 60 * 1000;
export const NEWS_ITEMS = 4;
const MAX_FEED_BYTES = 512 * 1024;

// --- pure helpers ---------------------------------------------------------

export function feedHost(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Host permission patterns have no port and wildcard the path.
export function feedOriginPattern(feedUrl) {
  try {
    const u = new URL(String(feedUrl ?? '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname) return null;
    return `${u.protocol}//${u.hostname}/*`;
  } catch {
    return null;
  }
}

export function feedOrigins(feeds) {
  const out = new Set();
  for (const feed of feeds || []) {
    const pattern = feedOriginPattern(feed);
    if (pattern) out.add(pattern);
  }
  return [...out];
}

export function sameFeeds(a, b) {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) if (listA[i] !== listB[i]) return false;
  return true;
}

export function isCacheFresh(cache, now = Date.now(), ttl = NEWS_TTL) {
  if (!cache || !Array.isArray(cache.items) || !Number.isFinite(cache.fetchedAt)) return false;
  const age = now - cache.fetchedAt;
  return age >= 0 && age < ttl;
}

export function isCacheUsable(cache, feeds, now = Date.now(), ttl = NEWS_TTL) {
  return isCacheFresh(cache, now, ttl) && sameFeeds(cache.feeds, feeds);
}

export function safeHttpUrl(value) {
  try {
    const u = new URL(String(value ?? '').trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (!u.hostname) return null;
    return u.href;
  } catch {
    return null;
  }
}

// Collapse whitespace and strip control characters; headlines are single-line
// plain text and are only ever rendered with textContent.
export function cleanHeadline(text, max = 140) {
  const flat = String(text ?? '')
    .replace(/[\u0000-\u001f\u007f]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (flat.length <= max) return flat;
  return `${flat.slice(0, Math.max(1, max - 1)).trimEnd()}\u2026`;
}

export function mergeHeadlines(lists, max = NEWS_ITEMS) {
  const seen = new Set();
  const all = [];
  for (const list of lists || []) {
    for (const item of list || []) {
      if (!item || !item.title || !item.link) continue;
      const link = safeHttpUrl(item.link);
      if (!link) continue;
      const key = normalizeUrl(link) || link;
      if (seen.has(key)) continue;
      seen.add(key);
      const source = cleanHeadline(item.source, 48) || feedHost(link) || 'feed';
      all.push({
        title: cleanHeadline(item.title, 160),
        link,
        source,
        publishedAt: Number.isFinite(item.publishedAt) ? item.publishedAt : null
      });
    }
  }
  all.sort((a, b) => {
    if (a.publishedAt == null && b.publishedAt == null) return 0;
    if (a.publishedAt == null) return 1;
    if (b.publishedAt == null) return -1;
    return b.publishedAt - a.publishedAt;
  });
  return all.slice(0, Math.max(0, max));
}

export function ageLabel(publishedAt, now = Date.now()) {
  if (!Number.isFinite(publishedAt)) return 'undated';
  return relativeTime(publishedAt, now);
}

function infoRow(title, note = '') {
  return { tag: 'news', title, note, positions: [], kind: 'info', payload: {} };
}

export function headlineRow(item, now = Date.now()) {
  return {
    tag: 'news',
    title: item.title,
    note: `${item.source} \u00b7 ${ageLabel(item.publishedAt, now)}`,
    positions: [],
    kind: 'url',
    payload: { url: item.link }
  };
}

export function buildNewsRows({ config, cache, now = Date.now(), loading = false, error = '' }) {
  const news = config?.news;
  if (!news?.enabled) return [infoRow('news is off', 'enable it in , config')];
  const feeds = Array.isArray(news.feeds) ? news.feeds : [];
  if (!feeds.length) return [infoRow('news has no feeds', 'add feed urls in , config')];

  const fresh = isCacheFresh(cache, now) && sameFeeds(cache?.feeds, feeds);
  if (!fresh) {
    if (loading) return [infoRow('fetching headlines\u2026', '')];
    if (error) return [infoRow(error, 'check feeds and host access in , config')];
    return [infoRow('fetching headlines\u2026', '')];
  }
  const items = Array.isArray(cache.items) ? cache.items : [];

  const rows = items.slice(0, NEWS_ITEMS).map((item) => headlineRow(item, now));
  if (!rows.length) return [infoRow('no headlines in those feeds', '')];
  rows.push(infoRow(`${rows.length} items, then done`));
  return rows;
}

// --- feed parsing (runtime, DOMParser) ------------------------------------

function childText(el, names) {
  for (const name of names) {
    for (const child of el.children || []) {
      if (child.localName === name) {
        const text = child.textContent;
        if (text && text.trim()) return text;
      }
    }
  }
  return '';
}

function itemLink(el) {
  const links = [...(el.children || [])].filter((c) => c.localName === 'link');
  for (const l of links) {
    const href = l.getAttribute('href');
    const rel = (l.getAttribute('rel') || '').toLowerCase();
    if (href && (rel === '' || rel === 'alternate')) return href;
  }
  for (const l of links) {
    const text = l.textContent.trim();
    if (text) return text;
  }
  const guid = childText(el, ['guid', 'id']);
  if (/^https?:\/\//i.test(guid.trim())) return guid.trim();
  return '';
}

function itemDate(el) {
  const raw = childText(el, ['pubDate', 'published', 'updated', 'date', 'created']);
  if (!raw) return null;
  const t = Date.parse(raw.trim());
  return Number.isFinite(t) ? t : null;
}

function byLocalName(root, name) {
  if (!root || typeof root.getElementsByTagNameNS !== 'function') return [];
  return [...root.getElementsByTagNameNS('*', name)];
}

// Parse RSS 2.0, RSS 1.0/RDF and Atom as untrusted text. No scripts run and
// only http(s) links survive.
export function parseFeedText(text, feedUrl, now = Date.now()) {
  if (typeof text !== 'string' || !text.trim()) return [];
  let doc;
  try {
    doc = new DOMParser().parseFromString(text, 'application/xml');
  } catch {
    return [];
  }
  if (!doc) return [];
  if (byLocalName(doc, 'parsererror').length) return [];
  const root = doc.documentElement;
  if (!root) return [];

  const channel = [...(root.children || [])].find((c) => c.localName === 'channel') || root;
  const channelTitle = cleanHeadline(childText(channel, ['title']), 48);
  const fallback = feedHost(feedUrl);

  let nodes = byLocalName(doc, 'item');
  if (!nodes.length) nodes = byLocalName(doc, 'entry');

  const items = [];
  for (const el of nodes) {
    const title = cleanHeadline(childText(el, ['title']), 160);
    if (!title) continue;
    const link = safeHttpUrl(itemLink(el));
    if (!link) continue;
    const ownSource = cleanHeadline(childText(el, ['source']), 48);
    items.push({
      title,
      link,
      source: ownSource || channelTitle || fallback || 'feed',
      publishedAt: itemDate(el)
    });
  }
  return items;
}

// --- runtime state --------------------------------------------------------

let cache = null;
let loading = false;
let error = '';
let lastAttempt = 0;
let feedDraftActive = false;
let feedDraftInput = null;

const FEED_TIMEOUT = 10000;

async function loadFeed(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT);
  try {
    const res = await fetch(url, { credentials: 'omit', cache: 'no-store', redirect: 'follow', signal: controller.signal });
    if (!res.ok) return { items: [], failed: true };
    const text = await res.text();
    if (!text || text.length > MAX_FEED_BYTES) return { items: [], failed: true };
    const items = parseFeedText(text, url, Date.now());
    return { items, failed: false };
  } catch {
    return { items: [], failed: true };
  } finally {
    clearTimeout(timer);
  }
}

export async function refreshNews() {
  if (loading) return;
  const cfg = getState().config;
  const news = cfg?.news;
  const feeds = Array.isArray(news?.feeds) ? news.feeds : [];
  if (!news?.enabled || !feeds.length) {
    refreshPalette();
    return;
  }

  loading = true;
  error = '';
  lastAttempt = Date.now();
  refreshPalette();

  const results = await Promise.all(feeds.map(loadFeed));
  loading = false;
  const now = Date.now();
  const items = mergeHeadlines(results.map((r) => r.items), NEWS_ITEMS);
  if (items.length) {
    cache = { fetchedAt: now, feeds: feeds.slice(), items };
    await setStored({ newsCache: cache });
    error = '';
  } else if (results.some((r) => r.failed)) {
    error = 'could not load feeds';
  } else {
    error = 'no headlines in those feeds';
  }
  refreshPalette();
}

function buildNewsRowsForPalette(now = Date.now()) {
  const cfg = getState().config;
  const feeds = cfg?.news?.feeds || [];
  const usable = cfg?.news?.enabled && feeds.length && isCacheUsable(cache, feeds, now);
  const shouldFetch = Boolean(cfg?.news?.enabled && feeds.length && !usable && !loading);
  if (shouldFetch && (!error || now - lastAttempt > 15000)) {
    refreshNews();
  }
  return buildNewsRows({ config: cfg, cache, now, loading, error });
}

export function clearNewsMemory() {
  cache = null;
  error = '';
  lastAttempt = 0;
}

// --- permissions ----------------------------------------------------------

export async function missingFeedOrigins(feeds) {
  const origins = feedOrigins(feeds);
  const missing = [];
  for (const origin of origins) {
    let granted = false;
    try {
      granted = await browser.permissions.contains({ origins: [origin] });
    } catch {
      granted = false;
    }
    if (!granted) missing.push(origin);
  }
  return missing;
}

// Must be called directly from a click handler.
export async function requestFeedAccess(feeds) {
  const origins = feedOrigins(feeds);
  if (!origins.length) return { ok: false, origins: [], message: 'no valid feed urls yet' };
  try {
    const granted = await browser.permissions.request({ origins });
    if (granted) return { ok: true, origins, message: '' };
    return { ok: false, origins, message: 'host permission denied \u2014 news needs access to those feed origins' };
  } catch {
    return { ok: false, origins, message: 'could not request host permission' };
  }
}

// --- config section -------------------------------------------------------

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function feedRow(feed, isDraft) {
  let current = feed;
  let idx = isDraft ? -1 : (getState().config?.news?.feeds || []).indexOf(feed);
  let draft = isDraft;

  const row = make('div', 'cfg-link-row');
  const input = make('input', 'cfg-input cfg-link-url cfg-feed-url');
  input.type = 'text';
  input.spellcheck = false;
  input.placeholder = 'https://example.com/feed.xml';
  input.value = feed;
  input.setAttribute('aria-label', 'Feed URL');

  const remove = make('button', 'cfg-icon-btn', '\u00d7');
  remove.type = 'button';
  remove.setAttribute('aria-label', 'Remove feed');

  const err = make('p', 'cfg-inline-error');
  err.setAttribute('role', 'alert');

  function save() {
    const value = input.value.trim();
    if (!value) {
      if (draft) {
        err.textContent = '';
        input.classList.remove('is-bad');
      } else {
        err.textContent = 'url: enter a valid http(s) feed url';
        input.classList.add('is-bad');
      }
      return;
    }
    if (!feedOriginPattern(value)) {
      err.textContent = 'url: enter a valid http(s) feed url';
      input.classList.add('is-bad');
      return;
    }
    const feeds = (getState().config?.news?.feeds || []).slice();
    if (draft) {
      if (feeds.includes(value)) {
        err.textContent = 'url: already added';
        input.classList.add('is-bad');
        return;
      }
      const ok = updateConfig((c) => { c.news.feeds = [...c.news.feeds, value]; });
      if (!ok) {
        err.textContent = 'could not save that feed';
        input.classList.add('is-bad');
        return;
      }
      draft = false;
      idx = (getState().config?.news?.feeds || []).indexOf(value);
      current = value;
      feedDraftActive = false;
      feedDraftInput = null;
      row.dataset.feed = '1';
    } else {
      if (idx < 0 || idx >= feeds.length) {
        // list shifted underneath; next render fixes the row
        return;
      }
      if (feeds.some((f, i) => i !== idx && f === value)) {
        err.textContent = 'url: already added';
        input.classList.add('is-bad');
        return;
      }
      feeds[idx] = value;
      const ok = updateConfig((c) => { c.news.feeds = feeds; });
      if (!ok) {
        err.textContent = 'could not save that feed';
        input.classList.add('is-bad');
        return;
      }
      current = value;
    }
    invalidateCache();
    err.textContent = '';
    input.classList.remove('is-bad');
  }

  input.addEventListener('input', save);

  remove.addEventListener('click', () => {
    if (draft) {
      feedDraftActive = false;
      feedDraftInput = null;
      row.remove();
      return;
    }
    updateConfig((c) => { c.news.feeds = c.news.feeds.filter((f) => f !== current); });
    invalidateCache();
    rereadConfigDialog();
  });

  row.append(input, remove, err);
  if (isDraft) feedDraftInput = input;
  return row;
}

function invalidateCache() {
  cache = null;
  error = '';
}

function buildNewsSection(cfg) {
  const news = cfg.news || { enabled: false, feeds: [] };
  const children = [];

  children.push(
    make(
      'p',
      'cfg-hint',
      news.enabled
        ? 'on \u2014 /news shows 4 headlines, cached for 30 minutes'
        : 'off \u2014 feeds are only fetched after you enable news and allow their origins'
    )
  );

  for (const feed of news.feeds || []) children.push(feedRow(feed, false));
  if (feedDraft && feedDraft.shown) {
    feedDraft.shown = false;
    const row = feedRow('', true);
    feedDraft.row = row;
    children.push(row);
  }

  const actions = make('div', 'cfg-row');
  actions.append(make('span', 'cfg-label', `${(news.feeds || []).length} ${(news.feeds || []).length === 1 ? 'feed' : 'feeds'}`));
  const field = make('div', 'cfg-field');

  const addFeed = make('button', 'cfg-btn', '+ add feed');
  addFeed.type = 'button';
  addFeed.addEventListener('click', () => {
    if (feedDraftActive && feedDraftInput && feedDraftInput.isConnected) {
      feedDraftInput.focus();
      return;
    }
    feedDraftActive = true;
    feedDraft = { shown: true, row: null };
    rereadConfigDialog();
    if (feedDraftInput) {
      feedDraftInput.focus();
      feedDraftInput.scrollIntoView({ block: 'nearest' });
    }
  });
  field.append(addFeed);
  actions.append(field);
  children.push(actions);

  const toggleRow = make('div', 'cfg-row');
  toggleRow.append(make('span', 'cfg-label', news.enabled ? 'news: on' : 'news: off'));
  const toggleField = make('div', 'cfg-field');
  const errBox = make('p', 'cfg-inline-error');
  errBox.setAttribute('role', 'alert');

  const toggle = make('button', 'cfg-btn', news.enabled ? 'disable news' : 'enable news');
  toggle.type = 'button';
  toggle.addEventListener('click', async () => {
    errBox.textContent = '';
    if (news.enabled) {
      updateConfig((c) => { c.news.enabled = false; });
      invalidateCache();
      rereadConfigDialog();
      return;
    }
    const feeds = getState().config?.news?.feeds || [];
    if (!feeds.length) {
      errBox.textContent = 'add at least one feed url first';
      return;
    }
    toggle.disabled = true;
    const res = await requestFeedAccess(feeds);
    toggle.disabled = false;
    if (!res.ok) {
      errBox.textContent = res.message;
      return;
    }
    updateConfig((c) => { c.news.enabled = true; });
    invalidateCache();
    rereadConfigDialog();
    showToast('news enabled');
  });
  toggleField.append(toggle);

  const accessHint = make('span', 'cfg-hint', '');
  toggleField.append(accessHint);
  toggleRow.append(toggleField, errBox);
  children.push(toggleRow);

  // Asynchronously reflect which feed origins Firefox has actually granted.
  const feedsSnapshot = (news.feeds || []).slice();
  if (news.enabled && feedsSnapshot.length) {
    missingFeedOrigins(feedsSnapshot).then((missing) => {
      if (!accessHint.isConnected) return;
      if (!missing.length) {
        accessHint.textContent = 'feed access granted';
        return;
      }
      accessHint.textContent = `${missing.length} origin${missing.length === 1 ? '' : 's'} not allowed yet`;
      const allow = make('button', 'cfg-btn', 'allow feed access');
      allow.type = 'button';
      allow.addEventListener('click', async () => {
        errBox.textContent = '';
        allow.disabled = true;
        const res = await requestFeedAccess(
          (getState().config?.news?.feeds || []).filter((f) => missing.includes(feedOriginPattern(f)))
        );
        allow.disabled = false;
        if (!res.ok) {
          errBox.textContent = res.message;
          return;
        }
        invalidateCache();
        rereadConfigDialog();
      });
      accessHint.replaceChildren(document.createTextNode('missing host access: '), allow);
    });
  }

  return sectionNode('News', children);
}

function sectionNode(title, children) {
  const sec = make('section', 'cfg-section');
  sec.append(make('h3', 'cfg-section-title', title));
  for (const child of children) if (child) sec.append(child);
  return sec;
}

let feedDraft = null;

export function resetNewsDrafts() {
  feedDraftActive = false;
  feedDraftInput = null;
  feedDraft = null;
}

// --- init -----------------------------------------------------------------

export async function initNews() {
  registerCommand({
    name: 'news',
    usage: '/news',
    description: 'Show 4 headlines from your feeds',
    build: () => buildNewsRowsForPalette()
  });
  registerConfigSection(buildNewsSection);

  const dialog = document.getElementById('config-dialog');
  if (dialog) dialog.addEventListener('close', resetNewsDrafts);

  const stored = await getStored('newsCache');
  if (stored.newsCache && Array.isArray(stored.newsCache.items)) cache = stored.newsCache;
}
