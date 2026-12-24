// Saved-library backup payloads: named/swept sessions, read-later pages and
// archive. Pure validation/merge helpers, unit-tested without browser APIs.

import { normalizeNamedSession, pruneSwept } from './sessions.js';
import { normalizeSavedPage, normalizeSweptSession, normalizeArchive } from './readlater-core.js';

export const SAVED_BACKUP_FORMAT = 'ttytab-saved';
export const SAVED_BACKUP_VERSION = 1;
export const SAVED_BACKUP_MAX_BYTES = 2 * 1024 * 1024;

export function buildSavedBackup(state = {}, now = Date.now()) {
  return {
    format: SAVED_BACKUP_FORMAT,
    version: SAVED_BACKUP_VERSION,
    exportedAt: now,
    namedSessions: Array.isArray(state.namedSessions) ? state.namedSessions : [],
    swept: Array.isArray(state.swept) ? state.swept : [],
    savedPages: Array.isArray(state.savedPages) ? state.savedPages : [],
    readArchive: Array.isArray(state.readArchive) ? state.readArchive : [],
    readLaterEpoch: Number.isFinite(state.readLaterEpoch) && state.readLaterEpoch > 0 ? state.readLaterEpoch : null
  };
}

export function validateSavedBackup(raw, now = Date.now()) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, errors: ['backup must be a JSON object'], data: null, invalid: 0 };
  }
  if (raw.format !== SAVED_BACKUP_FORMAT) errors.push(`unsupported backup format`);
  if (raw.version !== SAVED_BACKUP_VERSION) errors.push(`unsupported backup version`);
  for (const key of ['namedSessions', 'swept', 'savedPages', 'readArchive']) {
    if (!Array.isArray(raw[key])) errors.push(`${key} must be an array`);
  }
  if (errors.length) return { ok: false, errors, data: null, invalid: 0 };

  let invalid = 0;
  const namedSessions = [];
  for (const item of raw.namedSessions) {
    const norm = normalizeNamedSession(item);
    if (norm) namedSessions.push(norm);
    else invalid += 1;
  }
  const swept = [];
  for (const item of raw.swept) {
    const norm = normalizeSweptSession(item, now);
    if (norm) {
      delete norm.snoozedUntil;
      swept.push(norm);
    } else invalid += 1;
  }
  const savedPages = [];
  for (const item of raw.savedPages) {
    const norm = normalizeSavedPage(item, now);
    if (norm) savedPages.push(norm);
    else invalid += 1;
  }
  const readArchive = [];
  for (const item of raw.readArchive) {
    const norm = normalizeArchive(item, now);
    if (norm) readArchive.push(norm);
    else invalid += 1;
  }
  const readLaterEpoch = Number.isFinite(raw.readLaterEpoch) && raw.readLaterEpoch > 0 ? raw.readLaterEpoch : null;
  return {
    ok: true,
    errors: [],
    invalid,
    data: { namedSessions, swept, savedPages, readArchive, readLaterEpoch }
  };
}

export function mergeSavedBackup(current = {}, incoming = {}, options = {}) {
  const now = options.now ?? Date.now();
  const maxNamed = Number.isInteger(options.maxNamed) && options.maxNamed > 0 ? options.maxNamed : 50;
  const sweptMax = Number.isInteger(options.sweptMax) && options.sweptMax > 0 ? options.sweptMax : 20;
  const sweptRetentionDays =
    Number.isInteger(options.sweptRetentionDays) && options.sweptRetentionDays > 0 ? options.sweptRetentionDays : 30;

  const curNamed = Array.isArray(current.namedSessions) ? current.namedSessions : [];
  const curSwept = Array.isArray(current.swept) ? current.swept : [];
  const curPages = Array.isArray(current.savedPages) ? current.savedPages : [];
  const curArchive = Array.isArray(current.readArchive) ? current.readArchive : [];

  const added = { namedSessions: 0, swept: 0, savedPages: 0, readArchive: 0 };
  const skipped = { namedSessions: 0, swept: 0, savedPages: 0, readArchive: 0, limit: 0 };

  const namedSessions = [...curNamed];
  const namedIds = new Set(curNamed.map((s) => s && s.id).filter(Boolean));
  for (const item of Array.isArray(incoming.namedSessions) ? incoming.namedSessions : []) {
    if (!item || !item.id) continue;
    if (namedIds.has(item.id)) {
      skipped.namedSessions += 1;
      continue;
    }
    if (namedSessions.length >= maxNamed) {
      skipped.namedSessions += 1;
      skipped.limit += 1;
      continue;
    }
    namedIds.add(item.id);
    namedSessions.push(item);
    added.namedSessions += 1;
  }

  const savedPages = [...curPages];
  const pageIds = new Set(curPages.map((p) => p && p.id).filter(Boolean));
  const pageUrls = new Set(curPages.map((p) => p && p.url).filter(Boolean));
  for (const item of Array.isArray(incoming.savedPages) ? incoming.savedPages : []) {
    if (!item || !item.id) continue;
    if (pageIds.has(item.id) || (item.url && pageUrls.has(item.url))) {
      skipped.savedPages += 1;
      continue;
    }
    pageIds.add(item.id);
    if (item.url) pageUrls.add(item.url);
    savedPages.push(item);
    added.savedPages += 1;
  }

  const sweptCombined = [];
  const sweptIds = new Set();
  for (const item of [...curSwept, ...(Array.isArray(incoming.swept) ? incoming.swept : [])]) {
    if (!item || !item.id) continue;
    if (sweptIds.has(item.id)) {
      if (Array.isArray(incoming.swept) && incoming.swept.includes(item)) skipped.swept += 1;
      continue;
    }
    sweptIds.add(item.id);
    sweptCombined.push(item);
    if (Array.isArray(incoming.swept) && incoming.swept.includes(item)) added.swept += 1;
  }
  const swept = pruneSwept(sweptCombined, now, sweptMax, sweptRetentionDays).map((s) => {
    delete s.snoozedUntil;
    return s;
  });

  const archive = [...curArchive];
  const archiveKeys = new Set(curArchive.map((a) => (a ? `${a.kind || 'page'}:${a.id}` : '')));
  for (const item of Array.isArray(incoming.readArchive) ? incoming.readArchive : []) {
    if (!item || !item.id) continue;
    const key = `${item.kind || 'page'}:${item.id}`;
    if (archiveKeys.has(key)) {
      skipped.readArchive += 1;
      continue;
    }
    archiveKeys.add(key);
    archive.push(item);
    added.readArchive += 1;
  }
  archive.sort((a, b) => (b && b.archivedAt ? b.archivedAt : 0) - (a && a.archivedAt ? a.archivedAt : 0));

  const curEpoch = Number.isFinite(current.readLaterEpoch) && current.readLaterEpoch > 0 ? current.readLaterEpoch : null;
  const inEpoch = Number.isFinite(incoming.readLaterEpoch) && incoming.readLaterEpoch > 0 ? incoming.readLaterEpoch : null;
  const readLaterEpoch = curEpoch || inEpoch || null;

  return {
    next: { namedSessions, swept, savedPages, readArchive: archive, readLaterEpoch },
    added,
    skipped
  };
}
