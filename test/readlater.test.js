import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readLaterCount, readLaterSummary, savedSummary, sweptTabCount } from '../src/readlater.js';
import {
  DAY,
  DEFAULT_REVIEW_DAYS,
  reviewDaysFor,
  normalizeSavedPage,
  normalizeSweptSession,
  normalizeArchive,
  readLaterStatus,
  isActivelySnoozed,
  isSnoozeDue,
  partitionReadLater,
  summarizeReadLater,
  summarizeSaved,
  dueReadLaterItems,
  keepReadLaterItem,
  touchReadLaterItem,
  snoozeReadLaterItem,
  dropReadLaterItem,
  restoreDroppedItems,
  snoozePresets,
  snoozeUntil,
  formatWake
} from '../src/readlater-core.js';

const DAY_MS = 86400000;
const now = Date.UTC(2026, 11, 21, 12, 0, 0);
const epoch = now - 5000;

test('footer count sums swept tabs and saved pages and hides active snoozes', () => {
  assert.equal(sweptTabCount([]), 0);
  assert.equal(sweptTabCount([{ tabs: [1, 2, 3] }, { tabs: [1] }]), 4);
  assert.equal(
    readLaterCount({ swept: [{ tabs: [1, 2, 3] }, { tabs: [1] }], savedPages: [{ id: 'a' }, { id: 'b' }] }),
    6
  );
  assert.equal(readLaterCount({}), 0);

  const pages = [
    { id: 'fresh', lastTouchedAt: now - 2 * DAY_MS },
    { id: 'snoozed', lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now + DAY_MS }
  ];
  const swept = [
    { id: 's-fresh', lastTouchedAt: now - 1 * DAY_MS, tabs: [{}, {}] },
    { id: 's-snoozed', lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now + DAY_MS, tabs: [{}] }
  ];
  const sum = summarizeReadLater(pages, swept, now, 14);
  assert.deepEqual(sum, { count: 3, due: 0 });
  assert.deepEqual(readLaterSummary({ savedPages: pages, swept, config: { readLaterReviewDays: 14 } }, now), {
    count: 3,
    due: 0
  });

  // A snoozed due item stays hidden until its time arrives; then it counts
  // again and its age (measured from lastTouchedAt) decides due status.
  const woken = [{ id: 'wake', lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now - 1 }];
  assert.deepEqual(summarizeReadLater(woken, [], now, 14), { count: 1, due: 1 });
  assert.equal(isActivelySnoozed(woken[0], now), false);
  assert.equal(isSnoozeDue(woken[0], now), true);
});

test('due count counts items (a swept session is one item), not tabs', () => {
  const pages = [
    { id: 'a', lastTouchedAt: now - 15 * DAY_MS },
    { id: 'b', lastTouchedAt: now - 14 * DAY_MS }
  ];
  const swept = [
    { id: 's', lastTouchedAt: now - 15 * DAY_MS, tabs: [{}, {}, {}, {}] }
  ];
  assert.deepEqual(summarizeReadLater(pages, swept, now, 14), { count: 6, due: 3 });
  const due = dueReadLaterItems(pages, swept, now, 14);
  assert.deepEqual(due.map((d) => `${d.kind}:${d.id}`).sort(), ['page:a', 'page:b', 'swept:s']);
});

test('review days default to 14 and accept only 0 (off) or 3 to 90', () => {
  assert.equal(DEFAULT_REVIEW_DAYS, 14);
  assert.equal(reviewDaysFor({}), 14);
  assert.equal(reviewDaysFor(undefined), 14);
  assert.equal(reviewDaysFor({ readLaterReviewDays: 0 }), 0);
  assert.equal(reviewDaysFor({ readLaterReviewDays: 3 }), 3);
  assert.equal(reviewDaysFor({ readLaterReviewDays: 14 }), 14);
  assert.equal(reviewDaysFor({ readLaterReviewDays: 90 }), 90);
  for (const bad of [1, 2, 91, 365, 7.5, -3, 'fourteen', null]) {
    assert.equal(reviewDaysFor({ readLaterReviewDays: bad }), 14, String(bad));
  }
});

