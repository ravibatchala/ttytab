import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeUrl,
  staleTabs,
  discardableTabs,
  duplicateGroups,
  pickDuplicateClose,
  counts,
  isNewTabPage,
  debtFooterParts
} from '../src/tabdebt.js';

const now = Date.UTC(2026, 11, 20, 12, 0, 0);
const DAY = 86400000;

test('normalizeUrl strips hash, trackers and trailing slashes', () => {
  assert.equal(normalizeUrl('https://Example.com/a/b/?utm_source=x&b=2#top'), 'https://example.com/a/b?b=2');
  assert.equal(normalizeUrl('https://example.com/'), 'https://example.com');
  assert.equal(normalizeUrl('https://example.com/a?fbclid=1&gclid=2'), 'https://example.com/a');
  assert.equal(normalizeUrl('https://example.com/a?UTM_Medium=1&x=1'), 'https://example.com/a?x=1');
  assert.equal(normalizeUrl('https://example.com/a/'), normalizeUrl('https://example.com/a#frag'));
  assert.equal(normalizeUrl('not a url'), null);
  assert.equal(normalizeUrl(''), null);
  assert.equal(normalizeUrl(null), null);
});

test('stale excludes active, pinned, audible and new tab pages', () => {
  const old = now - 5 * DAY;
  const tabs = [
    { id: 1, url: 'https://a.example/', lastAccessed: old, windowId: 1 },
    { id: 2, url: 'https://b.example/', lastAccessed: old, active: true, windowId: 1 },
    { id: 3, url: 'https://c.example/', lastAccessed: old, pinned: true, windowId: 1 },
    { id: 4, url: 'https://d.example/', lastAccessed: old, audible: true, windowId: 1 },
    { id: 5, url: 'moz-extension://x/newtab/newtab.html', lastAccessed: old, windowId: 1 },
    { id: 6, url: 'https://e.example/', lastAccessed: now - 1000, windowId: 1 },
    { id: 7, url: 'https://f.example/', lastAccessed: old, windowId: 2 }
  ];
  const stale = staleTabs(tabs, { now, staleDays: 3, scope: 'window', windowId: 1 });
  assert.deepEqual(stale.map((t) => t.id), [1]);
  const allWindows = staleTabs(tabs, { now, staleDays: 3, scope: 'all' });
  assert.deepEqual(allWindows.map((t) => t.id), [1, 7]);
});

test('duplicate groups use exact URLs (hash preserved) and respect scope', () => {
  const tabs = [
    { id: 1, url: 'https://example.com/a', lastAccessed: 10, windowId: 1 },
    { id: 2, url: 'https://example.com/a', lastAccessed: 20, windowId: 1 },
    { id: 3, url: 'https://example.com/b', lastAccessed: 5, windowId: 1 },
    { id: 4, url: 'https://example.com/a#x', lastAccessed: 30, windowId: 2 },
    { id: 5, url: 'https://example.com/a', lastAccessed: 40, windowId: 2 }
  ];
  const groups = duplicateGroups(tabs, { scope: 'window', windowId: 1 });
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].map((t) => t.id).sort(), [1, 2]);
  const all = duplicateGroups(tabs, { scope: 'all' });
  assert.equal(all.length, 1);
  assert.deepEqual(all[0].map((t) => t.id).sort(), [1, 2, 5]);
});

test('pickDuplicateClose keeps pinned first, then most recently accessed', () => {
  const group = [
    { id: 1, lastAccessed: 100 },
    { id: 2, lastAccessed: 50, pinned: true },
    { id: 3, lastAccessed: 200 }
  ];
  const { keep, close } = pickDuplicateClose(group);
  assert.equal(keep.id, 2);
  assert.deepEqual(close.map((t) => t.id).sort(), [1, 3]);

  // never propose closing pinned, active or audible tabs
  const guarded = [
    { id: 10, lastAccessed: 100 },
    { id: 11, lastAccessed: 90, active: true },
    { id: 12, lastAccessed: 80, audible: true },
    { id: 13, lastAccessed: 70, pinned: true }
  ];
  const res = pickDuplicateClose(guarded);
  assert.equal(res.keep.id, 13);
  assert.deepEqual(res.close.map((t) => t.id), [10]);
});

test('counts excludes the new tab page and totals dupe extras', () => {
  const tabs = [
    { id: 1, url: 'https://a.example/', windowId: 1, lastAccessed: now - 5 * DAY },
    { id: 2, url: 'https://a.example/', windowId: 1, lastAccessed: now - 5 * DAY },
    { id: 3, url: 'https://a.example/', windowId: 1, lastAccessed: now - 1000 },
    { id: 4, url: 'https://b.example/', windowId: 1, lastAccessed: now - 1000 },
    { id: 5, url: 'moz-extension://id/newtab/newtab.html', windowId: 1, lastAccessed: now - 5 * DAY },
    { id: 6, url: 'https://c.example/', windowId: 2, lastAccessed: now - 5 * DAY }
  ];
  const c = counts(tabs, { now, staleDays: 3, scope: 'window', windowId: 1 });
  assert.equal(c.tabs, 4);
  assert.equal(c.stale, 2);
  assert.equal(c.dupes, 2);
  const all = counts(tabs, { now, staleDays: 3, scope: 'all' });
  assert.equal(all.tabs, 5);
  assert.equal(all.stale, 3);
});

