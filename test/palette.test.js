import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRows,
  urlFromQuery,
  parseSlash,
  slashCompletion,
  ago,
  domainOf,
  registerCommand,
  getCommands,
  DEFAULT_BANGS,
  validateBangsList,
  matchBang,
  bangRow,
  isSearchResultUrl,
  audioRows,
  tabRow,
  namedSessionRow,
  escapeMarkdownTitle,
  encodeMarkdownUrl,
  formatMarkdownLink,
  formatCopyAll,
  shouldOpenPalette,
  muteRows,
  orderCommands,
  CMD_RECENTS_MAX
} from '../src/palette.js';

const now = Date.UTC(2026, 11, 20, 12, 0, 0);
const src = {
  currentWindowId: 1,
  tabs: [
    { id: 10, windowId: 1, title: 'Lisbon travel guide', url: 'https://lisbon.example/guide' },
    { id: 11, windowId: 2, title: 'Lisbon travel guide', url: 'https://other.example/guide' },
    { id: 12, windowId: 1, title: 'Work dashboard', url: 'https://work.example/' },
    { id: 13, windowId: 1, title: 'ttytab', url: 'moz-extension://abc/ttytab/ttytab.html' }
  ],
  bookmarks: [{ id: 'b1', title: 'Lisbon metro map', url: 'https://metro.example/lisbon' }],
  history: [
    { url: 'https://airport.example/transfers', title: 'Lisbon airport transfers', lastVisitTime: now - 2 * 3600000 },
    { url: 'https://lisbon.example/guide', title: 'Lisbon travel guide', lastVisitTime: now - 3600000 }
  ]
};

test('urlFromQuery accepts URLs, localhost and domains only', () => {
  assert.equal(urlFromQuery('example.com'), 'https://example.com/');
  assert.equal(urlFromQuery('docs.github.com/en'), 'https://docs.github.com/en');
  assert.equal(urlFromQuery('localhost:3000'), 'http://localhost:3000/');
  assert.equal(urlFromQuery('https://a.example/x?y=1'), 'https://a.example/x?y=1');
  assert.equal(urlFromQuery('1.5'), null);
  assert.equal(urlFromQuery('hello world.com'), null);
  assert.equal(urlFromQuery('gh'), null);
  assert.equal(urlFromQuery(''), null);
});

test('buildRows ranks tabs, then bookmarks, then history, and ends with the web row', () => {
  const rows = buildRows('lis', src, now, 99);
  const tags = rows.map((r) => r.tag);
  assert.equal(tags.at(-1), 'web');
  assert.equal(tags[0], 'tab');
  // current window tab first
  assert.equal(rows[0].payload.id, 10);
  // own new tab page never listed
  assert.ok(!rows.some((r) => r.payload && r.payload.id === 13));
  const order = tags.filter((t) => t !== 'web');
  const firstBm = order.indexOf('bm');
  const firstHist = order.indexOf('hist');
  assert.ok(order.slice(0, firstBm).every((t) => t === 'tab'));
  assert.ok(order.slice(firstBm, firstHist).every((t) => t === 'bm'));
});

test('buildRows never exceeds eight rows including extras and the web row', () => {
  const many = {
    currentWindowId: 1,
    tabs: Array.from({ length: 20 }, (_, i) => ({ id: 100 + i, windowId: 1, title: `alpha ${i}`, url: `https://a${i}.example/` })),
    bookmarks: Array.from({ length: 20 }, (_, i) => ({ id: `b${i}`, title: `alpha bm ${i}`, url: `https://bm${i}.example/` })),
    history: Array.from({ length: 20 }, (_, i) => ({ url: `https://h${i}.example/`, title: `alpha hist ${i}`, lastVisitTime: now - i * 1000 }))
  };
  const rows = buildRows('alpha', many, now, 0);
  assert.equal(rows.length, 8);
  assert.equal(rows.at(-1).tag, 'web');

  const calcRows = buildRows('1480 * 0.18', many, now, 0);
  assert.equal(calcRows.length, 2);
  assert.equal(calcRows[0].tag, '=');
  assert.equal(calcRows[0].title, '266.4');
  assert.equal(calcRows.at(-1).tag, 'web');
});