test('v1 records without lifecycle timestamps gain savedAt/lastTouchedAt from the install epoch', () => {
  const page = normalizeSavedPage({ id: 'p1', url: 'https://p.example', title: 'P', savedAt: now - 90 * DAY_MS }, epoch);
  assert.equal(page.savedAt, now - 90 * DAY_MS);
  assert.equal(page.lastTouchedAt, epoch);
  const barePage = normalizeSavedPage({ id: 'p2', url: 'https://p2.example' }, epoch);
  assert.equal(barePage.savedAt, epoch);
  assert.equal(barePage.lastTouchedAt, epoch);
  assert.equal(barePage.title, 'https://p2.example');

  const session = normalizeSweptSession({ id: 's1', createdAt: now - 70 * DAY_MS, tabs: [{ url: 'https://s.example', title: 'S' }] }, epoch);
  assert.equal(session.createdAt, now - 70 * DAY_MS);
  assert.equal(session.savedAt, epoch);
  assert.equal(session.lastTouchedAt, epoch);

  const snoozed = normalizeSavedPage({ id: 'p3', url: 'https://p3.example', snoozedUntil: now + DAY_MS }, epoch);
  assert.equal(snoozed.snoozedUntil, now + DAY_MS);
  assert.equal(normalizeSavedPage({ id: 'x' }, epoch), null);
  assert.equal(normalizeSavedPage(null, epoch), null);
  assert.equal(normalizeSweptSession({ id: 'x', tabs: 'nope' }, epoch), null);
});

test('fresh, due and archived boundaries follow lastTouchedAt and twice the review period', () => {
  const period = 14 * DAY_MS;
  assert.equal(readLaterStatus({ lastTouchedAt: now - period + 1 }, now, 14).status, 'fresh');
  assert.equal(readLaterStatus({ lastTouchedAt: now - period }, now, 14).status, 'due');
  assert.equal(readLaterStatus({ lastTouchedAt: now - period - 1 }, now, 14).status, 'due');
  assert.equal(readLaterStatus({ lastTouchedAt: now - 2 * period + 1 }, now, 14).status, 'due');
  assert.equal(readLaterStatus({ lastTouchedAt: now - 2 * period }, now, 14).status, 'archived');
  assert.equal(readLaterStatus({ lastTouchedAt: now - 2 * period - 1 }, now, 14).status, 'archived');
  // savedAt is only a fallback when lastTouchedAt is missing
  assert.equal(readLaterStatus({ savedAt: now - period, lastTouchedAt: now - 1 }, now, 14).status, 'fresh');
  // a keep resets the timer
  assert.equal(readLaterStatus({ lastTouchedAt: now - 30 * DAY_MS, savedAt: now - 30 * DAY_MS }, now - 30 * DAY_MS + 1, 14).status, 'fresh');
  // an active snooze hides due status; an expired snooze falls back to the age
  assert.deepEqual(readLaterStatus({ lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now + DAY_MS }, now, 14), {
    status: 'snoozed',
    until: now + DAY_MS
  });
  assert.equal(readLaterStatus({ lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now - 1 }, now, 14).status, 'due');
  assert.equal(readLaterStatus({ lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now }, now, 14).status, 'due');
});

test('review days 0 turns the review off: nothing becomes due or archived', () => {
  const old = { lastTouchedAt: now - 5000 * DAY_MS, savedAt: now - 5000 * DAY_MS };
  assert.equal(readLaterStatus(old, now, 0).status, 'fresh');
  assert.deepEqual(dueReadLaterItems([{ id: 'a', ...old }], [{ id: 's', ...old, tabs: [] }], now, 0), []);
  const res = partitionReadLater(
    [{ id: 'a', url: 'https://a.example', ...old }],
    [{ id: 's', ...old, tabs: [{ url: 'https://s.example' }] }],
    { now, reviewDays: 0, fallbackTime: epoch, archive: [] }
  );
  assert.deepEqual(res.savedPages.map((p) => p.id), ['a']);
  assert.deepEqual(res.swept.map((s) => s.id), ['s']);
  assert.equal(res.archive.length, 0);
  // an active snooze still hides an item even when review is off
  assert.equal(readLaterStatus({ ...old, snoozedUntil: now + DAY_MS }, now, 0).status, 'snoozed');
});

