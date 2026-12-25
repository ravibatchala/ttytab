// Tab debt: what counts as stale, what counts as a duplicate, and the live
// footer counts. Pure helpers first, browser glue at the bottom.

import { getState, setState, showToast } from './state.js';
import { writeCache, getStored, setStored } from './storage.js';
import { registerKey } from './keys.js';
import { registerCommand } from './palette.js';
import { normalizeUrl, filterTabsByContext } from './ranking.js';
import { currentTabContext } from './recents.js';

export { normalizeUrl, currentTabContext };
import { pruneSwept, refreshContinue, markOwnClosedTabs } from './sessions.js';
import { armUndo } from './undo.js';

const UNDO_WINDOW = 10000;

const DAY = 86400000;

export function isNewTabPage(tabOrUrl) {
  const url = typeof tabOrUrl === 'string' ? tabOrUrl : tabOrUrl?.url || '';
  if (url === 'about:newtab' || url === 'about:home' || url === 'about:blank') return true;
  return url.startsWith('moz-extension://') && url.includes('/ttytab/ttytab.html');
}

export function isHttpUrl(url) {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

export function inScope(tab, { scope = 'window', windowId = null } = {}) {
  if (scope === 'window' && windowId != null) return tab.windowId === windowId;
  return true;
}

export function staleTabs(tabs, { now = Date.now(), staleDays = 3, scope = 'window', windowId = null } = {}) {
  if (!Array.isArray(tabs)) return [];
  const cutoff = now - staleDays * DAY;
  return tabs.filter((t) => {
    if (!t || isNewTabPage(t)) return false;
    if (t.active || t.pinned || t.audible) return false;
    if (!inScope(t, { scope, windowId })) return false;
    if (typeof t.lastAccessed !== 'number') return false;
    return t.lastAccessed < cutoff;
  });
}

// /discard unloads the same stale set, skipping tabs that are already
// discarded (unloaded) so the count only includes tabs that actually change.
export function discardableTabs(tabs, options = {}) {
  return staleTabs(tabs, options).filter((t) => !t.discarded);
}

// Site grouping: exact hostname with a leading www. removed (no public-suffix
// collapsing), http(s) tabs only, skipping pinned, active, own and already
// grouped tabs. Only sites with 3 or more tabs are returned.
export function siteForGrouping(tab) {
  if (!tab || typeof tab.url !== 'string') return null;
  try {
    const u = new URL(tab.url);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    return u.hostname.toLowerCase().replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

export function groupableSites(tabs, windowId = null) {
  const map = new Map();
  for (const tab of Array.isArray(tabs) ? tabs : []) {
    if (!tab || tab.id == null) continue;
    if (windowId != null && tab.windowId !== windowId) continue;
    if (tab.pinned || tab.active || isNewTabPage(tab)) continue;
    if (tab.groupId != null && tab.groupId !== -1) continue;
    const site = siteForGrouping(tab);
    if (!site) continue;
    if (!map.has(site)) map.set(site, []);
    map.get(site).push(tab);
  }
  return [...map.entries()]
    .filter(([, list]) => list.length >= 3)
    .map(([site, list]) => ({
      site,
      tabs: list.slice().sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    }))
    .sort((a, b) => (a.tabs[0]?.index ?? 0) - (b.tabs[0]?.index ?? 0) || a.site.localeCompare(b.site));
}

export async function groupTabsBySite() {
  const { ctx, tabs } = await queryContextTabs();
  const windowId = ctx.windowId ?? currentWindowId;
  const sites = groupableSites(tabs, windowId);
  if (!sites.length) {
    showToast('nothing to group');
    return 0;
  }
  const created = [];
  let failed = 0;
  let moved = 0;
  for (const group of sites) {
    const tabIds = group.tabs.map((t) => t.id);
    const originals = group.tabs.map((t) => ({ id: t.id, index: t.index ?? 0 }));
    try {
      const groupId = await browser.tabs.group({ tabIds });
      if (groupId != null && browser.tabGroups && typeof browser.tabGroups.update === 'function') {
        try {
          await browser.tabGroups.update(groupId, { title: group.site, collapsed: true });
        } catch {
          // The group exists even if its title/collapsed state could not be set.
        }
      }
      created.push({ groupId, originals });
      moved += tabIds.length;
    } catch {
      failed += 1;
    }
  }
  if (!created.length) {
    showToast('could not group tabs');
    return 0;
  }
  const label =
    `grouped ${moved} ${moved === 1 ? 'tab' : 'tabs'} in ${created.length} ${created.length === 1 ? 'group' : 'groups'}` +
    (failed ? ` \u00b7 ${failed} failed` : '');
  armUndo({
    label,
    undoFn: async () => {
      const all = created.flatMap((entry) => entry.originals).sort((a, b) => a.index - b.index);
      for (const entry of created) {
        const ids = entry.originals.map((o) => o.id);
        try {
          await browser.tabs.ungroup(ids);
        } catch {
          // Try each tab so one vanished tab cannot stop the others.
          for (const id of ids) {
            try {
              await browser.tabs.ungroup([id]);
            } catch {
              // Tab already gone.
            }
          }
        }
      }
      let restored = 0;
      for (const original of all) {
        try {
          await browser.tabs.move(original.id, { index: original.index });
          restored += 1;
        } catch {
          // Tab already closed.
        }
      }
      if (restored < all.length) showToast(`restored ${restored} of ${all.length} ${all.length === 1 ? 'tab' : 'tabs'}`);
    }
  });
  return moved;
}

export function duplicateGroups(tabs, { scope = 'window', windowId = null } = {}) {
  if (!Array.isArray(tabs)) return [];
  const groups = new Map();
  for (const t of tabs) {
    if (!t || isNewTabPage(t) || !isHttpUrl(t.url)) continue;
    if (!inScope(t, { scope, windowId })) continue;
    const key = typeof t.url === 'string' ? t.url : '';
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

// Keep the pinned copy, otherwise the most recently accessed one. Never
// propose closing pinned, active or audible tabs.
export function pickDuplicateClose(group) {
  const sorted = [...group].sort((a, b) => {
    if (Boolean(b.pinned) !== Boolean(a.pinned)) return b.pinned ? 1 : -1;
    return (b.lastAccessed || 0) - (a.lastAccessed || 0);
  });
  const keep = sorted[0];
  const close = sorted.slice(1).filter((t) => !t.pinned && !t.active && !t.audible);
  return { keep, close };
}

export function counts(tabs, { now = Date.now(), staleDays = 3, scope = 'window', windowId = null } = {}) {
  const scoped = Array.isArray(tabs) ? tabs.filter((t) => t && inScope(t, { scope, windowId })) : [];
  const real = scoped.filter((t) => !isNewTabPage(t));
  const stale = staleTabs(tabs, { now, staleDays, scope, windowId }).length;
  const dupes = duplicateGroups(tabs, { scope, windowId }).reduce((sum, g) => sum + g.length - 1, 0);
  return { tabs: real.length, stale, dupes };
}

// Footer work indicators: only stale and duplicate counts that need action.
// Zero counts (and an "all clear" line) are intentionally omitted.
export function debtFooterParts(counts = {}) {
  const stale = Math.max(0, Number.isFinite(counts.stale) ? counts.stale : 0);
  const dupes = Math.max(0, Number.isFinite(counts.dupes) ? counts.dupes : 0);
  const parts = [];
  if (stale > 0) {
    parts.push({ kind: 'count', key: 'stale', value: stale, label: stale === 1 ? 'old tab' : 'old tabs' });
  }
  if (dupes > 0) {
    parts.push({ kind: 'count', key: 'dupes', value: dupes, label: dupes === 1 ? 'duplicate' : 'duplicates' });
  }
  return parts;
}

// --- browser glue ---------------------------------------------------------

let currentWindowId = null;
let throttleTimer = null;

async function queryContextTabs() {
  const ctx = await currentTabContext();
  let tabs = [];
  try {
    tabs = (await browser.tabs.query({})) || [];
  } catch {
    tabs = [];
  }
  return { ctx, tabs: filterTabsByContext(tabs, ctx.incognito) };
}

export async function refreshCounts() {
  const cfg = getState().config || {};
  const { ctx, tabs } = await queryContextTabs();
  currentWindowId = ctx.windowId ?? currentWindowId;
  const c = counts(tabs, {
    now: Date.now(),
    staleDays: Number.isFinite(cfg.staleDays) ? cfg.staleDays : 3,
    scope: cfg.tabScope === 'all' ? 'all' : 'window',
    windowId: currentWindowId
  });
  setState({ counts: c });
  writeCache({ counts: c });
  return c;
}

function scheduleRefresh() {
  if (throttleTimer) return;
  throttleTimer = setTimeout(() => {
    throttleTimer = null;
    refreshCounts();
  }, 250);
}

// --- sweep, duplicates and undo -------------------------------------------

async function recreateTabs(tabs, { activeFirst = false, windowId = null } = {}) {
  for (let i = 0; i < tabs.length; i++) {
    const tab = tabs[i];
    if (!tab || !tab.url) continue;
    const active = activeFirst && i === 0;
    const props = { url: tab.url, active };
    if (windowId != null) props.windowId = windowId;
    try {
      await browser.tabs.create(props);
    } catch {
      // Skip tabs that can no longer be opened.
    }
  }
}

async function saveSweptRecord(record) {
  const cfg = getState().config || {};
  const stored = await getStored('swept');
  const list = Array.isArray(stored.swept) ? stored.swept : [];
  const next = pruneSwept(
    [record, ...list],
    Date.now(),
    Number.isFinite(cfg.sweptMax) ? cfg.sweptMax : 20,
    Number.isFinite(cfg.sweptRetentionDays) ? cfg.sweptRetentionDays : 30
  );
  await setStored({ swept: next });
}

// Local lifetime counter of tabs reclaimed by cleanup or duplicate closing.
// Shown in config; never sent anywhere.
export async function addReclaimedTabs(count) {
  const n = Number.isFinite(count) ? Math.floor(count) : 0;
  if (n <= 0) return;
  try {
    const stored = await getStored('reclaimedStats');
    const prev =
      stored.reclaimedStats && Number.isFinite(stored.reclaimedStats.tabs)
        ? Math.max(0, Math.floor(stored.reclaimedStats.tabs))
        : 0;
    const next = { tabs: prev + n, updatedAt: Date.now() };
    await setStored({ reclaimedStats: next });
    setState({ reclaimedTabs: next.tabs });
  } catch {
    // The stat is best effort and never blocks cleanup.
  }
}

export async function sweepStale() {
  const cfg = getState().config || {};
  const { ctx, tabs } = await queryContextTabs();
  const windowId = ctx.windowId ?? currentWindowId;
  const scope = cfg.tabScope === 'all' ? 'all' : 'window';

  const stale = staleTabs(tabs, {
    now: Date.now(),
    staleDays: Number.isFinite(cfg.staleDays) ? cfg.staleDays : 3,
    scope,
    windowId
  });

  if (!stale.length) {
    showToast('nothing stale');
    return 0;
  }

  const now = Date.now();
  const record = {
    id: `swept-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: now,
    savedAt: now,
    lastTouchedAt: now,
    tabs: stale.map((t) => ({
      url: t.url,
      title: t.title || '',
      favIconUrl: t.favIconUrl
    }))
  };

  await saveSweptRecord(record);
  await markOwnClosedTabs(stale);
  try {
    await browser.tabs.remove(stale.map((t) => t.id));
  } catch {
    // Some tabs may already be gone.
  }
  await addReclaimedTabs(stale.length);

  armUndo({
    label: `Cleaned up ${stale.length} ${stale.length === 1 ? 'tab' : 'tabs'}. Press u to undo.`,
    undoFn: async () => {
      await recreateTabs(record.tabs, { windowId: ctx.windowId });
      const stored = await getStored('swept');
      const list = Array.isArray(stored.swept) ? stored.swept : [];
      await setStored({ swept: list.filter((s) => s && s.id !== record.id) });
      await refreshCounts();
      await refreshContinue();
    }
  });

  await refreshContinue();
  await refreshCounts();
  return stale.length;
}

export async function closeDuplicates() {
  const cfg = getState().config || {};
  const { ctx, tabs } = await queryContextTabs();
  const windowId = ctx.windowId ?? currentWindowId;
  const scope = cfg.tabScope === 'all' ? 'all' : 'window';

  const toClose = [];
  for (const group of duplicateGroups(tabs, { scope, windowId })) {
    const { close } = pickDuplicateClose(group);
    for (const t of close) toClose.push(t);
  }

  if (!toClose.length) {
    showToast('no duplicates');
    return 0;
  }

  const closedTabs = toClose.map((t) => ({ url: t.url }));
  await markOwnClosedTabs(toClose);
  try {
    await browser.tabs.remove(toClose.map((t) => t.id));
  } catch {
    // Some tabs may already be gone.
  }
  await addReclaimedTabs(toClose.length);

  armUndo({
    label: `Closed ${toClose.length} ${toClose.length === 1 ? 'duplicate' : 'duplicates'}. Press u to undo.`,
    undoFn: async () => {
      await recreateTabs(closedTabs, { windowId: ctx.windowId });
      await refreshCounts();
      await refreshContinue();
    }
  });
  await refreshCounts();
  await refreshContinue();
  return toClose.length;
}

// Unload stale tabs from memory without closing them. No undo: the tabs stay
// in the tab strip and reload on their next visit.
export async function discardStale() {
  const cfg = getState().config || {};
  const { ctx, tabs } = await queryContextTabs();
  const windowId = ctx.windowId ?? currentWindowId;
  const scope = cfg.tabScope === 'all' ? 'all' : 'window';

  const discardable = discardableTabs(tabs, {
    now: Date.now(),
    staleDays: Number.isFinite(cfg.staleDays) ? cfg.staleDays : 3,
    scope,
    windowId
  });

  if (!discardable.length) {
    showToast('nothing to unload');
    return 0;
  }

  let unloaded = 0;
  for (const tab of discardable) {
    try {
      await browser.tabs.discard(tab.id);
      unloaded++;
    } catch {
      // The tab may have become active or closed in the meantime.
    }
  }
  if (!unloaded) {
    showToast('nothing to unload');
    return 0;
  }
  showToast(`Unloaded ${unloaded} ${unloaded === 1 ? 'tab' : 'tabs'}.`);
  await refreshCounts();
  return unloaded;
}

export function initTabDebtKeys() {
  registerKey({
    id: 'cleanup',
    key: 'c',
    display: 'space c',
    label: 'Clean up stale tabs',
    group: 'Tabs',
    mode: 'leader',
    run: () => sweepStale()
  });
  registerCommand({
    name: 'cleanup',
    aliases: ['sweep'],
    usage: '/cleanup',
    description: 'Clean up stale tabs into a reversible session',
    run: () => sweepStale()
  });
  registerCommand({
    name: 'dupe',
    usage: '/dupe',
    description: 'Close duplicate tabs, keeping one per group',
    run: () => closeDuplicates()
  });
  registerCommand({
    name: 'discard',
    usage: '/discard',
    description: 'Unload stale tabs without closing them',
    run: () => discardStale()
  });
  registerKey({
    id: 'cmd-cleanup',
    display: '/cleanup',
    label: 'Clean up stale tabs into a reversible session',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-dupe',
    display: '/dupe',
    label: 'Close duplicate tabs, keeping one per group',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-discard',
    display: '/discard',
    label: 'Unload stale tabs without closing them',
    group: 'Slash commands',
    mode: 'command'
  });
  if (typeof browser !== 'undefined' && browser.tabs && typeof browser.tabs.group === 'function') {
    registerCommand({
      name: 'group',
      usage: '/group',
      description: 'Group tabs by site for sites with 3 or more tabs',
      run: () => groupTabsBySite()
    });
    registerKey({
      id: 'cmd-group',
      display: '/group',
      label: 'Group tabs by site (3 or more tabs)',
      group: 'Slash commands',
      mode: 'command'
    });
  }
}

export async function initTabDebt() {
  currentWindowId = (await currentTabContext()).windowId;
  initTabDebtKeys();
  for (const evt of ['onCreated', 'onRemoved', 'onUpdated', 'onActivated']) {
    try {
      browser.tabs[evt].addListener(scheduleRefresh);
    } catch {
    }
  }
  try {
    const stored = await getStored('reclaimedStats');
    const tabs = stored.reclaimedStats && Number.isFinite(stored.reclaimedStats.tabs) ? Math.max(0, Math.floor(stored.reclaimedStats.tabs)) : 0;
    if (tabs) setState({ reclaimedTabs: tabs });
  } catch {
  }
  await refreshCounts();
}
