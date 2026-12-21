// Read later: the drawer combines swept-tab sessions and saved pages.

import { getState, setState, showToast } from './state.js';
import { registerKey } from './keys.js';
import { registerCommand, openUrl } from './palette.js';
import { getStored, setStored } from './storage.js';
import { normalizeLinkUrl } from './links.js';
import { normalizeUrl } from './tabdebt.js';
import { refreshContinue } from './sessions.js';

export function sweptTabCount(swept = []) {
  return swept.reduce((n, s) => n + (Array.isArray(s.tabs) ? s.tabs.length : 0), 0);
}

export function readLaterCount(state) {
  return sweptTabCount(state.swept || []) + (state.savedPages || []).length;
}

export function toggleDrawer(open) {
  const next = open == null ? !getState().drawerOpen : Boolean(open);
  if (next !== getState().drawerOpen) setState({ drawerOpen: next });
}

export async function loadSavedPages() {
  const stored = await getStored('savedPages');
  const list = Array.isArray(stored.savedPages)
    ? stored.savedPages.filter((p) => p && typeof p.url === 'string' && typeof p.id === 'string')
    : [];
  setState({ savedPages: list });
}

export async function removeSavedPage(id) {
  const savedPages = (getState().savedPages || []).filter((p) => p.id !== id);
  await setStored({ savedPages });
  setState({ savedPages });
}

export async function removeSweptSession(id) {
  const stored = await getStored('swept');
  const list = Array.isArray(stored.swept) ? stored.swept : [];
  await setStored({ swept: list.filter((s) => s && s.id !== id) });
  await refreshContinue();
}

export async function addSavedPage(url, title) {
  const clean = normalizeLinkUrl(url);
  if (!clean) {
    showToast('not a url');
    return null;
  }
  const existing = (getState().savedPages || []).find((p) => p.url === clean);
  if (existing) {
    showToast('already in read later');
    return existing;
  }
  const page = {
    id: `read-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    url: clean,
    title: String(title || clean).slice(0, 200),
    savedAt: Date.now()
  };
  const savedPages = [page, ...(getState().savedPages || [])];
  await setStored({ savedPages });
  setState({ savedPages });
  showToast('saved to read later');
  return page;
}

// `/read <url>`: try to reuse the history title, then save.
export async function saveFromInput(arg) {
  const clean = normalizeLinkUrl(arg);
  if (!clean) {
    showToast('not a url');
    return null;
  }
  let title = clean;
  try {
    const hits = (await browser.history.search({ text: clean, startTime: 0, maxResults: 20 })) || [];
    const norm = normalizeUrl(clean);
    const match = hits.find((h) => h.title && normalizeUrl(h.url) === norm);
    if (match) title = match.title;
  } catch {
    // history is best effort
  }
  return addSavedPage(clean, title);
}

export async function openSavedPage(url) {
  await openUrl(url);
}

export function initReadLater() {
  registerKey({
    id: 'readlater',
    key: 'l',
    display: 'l',
    label: 'Toggle read later',
    group: 'Read later',
    mode: 'normal',
    run: () => toggleDrawer()
  });
  registerCommand({
    name: 'read',
    usage: '/read <url>',
    description: 'Open read later, or save a page with /read <url>',
    takesArg: true,
    run: async (arg) => {
      if (arg) await saveFromInput(arg);
      else toggleDrawer(true);
    }
  });
  loadSavedPages();
}
