// Saved library: read-later pages and swept sessions (with review dates,
// snoozing and an archive) plus named sessions in the same drawer. Pure
// lifecycle rules live in readlater-core.js; this module owns storage,
// actions, the drawer key handler and the slash commands.

import { getState, setState, showToast, subscribe } from './state.js';
import { registerKey, setDrawerKeyHandler } from './keys.js';
import { registerCommand, getLastHighlightedRow } from './palette.js';
import { getStored, setStored, setStoredChecked } from './storage.js';
import { normalizeLinkUrl } from './links.js';
import { normalizeUrl } from './tabdebt.js';
import { currentTabContext } from './recents.js';
import { armUndo, undoLast, hasPendingUndo } from './undo.js';
import {
  refreshContinue,
  restoreSwept,
  setSnoozedRestorer,
  setSnoozedDismisser,
  markContinueDismissed,
  clearContinueDismissed,
  migrateLegacyUnnamedParks
} from './sessions.js';
import {
  reviewDaysFor,
  summarizeReadLater,
  summarizeSaved,
  dueReadLaterItems,
  partitionReadLater,
  keepReadLaterItem,
  touchReadLaterItem,
  snoozeReadLaterItem,
  dropReadLaterItem,
  restoreDroppedItems,
  snoozePresets
} from './readlater-core.js';

export {
  DAY,
  DEFAULT_REVIEW_DAYS,
  reviewDaysFor,
  partitionReadLater,
  readLaterStatus,
  isActivelySnoozed,
  isSnoozeDue,
  dueReadLaterItems,
  summarizeReadLater,
  summarizeSaved,
  snoozePresets,
  snoozeUntil,
  formatWake
} from './readlater-core.js';


export function sweptTabCount(swept = []) {
  return (Array.isArray(swept) ? swept : []).reduce(
    (n, s) => n + (Array.isArray(s?.tabs) ? s.tabs.length : 0),
    0
  );
}

// Read-later tab weight and due count, evaluated at render time.
export function readLaterSummary(state, now = Date.now()) {
  return summarizeReadLater(
    state?.savedPages || [],
    state?.swept || [],
    now,
    reviewDaysFor(state?.config)
  );
}

export function readLaterCount(state, now = Date.now()) {
  return readLaterSummary(state, now).count;
}

// Footer count for the saved library: named sessions plus visible saved pages
// and swept sessions, with read-later due count alongside it.
export function savedSummary(state, now = Date.now()) {
  return summarizeSaved(
    state?.savedPages || [],
    state?.swept || [],
    state?.namedSessions || [],
    now,
    reviewDaysFor(state?.config)
  );
}

async function readLaterEpoch() {
  const stored = await getStored('readLaterEpoch');
  if (Number.isFinite(stored.readLaterEpoch) && stored.readLaterEpoch > 0) return stored.readLaterEpoch;
  const epoch = Date.now();
  await setStored({ readLaterEpoch: epoch });
  return epoch;
}

// Load both lists, add lifecycle timestamps to v1 records, move anything past
// twice the review period into the archive and repaint Continue. Nothing is
// deleted here; records only ever move to the archive list.
export async function refreshReadLater(now = Date.now()) {
  await migrateLegacyUnnamedParks();
  const reviewDays = reviewDaysFor(getState().config);
  const epoch = await readLaterEpoch();
  const stored = await getStored(['savedPages', 'swept', 'readArchive']);
  const st = getState();
  const rawPages = Array.isArray(stored.savedPages) ? stored.savedPages : st.savedPages || [];
  const rawSwept = Array.isArray(stored.swept) ? stored.swept : st.swept || [];
  const rawArchive = Array.isArray(stored.readArchive) ? stored.readArchive : st.readArchive || [];
  const part = partitionReadLater(rawPages, rawSwept, {
    now,
    reviewDays,
    fallbackTime: epoch,
    archive: rawArchive
  });
  if (part.changed) {
    await setStored({ savedPages: part.savedPages, swept: part.swept, readArchive: part.archive });
  }
  setState({ savedPages: part.savedPages, swept: part.swept, readArchive: part.archive });
  await refreshContinue();
  return part;
}

function findLifecycleItem(kind, id) {
  const st = getState();
  if (kind === 'page') {
    const item = (st.savedPages || []).find((p) => p && p.id === id);
    return item || null;
  }
  if (kind === 'swept') {
    const item = (st.swept || []).find((s) => s && s.id === id);
    return item || null;
  }
  return null;
}

