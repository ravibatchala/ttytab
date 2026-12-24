import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultConfig } from '../src/config.js';
import {
  SYNC_KEYS,
  SYNC_LINKS_KEY,
  SYNC_BANGS_KEY,
  SYNC_SETTINGS_KEY,
  SYNC_QUOTA_ERROR,
  SYNC_MAX_BYTES,
  SYNC_SETTINGS_KEYS,
  buildSyncRecords,
  enableSync,
  chooseUpload,
  chooseUseSynced,
  syncFromConfig,
  remotePatchFor,
  clearSyncedCopy,
  disableSync,
  getSyncState,
  setSyncApplier,
  setSyncNotify,
  __resetSyncForTests
} from '../src/sync.js';

function installMock(initial = {}) {
  const store = { ...initial };
  let failSet = false;
  globalThis.browser = {
    storage: {
      sync: {
        async get(keys) {
          const out = {};
          for (const key of Array.isArray(keys) ? keys : [keys]) {
            if (key in store) out[key] = store[key];
          }
          return out;
        },
        async set(obj) {
          if (failSet) throw new Error('QuotaExceededError');
          Object.assign(store, JSON.parse(JSON.stringify(obj)));
        },
        async remove(keys) {
          for (const key of Array.isArray(keys) ? keys : [keys]) delete store[key];
        }
      },
      onChanged: { addListener() {} }
    }
  };
  return { store, failSet: (v) => { failSet = v; } };
}

function baseConfig(overrides = {}) {
  return {
    ...defaultConfig(),
    syncSettings: true,
    theme: 'nord',
    staleDays: 5,
    showHints: 'always',
    ...overrides
  };
}

test('sync records split links, bangs and settings and exclude private data', () => {
  const cfg = baseConfig({
    links: [{ id: 'a', name: 'A', url: 'https://a.example', hotkey: 'a', whenOpen: 'jump' }],
    bangs: [{ prefix: 'x', name: 'X', template: 'https://x.example/?q={q}' }],
    clock12h: true,
    readLaterReviewDays: 30,
    keepAfterOpening: true,
    uiScale: 'wide',
    bangsEnabled: false,
    syncSettings: true
  });
  const recs = buildSyncRecords(cfg, 123456);
  assert.deepEqual(Object.keys(recs).sort(), [...SYNC_KEYS].sort());
  assert.equal(recs[SYNC_LINKS_KEY].updatedAt, 123456);
  assert.deepEqual(recs[SYNC_LINKS_KEY].links, cfg.links);
  assert.deepEqual(recs[SYNC_BANGS_KEY].bangs, cfg.bangs);
  assert.equal(recs[SYNC_SETTINGS_KEY].updatedAt, 123456);
  assert.deepEqual(Object.keys(recs[SYNC_SETTINGS_KEY].settings).sort(), [...SYNC_SETTINGS_KEYS].sort());
  const settings = recs[SYNC_SETTINGS_KEY].settings;
  assert.equal(settings.theme, 'nord');
  assert.equal(settings.staleDays, 5);
  assert.equal(settings.showHints, 'always');
  assert.equal(settings.bangsEnabled, false);
  assert.equal(settings.uiScale, 'wide');
  assert.equal(settings.readLaterReviewDays, 30);
  assert.ok(SYNC_SETTINGS_KEYS.includes('uiScale'));
  assert.equal('syncSettings' in settings, false);
  assert.equal('links' in settings, false);
  assert.equal('bangs' in settings, false);
  assert.equal('today' in settings, false);
  assert.equal('savedPages' in settings, false);
  assert.equal('swept' in settings, false);
  const serialized = buildSyncRecords({ ...defaultConfig(), syncSettings: true }, 1);
  for (const key of SYNC_KEYS) {
    assert.ok(new TextEncoder().encode(JSON.stringify(serialized[key])).length < SYNC_MAX_BYTES, key);
  }
  assert.ok(new TextEncoder().encode(JSON.stringify(serialized)).length < 100 * 1024);
});

test('first enable uploads when empty, then only changed keys are written', async () => {
  const mock = installMock();
  __resetSyncForTests();
  const cfg = baseConfig();
  const res = await enableSync(cfg);
  assert.deepEqual(res, { choice: false, ok: true });
  assert.deepEqual(Object.keys(mock.store).sort(), [...SYNC_KEYS].sort());
  const initial = {
    links: mock.store[SYNC_LINKS_KEY].updatedAt,
    bangs: mock.store[SYNC_BANGS_KEY].updatedAt,
    settings: mock.store[SYNC_SETTINGS_KEY].updatedAt
  };
  assert.ok(initial.links > 0 && initial.bangs === initial.links && initial.settings === initial.links);

  const cfg2 = { ...cfg, staleDays: 9 };
  const later = initial.links + 5000;
  assert.equal(await syncFromConfig(cfg2, later), true);
  assert.equal(mock.store[SYNC_LINKS_KEY].updatedAt, initial.links);
  assert.equal(mock.store[SYNC_BANGS_KEY].updatedAt, initial.bangs);
  assert.equal(mock.store[SYNC_SETTINGS_KEY].updatedAt, later);
  assert.equal(mock.store[SYNC_SETTINGS_KEY].settings.staleDays, 9);
  assert.equal('syncSettings' in mock.store[SYNC_SETTINGS_KEY].settings, false);

  // Running again with the same config writes nothing (timestamps unchanged).
  assert.equal(await syncFromConfig(cfg2, later + 1000), true);
  assert.equal(mock.store[SYNC_SETTINGS_KEY].updatedAt, later);
});