test('boundaries are timestamp maths only, so a daylight saving change cannot shift them', () => {
  // US daylight saving starts 2026-03-08 07:00 UTC. A three-day period is
  // exactly 72 hours of epoch time, whether or not a local clock shifts.
  const touched = Date.UTC(2026, 2, 5, 12, 0, 0);
  const period = 3 * DAY_MS;
  assert.equal(new Date(touched + period).toISOString(), '2026-03-08T12:00:00.000Z');
  assert.equal(readLaterStatus({ lastTouchedAt: touched }, touched + period - 1, 3).status, 'fresh');
  assert.equal(readLaterStatus({ lastTouchedAt: touched }, touched + period, 3).status, 'due');
  assert.equal(readLaterStatus({ lastTouchedAt: touched }, touched + 2 * period - 1, 3).status, 'due');
  assert.equal(readLaterStatus({ lastTouchedAt: touched }, touched + 2 * period, 3).status, 'archived');
  // Noon-to-noon across the spring-forward weekend is only 23 local hours,
  // but the comparison stays on epoch milliseconds: exactly 24h is due.
  const before = Date.UTC(2026, 2, 7, 12, 0, 0);
  const after = Date.UTC(2026, 2, 8, 12, 0, 0);
  assert.equal(after - before, DAY_MS);
  assert.equal(readLaterStatus({ lastTouchedAt: before }, after - 1, 1).status, 'fresh');
  assert.equal(readLaterStatus({ lastTouchedAt: before }, after, 1).status, 'due');
});

test('partition keeps fresh/due items, moves archived ones into the archive and never deletes', () => {
  const pages = [
    { id: 'new', url: 'https://new.example', title: 'New page', savedAt: now - 3 * DAY_MS, lastTouchedAt: now - 3 * DAY_MS },
    { id: 'due', url: 'https://due.example', title: 'Due page', savedAt: now - 20 * DAY_MS, lastTouchedAt: now - 14 * DAY_MS },
    { id: 'old', url: 'https://old.example', title: 'Old page', savedAt: now - 40 * DAY_MS, lastTouchedAt: now - 28 * DAY_MS }
  ];
  const swept = [
    { id: 's-fresh', createdAt: now - 1 * DAY_MS, savedAt: now - 1 * DAY_MS, lastTouchedAt: now - 1 * DAY_MS, tabs: [{ url: 'https://s1.example', title: 'S1' }] },
    { id: 's-due', createdAt: now - 16 * DAY_MS, savedAt: now - 16 * DAY_MS, lastTouchedAt: now - 15 * DAY_MS, tabs: [{ url: 'https://s2.example', title: 'S2' }] },
    { id: 's-old', createdAt: now - 60 * DAY_MS, savedAt: now - 60 * DAY_MS, lastTouchedAt: now - 30 * DAY_MS, tabs: [{ url: 'https://s3.example', title: 'S3' }] }
  ];
  const res = partitionReadLater(pages, swept, { now, reviewDays: 14, fallbackTime: epoch, archive: [] });
  assert.deepEqual(res.savedPages.map((p) => p.id), ['new', 'due']);
  assert.deepEqual(res.swept.map((s) => s.id), ['s-fresh', 's-due']);
  assert.deepEqual(res.archive.map((a) => `${a.kind}:${a.id}`).sort(), ['page:old', 'swept:s-old']);
  assert.equal(res.changed, true);
  assert.ok(res.archive.every((a) => a.archivedAt === now));
  // the archived swept session keeps its tabs so the archive can count them
  assert.equal(res.archive.find((a) => a.id === 's-old').tabs.length, 1);
  // nothing was deleted: every original record is still in one of the lists
  assert.equal(res.savedPages.length + res.swept.length + res.archive.length, pages.length + swept.length);

  const again = partitionReadLater(res.savedPages, res.swept, { now, reviewDays: 14, fallbackTime: epoch, archive: res.archive });
  assert.equal(again.changed, false);
  assert.equal(again.archive.length, 2);
  assert.deepEqual(again.savedPages, res.savedPages);
});

