import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildRows } from '../src/palette.js';
import { rankAll, normalizeUrl, filterTabsByContext, filterClosedSessionsByContext } from '../src/ranking.js';

const now = Date.UTC(2026, 11, 20, 12, 0, 0);

function authFixture() {
  return {
    currentWindowId: 1,
    tabs: [
      { id: 1, windowId: 1, title: 'Auth service dashboard', url: 'https://auth.example/app', lastAccessed: now - 60000 }
    ],
    bookmarks: [
      { id: 'b1', title: 'Auth docs', url: 'https://auth.example/docs' }
    ],
    history: [
      { url: 'https://auth.example/app', title: 'Auth service dashboard history', lastVisitTime: now - 1000 },
      { url: 'https://auth.example/docs', title: 'Auth docs history', lastVisitTime: now - 2000 },
      ...Array.from({ length: 13 }, (_, i) => ({
        url: `https://auth${i}.example/page`,
        title: `Auth guide ${i}`,
        lastVisitTime: now - (i + 3) * 1000
      }))
    ]
  };
}

test('palette ranking is grouped by source and caps history at 3 when tab/bookmark matched', () => {
  const src = authFixture();
  const rows = buildRows('auth', src, now, 0);
  assert.equal(rows[0].tag, 'tab');
  assert.equal(rows[1].tag, 'bm');
  const historyRows = rows.filter((r) => r.tag === 'hist');
  assert.ok(historyRows.length > 0 && historyRows.length <= 3, `history rows ${historyRows.length}`);
  assert.equal(rows.at(-1).tag, 'web');
  assert.equal(rows.length, 2 + historyRows.length + 1);
  // The tab is row 1 and the bookmark row 2 whatever the fuzzy scores are.
  assert.equal(rows[0].payload.url, 'https://auth.example/app');
  assert.equal(rows[1].payload.url, 'https://auth.example/docs');
  // No normalised URL appears in more than one row.
  const seen = new Set();
  for (const row of rows) {
    if (row.tag === 'web') continue;
    const norm = normalizeUrl(row.payload.url);
    assert.equal(seen.has(norm), false, `duplicate ${norm}`);
    seen.add(norm);
  }
  // The 13 other auth history entries do not crowd out the bookmark or tab.
  assert.ok(!historyRows.some((r) => r.payload.url === 'https://auth.example/app'));
  assert.ok(!historyRows.some((r) => r.payload.url === 'https://auth.example/docs'));
});

test('history fills the remaining cap when no tab or bookmark matched', () => {
  const src = {
    currentWindowId: 1,
    tabs: [],
    bookmarks: [],
    history: Array.from({ length: 15 }, (_, i) => ({
      url: `https://hist${i}.example/page`,
      title: `Plain history ${i}`,
      lastVisitTime: now - i * 1000
    }))
  };
  const rows = buildRows('history', src, now, 0);
  assert.equal(rows.at(-1).tag, 'web');
  assert.equal(rows.length, 8); // 7 history rows + web row fills the 8-row cap
  assert.ok(rows.slice(0, 7).every((r) => r.tag === 'hist'));
});

test('rankAll deduplicates tab/bookmark/history URLs and keeps source order', () => {
  const src = authFixture();
  const ranked = rankAll('auth', src, { maxResults: 7, currentWindowId: 1, currentId: 0 });
  assert.equal(ranked.tabs.length, 1);
  assert.equal(ranked.bookmarks.length, 1);
  assert.equal(ranked.history.length, 3);
  const histUrls = ranked.history.map((r) => r.item.url);
  assert.ok(!histUrls.includes('https://auth.example/app'));
  assert.ok(!histUrls.includes('https://auth.example/docs'));
  const bookmarkOnly = rankAll(
    'docs',
    {
      tabs: [],
      bookmarks: [{ title: 'Docs', url: 'https://docs.example/guide?utm_source=x' }],
      history: [{ title: 'Docs history', url: 'https://docs.example/guide#frag' }]
    },
    { maxResults: 7 }
  );
  assert.equal(bookmarkOnly.bookmarks.length, 1);
  assert.equal(bookmarkOnly.history.length, 0);
});


test('private and regular tab/session contexts are filtered separately', () => {
  const tabs = [
    { id: 1, incognito: false, title: 'Work dashboard' },
    { id: 2, incognito: true, title: 'Private secret' },
    { id: 3, title: 'Legacy fixture without flag' }
  ];
  assert.deepEqual(filterTabsByContext(tabs, false).map((t) => t.id), [1, 3]);
  assert.deepEqual(filterTabsByContext(tabs, true).map((t) => t.id), [2]);
  const sessions = [
    { tab: { incognito: true, url: 'https://private.example' } },
    { tab: { incognito: false, url: 'https://normal.example' } },
    { window: { tabs: [{ incognito: true }, { incognito: true }] } },
    { window: { tabs: [{ incognito: false }, { incognito: false }] } },
    { tab: { url: 'https://legacy.example' } }
  ];
  assert.equal(filterClosedSessionsByContext(sessions, false).length, 3);
  assert.equal(filterClosedSessionsByContext(sessions, true).length, 2);
  assert.ok(filterClosedSessionsByContext(sessions, true).every((s) =>
    (s.tab && s.tab.incognito) || (s.window && s.window.tabs[0].incognito)
  ));
});