test('a URL query gets an open row first and a calculator query gets = first', () => {
  const urlRows = buildRows('example.com', src, now);
  assert.equal(urlRows[0].tag, 'url');
  assert.equal(urlRows[0].title, 'open https://example.com/');

  const calcRows = buildRows('2^10', src, now);
  assert.equal(calcRows[0].tag, '=');
  assert.equal(calcRows[0].title, '1024');
});

test('web row quotes the query and highlights it', () => {
  const rows = buildRows('lis', src, now);
  const web = rows.at(-1);
  assert.equal(web.title, 'search the web for \u201clis\u201d');
  assert.deepEqual(web.positions, [20, 21, 22]);
});

test('parseSlash splits on the first space only and preserves the argument', () => {
  assert.deepEqual(parseSlash('/tabs lis'), { name: 'tabs', arg: 'lis', hasArg: true });
  assert.deepEqual(parseSlash('/tabs '), { name: 'tabs', arg: '', hasArg: true });
  assert.deepEqual(parseSlash('/sweep'), { name: 'sweep', arg: '', hasArg: false });
  assert.deepEqual(parseSlash('/park design review'), { name: 'park', arg: 'design review', hasArg: true });
  assert.deepEqual(parseSlash('/PARK   design   review  '), { name: 'park', arg: 'design   review', hasArg: true });
  assert.deepEqual(parseSlash('/park /slash arg'), { name: 'park', arg: '/slash arg', hasArg: true });
  assert.equal(parseSlash('tabs'), null);
  assert.deepEqual(parseSlash('/'), { name: '', arg: '', hasArg: false });
});

test('/park previews its argument in the command row', () => {
  registerCommand({
    name: 'prk',
    usage: '/prk [name]',
    description: 'test preview',
    preview: (arg) => (arg ? `park as '${arg}'` : '/prk [name]'),
    run: () => {}
  });
  const row = buildRows('/prk design   review ', src, now)[0];
  assert.equal(row.kind, 'run');
  assert.equal(row.title, "park as 'design   review'");
  assert.equal(row.payload.arg, 'design   review');
  const bare = buildRows('/prk', src, now)[0];
  assert.equal(bare.title, '/prk [name]');
});

test('slash commands list, scope, and report unknown commands', () => {
  const list = buildRows('/', src, now);
  assert.ok(list.length >= 3);
  assert.ok(list.every((r) => r.tag === 'cmd' && r.kind === 'fill'));

  const partial = buildRows('/ta', src, now);
  assert.equal(partial.length, 1);
  assert.equal(partial[0].title, '/tabs <q>');
  assert.equal(partial[0].payload.text, '/tabs ');

  const tabsOnly = buildRows('/tabs lis', src, now);
  assert.ok(tabsOnly.length >= 1);
  assert.ok(tabsOnly.every((r) => r.tag === 'tab'));

  const histOnly = buildRows('/hist lis', src, now);
  assert.ok(histOnly.every((r) => r.tag === 'hist'));
  assert.equal(histOnly[0].note, '2h ago');

  const bmOnly = buildRows('/bm lis', src, now);
  assert.ok(bmOnly.every((r) => r.tag === 'bm'));

  const unknown = buildRows('/nope', src, now);
  assert.equal(unknown[0].kind, 'info');
  assert.match(unknown[0].title, /unknown command/);
});