async function persistLists(savedPages, swept) {
  await setStored({ savedPages, swept });
  setState({ savedPages, swept });
  await refreshContinue();
}

function restoreFocus(kind, id) {
  const st = getState();
  if (st.drawerOpen && st.drawerMode !== 'archive') focusDrawerControl(kind, id);
}

// Keep: accept the item for another review period (clears any active snooze).
export async function keepReadLater(kind, id, { silent = false } = {}) {
  const st = getState();
  const res = keepReadLaterItem(st.savedPages || [], st.swept || [], kind, id, Date.now());
  if (!res.changed) return false;
  await persistLists(res.savedPages, res.swept);
  if (!silent) showToast('kept \u00b7 review timer reset');
  return true;
}

export async function keepDueItems() {
  const st = getState();
  const now = Date.now();
  const due = dueReadLaterItems(
    st.savedPages || [],
    st.swept || [],
    now,
    reviewDaysFor(st.config)
  );
  if (!due.length) {
    showToast('nothing due');
    return 0;
  }
  let savedPages = st.savedPages || [];
  let swept = st.swept || [];
  for (const rec of due) {
    const res = keepReadLaterItem(savedPages, swept, rec.kind, rec.id, now);
    savedPages = res.savedPages;
    swept = res.swept;
  }
  await persistLists(savedPages, swept);
  showToast(`kept ${due.length} ${due.length === 1 ? 'item' : 'items'}`);
  return due.length;
}

// Expanding a swept session or opening an item counts as touching it.
export async function touchReadLater(kind, id) {
  const st = getState();
  const res = touchReadLaterItem(st.savedPages || [], st.swept || [], kind, id, Date.now());
  if (!res.changed) return false;
  await persistLists(res.savedPages, res.swept);
  return true;
}

export async function snoozeReadLater(kind, id, presetId = 'tomorrow') {
  const item = findLifecycleItem(kind, id);
  if (!item) return null;
  const now = Date.now();
  const presets = snoozePresets(now);
  const preset = presets.find((p) => p.id === presetId) || presets[0];
  const st = getState();
  const res = snoozeReadLaterItem(st.savedPages || [], st.swept || [], kind, id, preset.until, now);
  if (!res.changed) return null;
  await persistLists(res.savedPages, res.swept);
  showToast(`snoozed until ${preset.label}`);
  return preset.until;
}

// Drop with the shared 10-second undo toast on `u`.
export async function dropReadLater(kind, id) {
  const st = getState();
  const prevPages = st.savedPages || [];
  const prevSwept = st.swept || [];
  const source = kind === 'page' ? prevPages : prevSwept;
  const index = source.findIndex((item) => item && item.id === id);
  const item = index >= 0 ? source[index] : null;
  const res = dropReadLaterItem(prevPages, prevSwept, kind, id);
  if (!res.changed) return false;
  await persistLists(res.savedPages, res.swept);
  armUndo({
    label: 'dropped from read later',
    undoFn: async () => {
      const cur = getState();
      const restored = restoreDroppedItems(cur.savedPages || [], cur.swept || [], [{ kind, index, item }]);
      await setStored({ savedPages: restored.savedPages, swept: restored.swept });
      setState({ savedPages: restored.savedPages, swept: restored.swept });
      await refreshContinue();
      restoreFocus(kind, id);
    }
  });
  return true;
}

export async function dropDueItems() {
  const st = getState();
  const now = Date.now();
  const due = dueReadLaterItems(
    st.savedPages || [],
    st.swept || [],
    now,
    reviewDaysFor(st.config)
  );
  if (!due.length) {
    showToast('nothing due');
    return 0;
  }
  let savedPages = st.savedPages || [];
  let swept = st.swept || [];
  const dropped = [];
  for (const rec of due) {
    const source = rec.kind === 'page' ? savedPages : swept;
    const index = source.findIndex((item) => item && item.id === rec.id);
    const item = index >= 0 ? source[index] : null;
    if (item) dropped.push({ kind: rec.kind, index, item });
    const res = dropReadLaterItem(savedPages, swept, rec.kind, rec.id);
    savedPages = res.savedPages;
    swept = res.swept;
  }
  await persistLists(savedPages, swept);
  armUndo({
    label: `dropped ${due.length} ${due.length === 1 ? 'item' : 'items'}`,
    undoFn: async () => {
      const cur = getState();
      const restored = restoreDroppedItems(cur.savedPages || [], cur.swept || [], dropped);
      await setStored({ savedPages: restored.savedPages, swept: restored.swept });
      setState({ savedPages: restored.savedPages, swept: restored.swept });
      await refreshContinue();
      restoreFocus();
    }
  });
  return due.length;
}