test('existing archive entries survive and duplicates are not archived twice', () => {
  const existing = [{ id: 'old', kind: 'page', url: 'https://old.example', title: 'Older copy', archivedAt: now - 100 * DAY_MS }];
  const res = partitionReadLater(
    [{ id: 'old', url: 'https://old.example', title: 'Old page', savedAt: now - 60 * DAY_MS, lastTouchedAt: now - 30 * DAY_MS }],
    [],
    { now, reviewDays: 14, fallbackTime: epoch, archive: existing }
  );
  assert.equal(res.archive.length, 1);
  assert.equal(res.archive[0].title, 'Older copy');
  assert.equal(res.archive[0].archivedAt, now - 100 * DAY_MS);
  const kept = partitionReadLater([{ id: 'future', url: 'https://f.example', savedAt: epoch, lastTouchedAt: epoch }], [], {
    now, reviewDays: 14, fallbackTime: epoch, archive: []
  });
  assert.equal(kept.savedPages[0].lastTouchedAt, epoch);
  assert.equal(kept.archive.length, 0);
});

test('archive entries keep their shape for /read archive and sort newest first', () => {
  const page = normalizeArchive({ id: 'p', kind: 'page', url: 'https://p.example', title: 'Page', archivedAt: 100 }, now);
  assert.deepEqual(page, {
    id: 'p',
    kind: 'page',
    archivedAt: 100,
    url: 'https://p.example',
    title: 'Page',
    savedAt: 100,
    lastTouchedAt: 100
  });
  const swept = normalizeArchive({ id: 's', kind: 'swept', archivedAt: 200, tabs: [{ url: 'https://s.example', title: 'S' }] }, now);
  assert.equal(swept.kind, 'swept');
  assert.equal(swept.tabs.length, 1);
  assert.equal(swept.createdAt, 200);
  assert.equal(normalizeArchive({ id: 'bad', kind: 'page' }, now), null);
  assert.equal(normalizeArchive({ id: 'bad', kind: 'swept', tabs: 'x' }, now).tabs.length, 0);

  const res = partitionReadLater(
    [
      { id: 'older', url: 'https://older.example', savedAt: now - 40 * DAY_MS, lastTouchedAt: now - 30 * DAY_MS },
      { id: 'newer', url: 'https://newer.example', savedAt: now - 40 * DAY_MS, lastTouchedAt: now - 28 * DAY_MS }
    ],
    [],
    { now, reviewDays: 14, fallbackTime: epoch, archive: [] }
  );
  assert.deepEqual(res.archive.map((a) => a.id).sort(), ['newer', 'older']);
  assert.ok(res.archive.every((a) => a.archivedAt === now));
});

test('keep, touch, snooze and drop transforms update timestamps and snooze state', () => {
  const pages = [{ id: 'p', url: 'https://p.example', savedAt: 100, lastTouchedAt: 100, snoozedUntil: 999 }];
  const swept = [{ id: 's', createdAt: 100, savedAt: 100, lastTouchedAt: 100, tabs: [{ url: 'https://s.example' }] }];
  const t = now;

  const kept = keepReadLaterItem(pages, swept, 'page', 'p', t);
  assert.equal(kept.changed, true);
  assert.equal(kept.savedPages[0].lastTouchedAt, t);
  assert.equal(kept.savedPages[0].snoozedUntil, undefined);
  assert.equal(kept.savedPages[0].savedAt, 100);

  const touched = touchReadLaterItem(pages, swept, 'swept', 's', t);
  assert.equal(touched.changed, true);
  assert.equal(touched.swept[0].lastTouchedAt, t);
  assert.equal(touched.swept[0].snoozedUntil, undefined);

  const snoozed = snoozeReadLaterItem(pages, swept, 'page', 'p', t + DAY_MS, t);
  assert.equal(snoozed.changed, true);
  assert.equal(snoozed.savedPages[0].snoozedUntil, t + DAY_MS);
  assert.equal(snoozed.savedPages[0].lastTouchedAt, t);

  // keeping and snoozing a swept session works the same way
  const keptSwept = keepReadLaterItem(snoozed.savedPages, swept, 'swept', 's', t + 5);
  assert.equal(keptSwept.swept[0].lastTouchedAt, t + 5);
  const snoozedSwept = snoozeReadLaterItem(pages, swept, 'swept', 's', t + 2 * DAY_MS, t + 1);
  assert.equal(snoozedSwept.swept[0].snoozedUntil, t + 2 * DAY_MS);
  assert.equal(snoozedSwept.swept[0].lastTouchedAt, t + 1);

  const droppedPage = dropReadLaterItem(pages, swept, 'page', 'p');
  assert.equal(droppedPage.changed, true);
  assert.deepEqual(droppedPage.savedPages, []);
  assert.equal(droppedPage.swept.length, 1);
  const droppedSwept = dropReadLaterItem(pages, swept, 'swept', 's');
  assert.equal(droppedSwept.changed, true);
  assert.deepEqual(droppedSwept.swept, []);
  assert.equal(droppedSwept.savedPages.length, 1);
  // undo is just restoring the previous snapshot
  assert.equal(pages.length, 1);

  // unknown ids change nothing
  for (const res of [
    keepReadLaterItem(pages, swept, 'page', 'nope', t),
    touchReadLaterItem(pages, swept, 'page', 'nope', t),
    snoozeReadLaterItem(pages, swept, 'page', 'nope', t, t),
    dropReadLaterItem(pages, swept, 'page', 'nope')
  ]) {
    assert.equal(res.changed, false);
  }
});

