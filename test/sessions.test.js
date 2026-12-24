import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  relativeTime,
  truncateTitle,
  slotTitle,
  pruneSwept,
  buildContinue,
  pruneContinueDismissed,
  formatParkedTitle,
  makeNamedSession,
  normalizeNamedSession,
  setNamedPinSlot,
  CONTINUE_SLOTS
} from '../src/sessions.js';

const now = Date.UTC(2026, 11, 20, 12, 0, 0);
const H = 3600000;
const D = 24 * H;

test('relative time phrases', () => {
  assert.equal(relativeTime(now - 30000, now), 'just now');
  assert.equal(relativeTime(now - 5 * 60000, now), '5m ago');
  assert.equal(relativeTime(now - 2 * H, now), '2h ago');
  assert.equal(relativeTime(now - 30 * H, now), 'yesterday');
  assert.equal(relativeTime(now - 3 * D, now), '3d ago');
});

test('titles are truncated to about 40 characters with an ellipsis', () => {
  const long = 'A very long tab title that keeps going and going well past forty characters';
  const out = truncateTitle(long);
  assert.ok(out.length <= 40 && out.length >= 38, `length ${out.length}`);
  assert.ok(out.endsWith('\u2026'));
  assert.equal(truncateTitle('short'), 'short');
  assert.equal(truncateTitle(''), 'untitled');
});

test('slot title appends + N more', () => {
  assert.equal(slotTitle([{ title: 'Lisbon travel guide' }, {}, {}, {}, {}]), 'Lisbon travel guide + 4 more');
  assert.equal(slotTitle([{ title: 'Only one' }]), 'Only one');
});

test('swept sessions are pruned by age and cap', () => {
  const list = Array.from({ length: 25 }, (_, i) => ({
    id: `s${i}`,
    createdAt: now - i * H,
    tabs: [{ url: `https://x${i}.example/` }]
  }));
  const old = { id: 'old', createdAt: now - 40 * D, tabs: [{ url: 'https://old.example/' }] };
  const kept = pruneSwept([...list, old, null, { id: 'bad' }], now, 20, 30);
  assert.equal(kept.length, 20);
  assert.equal(kept[0].id, 's0');
  assert.ok(!kept.some((s) => s.id === 'old'));
  assert.ok(kept.every((s) => s.tabs[0].url && !('active' in s.tabs[0])));
  const stamped = pruneSwept(
    [{ id: 'st', createdAt: now - 1000, savedAt: now - 2000, lastTouchedAt: now - 1500, snoozedUntil: now + D, tabs: [{ url: 'https://st.example' }] }],
    now,
    20,
    30
  );
  assert.equal(stamped[0].savedAt, now - 2000);
  assert.equal(stamped[0].lastTouchedAt, now - 1500);
  assert.equal('snoozedUntil' in stamped[0], false);
  const parked = pruneSwept(
    [{ id: 'p', createdAt: now - 1000, title: 'parked · 2026-12-20 10:00', tabs: [{ url: 'https://p.example' }] }],
    now,
    20,
    30
  );
  assert.equal(parked[0].title, 'parked \u00b7 2026-12-20 10:00');
});

test('parked titles and named sessions keep their shape', () => {
  const title = formatParkedTitle(new Date(2026, 11, 20, 9, 5, 0).getTime());
  assert.equal(title, 'parked \u00b7 2026-12-20 09:05');
  const rec = makeNamedSession({
    name: ' design review ',
    origin: 'park',
    now,
    tabs: [{ url: 'https://a.example', title: 'A' }, { url: 'https://b.example', title: 'B' }]
  });
  assert.equal(rec.name, 'design review');
  assert.equal(rec.origin, 'park');
  assert.equal(rec.createdAt, now);
  assert.equal(rec.tabs.length, 2);
  assert.equal(makeNamedSession({ name: '', tabs: [{ url: 'https://a.example' }] }), null);
  assert.equal(makeNamedSession({ name: 'x', tabs: [] }), null);
  const norm = normalizeNamedSession({ ...rec, extra: 'drop' });
  assert.deepEqual(norm, rec);
  assert.equal(normalizeNamedSession({ id: 'x', name: ' ', tabs: [{ url: 'https://a.example' }] }), null);
  assert.equal(normalizeNamedSession(null), null);
});