test('isNewTabPage recognises overridden and stock new tab urls', () => {
  assert.equal(isNewTabPage({ url: 'about:newtab' }), true);
  assert.equal(isNewTabPage('moz-extension://abc/newtab/newtab.html'), true);
  assert.equal(isNewTabPage({ url: 'https://example.com' }), false);
});

test('footer only lists old tabs and duplicates when there is work to do', () => {
  assert.deepEqual(debtFooterParts({ stale: 0, dupes: 0 }), []);
  assert.deepEqual(debtFooterParts({ stale: 1, dupes: 0 }), [
    { kind: 'count', key: 'stale', value: 1, label: 'old tab' }
  ]);
  assert.deepEqual(debtFooterParts({ stale: 2, dupes: 0 }), [
    { kind: 'count', key: 'stale', value: 2, label: 'old tabs' }
  ]);
  assert.deepEqual(debtFooterParts({ stale: 0, dupes: 1 }), [
    { kind: 'count', key: 'dupes', value: 1, label: 'duplicate' }
  ]);
  assert.deepEqual(debtFooterParts({ stale: 3, dupes: 2 }), [
    { kind: 'count', key: 'stale', value: 3, label: 'old tabs' },
    { kind: 'count', key: 'dupes', value: 2, label: 'duplicates' }
  ]);
  assert.deepEqual(debtFooterParts({}), []);
});

test('discardableTabs is the stale set minus already discarded tabs', () => {
  const old = now - 5 * DAY;
  const tabs = [
    { id: 1, url: 'https://a.example/', lastAccessed: old, windowId: 1 },
    { id: 2, url: 'https://b.example/', lastAccessed: old, discarded: true, windowId: 1 },
    { id: 3, url: 'https://c.example/', lastAccessed: old, active: true, windowId: 1 },
    { id: 4, url: 'https://d.example/', lastAccessed: now - 1000, windowId: 1 },
    { id: 5, url: 'https://e.example/', lastAccessed: old, discarded: false, windowId: 1 },
    { id: 6, url: 'https://f.example/', lastAccessed: old, windowId: 2 }
  ];
  const one = discardableTabs(tabs, { now, staleDays: 3, scope: 'window', windowId: 1 });
  assert.deepEqual(one.map((t) => t.id), [1, 5]);
  const all = discardableTabs(tabs, { now, staleDays: 3, scope: 'all' });
  assert.deepEqual(all.map((t) => t.id), [1, 5, 6]);
  assert.deepEqual(discardableTabs([], { now }), []);
  assert.deepEqual(discardableTabs(null, { now }), []);
});

test('groupable sites use exact hostnames, skip guarded tabs and need 3+ tabs', async () => {
  const { siteForGrouping, groupableSites } = await import('../src/tabdebt.js');
  assert.equal(siteForGrouping({ url: 'https://www.GitHub.com/x' }), 'github.com');
  assert.equal(siteForGrouping({ url: 'https://docs.example.com/x' }), 'docs.example.com');
  assert.equal(siteForGrouping({ url: 'about:blank' }), null);
  assert.equal(siteForGrouping({ url: 'not a url' }), null);
  const tabs = [
    { id: 1, windowId: 1, url: 'https://www.github.com/a', index: 0 },
    { id: 2, windowId: 1, url: 'https://github.com/b', index: 1 },
    { id: 3, windowId: 1, url: 'https://github.com/c', index: 2 },
    { id: 4, windowId: 1, url: 'https://github.com/pinned', index: 3, pinned: true },
    { id: 5, windowId: 1, url: 'https://github.com/active', index: 4, active: true },
    { id: 6, windowId: 1, url: 'https://github.com/grouped', index: 5, groupId: 2 },
    { id: 7, windowId: 1, url: 'https://docs.example.com/1', index: 6 },
    { id: 8, windowId: 1, url: 'https://docs.example.com/2', index: 7 },
    { id: 9, windowId: 1, url: 'https://docs.example.com/3', index: 8 },
    { id: 10, windowId: 1, url: 'https://mail.example.com/1', index: 9 },
    { id: 11, windowId: 1, url: 'https://mail.example.com/2', index: 10 },
    { id: 12, windowId: 2, url: 'https://github.com/other', index: 0 },
    { id: 13, windowId: 1, url: 'about:blank', index: 11 },
    { id: 14, windowId: 1, url: 'moz-extension://x/newtab/newtab.html', index: 12 }
  ];
  const groups = groupableSites(tabs, 1);
  assert.deepEqual(groups.map((g) => g.site), ['github.com', 'docs.example.com']);
  assert.deepEqual(groups[0].tabs.map((t) => t.id), [1, 2, 3]);
  assert.deepEqual(groups[1].tabs.map((t) => t.id), [7, 8, 9]);
  assert.deepEqual(groupableSites(tabs, 2).map((g) => g.site), []);
  assert.deepEqual(groupableSites([], 1), []);
  assert.deepEqual(groupableSites(null, 1), []);
});