test('sync conflict rule is per key and last write wins by updatedAt', () => {
  const remote = {
    [SYNC_LINKS_KEY]: { updatedAt: 100, links: [{ id: 'a', name: 'A', url: 'https://a.example', hotkey: 'a' }] },
    [SYNC_BANGS_KEY]: { updatedAt: 200, bangs: [{ prefix: 'x', name: 'X', template: 'https://x.example/?q={q}' }] },
    [SYNC_SETTINGS_KEY]: { updatedAt: 300, settings: { theme: 'gruvbox-dark', staleDays: 7, uiScale: 'compact', syncSettings: true } }
  };
  const res = remotePatchFor(remote, { [SYNC_LINKS_KEY]: 100, [SYNC_BANGS_KEY]: 50, [SYNC_SETTINGS_KEY]: 300 });
  assert.deepEqual(res.applied, [SYNC_BANGS_KEY]);
  assert.deepEqual(Object.keys(res.patch), ['bangs']);
  assert.equal(res.stamps[SYNC_LINKS_KEY], 100);
  assert.equal(res.stamps[SYNC_BANGS_KEY], 200);
  assert.equal(res.stamps[SYNC_SETTINGS_KEY], 300);

  const newer = remotePatchFor(remote, { [SYNC_LINKS_KEY]: 99, [SYNC_BANGS_KEY]: 199, [SYNC_SETTINGS_KEY]: 299 });
  assert.deepEqual(newer.applied.sort(), [SYNC_BANGS_KEY, SYNC_LINKS_KEY, SYNC_SETTINGS_KEY].sort());
  assert.equal(newer.patch.theme, 'gruvbox-dark');
  assert.equal(newer.patch.staleDays, 7);
  assert.equal(newer.patch.uiScale, 'compact');
  assert.equal('syncSettings' in newer.patch, false);
  const forced = remotePatchFor(remote, { [SYNC_LINKS_KEY]: 999, [SYNC_BANGS_KEY]: 999, [SYNC_SETTINGS_KEY]: 999 }, { force: true });
  assert.equal(forced.applied.length, 3);
  assert.equal(forced.patch.links.length, 1);
});

test('first enable with existing synced data offers the choice and applies or uploads on demand', async () => {
  const remote = {
    [SYNC_LINKS_KEY]: { updatedAt: 100, links: [{ id: 'remote', name: 'Remote', url: 'https://remote.example', hotkey: 'r' }] },
    [SYNC_BANGS_KEY]: { updatedAt: 200, bangs: [{ prefix: 'r', name: 'Remote', template: 'https://r.example/?q={q}' }] },
    [SYNC_SETTINGS_KEY]: { updatedAt: 300, settings: { theme: 'gruvbox-dark', staleDays: 8, showHints: 'never', uiScale: 'compact' } }
  };
  let mock = installMock(remote);
  __resetSyncForTests();
  const applied = [];
  setSyncApplier(async (patch) => { applied.push(patch); return true; });
  const cfg = baseConfig();
  const res = await enableSync(cfg);
  assert.equal(res.choice, true);
  assert.ok(getSyncState().choice);
  assert.deepEqual(mock.store, remote); // nothing written yet

  await chooseUseSynced(cfg);
  assert.equal(applied.length, 1);
  assert.equal(applied[0].theme, 'gruvbox-dark');
  assert.equal(applied[0].staleDays, 8);
  assert.equal(applied[0].showHints, 'never');
  assert.equal(applied[0].uiScale, 'compact');
  assert.equal(applied[0].links[0].id, 'remote');
  assert.equal(getSyncState().choice, null);
  assert.equal(getSyncState().active, true);

  mock = installMock(remote);
  __resetSyncForTests();
  setSyncApplier(async () => true);
  const res2 = await enableSync(cfg);
  assert.equal(res2.choice, true);
  assert.equal(await chooseUpload(cfg), true);
  assert.equal(mock.store[SYNC_LINKS_KEY].links.length, 7); // default links uploaded
  assert.equal(mock.store[SYNC_SETTINGS_KEY].settings.theme, 'nord');
  assert.equal(getSyncState().choice, null);
  assert.equal(getSyncState().error, '');
});

test('quota errors are reported inline and disable leaves the synced copy intact', async () => {
  const mock = installMock();
  __resetSyncForTests();
  let notifications = 0;
  setSyncNotify(() => { notifications += 1; });
  mock.failSet(true);
  const cfg = baseConfig();
  const res = await enableSync(cfg);
  assert.equal(res.ok, false);
  assert.equal(getSyncState().error, SYNC_QUOTA_ERROR);
  assert.equal(SYNC_QUOTA_ERROR, 'sync storage is full; settings were not synced');
  assert.ok(notifications > 0);
  assert.deepEqual(mock.store, {});

  mock.failSet(false);
  await chooseUpload(cfg);
  assert.equal(getSyncState().error, '');
  const before = JSON.parse(JSON.stringify(mock.store));
  disableSync();
  mock.failSet(true);
  assert.equal(await syncFromConfig({ ...cfg, staleDays: 20 }, Date.now() + 1000), false);
  assert.deepEqual(mock.store, before); // disabled sync does not write or clear the copy
  assert.equal(getSyncState().active, false);
});

test('clear synced copy removes only sync keys and local stamps', async () => {
  const mock = installMock({ other: 'keep', ...buildSyncRecords(baseConfig(), 55) });
  __resetSyncForTests();
  const cfg = baseConfig();
  setSyncApplier(async () => true);
  await enableSync(cfg);
  assert.equal(await clearSyncedCopy(), true);
  assert.deepEqual(mock.store, { other: 'keep' });
  mock.failSet(false);
  // Enabling again with an empty sync area uploads again.
  mock.store.other = 'keep';
  const res = await enableSync(cfg);
  assert.equal(res.choice, false);
  assert.ok(mock.store[SYNC_SETTINGS_KEY]);
});