test('continue shows parked named sessions but not saved sessions', () => {
  const named = [
    { ...makeNamedSession({ name: 'park trip', origin: 'park', now: now - 1000, tabs: [{ url: 'https://p1.example', title: 'P1' }, { url: 'https://p2.example', title: 'P2' }] }), id: 'np' },
    { ...makeNamedSession({ name: 'saved list', origin: 'save', now: now - 500, tabs: [{ url: 'https://s1.example', title: 'S1' }] }), id: 'ns' }
  ];
  const slots = buildContinue([], [], now, 3, { namedSessions: named });
  assert.equal(slots.length, 1);
  assert.equal(slots[0].kind, 'named');
  assert.equal(slots[0].id, 'np');
  assert.equal(slots[0].title, 'park trip');
  assert.equal(slots[0].tabs.length, 2);
  assert.equal(slots[0].action, 'restore all');
  // A parked swept session keeps its parked title in Continue.
  const parkedTitle = formatParkedTitle(now - 2000);
  const swept = buildContinue([], [{ id: 'sp', createdAt: now - 2000, title: parkedTitle, tabs: [{ url: 'https://s.example', title: 'S' }] }], now, 3);
  assert.equal(swept[0].title, parkedTitle);
});

test('continue prefers closed windows and falls back to single tabs when few', () => {
  const recent = [
    { id: 'w5', lastModified: now - 2 * H, window: { tabs: Array.from({ length: 5 }, (_, i) => ({ title: `tab ${i}`, url: `https://t${i}.example/` })) } },
    { id: 'single', lastModified: now - 10 * 60000, tab: { title: 'Single tab', url: 'https://single.example/' } },
    { id: 'w1', lastModified: now - 30 * 60000, window: { tabs: [{ title: 'One tab window', url: 'https://one.example/' }] } }
  ];
  const slots = buildContinue(recent, [], now, 3);
  assert.equal(slots.length, 3);
  // newest first
  assert.equal(slots[0].sessionId, 'single');
  assert.equal(slots[0].meta, '1 tab \u00b7 10m ago');
  assert.equal(slots[1].sessionId, 'w1');
  assert.equal(slots[2].sessionId, 'w5');
  assert.equal(slots[2].title, 'tab 0 + 4 more');
  assert.equal(slots[2].meta, '5 tabs \u00b7 2h ago');
  assert.equal(slots[2].action, 'restore all');
});

test('single closed tabs are dropped once three windows exist', () => {
  const win = (id, t) => ({ id, lastModified: t, window: { tabs: [{ title: 'a' }, { title: 'b' }] } });
  const recent = [
    win('w1', now - 1 * H),
    win('w2', now - 2 * H),
    win('w3', now - 3 * H),
    { id: 'single', lastModified: now - 1000, tab: { title: 'Single' } }
  ];
  const slots = buildContinue(recent, [], now, 3);
  assert.deepEqual(slots.map((s) => s.sessionId), ['w1', 'w2', 'w3']);
});

test('swept sessions merge by time and use the swept label', () => {
  const recent = [
    { id: 'w', lastModified: now - 5 * H, window: { tabs: [{ title: 'Work' }, { title: 'Docs' }] } }
  ];
  const swept = [
    { id: 'sw', createdAt: now - 1 * D, tabs: Array.from({ length: 6 }, () => ({ url: 'https://stale.example/' })) }
  ];
  const slots = buildContinue(recent, swept, now, 3);
  assert.equal(slots.length, 2);
  assert.equal(slots[0].kind, 'closed');
  assert.equal(slots[1].kind, 'swept');
  assert.equal(slots[1].title, 'cleaned up \u00b7 6 stale tabs');
  assert.equal(slots[1].minor, 'cleaned up \u00b7 6 stale tabs \u00b7 yesterday');
  assert.equal(slots[1].action, 'restore');
});