export async function removeArchived(id) {
  const prev = getState().readArchive || [];
  const next = prev.filter((entry) => entry && entry.id !== id);
  if (next.length === prev.length) return false;
  await setStored({ readArchive: next });
  setState({ readArchive: next });
  showToast('removed from archive');
  return true;
}

export async function openArchived(id) {
  const entry = (getState().readArchive || []).find((a) => a && a.id === id);
  if (!entry || entry.kind !== 'page' || !entry.url) return false;
  await openItemTab(entry.url);
  return true;
}

export async function restoreArchived(id) {
  const archive = getState().readArchive || [];
  const entry = archive.find((a) => a && a.id === id);
  if (!entry) return false;
  const now = Date.now();
  const nextArchive = archive.filter((a) => a && a.id !== id);
  let savedPages = getState().savedPages || [];
  let swept = getState().swept || [];
  if (entry.kind === 'swept') {
    const session = {
      id: entry.id,
      createdAt: entry.createdAt || entry.archivedAt || now,
      savedAt: entry.savedAt || now,
      lastTouchedAt: now,
      ...(entry.title ? { title: entry.title } : {}),
      tabs: Array.isArray(entry.tabs) ? entry.tabs : []
    };
    swept = [session, ...swept.filter((s) => s && s.id !== entry.id)];
  } else {
    const page = {
      id: entry.id,
      url: entry.url,
      title: entry.title || entry.url,
      savedAt: entry.savedAt || now,
      lastTouchedAt: now
    };
    savedPages = [page, ...savedPages.filter((p) => p && p.id !== entry.id && p.url !== page.url)];
  }
  const ok = await setStoredChecked({ readArchive: nextArchive, savedPages, swept });
  if (!ok) {
    showToast("couldn't restore archived item");
    return false;
  }
  setState({ readArchive: nextArchive, savedPages, swept });
  await refreshContinue();
  showToast(entry.kind === 'swept' ? 'restored cleaned up tabs' : 'restored to read later');
  return true;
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
  const now = Date.now();
  const page = {
    id: `read-${now.toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
    url: clean,
    title: String(title || clean).slice(0, 200),
    savedAt: now,
    lastTouchedAt: now
  };
  const savedPages = [page, ...(getState().savedPages || [])];
  const ok = await setStoredChecked({ savedPages });
  if (!ok) {
    showToast("couldn't save page");
    return null;
  }
  setState({ savedPages });
  await refreshContinue();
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

export async function saveHighlightedTab() {
  const st = getState();
  const current = st.rows && st.rows[st.selected];
  const row = current && current.kind === 'tab' ? current : getLastHighlightedRow();
  if (!row || row.kind !== 'tab' || !row.payload || !row.payload.url) {
    showToast('select an open tab first');
    return null;
  }
  return addSavedPage(row.payload.url, row.payload.title || '');
}

// With keepAfterOpening on (the default), opening a saved item keeps it and
// resets its review timer. With keepAfterOpening off, opening removes it with
// no undo (the new-tab page would be backgrounded immediately, so a toast
// there would be unreachable). The opened page opens in a new active tab.
async function openItemTab(url) {
  if (!url) return;
  const ctx = await currentTabContext();
  const props = { url, active: true };
  if (ctx.windowId != null) props.windowId = ctx.windowId;
  try {
    await browser.tabs.create(props);
  } catch {
  }
}

async function openRevealedItem(kind, id, targetUrl) {
  const st = getState();
  const item = findLifecycleItem(kind, id);
  if (!item) return false;
  const now = Date.now();
  const keep = st.config?.keepAfterOpening === true;
  if (!keep) {
    const res = dropReadLaterItem(st.savedPages || [], st.swept || [], kind, id);
    if (res.changed) await persistLists(res.savedPages, res.swept);
  } else {
    const res = keepReadLaterItem(st.savedPages || [], st.swept || [], kind, id, now);
    if (res.changed) await persistLists(res.savedPages, res.swept);
  }
  if (targetUrl) await openItemTab(targetUrl);
  return true;
}

export async function openReadLaterItem(kind, id) {
  const item = findLifecycleItem(kind, id);
  if (!item) return false;
  return openRevealedItem(kind, id, item.url);
}

export async function openSweptTab(sessionId, url) {
  const item = findLifecycleItem('swept', sessionId);
  if (!item || !url) return false;
  await openItemTab(url);
  return true;
}

// Continue's snoozed card: open/restore the item and settle its read-later
// record exactly like opening it from the drawer.
async function restoreSnoozed(slot) {
  const kind = slot.sourceKind === 'swept' ? 'swept' : 'page';
  const item = findLifecycleItem(kind, slot.id);
  if (!item) return false;
  if (kind === 'page') return openRevealedItem('page', slot.id, item.url);

  const st = getState();
  const now = Date.now();
  const keep = st.config?.keepAfterOpening === true;
  const prevPages = st.savedPages || [];
  const prevSwept = st.swept || [];
  if (keep) {
    const res = keepReadLaterItem(prevPages, prevSwept, 'swept', slot.id, now);
    if (res.changed) await persistLists(res.savedPages, res.swept);
    await restoreSwept(slot.id, { keepRecord: true });
    return true;
  }
  const touched = keepReadLaterItem(prevPages, prevSwept, 'swept', slot.id, now);
  if (touched.changed) await persistLists(touched.savedPages, touched.swept);
  await restoreSwept(slot.id);
  return true;
}

// --- drawer glue ------------------------------------------------------------

function focusedDrawerItem() {
  const el = document.activeElement;
  const row = el instanceof Element ? el.closest('#drawer [data-item-kind][data-item-id]') : null;
  if (!row) return null;
  const kind = row.dataset.itemKind;
  const id = row.dataset.itemId;
  if ((kind !== 'page' && kind !== 'swept') || !id) return null;
  return { kind, id };
}

function focusDrawerControl(kind = null, id = null) {
  const drawer = document.getElementById('drawer');
  if (!drawer || drawer.hidden) return false;
  let root = drawer;
  if (kind && id) {
    const match = [...drawer.querySelectorAll('.drawer-item')].find(
      (r) => r.dataset.itemKind === kind && r.dataset.itemId === id
    );
    if (match) root = match;
  }
  const btn = root.querySelector(
    'button.drawer-due-btn, button.drawer-open, button.drawer-act, button.drawer-remove, button.drawer-mode, button.drawer-close'
  );
  if (btn) {
    btn.focus();
    return true;
  }
  return false;
}

// Continue's snoozed card dismissed with the row cross: clear the snooze and
// reset the read-later timer while keeping the item saved. A swept reminder
// also gets a Continue dismissal marker so clearing its snooze does not turn
// it into a regular swept Continue row. Returns an undo function restoring the
// exact previous snooze/touch fields (and removing that marker).
export async function dismissSnoozedReminder(slot) {
  const kind = slot && slot.sourceKind === 'swept' ? 'swept' : 'page';
  const id = slot && slot.id;
  if (!id) return null;
  const st = getState();
  const item = findLifecycleItem(kind, id);
  if (!item) return null;
  const previous = { ...item };
  const now = Date.now();
  const res = keepReadLaterItem(st.savedPages || [], st.swept || [], kind, id, now);
  if (!res.changed) return null;
  const markerKey = kind === 'swept' ? `swept:${String(id)}` : '';
  if (markerKey) await markContinueDismissed(markerKey, now);
  await persistLists(res.savedPages, res.swept);
  return async () => {
    const cur = getState();
    const pages = (cur.savedPages || []).map((p) =>
      kind === 'page' && p && p.id === id ? { ...p, lastTouchedAt: previous.lastTouchedAt, snoozedUntil: previous.snoozedUntil } : p
    );
    const swept = (cur.swept || []).map((s) =>
      kind === 'swept' && s && s.id === id ? { ...s, lastTouchedAt: previous.lastTouchedAt, snoozedUntil: previous.snoozedUntil } : s
    );
    await setStored({ savedPages: pages, swept });
    setState({ savedPages: pages, swept });
    if (markerKey) await clearContinueDismissed(markerKey);
    await refreshContinue();
  };
}

export function toggleDrawer(open, opts = {}) {
  const next = open == null ? !getState().drawerOpen : Boolean(open);
  if (!next) {
    if (getState().drawerOpen) setState({ drawerOpen: false, drawerMode: 'active' });
    return Promise.resolve(false);
  }
  const mode = opts.mode === 'archive' ? 'archive' : 'active';
  setState({ drawerOpen: true, drawerMode: mode });
  return refreshReadLater().then(() => {
    focusDrawerControl();
    return true;
  });
}

export async function removeSweptSession(id) {
  return dropReadLater('swept', id);
}

export async function removeSavedPage(id) {
  return dropReadLater('page', id);
}

function onDrawerKey(key) {
  if (key === 'u' && hasPendingUndo()) {
    Promise.resolve(undoLast());
    return true;
  }
  const focused = focusedDrawerItem();
  if (!focused) return false;
  let work;
  let action;
  if (key === 'k') {
    work = keepReadLater(focused.kind, focused.id);
    action = 'keep';
  } else if (key === 'x') {
    work = dropReadLater(focused.kind, focused.id);
    action = 'drop';
  } else if (key === 'z') {
    work = snoozeReadLater(focused.kind, focused.id, 'tomorrow');
    action = 'snooze';
  } else {
    return false;
  }
  Promise.resolve(work).then((changed) => {
    const st = getState();
    if (!changed || !st.drawerOpen || st.drawerMode === 'archive') return;
    // Keep keeps focus on the same item; snooze hides it, so move focus to
    // the next drawer control. A drop leaves focus on the page so `u` can
    // undo the toast as a global key.
    if (action === 'keep') focusDrawerControl(focused.kind, focused.id);
    else if (action === 'snooze') focusDrawerControl();
  });
  return true;
}

export function initReadLater() {
  registerKey({
    id: 'readlater',
    key: 's',
    display: 'space s',
    label: 'Toggle saved library',
    group: 'Saved',
    mode: 'leader',
    run: () => toggleDrawer()
  });
  registerKey({
    id: 'drawer-keep',
    key: 'k',
    display: 'k',
    label: 'Keep the focused read-later item (resets its review timer)',
    note: 'in the saved drawer',
    group: 'Saved',
    mode: 'drawer'
  });
  registerKey({
    id: 'drawer-drop',
    key: 'x',
    display: 'x',
    label: 'Drop the focused read-later item (undo with u)',
    note: 'in the saved drawer',
    group: 'Saved',
    mode: 'drawer'
  });
  registerKey({
    id: 'drawer-snooze',
    key: 'z',
    display: 'z',
    label: 'Snooze the focused read-later item until tomorrow 8am',
    note: 'in the saved drawer',
    group: 'Saved',
    mode: 'drawer'
  });
  registerKey({
    id: 'cmd-read',
    display: '/read',
    label: 'Open saved items, save a tab or URL, or show the read-later archive',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-read-archive',
    display: '/read archive',
    label: 'Open the read-later archive',
    group: 'Slash commands',
    mode: 'command'
  });

  setDrawerKeyHandler(onDrawerKey);
  setSnoozedRestorer(restoreSnoozed);
  setSnoozedDismisser(dismissSnoozedReminder);

  registerCommand({
    name: 'read',
    usage: '/read [url|tab|archive]',
    description: 'Open saved, save highlighted tab or a URL, or show the read-later archive',
    takesArg: true,
    run: async (arg) => {
      const a = String(arg ?? '').trim();
      if (!a) await toggleDrawer(true);
      else if (a.toLowerCase() === 'archive') await toggleDrawer(true, { mode: 'archive' });
      else if (a.toLowerCase() === 'tab') await saveHighlightedTab();
      else await saveFromInput(a);
    }
  });

  let lastReview = reviewDaysFor(getState().config);
  subscribe((state) => {
    const rd = reviewDaysFor(state.config);
    if (rd !== lastReview) {
      lastReview = rd;
      refreshReadLater();
    }
  });
  window.addEventListener('focus', () => {
    if (document.hasFocus() && !getState().drawerOpen) refreshReadLater();
  });
  // Opened from the toolbar shortcut ("open saved library"): land with the
  // drawer already open and drop the marker from the URL.
  if (typeof location !== 'undefined' && location.hash === '#saved') {
    try {
      history.replaceState(null, '', location.pathname + location.search);
    } catch {
      // history is best effort
    }
    toggleDrawer(true);
  }
  refreshReadLater();
}