test('registered run commands become single run rows', () => {
  let ran = null;
  registerCommand({ name: 'zz', usage: '/zz', description: 'test', run: (arg) => { ran = arg; } });
  assert.ok(getCommands().some((c) => c.name === 'zz'));
  const rows = buildRows('/zz', src, now);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'run');
  assert.equal(rows[0].payload.name, 'zz');
  // trailing space arg still runs the command
  const withArg = buildRows('/zz abc', src, now);
  assert.equal(withArg[0].kind, 'run');
  assert.equal(withArg[0].payload.arg, 'abc');
});

test('build commands can supply their own rows', () => {
  registerCommand({
    name: 'zzlist',
    usage: '/zzlist',
    description: 'custom rows',
    build: () => [{ tag: 'cmd', title: 'custom row', note: '', positions: [], kind: 'info', payload: {} }]
  });
  const rows = buildRows('/zzlist', src, now);
  assert.equal(rows[0].title, 'custom row');
});

test('ago and domainOf helpers', () => {
  assert.equal(ago(now - 30000, now), 'just now');
  assert.equal(ago(now - 5 * 60000, now), '5m ago');
  assert.equal(ago(now - 3 * 3600000, now), '3h ago');
  assert.equal(ago(now - 30 * 3600000, now), 'yesterday');
  assert.equal(ago(now - 3 * 86400000, now), '3d ago');
  assert.equal(domainOf('https://www.example.com/x'), 'example.com');
  assert.equal(domainOf('not a url'), '');
});


test('tab rows show idle age and audio text tags', () => {
  const tab = { id: 1, windowId: 1, title: 'T', url: 'https://www.example.com/x', lastAccessed: now - 12 * 60_000, audible: true };
  const row = tabRow(tab, [], now);
  assert.equal(row.tag, '[snd]');
  assert.equal(row.note, 'example.com \u00b7 12m');
  const muted = tabRow({ ...tab, audible: false, mutedInfo: { muted: true }, lastAccessed: now - 3 * 86400_000 }, [], now);
  assert.equal(muted.tag, '[muted]');
  assert.equal(muted.note, 'example.com \u00b7 3d');
  const normal = tabRow({ ...tab, audible: false, lastAccessed: now - 59_000 }, [], now);
  assert.equal(normal.tag, 'tab');
  assert.equal(normal.note, 'example.com \u00b7 now');
});

test('search-result page matcher covers the listed engines only', () => {
  const positives = [
    'https://www.google.com/search?q=cats',
    'https://google.co.uk/search?q=cats',
    'https://www.google.de/search?q=cats',
    'https://www.bing.com/search?q=cats',
    'https://duckduckgo.com/?q=cats',
    'https://duckduckgo.com/html/?q=cats',
    'https://www.youtube.com/results?search_query=cats',
    'https://search.brave.com/search?q=cats'
  ];
  for (const url of positives) assert.equal(isSearchResultUrl(url), true, url);
  const negatives = [
    'https://www.google.com/maps?q=cats',
    'https://www.google.com/searching?q=cats',
    'https://example.com/search?q=cats',
    'https://example.com/?q=cats',
    'https://www.bing.com/maps?q=cats',
    'https://duckduckgo.com/about',
    'https://duckduckgo.com/html/',
    'https://www.youtube.com/watch?v=1',
    'https://mail.google.com/search?q=cats',
    'https://search.brave.com/images?q=cats',
    'not a url'
  ];
  for (const url of negatives) assert.equal(isSearchResultUrl(url), false, url);
});