test('session ids are read from the window or tab object Firefox returns', () => {
  const recent = [
    { lastModified: now - 60000, window: { sessionId: '101', tabs: [{ title: 'A' }, { title: 'B' }] } },
    { lastModified: now - 120000, tab: { sessionId: '102', title: 'Tab' } }
  ];
  const slots = buildContinue(recent, [], now, 3);
  assert.deepEqual(slots.map((s) => s.sessionId), ['101', '102']);
  assert.equal(slots[0].title, 'A + 1 more');
  assert.equal(slots[1].meta, '1 tab \u00b7 2m ago');
});

test('continue ignores the extension page, about:newtab, about:home and about:blank', () => {
  const recent = [
    {
      id: 'mixed',
      lastModified: now - 60000,
      window: {
        tabs: [
          { title: 'new tab', url: 'moz-extension://abc/ttytab/ttytab.html' },
          { title: 'first real', url: 'https://one.example/' },
          { title: 'about newtab', url: 'about:newtab' },
          { title: 'second real', url: 'https://two.example/' }
        ]
      }
    },
    {
      id: 'own-only',
      lastModified: now - 120000,
      window: {
        tabs: [
          { title: 'own', url: 'moz-extension://abc/ttytab/ttytab.html' },
          { title: 'blank', url: 'about:blank' },
          { title: 'home', url: 'about:home' }
        ]
      }
    },
    {
      id: 'single-own',
      lastModified: now - 5000,
      tab: { title: 'own single', url: 'moz-extension://abc/ttytab/ttytab.html' }
    }
  ];
  const slots = buildContinue(recent, [], now, 3, { extensionUrl: 'moz-extension://abc/ttytab/ttytab.html' });
  assert.equal(slots.length, 1);
  assert.equal(slots[0].title, 'first real + 1 more');
  assert.equal(slots[0].meta, '2 tabs \u00b7 1m ago');
});

test('pruned swept sessions drop sessions that contain only own pages', () => {
  const swept = [{ id: 's', createdAt: now - 1000, tabs: [{ title: 'own', url: 'moz-extension://abc/ttytab/ttytab.html' }] }];
  assert.deepEqual(buildContinue([], swept, now), []);
});

test('empty input gives no slots', () => {
  assert.deepEqual(buildContinue([], [], now), []);
});

test('snoozed read-later pages surface in continue when due; swept recovery ignores snooze fields', () => {
  const dueUntil = now - 60000;
  const future = now + 2 * 86400000;
  const res = buildContinue([], [], now, 3, {
    extensionUrl: 'moz-extension://abc/ttytab/ttytab.html',
    savedPages: [
      { id: 'p-snoozed', url: 'https://snoozed.example', title: 'Snoozed page', snoozedUntil: dueUntil },
      { id: 'p-future', url: 'https://future.example', title: 'Future page', snoozedUntil: future },
      { id: 'p-awake', url: 'https://awake.example', title: 'Awake page' }
    ]
  });
  assert.equal(res.length, 1);
  assert.equal(res[0].kind, 'snoozed');
  assert.equal(res[0].sourceKind, 'page');
  assert.equal(res[0].id, 'p-snoozed');
  assert.match(res[0].title, /^snoozed \u00b7 Snoozed page/);
  assert.match(res[0].meta, /^snoozed until /);
  assert.equal(res[0].action, 'open');

  const sweep = buildContinue(
    [],
    [
      { id: 's-snoozed', createdAt: now - 1000, snoozedUntil: dueUntil, tabs: [{ url: 'https://s1.example', title: 'S1' }] },
      { id: 's-future', createdAt: now - 900, snoozedUntil: future, tabs: [{ url: 'https://s3.example', title: 'S3' }] },
      { id: 's-plain', createdAt: now - 500, tabs: [{ url: 'https://s2.example', title: 'S2' }] }
    ],
    now,
    4,
    { savedPages: [{ id: 'p-future', url: 'https://future.example', title: 'Future page', snoozedUntil: future }] }
  );
  assert.deepEqual(sweep.map((s) => s.kind).sort(), ['swept', 'swept', 'swept']);
  assert.deepEqual(sweep.map((s) => s.id).sort(), ['s-future', 's-plain', 's-snoozed']);
  assert.ok(!sweep.some((s) => s.kind === 'snoozed'));
});