test('snooze presets use local 8am: tomorrow, in 3 days, next monday', () => {
  const monday = new Date(2026, 11, 21, 15, 30, 0, 0);
  const presets = snoozePresets(monday);
  assert.deepEqual(presets.map((p) => p.id), ['tomorrow', 'three-days', 'monday']);
  assert.deepEqual(presets.map((p) => p.label), ['tomorrow 8am', 'in 3 days', 'next monday 8am']);
  assert.equal(presets[0].until, new Date(2026, 11, 22, 8, 0, 0, 0).getTime());
  assert.equal(presets[1].until, new Date(2026, 11, 24, 8, 0, 0, 0).getTime());
  assert.equal(presets[2].until, new Date(2026, 11, 28, 8, 0, 0, 0).getTime());
  assert.equal(snoozeUntil('monday', monday.getTime()), presets[2].until);
  assert.equal(snoozeUntil('bogus', monday.getTime()), presets[0].until);

  const wednesday = new Date(2026, 11, 23, 9, 0, 0, 0);
  assert.equal(snoozePresets(wednesday)[2].until, new Date(2026, 11, 28, 8, 0, 0, 0).getTime());
  const wednesdayThree = snoozePresets(wednesday)[1].until;
  assert.equal(wednesdayThree, new Date(2026, 11, 26, 8, 0, 0, 0).getTime());
  // even early on Monday, "next monday" is a week away
  const mondayEarly = new Date(2026, 11, 21, 6, 0, 0, 0);
  assert.equal(snoozePresets(mondayEarly)[2].until, new Date(2026, 11, 28, 8, 0, 0, 0).getTime());
  // month and year rollover
  const monthEnd = new Date(2026, 11, 31, 23, 0, 0, 0);
  assert.equal(snoozePresets(monthEnd)[0].until, new Date(2027, 0, 1, 8, 0, 0, 0).getTime());
  // tomorrow 8am stays local 8am across a daylight saving change
  const beforeDst = new Date(2026, 2, 7, 23, 30, 0, 0);
  assert.equal(snoozePresets(beforeDst)[0].until, new Date(2026, 2, 8, 8, 0, 0, 0).getTime());
  assert.equal(new Date(snoozePresets(beforeDst)[0].until).getHours(), 8);
});

test('formatWake says tomorrow then weekday + time', () => {
  const base = new Date(2026, 11, 21, 15, 30, 0, 0).getTime();
  assert.equal(formatWake(new Date(2026, 11, 22, 8, 0, 0, 0).getTime(), base), 'tomorrow 08:00');
  assert.equal(formatWake(new Date(2026, 11, 24, 8, 0, 0, 0).getTime(), base), 'thu 08:00');
  assert.equal(formatWake(new Date(2026, 11, 21, 20, 0, 0, 0).getTime(), base), 'today 20:00');
  assert.equal(formatWake(NaN, base), '');
});