test('default results hide search-result history pages while scoped /hist shows them', () => {
  const histSrc = {
    currentWindowId: 1,
    tabs: [{ id: 1, windowId: 1, title: 'cats tab', url: 'https://cats.example/', lastAccessed: now - 1000 }],
    bookmarks: [{ id: 'b1', title: 'cats bm', url: 'https://bm.example/cats' }],
    history: [
      { url: 'https://www.google.com/search?q=cats', title: 'cats google', lastVisitTime: now - 1000 },
      { url: 'https://www.bing.com/search?q=cats', title: 'cats bing', lastVisitTime: now - 2000 },
      { url: 'https://duckduckgo.com/?q=cats', title: 'cats ddg', lastVisitTime: now - 3000 },
      { url: 'https://www.youtube.com/results?search_query=cats', title: 'cats youtube', lastVisitTime: now - 4000 },
      { url: 'https://search.brave.com/search?q=cats', title: 'cats brave', lastVisitTime: now - 5000 },
      { url: 'https://cats.example/article', title: 'cats article', lastVisitTime: now - 6000 }
    ]
  };
  const rows = buildRows('cats', histSrc, now, 0);
  const histRows = rows.filter((r) => r.tag === 'hist');
  assert.deepEqual(histRows.map((r) => r.payload.url), ['https://cats.example/article']);
  // tabs and bookmarks are never filtered by the search-result rule
  assert.ok(rows.some((r) => r.tag === 'tab' && r.payload.url === 'https://cats.example/'));
  assert.ok(rows.some((r) => r.tag === 'bm' && r.payload.url === 'https://bm.example/cats'));
  const allHist = buildRows('/hist cats', histSrc, now, 0);
  assert.equal(allHist.length, 6);
  assert.ok(allHist.every((r) => r.tag === 'hist'));
  assert.ok(allHist.some((r) => r.payload.url.includes('google.com/search')));
});

test('bangs validate and format the first row', () => {
  const errors = [];
  assert.deepEqual(validateBangsList(DEFAULT_BANGS, errors), DEFAULT_BANGS);
  assert.deepEqual(errors, []);
  assert.equal(validateBangsList('nope', errors), null);
  assert.ok(errors.some((e) => e.includes('bangs: must be an array')));
  const bad = [];
  const out = validateBangsList(
    [
      { prefix: 'Ab', name: '', template: 'http://x.example/?q={q}', extra: 1 },
      { prefix: 'toolong99', name: 'Long', template: 'https://x.example/?q={q}' },
      { prefix: 'ok', name: 'OK', template: 'https://x.example/search' },
      { prefix: 'ok', name: 'Dup', template: 'https://x.example/?q={q}' }
    ],
    bad
  );
  assert.deepEqual(out, []);
  assert.ok(bad.some((e) => e.includes('bangs[0].prefix')));
  assert.ok(bad.some((e) => e.includes('bangs[0].name')));
  assert.ok(bad.some((e) => e.includes('bangs[0].template')));
  assert.ok(bad.some((e) => e.includes('bangs[0]: unknown field "extra"')));
  assert.ok(bad.some((e) => e.includes('bangs[1].prefix')));
  assert.ok(bad.some((e) => e.includes('bangs[2].template')));
  assert.ok(bad.some((e) => e.includes('duplicate prefix "ok"')));
  const clean = validateBangsList([{ prefix: 'x1', name: ' Example ', template: ' https://x.example/?q={q} ' }], []);
  assert.deepEqual(clean, [{ prefix: 'x1', name: 'Example', template: 'https://x.example/?q={q}' }]);
});

test('a bang applies only to prefix + space + non-empty term', () => {
  const bangs = DEFAULT_BANGS;
  assert.equal(matchBang('yt', bangs), null);
  assert.equal(matchBang('yt ', bangs), null);
  assert.equal(matchBang('yt    ', bangs), null);
  assert.equal(matchBang('ytcats', bangs), null);
  assert.equal(matchBang('nope cats', bangs), null);
  assert.equal(matchBang('yt cats', bangs, false), null);
  const hit = matchBang('yt cats & dogs', bangs);
  assert.equal(hit.term, 'cats & dogs');
  assert.equal(hit.bang.name, 'YouTube');
  const row = bangRow(hit.bang, hit.term);
  assert.equal(row.title, "search YouTube for 'cats & dogs'");
  assert.equal(row.kind, 'url');
  assert.equal(row.payload.url, 'https://www.youtube.com/results?search_query=cats%20%26%20dogs');
  assert.equal(matchBang('YT cats', bangs).term, 'cats');

  const localSrc = {
    currentWindowId: 1,
    tabs: [{ id: 1, windowId: 1, title: 'YouTube cats video', url: 'https://youtube.example/watch', lastAccessed: now - 60_000 }],
    bookmarks: [],
    history: []
  };
  const rows = buildRows('yt cats', localSrc, now, 0, { bangs, bangsEnabled: true });
  assert.equal(rows[0].title, "search YouTube for 'cats'");
  assert.equal(rows[0].kind, 'url');
  assert.equal(rows.at(-1).tag, 'web');
  const normal = buildRows('yt cats', localSrc, now, 0, { bangs, bangsEnabled: false });
  assert.equal(normal[0].title, 'YouTube cats video');
  assert.equal(normal[0].kind, 'tab');
});