test('named sessions pin to fixed Continue slots 1, 2 or 3 and replace the previous owner', () => {
  assert.deepEqual(CONTINUE_SLOTS, [1, 2, 3]);
  const work = { ...makeNamedSession({ name: 'Work', origin: 'park', now: now - D, tabs: [{ url: 'https://w.example', title: 'W' }] }), id: 'work' };
  const research = { ...makeNamedSession({ name: 'Research', origin: 'save', now: now - D, tabs: [{ url: 'https://r.example', title: 'R' }] }), id: 'research' };
  const list = [work, research];

  const pinned = setNamedPinSlot(list, 'research', 2);
  assert.equal(pinned.changed, true);
  assert.equal(pinned.slot, 2);
  assert.equal(pinned.replaced, null);
  assert.equal(pinned.list.find((s) => s.id === 'research').pinnedSlot, 2);
  assert.equal('pinnedSlot' in pinned.list.find((s) => s.id === 'work'), false);

  const replaced = setNamedPinSlot(pinned.list, 'work', 2);
  assert.equal(replaced.changed, true);
  assert.equal(replaced.replaced, 'Research');
  assert.equal(replaced.list.find((s) => s.id === 'work').pinnedSlot, 2);
  assert.equal('pinnedSlot' in replaced.list.find((s) => s.id === 'research'), false);

  const same = setNamedPinSlot(replaced.list, 'work', 2);
  assert.equal(same.changed, false);
  assert.deepEqual(same.list, replaced.list);

  const unpinned = setNamedPinSlot(replaced.list, 'work', 0);
  assert.equal(unpinned.changed, true);
  assert.equal(unpinned.slot, 0);
  assert.equal('pinnedSlot' in unpinned.list.find((s) => s.id === 'work'), false);
  assert.equal(setNamedPinSlot(list, 'missing', 1).changed, false);
  assert.equal(setNamedPinSlot(list, 'work', 9).list.find((s) => s.id === 'work').pinnedSlot, undefined);

  const valid = normalizeNamedSession({ ...work, pinnedSlot: 3 });
  assert.equal(valid.pinnedSlot, 3);
  const invalid = normalizeNamedSession({ ...work, pinnedSlot: 4, pinned: true, pinnedAt: now });
  assert.equal('pinnedSlot' in invalid, false);
  assert.equal('pinned' in invalid, false);
  assert.equal('pinnedAt' in invalid, false);
});