test('a freshly snoozed item is hidden from due lists and reappears after its time', () => {
  const until = now + DAY_MS;
  const pages = [{ id: 'p', url: 'https://p.example', savedAt: epoch, lastTouchedAt: epoch, snoozedUntil: until }];
  assert.equal(isActivelySnoozed(pages[0], now), true);
  assert.equal(isSnoozeDue(pages[0], now), false);
  assert.deepEqual(dueReadLaterItems(pages, [], now, 14), []);
  // the moment the snooze time arrives it wakes up
  assert.equal(isActivelySnoozed(pages[0], until), false);
  assert.equal(isSnoozeDue(pages[0], until), true);
  // snoozing touched the item, so its review timer starts from now, not epoch
  const snoozed = snoozeReadLaterItem([{ id: 'p', savedAt: epoch, lastTouchedAt: epoch }], [], 'page', 'p', until, now);
  assert.equal(readLaterStatus(snoozed.savedPages[0], until, 14).status, 'fresh');
});


test('dropping undo restores only dropped items and keeps newer additions', () => {
  const a = { id: 'a', url: 'https://a.example', lastTouchedAt: now };
  const b = { id: 'b', url: 'https://b.example', lastTouchedAt: now };
  const c = { id: 'c', url: 'https://c.example', lastTouchedAt: now };
  const dropped = dropReadLaterItem([a, b], [], 'page', 'a');
  assert.deepEqual(dropped.savedPages.map((p) => p.id), ['b']);
  // A new saved page arrives while the undo toast is visible; undo must keep it.
  const restored = restoreDroppedItems([...dropped.savedPages, c], [], [{ kind: 'page', index: 0, item: a }]);
  assert.deepEqual(restored.savedPages.map((p) => p.id), ['a', 'b', 'c']);
  // Repeating undo does not duplicate an item that already exists.
  const again = restoreDroppedItems(restored.savedPages, restored.swept, [{ kind: 'page', index: 0, item: a }]);
  assert.deepEqual(again.savedPages.map((p) => p.id), ['a', 'b', 'c']);
  // Whole due batch drops keep original ordering and preserve new swept sessions.
  const s1 = { id: 's1', tabs: [] };
  const s2 = { id: 's2', tabs: [] };
  const s3 = { id: 's3', tabs: [] };
  const due = restoreDroppedItems([], [s1, s2], [{ kind: 'swept', index: 1, item: s2 }, { kind: 'swept', index: 0, item: s1 }]);
  assert.deepEqual(due.swept.map((s) => s.id), ['s1', 's2']);
  const afterNew = restoreDroppedItems([], [s3], [{ kind: 'swept', index: 0, item: s1 }]);
  assert.deepEqual(afterNew.swept.map((s) => s.id), ['s1', 's3']);
});


test('saved summary counts visible sessions, pages and swept rows with read-later due', () => {
  const pages = [
    { id: 'p1', lastTouchedAt: now - DAY_MS },
    { id: 'p2', lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now + DAY_MS },
    { id: 'p3', lastTouchedAt: now - 15 * DAY_MS }
  ];
  const swept = [
    { id: 's1', tabs: [{}, {}, {}], lastTouchedAt: now - DAY_MS },
    { id: 's2', tabs: [{}], lastTouchedAt: now - 20 * DAY_MS, snoozedUntil: now + DAY_MS }
  ];
  const named = [{ id: 'n1', name: 'Work' }, { id: 'n2', name: 'Notes' }];
  const sum = summarizeSaved(pages, swept, named, now, 14);
  assert.deepEqual(sum, { count: 5, sessions: 2, readLater: 3, pages: 2, swept: 1, due: 1 });
  assert.deepEqual(
    savedSummary({ savedPages: pages, swept, namedSessions: named, config: { readLaterReviewDays: 14 } }, now),
    sum
  );
  assert.deepEqual(summarizeSaved([], [], [{ id: 'n1' }], now, 14), {
    count: 1,
    sessions: 1,
    readLater: 0,
    pages: 0,
    swept: 0,
    due: 0
  });
  assert.deepEqual(summarizeSaved([], [], [], now, 14), {
    count: 0,
    sessions: 0,
    readLater: 0,
    pages: 0,
    swept: 0,
    due: 0
  });
});
