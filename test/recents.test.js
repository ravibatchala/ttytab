import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recentTabs,
  recentRows,
  serializeRecents,
  readCacheEntries,
  isOwnNewTabUrl,
  DEFAULT_RECENT_TAB_COUNT,
  MIN_RECENT_TAB_COUNT,
  MAX_RECENT_TAB_COUNT,
  formatTabAge,
  tabAudioTag
} from '../src/recents.js';

const tabs = [
  { id: 1, windowId: 10, url: 'https://own.example', title: 'own', lastAccessed: 9999 },
  { id: 2, windowId: 20, url: 'moz-extension://abc/ttytab/ttytab.html', title: 'own page', lastAccessed: 9998 },
  { id: 3, windowId: 20, url: 'https://other-window.example', title: 'other window newest', lastAccessed: 900 },
  { id: 4, windowId: 10, url: 'https://pinned.example', title: 'pinned', pinned: true, lastAccessed: 100 },
  { id: 5, windowId: 10, url: 'https://middle.example', title: 'middle', lastAccessed: 500 },
  { id: 6, windowId: 10, url: 'https://oldest.example', title: '', lastAccessed: 50 },
  { id: 7, windowId: 10, url: 'https://no-time.example', title: 'no time' },
  { id: 8, windowId: 10, url: 'https://late.example', title: 'late', lastAccessed: 700 },
  { id: 9, windowId: 10, url: 'https://late2.example', title: 'late2', lastAccessed: 600 }
];

test('recent tabs: five by default, current window first, newest lastAccessed, pinned kept', () => {
  assert.equal(DEFAULT_RECENT_TAB_COUNT, 5);
  assert.equal(MIN_RECENT_TAB_COUNT, 3);
  assert.equal(MAX_RECENT_TAB_COUNT, 8);
  const picked = recentTabs(tabs, { currentWindowId: 10, currentTabId: 1 });
  assert.deepEqual(
    picked.map((t) => t.id),
    [8, 9, 5, 4, 6]
  );
  assert.ok(picked.some((t) => t.pinned));
  assert.ok(!picked.some((t) => t.id === 1 || t.id === 2 || t.id === 3));
});

test('recent tab limit is configurable between 3 and 8 and clamped', () => {
  const all = recentTabs(tabs, { currentWindowId: 10, currentTabId: 1, limit: 8 });
  assert.equal(all.length, 7);
  assert.equal(recentTabs(tabs, { currentWindowId: 10, currentTabId: 1, limit: 3 }).length, 3);
  assert.equal(recentTabs(tabs, { currentWindowId: 10, currentTabId: 1, limit: 1 }).length, 3);
  assert.equal(recentTabs(tabs, { currentWindowId: 10, currentTabId: 1, limit: 50 }).length, 7);
  assert.deepEqual(recentTabs(null), []);
  assert.deepEqual(recentTabs([null, {}, { id: 2, url: 'moz-extension://x/ttytab/ttytab.html' }]), []);
});

test('own extension page detection only matches ttytab pages', () => {
  assert.equal(isOwnNewTabUrl('moz-extension://abc/ttytab/ttytab.html'), true);
  assert.equal(isOwnNewTabUrl('moz-extension://abc/ttytab/ttytab.html?x=1'), true);
  assert.equal(isOwnNewTabUrl('moz-extension://abc/other/page.html'), false);
  assert.equal(isOwnNewTabUrl('https://example.com/ttytab/ttytab.html'), false);
  assert.equal(isOwnNewTabUrl(null), false);
});

test('recentRows produce tab rows with domain notes and open payloads', () => {
  const rows = recentRows(tabs, { currentWindowId: 10, currentTabId: 1, limit: 5, now: 10000 });
  assert.equal(rows.length, 5);
  assert.deepEqual(rows[0], {
    tag: 'tab',
    title: 'late',
    note: 'late.example \u00b7 now',
    positions: [],
    kind: 'tab',
    payload: { id: 8, windowId: 10, url: 'https://late.example', title: 'late' }
  });
  assert.equal(rows[4].title, 'https://oldest.example');
  assert.equal(rows[4].note, 'oldest.example \u00b7 now');
});

test('tab age and audio text tags follow the v3 format', () => {
  const now = 2_000_000_000_000;
  assert.equal(formatTabAge(now - 59_999, now), 'now');
  assert.equal(formatTabAge(now - 60_000, now), '1m');
  assert.equal(formatTabAge(now - 12 * 60_000, now), '12m');
  assert.equal(formatTabAge(now - 59 * 60_000, now), '59m');
  assert.equal(formatTabAge(now - 4 * 3600_000, now), '4h');
  assert.equal(formatTabAge(now - 23 * 3600_000 - 59 * 60_000, now), '23h');
  assert.equal(formatTabAge(now - 24 * 3600_000, now), '1d');
  assert.equal(formatTabAge(now - 98 * 86400_000, now), '98d');
  assert.equal(formatTabAge(now - 99 * 86400_000, now), '99d+');
  assert.equal(formatTabAge(now - 500 * 86400_000, now), '99d+');
  assert.equal(formatTabAge(undefined, now), '');
  assert.equal(formatTabAge(0, now), '');
  assert.equal(tabAudioTag({ audible: true }), '[snd]');
  assert.equal(tabAudioTag({ audible: true, mutedInfo: { muted: true } }), '[muted]');
  assert.equal(tabAudioTag({ muted: true }), '[muted]');
  assert.equal(tabAudioTag({ audible: false, mutedInfo: { muted: false } }), '');
  assert.equal(tabAudioTag(null), '');
  const rows = recentRows(
    [
      { id: 1, url: 'https://a.example', title: 'A', lastAccessed: now - 5 * 60_000, audible: true },
      { id: 2, url: 'https://b.example', title: 'B', lastAccessed: now - 2 * 3600_000, mutedInfo: { muted: true } }
    ],
    { now }
  );
  assert.equal(rows[0].tag, '[snd]');
  assert.equal(rows[0].note, 'a.example \u00b7 5m');
  assert.equal(rows[1].tag, '[muted]');
  assert.equal(rows[1].note, 'b.example \u00b7 2h');
});

test('cache round-trip keeps recent tabs and drops hostile entries', () => {
  const cached = serializeRecents(recentTabs(tabs, { currentWindowId: 10, currentTabId: 1 }));
  const restored = readCacheEntries(JSON.parse(JSON.stringify(cached)));
  assert.deepEqual(
    restored.map((t) => t.id),
    [8, 9, 5, 4, 6]
  );
  assert.deepEqual(readCacheEntries('junk'), []);
  assert.deepEqual(readCacheEntries([{ id: 1 }, { id: 2, url: '' }, { id: 3, url: 'moz-extension://a/ttytab/ttytab.html' }, null]), []);
  const rows = recentRows(restored, { limit: 8 });
  assert.equal(rows.length, 5);
  assert.equal(rows[0].payload.id, 8);
});