test('fixed slots keep a pinned workspace in place while newer windows fill around it', () => {
  const closed = (id, title, time) => ({
    id,
    lastModified: time,
    window: {
      tabs: [
        { title: `${title} 1`, url: `https://${id}1.example` },
        { title: `${title} 2`, url: `https://${id}2.example` }
      ]
    }
  });
  const work = { ...makeNamedSession({ name: 'Work', origin: 'save', now: now - 50 * D, tabs: [{ url: 'https://w.example', title: 'W' }] }), id: 'work', pinnedSlot: 2 };
  const research = { ...makeNamedSession({ name: 'Research', origin: 'save', now: now - 40 * D, tabs: [{ url: 'https://r.example', title: 'R' }] }), id: 'research', pinnedSlot: 3 };
  const parked = { ...makeNamedSession({ name: 'Loose', origin: 'park', now: now - 2 * D, tabs: [{ url: 'https://l.example', title: 'L' }] }), id: 'loose' };
  const recent = [closed('newest', 'Newest', now - 1000), closed('second', 'Second', now - 2 * H), closed('third', 'Third', now - 3 * H)];
  const slots = buildContinue(recent, [], now, 3, { namedSessions: [parked, work, research] });
  assert.deepEqual(slots.map((s) => s.slot), [1, 2, 3]);
  assert.equal(slots[0].sessionId, 'newest');
  assert.deepEqual(slots.slice(1).map((s) => s.id), ['work', 'research']);
  assert.equal(slots[0].kind, 'closed');
  assert.equal(slots[1].kind, 'named');
  assert.equal(slots[1].pinnedSlot, 2);
  assert.equal(slots[1].meta, '1 tab \u00b7 50d ago');
  assert.equal(slots[2].id, 'research');
  assert.equal(slots[2].pinnedSlot, 3);

  // A lone pin in slot 3 keeps its real slot number instead of becoming slot 1.
  const lone = buildContinue([], [], now, 3, { namedSessions: [research] });
  assert.equal(lone.length, 1);
  assert.equal(lone[0].slot, 3);
  assert.equal(lone[0].id, 'research');
  assert.equal(lone[0].pinnedSlot, 3);

  // An unpinned /park session fills a free slot by recency.
  const withPark = buildContinue([], [], now, 3, { namedSessions: [research, parked] });
  assert.deepEqual(withPark.map((s) => [s.slot, s.id]), [[1, 'loose'], [3, 'research']]);
});

test('parking and sweeping suppress the recently closed tabs they created', () => {
  const created = now - 120000;
  const tabs = [
    { url: 'https://alpha.example/a', title: 'Alpha tab' },
    { url: 'https://beta.example/b', title: 'Beta tab' }
  ];
  const park = {
    ...makeNamedSession({ name: 'design review', origin: 'park', now: created, tabs }),
    id: 'design'
  };
  const sweptAt = now - 300000;
  const sweptRec = { id: 'sw1', createdAt: sweptAt, tabs: [{ url: 'https://gamma.example/c', title: 'Gamma tab' }] };
  const recent = [
    { lastModified: created + 120, tab: { sessionId: 'c1', ...tabs[0] } },
    { lastModified: created + 130, tab: { sessionId: 'c2', ...tabs[1] } },
    { lastModified: sweptAt + 140, tab: { sessionId: 'c3', url: 'https://gamma.example/c', title: 'Gamma tab' } },
    { lastModified: created + 150, tab: { sessionId: 'other', url: 'https://other.example/x', title: 'Other tab' } },
    // Same URL closing much later is a genuine recent close and stays visible.
    { lastModified: created + 60000, tab: { sessionId: 'late', ...tabs[0] } }
  ];
  const slots = buildContinue(recent, [sweptRec], now, 3, { namedSessions: [park] });
  assert.deepEqual(slots.map((s) => s.kind), ['closed', 'closed', 'named']);
  assert.equal(slots[0].sessionId, 'late');
  assert.equal(slots[1].sessionId, 'other');
  assert.equal(slots[2].title, 'design review');
  assert.ok(!slots.some((s) => ['c1', 'c2', 'c3'].includes(s.sessionId)));

  const sweptOnly = buildContinue(
    [{ lastModified: sweptAt + 140, tab: { sessionId: 'c3', url: 'https://gamma.example/c', title: 'Gamma tab' } }],
    [sweptRec],
    now,
    3
  );
  assert.equal(sweptOnly.length, 1);
  assert.equal(sweptOnly[0].kind, 'swept');
});

