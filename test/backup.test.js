import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  SAVED_BACKUP_FORMAT,
  buildSavedBackup,
  validateSavedBackup,
  mergeSavedBackup
} from '../src/backup.js';

const now = Date.UTC(2026, 11, 24, 12, 0, 0);
const DAY = 86400000;

const named = {
  id: 'n1',
  name: 'work',
  origin: 'park',
  createdAt: now - DAY,
  savedAt: now - DAY,
  lastTouchedAt: now - DAY,
  pinnedSlot: 2,
  tabs: [{ url: 'https://github.com', title: 'GitHub' }]
};
const page = { id: 'p1', url: 'https://example.com/a', title: 'A', savedAt: now - DAY, lastTouchedAt: now - DAY };
const swept = { id: 's1', createdAt: now - DAY, savedAt: now - DAY, lastTouchedAt: now - DAY, tabs: [{ url: 'http://localhost:3000', title: 'Local' }] };
const archive = { id: 'a1', kind: 'page', url: 'https://old.example/a', title: 'Old', archivedAt: now - 40 * DAY };

test('saved backup shape validates and normalizes records', () => {
  const payload = buildSavedBackup({
    namedSessions: [named],
    savedPages: [page],
    swept: [{ ...swept, snoozedUntil: now + DAY }],
    readArchive: [archive],
    readLaterEpoch: 12345
  }, now);
  assert.equal(payload.format, SAVED_BACKUP_FORMAT);
  assert.equal(payload.version, 1);
  assert.equal(payload.readLaterEpoch, 12345);
  const res = validateSavedBackup(payload, now);
  assert.equal(res.ok, true);
  assert.equal(res.invalid, 0);
  assert.equal(res.data.namedSessions[0].pinnedSlot, 2);
  assert.equal(res.data.namedSessions[0].lastRestoredAt, undefined);
  assert.equal('snoozedUntil' in res.data.swept[0], false);
  assert.equal(res.data.savedPages[0].url, 'https://example.com/a');
  assert.equal(res.data.readArchive[0].kind, 'page');

  assert.equal(validateSavedBackup(null, now).ok, false);
  assert.equal(validateSavedBackup({ ...payload, format: 'other' }, now).ok, false);
  assert.equal(validateSavedBackup({ ...payload, version: 2 }, now).ok, false);
  assert.equal(validateSavedBackup({ ...payload, savedPages: 'nope' }, now).ok, false);
  const mixed = validateSavedBackup({ ...payload, savedPages: [page, { id: 'bad' }], namedSessions: [named, null] }, now);
  assert.equal(mixed.ok, true);
  assert.equal(mixed.invalid, 2);
});

test('saved backup import merges without overwriting and dedupes ids/exact URLs', () => {
  const current = {
    namedSessions: [named],
    savedPages: [page],
    swept: [],
    readArchive: [archive],
    readLaterEpoch: 100
  };
  const incoming = {
    namedSessions: [named, { ...named, id: 'n2', name: 'notes' }, { ...named, id: 'n3', name: 'trip' }],
    savedPages: [
      { ...page, id: 'p-dup-url', title: 'Dup URL' },
      { ...page, id: 'p2', url: 'https://example.com/b' }
    ],
    swept: [swept, swept],
    readArchive: [archive, { ...archive, id: 'a2', url: 'https://old.example/b' }],
    readLaterEpoch: 999
  };
  const merged = mergeSavedBackup(current, incoming, { now, maxNamed: 2, sweptMax: 20, sweptRetentionDays: 30 });
  assert.deepEqual(merged.next.namedSessions.map((s) => s.id), ['n1', 'n2']);
  assert.equal(merged.skipped.limit, 1);
  assert.equal(merged.next.savedPages.length, 2);
  assert.deepEqual(merged.next.savedPages.map((p) => p.id), ['p1', 'p2']);
  assert.deepEqual(merged.next.swept.map((s) => s.id), ['s1']);
  assert.deepEqual(merged.next.readArchive.map((a) => a.id).sort(), ['a1', 'a2']);
  assert.equal(merged.next.readLaterEpoch, 100);
  assert.equal(merged.added.namedSessions, 1);
  assert.equal(merged.added.savedPages, 1);
  assert.equal(merged.added.swept, 1);
  assert.equal(merged.added.readArchive, 1);
});

test('saved backup merge prunes sweep recovery by retention while keeping named sessions', () => {
  const oldNamed = { ...named, id: 'old', name: 'old work', createdAt: now - 400 * DAY, savedAt: now - 400 * DAY };
  const oldSwept = { ...swept, id: 'old-sw', createdAt: now - 60 * DAY, savedAt: now - 60 * DAY, lastTouchedAt: now - 60 * DAY };
  const merged = mergeSavedBackup({}, { namedSessions: [oldNamed], swept: [oldSwept], savedPages: [], readArchive: [] }, {
    now,
    maxNamed: 50,
    sweptMax: 20,
    sweptRetentionDays: 30
  });
  assert.deepEqual(merged.next.namedSessions.map((s) => s.id), ['old']);
  assert.deepEqual(merged.next.swept, []);
});
