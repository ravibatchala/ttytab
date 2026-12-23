// Optional settings sync through browser.storage.sync. Only preferences are
// mirrored (links, bangs and settings); sessions, read-later items and the
// today line are never included. Each sync key carries its own updatedAt, and
// the newer timestamp wins per key.

import { getState } from './state.js';

export const SYNC_LINKS_KEY = 'sync:v1:links';
export const SYNC_BANGS_KEY = 'sync:v1:bangs';
export const SYNC_SETTINGS_KEY = 'sync:v1:settings';
export const SYNC_KEYS = [SYNC_LINKS_KEY, SYNC_BANGS_KEY, SYNC_SETTINGS_KEY];
export const SYNC_MAX_BYTES = 8 * 1024;
export const SYNC_QUOTA_ERROR = 'sync storage is full; settings were not synced';

// syncSettings itself is never synced, and links/bangs travel in their own keys.
export const SYNC_SETTINGS_KEYS = [
  'theme',
  'customTheme',
  'clock12h',
  'staleDays',
  'tabScope',
  'jumpToExisting',
  'sweptMax',
  'sweptRetentionDays',
  'recentTabCount',
  'readLaterReviewDays',
  'keepAfterOpening',
  'showHints',
  'uiScale',
  'bangsEnabled'
];

const STAMP_KEY = 'ttytab.sync.v1';

let synced = false;
let syncPendingChoice = null;
let syncError = '';
let syncApplier = null;
let syncNotify = null;
let listenerRegistered = false;
let memoryStamps = {};

function clone(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return null;
  }
}

function notify() {
  if (typeof syncNotify === 'function') {
    try {
      syncNotify();
    } catch {
      // UI refresh is best effort.
    }
  }
}

function readStamps() {
  try {
    if (typeof localStorage === 'undefined') return { ...memoryStamps };
    const raw = JSON.parse(localStorage.getItem(STAMP_KEY) || '{}');
    return raw && typeof raw === 'object' ? raw : {};
  } catch {
    return { ...memoryStamps };
  }
}

function writeStamps(stamps) {
  memoryStamps = { ...(stamps || {}) };
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STAMP_KEY, JSON.stringify(memoryStamps));
  } catch {
    // Stamps are a local aid; failing to persist them is not fatal.
  }
}

export function pickSyncSettings(config = {}) {
  const out = {};
  for (const key of SYNC_SETTINGS_KEYS) out[key] = clone(config[key]);
  return out;
}

export function buildSyncRecords(config, now = Date.now()) {
  return {
    [SYNC_LINKS_KEY]: { updatedAt: now, links: clone(config?.links || []) },
    [SYNC_BANGS_KEY]: { updatedAt: now, bangs: clone(config?.bangs || []) },
    [SYNC_SETTINGS_KEY]: { updatedAt: now, settings: pickSyncSettings(config) }
  };
}

function validRecord(key, record) {
  if (!record || typeof record !== 'object' || !Number.isFinite(record.updatedAt) || record.updatedAt <= 0) {
    return false;
  }
  if (key === SYNC_LINKS_KEY) return Array.isArray(record.links);
  if (key === SYNC_BANGS_KEY) return Array.isArray(record.bangs);
  if (key === SYNC_SETTINGS_KEY) {
    return Boolean(record.settings) && typeof record.settings === 'object' && !Array.isArray(record.settings);
  }
  return false;
}

export function recordData(key, record) {
  if (!validRecord(key, record)) return null;
  if (key === SYNC_LINKS_KEY) return record.links;
  if (key === SYNC_BANGS_KEY) return record.bangs;
  return record.settings;
}

function byteSize(value) {
  const text = JSON.stringify(value);
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length;
  return unescape(encodeURIComponent(text)).length;
}

function syncStorage() {
  try {
    return browser.storage.sync;
  } catch {
    return null;
  }
}

async function readRemote() {
  const area = syncStorage();
  if (!area || typeof area.get !== 'function') return {};
  try {
    const raw = await area.get(SYNC_KEYS);
    const out = {};
    for (const key of SYNC_KEYS) {
      if (raw && validRecord(key, raw[key])) out[key] = raw[key];
    }
    return out;
  } catch {
    return {};
  }
}

// Turn remote records newer than the local stamps into a config patch. With
// force=true (the user chose "use synced settings") every present key wins.
export function remotePatchFor(remote, stamps = {}, { force = false } = {}) {
  const patch = {};
  const nextStamps = { ...stamps };
  const applied = [];
  for (const key of SYNC_KEYS) {
    const rec = remote && remote[key];
    if (!validRecord(key, rec)) continue;
    const localStamp = Number.isFinite(stamps[key]) ? stamps[key] : 0;
    if (!force && rec.updatedAt <= localStamp) continue;
    if (key === SYNC_LINKS_KEY) patch.links = clone(rec.links);
    else if (key === SYNC_BANGS_KEY) patch.bangs = clone(rec.bangs);
    else {
      const settings = rec.settings;
      for (const settingKey of SYNC_SETTINGS_KEYS) {
        if (settingKey in settings) patch[settingKey] = clone(settings[settingKey]);
      }
    }
    nextStamps[key] = rec.updatedAt;
    applied.push(key);
  }
  return { patch, stamps: nextStamps, applied };
}

export function __resetSyncForTests() {
  synced = false;
  syncPendingChoice = null;
  syncError = '';
  syncApplier = null;
  syncNotify = null;
  listenerRegistered = false;
  memoryStamps = {};
}

export function getSyncState() {
  return { active: synced, choice: syncPendingChoice, error: syncError };
}