test('own-closed markers suppress duplicate/undo tabs but not later manual closes', () => {
  const at = now - 2000;
  const ownClosed = [{ at, urls: ['https://dup.example/page?utm_source=x'] }];
  const recent = [
    { lastModified: at + 2, tab: { sessionId: 'dup', title: 'Dupe tab', url: 'https://dup.example/page?utm_source=x' } },
    { lastModified: at + 60000, tab: { sessionId: 'manual', title: 'Manual later', url: 'https://dup.example/page' } },
    { lastModified: at + 120000, tab: { sessionId: 'manual-later', title: 'Manual much later', url: 'https://dup.example/page' } }
  ];
  const slots = buildContinue(recent, [], now, 3, { ownClosed });
  // Exact duplicate URL keeps only the most recently closed manual entry.
  assert.deepEqual(slots.map((s) => s.sessionId), ['manual-later']);
  assert.ok(!slots.some((s) => s.title === 'Dupe tab'));
  // Own-close markers match exact raw URLs; a different query is not hidden.
  const exact = buildContinue(
    [{ lastModified: at + 2, tab: { sessionId: 'other-hash', title: 'Other', url: 'https://dup.example/page#/other' } }],
    [],
    now,
    3,
    { ownClosed }
  );
  assert.equal(exact.length, 1);
  assert.equal(exact[0].sessionId, 'other-hash');
  // Marker only covers the close-time window around its own timestamp.
  const old = buildContinue(
    [{ lastModified: at + 100, tab: { sessionId: 'old', title: 'Old', url: 'https://dup.example/page' } }],
    [],
    now,
    3,
    { ownClosed: [{ at: at - 60000, urls: ['https://dup.example/page'] }] }
  );
  assert.equal(old.length, 1);
  assert.equal(old[0].sessionId, 'old');
});

test('continue slots carry a source tag for parked, swept, snoozed and closed rows', () => {
  const parked = { ...makeNamedSession({ name: 'park', origin: 'park', now: now - 1000, tabs: [{ url: 'https://p.example', title: 'P' }] }), id: 'p' };
  const swept = [{ id: 'sw', createdAt: now - 2000, tabs: [{ url: 'https://sw.example', title: 'SW' }] }];
  const closed = [{ id: 'c', lastModified: now - 3000, tab: { title: 'Closed', url: 'https://c.example' } }];
  const slots = buildContinue(closed, swept, now, 3, { namedSessions: [parked] });
  assert.equal(slots.length, 3);
  assert.equal(slots[0].tag, 'parked');
  assert.equal(slots[1].tag, 'cleaned');
  assert.equal(slots[2].tag, 'closed');
  // A pinned saved session reserves slot 1 and carries the 'saved' tag.
  const saved = { ...makeNamedSession({ name: 'save', origin: 'save', now: now - 500, tabs: [{ url: 'https://s.example', title: 'S' }] }), id: 's', pinnedSlot: 1 };
  const pinned = buildContinue(closed, swept, now, 3, { namedSessions: [parked, saved] });
  assert.equal(pinned[0].tag, 'saved');
  assert.equal(pinned[0].pinnedSlot, 1);
  // A due snoozed read-later page wakes with the 'snoozed' tag.
  const snoozed = [{ id: 'z', title: 'Z page', url: 'https://z.example', snoozedUntil: now - 1000 }];
  const woke = buildContinue([], [], now, 3, { savedPages: snoozed });
  assert.equal(woke[0].tag, 'snoozed');
  // Singular wording for a one-tab cleaned-up session.
  const one = buildContinue([], [{ id: 'one', createdAt: now - 1000, tabs: [{ url: 'https://one.example', title: 'One' }] }], now, 3, {});
  assert.equal(one[0].title, 'cleaned up \u00b7 1 stale tab');
  assert.match(one[0].meta, /^1 stale tab \u00b7 cleaned up /);
});