test('/audio lists audible and muted tabs and has an empty state', () => {
  const tabs = [
    { id: 1, windowId: 1, title: 'normal', url: 'https://n.example', audible: false },
    { id: 2, windowId: 1, title: 'sound', url: 'https://s.example', audible: true, lastAccessed: now - 60_000 },
    { id: 3, windowId: 1, title: 'quiet', url: 'https://q.example', mutedInfo: { muted: true }, lastAccessed: now - 2 * 3600_000 },
    { id: 4, windowId: 1, title: 'own', url: 'moz-extension://x/ttytab/ttytab.html', audible: true }
  ];
  const rows = audioRows(tabs, 0, now);
  assert.deepEqual(rows.map((r) => r.title), ['sound', 'quiet']);
  assert.equal(rows[0].tag, '[snd]');
  assert.equal(rows[1].tag, '[muted]');
  const empty = audioRows(tabs.slice(0, 1), 0, now);
  assert.equal(empty.length, 1);
  assert.equal(empty[0].kind, 'info');
  assert.equal(empty[0].title, 'no tabs are playing sound');
  const cmdRows = buildRows('/audio', { currentWindowId: 1, tabs, bookmarks: [], history: [] }, now, 0);
  assert.deepEqual(cmdRows.map((r) => r.title), ['sound', 'quiet']);
});


test('/copy formats Markdown links, escaping titles and parentheses', () => {
  assert.equal(escapeMarkdownTitle(' a [b] \\c\nline  '), 'a \\[b\\] \\\\c line');
  assert.equal(encodeMarkdownUrl('https://x.example/a_(b)'), 'https://x.example/a_%28b%29');
  assert.equal(formatMarkdownLink('A [1]', 'https://x.example/a_(b)'), '[A \\[1\\]](https://x.example/a_%28b%29)');
  assert.equal(formatCopyAll([{ title: 'A', url: 'https://a.example/x_(y)' }, { title: '', url: 'https://www.b.example/' }]), "- [A](https://a.example/x_%28y%29)\n- [b.example](https://www.b.example/)");
});

test('named sessions are searchable with the ses tag', () => {
  const row = namedSessionRow({ id: 'n1', name: 'Design review', tabs: [{ url: 'https://a.example' }, { url: 'https://b.example' }] }, [0, 1]);
  assert.equal(row.tag, 'ses');
  assert.equal(row.title, 'Design review');
  assert.equal(row.note, '2 tabs');
  assert.equal(row.kind, 'named');
  const rows = buildRows('design', { currentWindowId: 1, tabs: [], bookmarks: [], history: [] }, now, 0, {
    namedSessions: [{ id: 'n1', name: 'Design review', tabs: [{ url: 'https://a.example' }] }]
  });
  assert.equal(rows[0].tag, 'ses');
  assert.equal(rows[0].kind, 'named');
  assert.equal(rows[0].payload.id, 'n1');
});


