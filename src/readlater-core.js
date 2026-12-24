// Read-later lifecycle: timestamps, review/archive boundaries, snooze
// presets, counts and the pure list transforms used by the drawer. No DOM or
// browser APIs, so every rule is unit-testable.

export const DAY = 86400000;
export const DEFAULT_REVIEW_DAYS = 14;
export const MIN_REVIEW_DAYS = 3;
export const MAX_REVIEW_DAYS = 90;

function finiteTime(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

// 0 disables review (nothing becomes due or archived); valid ranges are 0 or
// 3..90 days, anything else falls back to the default.
export function reviewDaysFor(config) {
  const n = config?.readLaterReviewDays;
  if (n === 0) return 0;
  if (Number.isInteger(n) && n >= MIN_REVIEW_DAYS && n <= MAX_REVIEW_DAYS) return n;
  return DEFAULT_REVIEW_DAYS;
}

// Add savedAt/lastTouchedAt to v1 records (and any record missing them).
// Missing values fall back to the install/upgrade epoch, so old v1 items
// start a fresh review period rather than being archived on first v2 run.
export function normalizeSavedPage(page, fallbackTime) {
  if (!page || typeof page !== 'object' || typeof page.url !== 'string' || typeof page.id !== 'string') {
    return null;
  }
  const savedAt = finiteTime(page.savedAt) ?? fallbackTime;
  const lastTouchedAt = finiteTime(page.lastTouchedAt) ?? fallbackTime;
  const out = {
    id: page.id,
    url: page.url,
    title: typeof page.title === 'string' && page.title ? page.title : page.url,
    savedAt,
    lastTouchedAt
  };
  const snoozedUntil = finiteTime(page.snoozedUntil);
  if (snoozedUntil) out.snoozedUntil = snoozedUntil;
  return out;
}

export function normalizeSweptSession(session, fallbackTime) {
  if (
    !session ||
    typeof session !== 'object' ||
    typeof session.id !== 'string' ||
    !Array.isArray(session.tabs)
  ) {
    return null;
  }
  const createdAt = finiteTime(session.createdAt) ?? fallbackTime;
  const savedAt = finiteTime(session.savedAt) ?? fallbackTime;
  const lastTouchedAt = finiteTime(session.lastTouchedAt) ?? fallbackTime;
  const out = {
    id: session.id,
    createdAt,
    savedAt,
    lastTouchedAt,
    ...(typeof session.title === 'string' && session.title ? { title: session.title } : {}),
    tabs: session.tabs
      .filter((t) => t && typeof t === 'object')
      .map((t) => ({
        url: String(t.url || ''),
        title: String(t.title || ''),
        ...(t.favIconUrl ? { favIconUrl: t.favIconUrl } : {})
      }))
  };
  const snoozedUntil = finiteTime(session.snoozedUntil);
  if (snoozedUntil) out.snoozedUntil = snoozedUntil;
  return out;
}

// A snoozed item is hidden from the drawer/footer until its wake time. Once
// that time has passed the wake marker stays so Continue can show it as a
// "snoozed · …" reminder until the user opens, keeps, drops or re-snoozes it.
export function isActivelySnoozed(item, now = Date.now()) {
  const until = finiteTime(item?.snoozedUntil);
  return Boolean(until && until > now);
}

export function isSnoozeDue(item, now = Date.now()) {
  const until = finiteTime(item?.snoozedUntil);
  return Boolean(until && until <= now);
}

// fresh < due < archived by age since the last touch, using epoch
// millisecond differences only (so daylight saving cannot shift a boundary).
// reviewDays === 0 turns the review off: active snoozes still hide the item,
// nothing is ever due or archived. Nothing is deleted here; "archived" means
// the caller moves the record into the archive list.
export function readLaterStatus(item, now = Date.now(), reviewDays = DEFAULT_REVIEW_DAYS) {
  const until = finiteTime(item?.snoozedUntil);
  if (until && until > now) return { status: 'snoozed', until };
  const days = Number(reviewDays);
  if (!(days > 0)) return { status: 'fresh' };
  const touched = finiteTime(item?.lastTouchedAt) ?? finiteTime(item?.savedAt) ?? now;
  const age = Math.max(0, now - touched);
  const period = days * DAY;
  if (age >= 2 * period) return { status: 'archived' };
  if (age >= period) return { status: 'due' };
  return { status: 'fresh' };
}

export function normalizeArchive(entry, now = Date.now()) {
  if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string') return null;
  const kind = entry.kind === 'swept' ? 'swept' : 'page';
  const base = {
    id: entry.id,
    kind,
    archivedAt: finiteTime(entry.archivedAt) ?? now
  };
  if (kind === 'page') {
    if (typeof entry.url !== 'string' || !entry.url) return null;
    return {
      ...base,
      url: entry.url,
      title: typeof entry.title === 'string' && entry.title ? entry.title : entry.url,
      savedAt: finiteTime(entry.savedAt) ?? base.archivedAt,
      lastTouchedAt: finiteTime(entry.lastTouchedAt) ?? base.archivedAt
    };
  }
  return {
    ...base,
    createdAt: finiteTime(entry.createdAt) ?? base.archivedAt,
    savedAt: finiteTime(entry.savedAt) ?? base.archivedAt,
    lastTouchedAt: finiteTime(entry.lastTouchedAt) ?? base.archivedAt,
    tabs: Array.isArray(entry.tabs)
      ? entry.tabs
          .filter((t) => t && typeof t === 'object')
          .map((t) => ({
            url: String(t.url || ''),
            title: String(t.title || '')
          }))
      : []
  };
}

function archiveKey(entry) {
  return `${entry.kind}:${entry.id}`;
}

// Normalize both lists and move anything past twice the review period into
// the archive list. Returns fresh arrays plus a `changed` flag so storage is
// only written when something actually moved or gained timestamps.
export function partitionReadLater(savedPages = [], swept = [], options = {}) {
  const now = options.now ?? Date.now();
  const reviewDays = options.reviewDays ?? DEFAULT_REVIEW_DAYS;
  const fallbackTime = options.fallbackTime ?? now;

  const keepPages = [];
  const added = [];
  for (const raw of Array.isArray(savedPages) ? savedPages : []) {
    const page = normalizeSavedPage(raw, fallbackTime);
    if (!page) continue;
    if (readLaterStatus(page, now, reviewDays).status === 'archived') {
      const entry = normalizeArchive({ ...page, kind: 'page', archivedAt: now }, now);
      if (entry) added.push(entry);
    } else {
      keepPages.push(page);
    }
  }
  const keepSwept = [];
  for (const raw of Array.isArray(swept) ? swept : []) {
    const session = normalizeSweptSession(raw, fallbackTime);
    if (!session) continue;
    if (readLaterStatus(session, now, reviewDays).status === 'archived') {
      const entry = normalizeArchive({ ...session, kind: 'swept', archivedAt: now }, now);
      if (entry) added.push(entry);
    } else {
      keepSwept.push(session);
    }
  }

  const byKey = new Map();
  for (const raw of Array.isArray(options.archive) ? options.archive : []) {
    const entry = normalizeArchive(raw, now);
    if (entry) byKey.set(archiveKey(entry), entry);
  }
  for (const entry of added) {
    if (entry && !byKey.has(archiveKey(entry))) byKey.set(archiveKey(entry), entry);
  }
  const archive = [...byKey.values()].sort((a, b) => b.archivedAt - a.archivedAt);

  const prevArchive = Array.isArray(options.archive) ? options.archive : [];
  const changed =
    added.length > 0 ||
    JSON.stringify(keepPages) !== JSON.stringify(Array.isArray(savedPages) ? savedPages : []) ||
    JSON.stringify(keepSwept) !== JSON.stringify(Array.isArray(swept) ? swept : []) ||
    JSON.stringify(archive) !== JSON.stringify(prevArchive);

  return { savedPages: keepPages, swept: keepSwept, archive, changed };
}

// --- counts and due items ---------------------------------------------------

function records(savedPages, swept) {
  const out = [];
  for (const page of Array.isArray(savedPages) ? savedPages : []) {
    if (page && typeof page === 'object') out.push({ kind: 'page', id: page.id, item: page });
  }
  for (const session of Array.isArray(swept) ? swept : []) {
    if (session && typeof session === 'object') out.push({ kind: 'swept', id: session.id, item: session });
  }
  return out;
}

// Read-later weight: swept tabs plus saved pages, excluding actively snoozed
// records and anything already archived. `due` counts records (a swept
// session is one item) whose review timer has passed. The saved-drawer
// footer count is summarizeSaved below (visible rows including named
// sessions).
export function summarizeReadLater(savedPages = [], swept = [], now = Date.now(), reviewDays = DEFAULT_REVIEW_DAYS) {
  let count = 0;
  let due = 0;
  for (const rec of records(savedPages, swept)) {
    if (isActivelySnoozed(rec.item, now)) continue;
    if (rec.kind === 'page') count += 1;
    else count += Array.isArray(rec.item.tabs) ? rec.item.tabs.length : 0;
    if (readLaterStatus(rec.item, now, reviewDays).status === 'due') due += 1;
  }
  return { count, due };
}

// Saved-library count: every visible row (named sessions, saved pages and
// swept sessions), excluding actively snoozed records. `due` still counts
// read-later records (page or swept session) whose review timer has passed;
// named sessions never age.
export function summarizeSaved(savedPages = [], swept = [], namedSessions = [], now = Date.now(), reviewDays = DEFAULT_REVIEW_DAYS) {
  const pages = (Array.isArray(savedPages) ? savedPages : []).filter(
    (page) => page && typeof page === 'object' && !isActivelySnoozed(page, now)
  ).length;
  const sweptCount = (Array.isArray(swept) ? swept : []).filter(
    (session) => session && typeof session === 'object' && !isActivelySnoozed(session, now)
  ).length;
  const sessions = (Array.isArray(namedSessions) ? namedSessions : []).filter(
    (session) => session && typeof session === 'object'
  ).length;
  const readLater = pages + sweptCount;
  const { due } = summarizeReadLater(savedPages, swept, now, reviewDays);
  return { count: sessions + readLater, sessions, readLater, pages, swept: sweptCount, due };
}

export function dueReadLaterItems(savedPages = [], swept = [], now = Date.now(), reviewDays = DEFAULT_REVIEW_DAYS) {
  return records(savedPages, swept).filter(
    (rec) =>
      !isActivelySnoozed(rec.item, now) &&
      readLaterStatus(rec.item, now, reviewDays).status === 'due'
  );
}

// --- pure list transforms ---------------------------------------------------

function patchItem(savedPages, swept, kind, id, updater) {
  const pages = Array.isArray(savedPages) ? savedPages : [];
  const list = Array.isArray(swept) ? swept : [];
  let changed = false;
  if (kind === 'page') {
    const nextPages = pages.map((item) => {
      if (!item || item.id !== id) return item;
      changed = true;
      return updater(item);
    });
    return { savedPages: nextPages, swept: list, changed };
  }
  if (kind === 'swept') {
    const nextSwept = list.map((item) => {
      if (!item || item.id !== id) return item;
      changed = true;
      return updater(item);
    });
    return { savedPages: pages, swept: nextSwept, changed };
  }
  return { savedPages: pages, swept: list, changed: false };
}

export function keepReadLaterItem(savedPages, swept, kind, id, now = Date.now()) {
  return patchItem(savedPages, swept, kind, id, (item) => {
    const next = { ...item, lastTouchedAt: now };
    delete next.snoozedUntil;
    return next;
  });
}

export function touchReadLaterItem(savedPages, swept, kind, id, now = Date.now()) {
  return patchItem(savedPages, swept, kind, id, (item) => ({ ...item, lastTouchedAt: now }));
}

export function snoozeReadLaterItem(savedPages, swept, kind, id, until, now = Date.now()) {
  return patchItem(savedPages, swept, kind, id, (item) => ({
    ...item,
    lastTouchedAt: now,
    snoozedUntil: until
  }));
}

// Re-insert items removed by a drop without overwriting unrelated additions
// made while the undo toast was visible. `dropped` entries are
// { kind, index, item }. Existing ids are left alone; order is restored by
// inserting at the original index (clamped to the current length).
export function restoreDroppedItems(savedPages, swept, dropped = []) {
  const pages = Array.isArray(savedPages) ? [...savedPages] : [];
  const list = Array.isArray(swept) ? [...swept] : [];
  const entries = (Array.isArray(dropped) ? dropped : [])
    .filter((entry) => entry && entry.item && entry.item.id && (entry.kind === 'page' || entry.kind === 'swept'))
    .slice()
    .sort((a, b) => (Number.isInteger(a.index) ? a.index : 0) - (Number.isInteger(b.index) ? b.index : 0));
  for (const entry of entries) {
    const target = entry.kind === 'page' ? pages : list;
    if (target.some((item) => item && item.id === entry.item.id)) continue;
    const at = Number.isInteger(entry.index) ? Math.max(0, Math.min(entry.index, target.length)) : 0;
    target.splice(at, 0, entry.item);
  }
  return { savedPages: pages, swept: list };
}

export function dropReadLaterItem(savedPages, swept, kind, id) {
  const pages = Array.isArray(savedPages) ? savedPages : [];
  const list = Array.isArray(swept) ? swept : [];
  if (kind === 'page') {
    const nextPages = pages.filter((item) => !item || item.id !== id);
    return { savedPages: nextPages, swept: list, changed: nextPages.length !== pages.length };
  }
  if (kind === 'swept') {
    const nextSwept = list.filter((item) => !item || item.id !== id);
    return { savedPages: pages, swept: nextSwept, changed: nextSwept.length !== list.length };
  }
  return { savedPages: pages, swept: list, changed: false };
}

// --- snooze -----------------------------------------------------------------

function atEight(year, month, day) {
  const d = new Date(year, month, day, 8, 0, 0, 0);
  return d.getTime();
}

// Local-time presets: tomorrow 8am, three days from today at 8am, and next
// Monday 8am (always a future Monday, even when today is Monday).
export function snoozePresets(nowInput = Date.now()) {
  const now = nowInput instanceof Date ? new Date(nowInput.getTime()) : new Date(nowInput);
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const mondayAdd = (8 - now.getDay()) % 7 || 7;
  return [
    { id: 'tomorrow', label: 'tomorrow 8am', until: atEight(y, m, d + 1) },
    { id: 'three-days', label: 'in 3 days', until: atEight(y, m, d + 3) },
    { id: 'monday', label: 'next monday 8am', until: atEight(y, m, d + mondayAdd) }
  ];
}

export function snoozeUntil(presetId, now = Date.now()) {
  const presets = snoozePresets(now);
  const match = presets.find((p) => p.id === presetId);
  return (match || presets[0]).until;
}

const WAKE_DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export function formatWake(until, now = Date.now()) {
  const d = new Date(until);
  if (Number.isNaN(d.getTime())) return '';
  const n = new Date(now);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const hm = `${hh}:${mm}`;
  const sameDay =
    d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  if (sameDay) return `today ${hm}`;
  const tomorrow = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
  if (
    d.getFullYear() === tomorrow.getFullYear() &&
    d.getMonth() === tomorrow.getMonth() &&
    d.getDate() === tomorrow.getDate()
  ) {
    return `tomorrow ${hm}`;
  }
  return `${WAKE_DAYS[d.getDay()]} ${hm}`;
}