test('reopened unpinned parked sessions leave Continue but stay saved; pinned stays', () => {
  const parked = { ...makeNamedSession({ name: 'Work', origin: 'park', now: now - 2 * D, tabs: [{ url: 'https://w.example', title: 'W' }] }), id: 'work' };
  const saved = { ...makeNamedSession({ name: 'Notes', origin: 'save', now: now - D, tabs: [{ url: 'https://n.example', title: 'N' }] }), id: 'notes' };
  const before = buildContinue([], [], now, 3, { namedSessions: [parked, saved] });
  assert.deepEqual(before.map((s) => s.id), ['work']);
  assert.equal(before[0].tag, 'parked');

  const restored = { ...parked, lastRestoredAt: now - 1000 };
  assert.equal(normalizeNamedSession(restored).lastRestoredAt, restored.lastRestoredAt);
  assert.equal('lastRestoredAt' in normalizeNamedSession({ ...parked, lastRestoredAt: 'bad' }), false);
  assert.deepEqual(buildContinue([], [], now, 3, { namedSessions: [restored, saved] }), []);

  // Pinning keeps even a reopened parked session in its fixed slot.
  const pinnedRestored = { ...restored, pinnedSlot: 2 };
  const slots = buildContinue([], [], now, 3, { namedSessions: [pinnedRestored, saved] });
  assert.equal(slots.length, 1);
  assert.equal(slots[0].id, 'work');
  assert.equal(slots[0].slot, 2);
  assert.equal(slots[0].pinnedSlot, 2);
});


test('dismissed Continue keys hide closed, swept and named rows without touching data', () => {
  const recent = [
    { id: 'w1', lastModified: now - 1000, window: { sessionId: 'win-1', tabs: [{ url: 'https://a.example' }, { url: 'https://b.example' }] } },
    { id: 't1', lastModified: now - 2000, tab: { sessionId: 'tab-1', url: 'https://c.example' } }
  ];
  const swept = [{ id: 'sw', createdAt: now - 3000, tabs: [{ url: 'https://sw.example', title: 'SW' }] }];
  const named = [{ ...makeNamedSession({ name: 'Work', origin: 'park', now: now - 4000, tabs: [{ url: 'https://w.example', title: 'W' }] }), id: 'n1' }];
  const all = buildContinue([recent[0]], swept, now, 3, { namedSessions: named });
  assert.deepEqual(all.map((s) => s.id || s.sessionId), ['win-1', 'sw', 'n1']);

  const dismissed = [
    { key: 'closed:win-1', at: now },
    { key: 'swept:sw', at: now },
    { key: 'named:n1', at: now }
  ];
  assert.deepEqual(buildContinue([recent[0]], swept, now, 3, { namedSessions: named, dismissed }), []);

  // Closed single tabs honor the same key; swept recovery rows ignore stale snooze fields.
  const tabOnly = buildContinue([recent[1]], [], now, 3, { dismissed: [{ key: 'closed:tab-1', at: now }] });
  assert.deepEqual(tabOnly, []);
  const snoozedSwept = [{ ...swept[0], snoozedUntil: now - 1, lastTouchedAt: now - 20 * D }];
  const woke = buildContinue([], snoozedSwept, now, 3, {});
  assert.equal(woke[0].kind, 'swept');
  assert.deepEqual(buildContinue([], snoozedSwept, now, 3, { dismissed: [{ key: 'swept:sw', at: now }] }), []);
});

test('dismissed markers prune by age and keep newest unique keys up to 100', () => {
  const old = { key: 'closed:old', at: now - 31 * D };
  const fresh = { key: 'closed:new', at: now },
    newer = { key: 'named:x', at: now - 1000 };
  const pruned = pruneContinueDismissed([old, fresh, { key: '', at: now }, { key: 'x', at: 'bad' }, newer, fresh], now);
  assert.deepEqual(pruned.map((e) => e.key), ['closed:new', 'named:x']);
  const many = Array.from({ length: 120 }, (_, i) => ({ key: `closed:k${i}`, at: now - i * 1000 }));
  const capped = pruneContinueDismissed(many, now);
  assert.equal(capped.length, 100);
  assert.equal(capped[0].key, 'closed:k0');
  assert.equal(capped[99].key, 'closed:k99');
});