test('recents only open in INSERT while a typed query opens anywhere in the prompt', () => {
  assert.equal(shouldOpenPalette('', 5, 'insert'), true);
  assert.equal(shouldOpenPalette('', 5, 'normal'), false);
  assert.equal(shouldOpenPalette('', 5, 'urlbar'), false);
  assert.equal(shouldOpenPalette('', 0, 'insert'), false);
  assert.equal(shouldOpenPalette('lis', 3, 'insert'), true);
  assert.equal(shouldOpenPalette('lis', 3, 'normal'), true);
  assert.equal(shouldOpenPalette('lis', 0, 'normal'), false);
});


test('/audio lists audible and muted tabs; /mute command is removed', () => {
  const tabs = [
    { id: 1, windowId: 1, title: 'quiet', url: 'https://q.example', mutedInfo: { muted: true }, lastAccessed: now - 60000 },
    { id: 2, windowId: 1, title: 'sound', url: 'https://s.example', audible: true, lastAccessed: now - 60000 },
    { id: 3, windowId: 1, title: 'none', url: 'https://n.example' }
  ];
  const rows = muteRows(tabs, 0, now);
  assert.deepEqual(rows.map((r) => [r.kind, r.payload.id]), [['mute', 1], ['mute', 2]]);
  const empty = muteRows(tabs.slice(2), 0, now);
  assert.equal(empty[0].title, 'no tabs are playing sound');
  const cmdRows = buildRows('/mute', { currentWindowId: 1, tabs, bookmarks: [], history: [] }, now, 0);
  assert.ok(cmdRows.every((r) => r.kind !== 'mute'));
  assert.ok(cmdRows.some((r) => r.kind === 'run' && r.payload && r.payload.name === 'mute') === false);
});


test('slash command Tab completion fills the command word only', () => {
  const fill = (text) => ({ tag: 'cmd', kind: 'fill', payload: { text } });
  const run = (name) => ({ tag: 'cmd', kind: 'run', payload: { name, arg: '' } });
  assert.equal(slashCompletion('/pa', fill('/park ')), '/park ');
  assert.equal(slashCompletion('/PA', fill('/park ')), '/park ');
  assert.equal(slashCompletion('/gr', fill('/group')), '/group ');
  assert.equal(slashCompletion('/pa', run('park')), '/park ');
  assert.equal(slashCompletion('/save', run('save')), '/save ');
  assert.equal(slashCompletion('/unknown', fill('/park ')), null);
  assert.equal(slashCompletion('/park ', fill('/park ')), null);
  assert.equal(slashCompletion('/park design', fill('/park ')), null);
  assert.equal(slashCompletion('auth', fill('/park ')), null);
  assert.equal(slashCompletion('/', fill('/park ')), null);
  assert.equal(slashCompletion('/pa', { tag: 'web', kind: 'web' }), null);
  assert.equal(slashCompletion('/pa', null), null);
});

test('recently used commands float to the top of slash suggestions', () => {
  const list = [{ name: 'tabs' }, { name: 'hist' }, { name: 'bm' }, { name: 'read' }, { name: 'park' }];
  assert.deepEqual(orderCommands(list).map((c) => c.name), ['tabs', 'hist', 'bm', 'read', 'park']);
  assert.deepEqual(orderCommands(list, ['read']).map((c) => c.name), ['read', 'tabs', 'hist', 'bm', 'park']);
  assert.deepEqual(
    orderCommands(list, ['park', 'bm', 'read']).map((c) => c.name),
    ['park', 'bm', 'read', 'tabs', 'hist']
  );
  // Unknown recent names are ignored and duplicates keep the first position.
  assert.deepEqual(orderCommands(list, ['gone', 'hist', 'hist']).map((c) => c.name), ['hist', 'tabs', 'bm', 'read', 'park']);
  assert.deepEqual(orderCommands(null, ['x']), []);
  assert.equal(CMD_RECENTS_MAX, 8);
  // The original list is never mutated.
  const before = list.map((c) => c.name);
  orderCommands(list, ['read']);
  assert.deepEqual(list.map((c) => c.name), before);
});