export function setSyncApplier(fn) {
  syncApplier = typeof fn === 'function' ? fn : null;
}

export function setSyncNotify(fn) {
  syncNotify = typeof fn === 'function' ? fn : null;
}

export function disableSync() {
  synced = false;
  syncPendingChoice = null;
  syncError = '';
}

async function uploadAll(config, now = Date.now()) {
  const records = buildSyncRecords(config, now);
  for (const key of SYNC_KEYS) {
    if (byteSize(records[key]) > SYNC_MAX_BYTES) {
      syncError = SYNC_QUOTA_ERROR;
      notify();
      return false;
    }
  }
  const area = syncStorage();
  if (!area || typeof area.set !== 'function') {
    syncError = SYNC_QUOTA_ERROR;
    notify();
    return false;
  }
  try {
    await area.set(records);
    const stamps = {};
    for (const key of SYNC_KEYS) stamps[key] = now;
    writeStamps(stamps);
    syncError = '';
    notify();
    return true;
  } catch {
    syncError = SYNC_QUOTA_ERROR;
    notify();
    return false;
  }
}

// Called after config.syncSettings is turned on. With no existing synced copy
// the current settings upload immediately; otherwise the choice waits in state.
export async function enableSync(config) {
  const remote = await readRemote();
  if (Object.keys(remote).length) {
    synced = false;
    syncPendingChoice = remote;
    syncError = '';
    notify();
    return { choice: true };
  }
  synced = true;
  syncPendingChoice = null;
  syncError = '';
  const ok = await uploadAll(config);
  return { choice: false, ok };
}

export async function chooseUpload(config) {
  synced = true;
  syncPendingChoice = null;
  return uploadAll(config);
}

export async function chooseUseSynced(config) {
  const remote = syncPendingChoice || (await readRemote());
  const res = remotePatchFor(remote, readStamps(), { force: true });
  synced = true;
  syncPendingChoice = null;
  syncError = '';
  writeStamps(res.stamps);
  if (Object.keys(res.patch).length && syncApplier) {
    await syncApplier(res.patch);
  }
  notify();
  return res.patch;
}

// Mirror local config changes onto storage.sync, only rewriting keys whose
// data actually changed. A newer remote key is never silently overwritten
// unless this config change is the newer write.
export async function syncFromConfig(config, now = Date.now()) {
  if (!config || config.syncSettings !== true || !synced) return false;
  const area = syncStorage();
  if (!area || typeof area.set !== 'function') return false;
  const remote = await readRemote();
  const local = buildSyncRecords(config, now);
  const toSet = {};
  for (const key of SYNC_KEYS) {
    if (byteSize(local[key]) > SYNC_MAX_BYTES) {
      syncError = SYNC_QUOTA_ERROR;
      notify();
      return false;
    }
    const remoteData = remote[key] && validRecord(key, remote[key]) ? recordData(key, remote[key]) : null;
    if (!remoteData || JSON.stringify(remoteData) !== JSON.stringify(recordData(key, local[key]))) {
      toSet[key] = local[key];
    }
  }
  if (!Object.keys(toSet).length) {
    if (syncError) {
      syncError = '';
      notify();
    }
    return true;
  }
  try {
    await area.set(toSet);
    const stamps = readStamps();
    for (const key of Object.keys(toSet)) stamps[key] = now;
    writeStamps(stamps);
    if (syncError) syncError = '';
    notify();
    return true;
  } catch {
    syncError = SYNC_QUOTA_ERROR;
    notify();
    return false;
  }
}

async function applyIncomingRecords(remote) {
  const { patch, stamps } = remotePatchFor(remote, readStamps());
  if (!Object.keys(patch).length) return;
  writeStamps(stamps);
  if (syncApplier) await syncApplier(patch);
}

export function listenForSyncChanges() {
  if (listenerRegistered) return;
  try {
    if (typeof browser === 'undefined' || !browser.storage || !browser.storage.onChanged) return;
    browser.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync') return;
      const st = getState();
      if (!st.config || st.config.syncSettings !== true || !synced) return;
      const incoming = {};
      for (const key of SYNC_KEYS) {
        if (changes && changes[key] && validRecord(key, changes[key].newValue)) {
          incoming[key] = changes[key].newValue;
        }
      }
      if (Object.keys(incoming).length) void applyIncomingRecords(incoming);
    });
    listenerRegistered = true;
  } catch {
    // Sync listeners are best effort.
  }
}

// On page load: when sync is already enabled, upload if there is no synced
// copy; ask once if sync data exists and this device has never synced; or
// pull the newer keys per key.
export async function initSync(config) {
  syncError = '';
  if (!config || config.syncSettings !== true) {
    synced = false;
    syncPendingChoice = null;
    return;
  }
  const remote = await readRemote();
  if (!Object.keys(remote).length) {
    synced = true;
    await uploadAll(config);
    return;
  }
  const stamps = readStamps();
  if (!Object.keys(stamps).length) {
    synced = false;
    syncPendingChoice = remote;
    notify();
    return;
  }
  synced = true;
  const { patch, stamps: nextStamps } = remotePatchFor(remote, stamps);
  writeStamps(nextStamps);
  if (Object.keys(patch).length && syncApplier) await syncApplier(patch);
}

export async function clearSyncedCopy() {
  const area = syncStorage();
  if (!area || typeof area.remove !== 'function') return false;
  try {
    await area.remove(SYNC_KEYS);
    writeStamps({});
    syncPendingChoice = null;
    syncError = '';
    notify();
    return true;
  } catch {
    syncError = SYNC_QUOTA_ERROR;
    notify();
    return false;
  }
}