test('Continue filters recent closed entries by URL, exact open/duplicate matching and culls windows', () => {
  const recent = [
    {
      lastModified: now - 1000,
      window: {
        sessionId: 'mixed',
        tabs: [
          { url: 'https://example.com/a', title: 'A' },
          { url: 'about:debugging', title: 'Debugging' },
          { url: 'https://example.com/a', title: 'A duplicate' },
          { url: 'https://accounts.google.com/ServiceLogin', title: 'Sign in' },
          { url: 'https://example.com/#/inbox', title: 'Inbox' }
        ]
      }
    },
    {
      lastModified: now - 5000,
      tab: { sessionId: 'single-open', url: 'https://example.com/open', title: 'Already open' }
    },
    {
      lastModified: now - 6000,
      tab: { sessionId: 'single-dup-new', url: 'https://example.com/dup', title: 'Dup newer' }
    },
    {
      lastModified: now - 7000,
      tab: { sessionId: 'single-dup-old', url: 'https://example.com/dup', title: 'Dup older' }
    },
    {
      lastModified: now - 8000,
      window: {
        sessionId: 'all-hidden',
        tabs: [
          { url: 'about:processes', title: 'Processes' },
          { url: 'https://example.com/login', title: 'Login' },
          { url: 'https://www.google.com/search?q=tabs', title: 'Search' }
        ]
      }
    }
  ];
  const slots = buildContinue(recent, [], now, 3, { openUrls: ['https://example.com/open'], showSingleClosedTabs: true });
  const mixed = slots.find((s) => s.sessionId === 'mixed');
  assert.ok(mixed);
  assert.equal(mixed.title, 'A + 1 more');
  assert.equal(mixed.meta, '2 tabs · just now');
  assert.equal(mixed.manualRestore, true);
  assert.deepEqual(mixed.tabs.map((t) => t.url), ['https://example.com/a', 'https://example.com/#/inbox']);
  assert.equal(slots.some((s) => s.sessionId === 'all-hidden'), false);
  assert.equal(slots.some((s) => s.sessionId === 'single-open'), false);
  assert.equal(slots.filter((s) => s.sessionId.startsWith('single-dup')).length, 1);
  assert.equal(slots.find((s) => s.sessionId.startsWith('single-dup')).title, 'Dup newer');

  // Default hides single closed tabs but keeps closed windows.
  const defaults = buildContinue(recent, [], now, 3, { openUrls: ['https://example.com/open'], showSingleClosedTabs: false });
  assert.equal(defaults.some((s) => s.kind === 'closed' && s.sessionId === 'mixed'), true);
  assert.equal(defaults.some((s) => s.sessionId.startsWith('single-dup')), false);

  // Exact URL matching keeps hash-routed pages distinct from open/duplicate tabs.
  const hashRecent = [
    { lastModified: now - 1000, tab: { sessionId: 'hash-a', url: 'https://app.example/#/a', title: 'A' } },
    { lastModified: now - 2000, tab: { sessionId: 'hash-b', url: 'https://app.example/#/b', title: 'B' } }
  ];
  const hashSlots = buildContinue(hashRecent, [], now, 3, { openUrls: ['https://app.example/#/a'], showSingleClosedTabs: true });
  assert.deepEqual(hashSlots.map((s) => s.sessionId), ['hash-b']);
});

test('Continue never filters deliberately saved swept or named sessions', () => {
  const savedSwept = [{ id: 'sw', createdAt: now - 2000, tabs: [{ url: 'about:debugging', title: 'Debugging' }, { url: 'https://accounts.google.com/ServiceLogin', title: 'Sign in' }] }];
  const savedNamed = [{ ...makeNamedSession({ name: 'saved', origin: 'save', now: now - 1000, tabs: [{ url: 'about:processes', title: 'Processes' }] }), id: 'n1', pinnedSlot: 1 }];
  const slots = buildContinue([], savedSwept, now, 3, { namedSessions: savedNamed });
  assert.deepEqual(slots.map((s) => s.kind).sort(), ['named', 'swept']);
});
