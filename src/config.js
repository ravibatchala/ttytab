// Config overlay: schema, persistence, live settings, data export/import and
// the raw JSON editor.

import { getState, setState, showToast } from './state.js';
import { getStored, setStored, setStoredChecked, writeCache, clearCache, allDataStorageKeys } from './storage.js';
import { registerKey } from './keys.js';
import { registerCommand, refresh as refreshPalette, getLastHighlightedRow } from './palette.js';
import { DEFAULT_BANGS, validateBangsList } from './parse.js';
import {
  DEFAULT_LINKS,
  WHEN_OPEN_MODES,
  WHEN_OPEN_LABELS,
  validateLinkInput,
  suggestHotkey,
  setAddLinkHandler
} from './links.js';
import { refreshCounts } from './tabdebt.js';
import { refreshContinue, removeNamedSession, MAX_NAMED_SESSIONS } from './sessions.js';
import { currentTabContext } from './recents.js';
import {
  SAVED_BACKUP_MAX_BYTES,
  buildSavedBackup,
  validateSavedBackup,
  mergeSavedBackup
} from './backup.js';

import {
  THEMES,
  THEME_CHOICES,
  CUSTOM_KEYS,
  normalizeThemeChoice,
  resolveTheme,
  validateCustomTheme,
  themeCachePatch
} from './themes.js';

// One-time migration for the v3 default flip: profiles created before the
// default change stored `keepAfterOpening: false`. Apply the new default once
// (the marker key is written so a user's later explicit choice is respected).
export function applyKeepAfterOpeningDefault(config, migrated = false) {
  if (migrated || !config || config.keepAfterOpening === true) return config;
  return { ...config, keepAfterOpening: true };
}

const KEEP_AFTER_OPEN_MIGRATION_KEY = 'ttytab.keepAfterOpening.defaultAppliedV3';
let savedErrors = [];

export function defaultConfig() {
  return {
    version: 1,
    theme: 'auto',
    customTheme: { mode: 'dark', tokens: {} },
    clock12h: false,
    dateFormat: 'terminal',
    staleDays: 3,
    tabScope: 'window',
    jumpToExisting: true,
    sweptMax: 20,
    sweptRetentionDays: 30,
    recentTabCount: 5,
    readLaterReviewDays: 14,
    keepAfterOpening: true,
    showSingleClosedTabs: false,
    links: DEFAULT_LINKS.map((l) => ({ ...l })),
    bangs: DEFAULT_BANGS.map((b) => ({ ...b })),
    bangsEnabled: true,
    showHints: 'auto',
    uiScale: 'normal'
  };
}

const KNOWN_KEYS = ['version', 'theme', 'customTheme', 'clock12h', 'dateFormat', 'staleDays', 'tabScope', 'jumpToExisting', 'sweptMax', 'sweptRetentionDays', 'recentTabCount', 'readLaterReviewDays', 'keepAfterOpening', 'showSingleClosedTabs', 'links', 'bangs', 'bangsEnabled', 'showHints', 'uiScale'];
const MAX_LINKS = 30;

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isIntIn(v, min, max) {
  return Number.isInteger(v) && v >= min && v <= max;
}

export function validateLinksList(list, errors) {
  if (!Array.isArray(list)) {
    errors.push('links: must be an array');
    return null;
  }
  if (list.length > MAX_LINKS) {
    errors.push(`links: at most ${MAX_LINKS} links`);
    return null;
  }
  const out = [];
  list.forEach((item, i) => {
    if (!isPlainObject(item)) {
      errors.push(`links[${i}]: must be an object`);
      return;
    }
    for (const k of Object.keys(item)) {
      if (!['id', 'name', 'url', 'hotkey', 'whenOpen'].includes(k)) {
        errors.push(`links[${i}]: unknown field "${k}"`);
      }
    }
    if (item.id !== undefined && (typeof item.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,47}$/i.test(item.id))) {
      errors.push(`links[${i}].id: must be letters, digits and dashes`);
      return;
    }
    const res = validateLinkInput(item, out, null);
    if (!res.ok) {
      for (const [k, msg] of Object.entries(res.errors)) errors.push(`links[${i}].${k}: ${msg}`);
      return;
    }
    const id = typeof item.id === 'string' && item.id.trim() ? item.id.trim() : res.link.id;
    if (out.some((l) => l.id === id)) {
      errors.push(`links[${i}].id: duplicate id "${id}"`);
      return;
    }
    out.push({
      id,
      name: res.link.name,
      url: res.link.url,
      hotkey: res.link.hotkey,
      whenOpen: res.link.whenOpen
    });
  });
  return out;
}

// Strict validation, used for raw JSON edits and imports.
export function validateConfig(raw) {
  const errors = [];
  if (!isPlainObject(raw)) {
    return { ok: false, errors: ['config must be a JSON object'], config: null };
  }
  for (const k of Object.keys(raw)) {
    if (!KNOWN_KEYS.includes(k)) errors.push(`unknown field "${k}"`);
  }

  if (raw.version !== undefined && raw.version !== 1) errors.push('version: must be 1');
  if (!THEME_CHOICES.includes(raw.theme)) errors.push('theme: must be auto, a theme id, firefox or custom');
  const customTheme = validateCustomTheme(raw.customTheme, errors);
  if (typeof raw.clock12h !== 'boolean') errors.push('clock12h: must be true or false');
  if (!['terminal', 'locale'].includes(raw.dateFormat)) errors.push('dateFormat: must be terminal or locale');
  if (!isIntIn(raw.staleDays, 1, 30)) errors.push('staleDays: must be a whole number from 1 to 30');
  if (!['window', 'all'].includes(raw.tabScope)) errors.push('tabScope: must be window or all');
  if (typeof raw.jumpToExisting !== 'boolean') errors.push('jumpToExisting: must be true or false');
  if (!isIntIn(raw.sweptMax, 1, 100)) errors.push('sweptMax: must be a whole number from 1 to 100');
  if (!isIntIn(raw.sweptRetentionDays, 1, 365)) errors.push('sweptRetentionDays: must be a whole number from 1 to 365');
  if (!isIntIn(raw.recentTabCount, 3, 8)) errors.push('recentTabCount: must be a whole number from 3 to 8');
  if (!(raw.readLaterReviewDays === 0 || isIntIn(raw.readLaterReviewDays, 3, 90))) {
    errors.push('readLaterReviewDays: must be 0 (off) or a whole number from 3 to 90');
  }
  if (typeof raw.keepAfterOpening !== 'boolean') errors.push('keepAfterOpening: must be true or false');
  if (typeof raw.showSingleClosedTabs !== 'boolean') errors.push('showSingleClosedTabs: must be true or false');
  if (typeof raw.bangsEnabled !== 'boolean') errors.push('bangsEnabled: must be true or false');
  if (!['auto', 'always', 'never'].includes(raw.showHints)) errors.push('showHints: must be auto, always or never');
  if (!['compact', 'normal', 'wide'].includes(raw.uiScale)) errors.push('uiScale: must be compact, normal or wide');
  const bangs = validateBangsList(raw.bangs, errors);

  const links = validateLinksList(raw.links, errors);

  if (errors.length) return { ok: false, errors, config: null };

  return {
    ok: true,
    errors: [],
    config: {
      version: 1,
      theme: raw.theme,
      customTheme,
      clock12h: raw.clock12h,
      dateFormat: raw.dateFormat,
      staleDays: raw.staleDays,
      tabScope: raw.tabScope,
      jumpToExisting: raw.jumpToExisting,
      sweptMax: raw.sweptMax,
      sweptRetentionDays: raw.sweptRetentionDays,
      recentTabCount: raw.recentTabCount,
      readLaterReviewDays: raw.readLaterReviewDays,
      keepAfterOpening: raw.keepAfterOpening,
      showSingleClosedTabs: raw.showSingleClosedTabs,
      links,
      bangs,
      bangsEnabled: raw.bangsEnabled,
      showHints: raw.showHints,
      uiScale: raw.uiScale
    }
  };
}

// Lenient merge for loading from storage: keep every valid field, default the rest.
export function coerceConfig(raw) {
  const base = defaultConfig();
  if (!isPlainObject(raw)) return base;
  const normalized = { ...raw };
  // v3 removed news and containers; drop those stored blocks on upgrade.
  delete normalized.news;
  delete normalized.containers;
  // v1 stored theme: dark|light; v2 names the palettes explicitly.
  if ('theme' in raw) normalized.theme = normalizeThemeChoice(raw.theme);
  // v1 had one global jump-to-existing switch; v2 stores it per link. Old
  // links with no whenOpen inherit the old global preference. v3 drops the
  // container field from stored quick links.
  if (Array.isArray(raw.links)) {
    const fallback = raw.jumpToExisting === false ? 'new' : 'jump';
    normalized.links = raw.links.map((l) => {
      if (!l || typeof l !== 'object') return l;
      const clean = { ...l };
      delete clean.container;
      if (clean.whenOpen === undefined) clean.whenOpen = fallback;
      return clean;
    });
  }
  const full = validateConfig({ ...base, ...normalized });
  if (full.ok) return full.config;
  const out = { ...base };
  for (const key of KNOWN_KEYS) {
    if (!(key in raw)) continue;
    const res = validateConfig({ ...defaultConfig(), [key]: normalized[key] });
    if (res.ok) out[key] = res.config[key];
  }
  return out;
}

const prefersDarkScheme = () =>
  typeof matchMedia === 'function' ? !matchMedia('(prefers-color-scheme: light)').matches : true;

export function applyConfig(config) {
  setState({ config });
  writeCache({
    ...themeCachePatch(config, prefersDarkScheme(), getState().firefoxTheme),
    clock12h: config.clock12h,
    dateFormat: config.dateFormat,
    links: config.links,
    showHints: config.showHints,
    uiScale: config.uiScale
  });
  setStored({ config });
  refreshCounts();
  refreshContinue();
  refreshPalette();
}

export function updateConfig(mutator) {
  const current = getState().config;
  // Wait for initConfig to hydrate the full document before editing.
  if (!current || current.version !== 1) return false;
  const next = JSON.parse(JSON.stringify(current));
  mutator(next);
  const res = validateConfig(next);
  if (res.ok) {
    applyConfig(res.config);
    return true;
  }
  return false;
}

// --- overlay plumbing -----------------------------------------------------

export function rereadConfigDialog() {
  const dialog = document.getElementById('config-dialog');
  if (dialog && dialog.open) renderConfig();
}

// --- overlay rendering ----------------------------------------------------

let rawMode = false;
let rawText = '';
let rawErrors = [];
let importErrors = [];
let linkDrafts = [];
let draftSeq = 0;

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function section(title, children) {
  const sec = make('section', 'cfg-section');
  sec.append(make('h3', 'cfg-section-title', title));
  for (const child of children) if (child) sec.append(child);
  return sec;
}

function row(labelText, control, hint) {
  const r = make('div', 'cfg-row');
  r.append(make('span', 'cfg-label', labelText));
  control.setAttribute('aria-label', labelText);
  if (hint) control.title = hint;
  const field = make('div', 'cfg-field');
  field.append(control);
  r.append(field);
  return r;
}

function selectControl(options, value, onChange, className = 'cfg-select') {
  const sel = make('select', className);
  for (const opt of options) {
    const o = document.createElement('option');
    o.value = String(opt.value);
    o.textContent = opt.label;
    if (String(opt.value) === String(value)) o.selected = true;
    sel.append(o);
  }
  sel.addEventListener('change', () => onChange(sel.value));
  return sel;
}

function numberControl(value, min, max, onChange) {
  const input = make('input', 'cfg-input cfg-number');
  input.type = 'number';
  input.min = String(min);
  input.max = String(max);
  input.step = '1';
  input.value = String(value);
  input.addEventListener('change', () => {
    const n = Math.round(Number(input.value));
    if (!Number.isFinite(n)) {
      input.value = String(value);
      return;
    }
    const clamped = Math.min(max, Math.max(min, n));
    input.value = String(clamped);
    onChange(clamped);
  });
  return input;
}

function errorBlock(lines) {
  const box = make('div', 'cfg-error');
  box.setAttribute('role', 'alert');
  for (const line of lines) box.append(make('div', null, line));
  return box;
}

// --- quick link editor ----------------------------------------------------

function currentLinks() {
  return getState().config?.links || [];
}

function errorLine(errors) {
  const keys = ['name', 'url', 'hotkey'];
  const parts = [];
  for (const k of keys) if (errors[k]) parts.push(`${k}: ${errors[k]}`);
  return parts.join(' \u00b7 ');
}

function buildLinkRow(entry, index, total, isDraft) {
  const st = { id: isDraft ? null : entry.id, draftKey: isDraft ? entry.key : null };

  const rowEl = make('div', 'cfg-link-row');
  if (isDraft) rowEl.dataset.draft = '1';
  else rowEl.dataset.linkId = st.id;
  rowEl.setAttribute('role', 'group');
  rowEl.setAttribute('aria-label', isDraft ? 'New quick link' : `Quick link ${entry.name || st.id}`);

  const nameInput = make('input', 'cfg-input cfg-link-name');
  nameInput.type = 'text';
  nameInput.maxLength = 40;
  nameInput.placeholder = 'name';
  nameInput.value = entry.name || '';
  nameInput.setAttribute('aria-label', 'Quick link name');

  const urlInput = make('input', 'cfg-input cfg-link-url');
  urlInput.type = 'text';
  urlInput.placeholder = 'https://example.com';
  urlInput.value = entry.url || '';
  urlInput.spellcheck = false;
  urlInput.setAttribute('aria-label', 'Quick link URL');

  const hotkeyInput = make('input', 'cfg-input cfg-hotkey');
  hotkeyInput.type = 'text';
  hotkeyInput.maxLength = 1;
  hotkeyInput.placeholder = 'key';
  hotkeyInput.value = entry.hotkey || '';
  hotkeyInput.setAttribute('aria-label', 'Quick link hotkey');

  let hotkeyTouched = !isDraft;
  const draft = isDraft ? linkDrafts.find((d) => d.key === st.draftKey) : null;

  const whenOpenSelect = selectControl(
    WHEN_OPEN_MODES.map((mode) => ({ value: mode, label: WHEN_OPEN_LABELS[mode] })),
    entry.whenOpen || 'jump',
    () => applyLink(),
    'cfg-select cfg-when-open'
  );
  whenOpenSelect.setAttribute('aria-label', 'If already open');

  const upBtn = make('button', 'cfg-icon-btn', '\u2191');
  upBtn.type = 'button';
  upBtn.setAttribute('aria-label', `Move ${entry.name || 'link'} up`);
  upBtn.disabled = index <= 0;
  upBtn.addEventListener('click', () => moveLink(st.id, -1));

  const downBtn = make('button', 'cfg-icon-btn', '\u2193');
  downBtn.type = 'button';
  downBtn.setAttribute('aria-label', `Move ${entry.name || 'link'} down`);
  downBtn.disabled = index >= total - 1;
  downBtn.addEventListener('click', () => moveLink(st.id, 1));

  const removeBtn = make('button', 'cfg-icon-btn', '\u00d7');
  removeBtn.type = 'button';
  removeBtn.setAttribute('aria-label', `Delete ${entry.name || 'quick link'}`);
  removeBtn.addEventListener('click', () => {
    if (st.draftKey) dropDraft(st.draftKey);
    else deleteLink(st.id);
  });

  const errEl = make('p', 'cfg-inline-error');
  errEl.setAttribute('role', 'alert');

  function showErrors(errors) {
    const text = errorLine(errors);
    errEl.textContent = text;
    nameInput.classList.toggle('is-bad', Boolean(errors.name));
    urlInput.classList.toggle('is-bad', Boolean(errors.url));
    hotkeyInput.classList.toggle('is-bad', Boolean(errors.hotkey));
  }

  function markAllBad(errors) {
    const text = errorLine(errors);
    errEl.textContent = text;
    if (errors.name) nameInput.classList.add('is-bad');
    if (errors.url) urlInput.classList.add('is-bad');
    if (errors.hotkey) hotkeyInput.classList.add('is-bad');
  }

  function values() {
    return {
      name: nameInput.value,
      url: urlInput.value,
      hotkey: hotkeyInput.value,
      whenOpen: whenOpenSelect.value
    };
  }

  function applyLink() {
    const links = currentLinks();
    const vals = values();

    if (st.draftKey) {
      // Draft rows only become real links once every field is valid.
      const res = validateLinkInput(vals, links, null);
      const d = linkDrafts.find((x) => x.key === st.draftKey);
      if (d) {
        d.name = vals.name;
        d.url = vals.url;
        d.hotkey = vals.hotkey;
        d.whenOpen = vals.whenOpen;
      }
      if (!res.ok) {
        showErrors(res.errors);
        return;
      }
      const added = updateConfig((c) => c.links.push(res.link));
      if (!added) {
        showErrors({ hotkey: 'that would break the config' });
        return;
      }
      // Promote the draft row: it now edits the stored link by id.
      linkDrafts = linkDrafts.filter((x) => x.key !== st.draftKey);
      st.draftKey = null;
      st.id = res.link.id;
      delete rowEl.dataset.draft;
      rowEl.dataset.linkId = st.id;
      rowEl.setAttribute('aria-label', `Quick link ${res.link.name}`);
      // Entry mirrors the stored link for later edits.
      Object.assign(entry, res.link);
      showErrors({});
      return;
    }

    const res = validateLinkInput(vals, links, st.id);
    if (!res.ok) {
      showErrors(res.errors);
      return;
    }
    const { id: _id, ...patch } = res.link;
    editLink(st.id, patch, true);
    showErrors({});
  }

  nameInput.addEventListener('input', () => {
    if (st.draftKey && !hotkeyTouched) {
      const suggestion = suggestHotkey(nameInput.value, currentLinks(), null);
      hotkeyInput.value = suggestion;
      if (draft) draft.hotkey = suggestion;
    }
    applyLink();
  });
  urlInput.addEventListener('input', applyLink);
  hotkeyInput.addEventListener('input', () => {
    hotkeyTouched = true;
    hotkeyInput.value = hotkeyInput.value.toLowerCase();
    applyLink();
  });

  // Existing rows validate once on load so a stored-bad value is visible.
  if (!isDraft) {
    const res = validateLinkInput(values(), currentLinks(), st.id);
    if (!res.ok) markAllBad(res.errors);
  }

  rowEl.append(upBtn, downBtn, nameInput, urlInput, hotkeyInput, whenOpenSelect, removeBtn, errEl);
  return rowEl;
}

// Patch an existing link. When quiet, skip rebuilding the dialog so typing
// keeps focus.
function editLink(id, patch, quiet = false) {
  const ok = updateConfig((c) => {
    const target = c.links.find((l) => l.id === id);
    if (target) Object.assign(target, patch);
  });
  if (ok && !quiet) renderConfig();
  return ok;
}

function moveLink(id, delta) {
  const links = currentLinks();
  const from = links.findIndex((l) => l.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= links.length) return;
  updateConfig((c) => {
    const [item] = c.links.splice(from, 1);
    c.links.splice(to, 0, item);
  });
  renderConfig();
  focusRow(id);
}

function deleteLink(id) {
  updateConfig((c) => {
    c.links = c.links.filter((l) => l.id !== id);
  });
  renderConfig();
}

function dropDraft(key) {
  linkDrafts = linkDrafts.filter((d) => d.key !== key);
  renderConfig();
}

function focusRow(id) {
  const body = document.getElementById('config-body');
  if (!body) return;
  const node = body.querySelector(`[data-link-id="${CSS.escape(id)}"] .cfg-link-name`);
  if (node) node.focus();
}

function addDraft(prefill = null) {
  if (currentLinks().length + linkDrafts.length >= MAX_LINKS) {
    showToast(`at most ${MAX_LINKS} quick links`);
    return;
  }
  const key = `draft-${++draftSeq}`;
  linkDrafts.push({
    key,
    name: prefill?.name || '',
    url: prefill?.url || '',
    hotkey: prefill?.hotkey || '',
    whenOpen: 'jump'
  });
  renderConfig();
  const body = document.getElementById('config-body');
  const input = body && body.querySelector('[data-draft] .cfg-link-name');
  if (input) {
    input.focus();
    input.scrollIntoView({ block: 'nearest' });
  }
}

function buildLinksSection(cfg) {
  const links = cfg.links || [];
  const total = links.length + linkDrafts.length;
  const children = [];

  const hint = make(
    'p',
    'cfg-hint',
    'single letter a-z or digit 0, 4-9 per link \u00b7 reserved: u , ? / 1 2 3 esc \u00b7 plain keys open links; space then c/p/s/t are page actions \u00b7 \u25cf marks a link with a matching tab open \u00b7 shift opens without jumping \u00b7 middle-click opens in the background'
  );
  children.push(hint);

  links.forEach((link, i) => children.push(buildLinkRow(link, i, total, false)));
  linkDrafts.forEach((draft, i) => children.push(buildLinkRow(draft, links.length + i, total, true)));

  const actions = make('div', 'cfg-row');
  actions.append(make('span', 'cfg-label', `${links.length} ${links.length === 1 ? 'link' : 'links'}`));
  const field = make('div', 'cfg-field');
  const addBtn = make('button', 'cfg-btn', '+ add link');
  addBtn.type = 'button';
  addBtn.disabled = total >= MAX_LINKS;
  addBtn.addEventListener('click', addDraft);
  field.append(addBtn);
  actions.append(field);
  children.push(actions);

  return section('Quick links', children);
}

// --- bangs editor ---------------------------------------------------------

function nextBangPrefix(bangs) {
  const used = new Set((bangs || []).map((b) => b && b.prefix));
  for (let i = 1; i < 100; i++) {
    const p = `b${i}`;
    if (!used.has(p)) return p;
  }
  return 'b99';
}

function buildBangsSection(cfg) {
  const enabled = selectControl(
    [
      { value: 'true', label: 'on' },
      { value: 'false', label: 'off' }
    ],
    String(cfg.bangsEnabled),
    (v) => {
      updateConfig((c) => { c.bangsEnabled = v === 'true'; });
      renderConfig();
    }
  );
  const children = [
    row('bangs', enabled, 'search shortcuts: type a prefix, a space and a term'),
    make('p', 'cfg-hint', 'template must start with https:// and contain {q}; prefix is 1-8 characters of a-z or 0-9')
  ];
  const bangs = Array.isArray(cfg.bangs) ? cfg.bangs : [];
  bangs.forEach((bang, i) => {
    const rowEl = make('div', 'cfg-row cfg-bang-row');
    rowEl.setAttribute('role', 'group');
    rowEl.setAttribute('aria-label', `Bang ${bang.prefix || i + 1}`);
    const prefixInput = make('input', 'cfg-input cfg-bang-prefix');
    prefixInput.type = 'text';
    prefixInput.maxLength = 8;
    prefixInput.placeholder = 'prefix';
    prefixInput.value = bang.prefix || '';
    prefixInput.setAttribute('aria-label', `Bang ${i + 1} prefix`);
    const nameInput = make('input', 'cfg-input cfg-bang-name');
    nameInput.type = 'text';
    nameInput.maxLength = 40;
    nameInput.placeholder = 'name';
    nameInput.value = bang.name || '';
    nameInput.setAttribute('aria-label', `Bang ${i + 1} name`);
    const tplInput = make('input', 'cfg-input cfg-bang-template');
    tplInput.type = 'text';
    tplInput.placeholder = 'https://example.com/search?q={q}';
    tplInput.value = bang.template || '';
    tplInput.setAttribute('aria-label', `Bang ${i + 1} template`);
    const removeBtn = make('button', 'cfg-icon-btn', '\u00d7');
    removeBtn.type = 'button';
    removeBtn.setAttribute('aria-label', `Delete bang ${bang.prefix || i + 1}`);
    removeBtn.addEventListener('click', () => {
      updateConfig((c) => { c.bangs = c.bangs.filter((_, idx) => idx !== i); });
      renderConfig();
    });
    const errEl = make('p', 'cfg-inline-error');
    errEl.setAttribute('role', 'alert');
    function apply() {
      const list = (getState().config?.bangs || []).map((b, idx) =>
        idx === i ? { prefix: prefixInput.value.trim(), name: nameInput.value, template: tplInput.value } : { ...b }
      );
      const errs = [];
      const clean = validateBangsList(list, errs);
      errEl.textContent = errs.join(' \u00b7 ');
      if (errs.length) return;
      updateConfig((c) => { c.bangs = clean; });
    }
    prefixInput.addEventListener('input', apply);
    nameInput.addEventListener('input', apply);
    tplInput.addEventListener('input', apply);
    rowEl.append(prefixInput, nameInput, tplInput, removeBtn, errEl);
    children.push(rowEl);
  });
  const addRow = make('div', 'cfg-row');
  addRow.append(make('span', 'cfg-label', `${bangs.length} ${bangs.length === 1 ? 'bang' : 'bangs'}`));
  const addField = make('div', 'cfg-field');
  const addBtn = make('button', 'cfg-btn', '+ add bang');
  addBtn.type = 'button';
  addBtn.addEventListener('click', () => {
    const prefix = nextBangPrefix(getState().config?.bangs || []);
    const ok = updateConfig((c) => {
      c.bangs.push({ prefix, name: 'New search', template: 'https://example.com/search?q={q}' });
    });
    if (ok) renderConfig();
  });
  addField.append(addBtn);
  addRow.append(addField);
  children.push(addRow);
  return section('Bangs', children);
}

// --- general / tabs / data sections --------------------------------------

function buildThemeSwatches(cfg) {
  const resolved = resolveTheme(cfg.theme, {
    custom: cfg.customTheme,
    prefersDark: prefersDarkScheme(),
    firefoxTheme: getState().firefoxTheme
  });
  const squares = [
    ['bg', 'background'],
    ['panel', 'panel'],
    ['text', 'text'],
    ['dim', 'dim'],
    ['accent', 'accent']
  ];
  const wrap = make('div', 'cfg-swatches');
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', `Current theme colours: ${squares.map(([key, label]) => `${label} ${resolved.tokens[key]}`).join(', ')}`);
  for (const [key, label] of squares) {
    const sq = make('span', 'cfg-swatch');
    sq.dataset.token = key;
    sq.title = `${label} ${resolved.tokens[key]}`;
    sq.style.background = resolved.tokens[key];
    wrap.append(sq);
  }
  return wrap;
}

function buildCustomThemeSection(cfg) {
  if (cfg.theme !== 'custom') return null;
  const custom = cfg.customTheme || { mode: 'dark', tokens: {} };
  const mode = custom.mode === 'light' ? 'light' : 'dark';
  const resolved = resolveTheme('custom', { custom, prefersDark: mode === 'dark' });
  const modeSel = selectControl(
    [
      { value: 'dark', label: 'dark base' },
      { value: 'light', label: 'light base' }
    ],
    mode,
    (v) => {
      updateConfig((c) => {
        c.customTheme = { mode: v, tokens: c.customTheme?.tokens || {} };
      });
      renderConfig();
    }
  );
  const children = [row('custom base', modeSel)];
  for (const key of CUSTOM_KEYS) {
    const input = make('input', 'cfg-input cfg-color');
    input.type = 'color';
    input.value = resolved.tokens[key];
    input.setAttribute('aria-label', `Custom ${key} colour`);
    const hex = make('code', 'cfg-hex', resolved.tokens[key]);
    input.addEventListener('input', () => {
      const value = input.value.toLowerCase();
      hex.textContent = value;
      updateConfig((c) => {
        const prev = c.customTheme && typeof c.customTheme === 'object' ? c.customTheme : { mode: 'dark', tokens: {} };
        c.customTheme = {
          mode: prev.mode === 'light' ? 'light' : 'dark',
          tokens: { ...(prev.tokens || {}), [key]: value }
        };
      });
    });
    const field = make('div', 'cfg-field cfg-color-field');
    field.append(input, hex);
    const r = make('div', 'cfg-row');
    r.append(make('span', 'cfg-label', key), field);
    children.push(r);
  }
  children.push(
    make(
      'p',
      'cfg-hint',
      'six-digit hex per token \u00b7 tokens you leave alone follow the base'
    )
  );
  return section('Custom theme', children);
}

function buildGeneralSection(cfg) {
  const theme = selectControl(
    [
      ...THEME_CHOICES.map((id) => ({
        value: id,
        label:
          id === 'auto'
            ? 'auto (follow system)'
            : id === 'firefox'
              ? 'follow firefox theme'
              : id === 'custom'
                ? 'custom'
                : THEMES[id].name
      }))
    ],
    cfg.theme,
    (v) => {
      updateConfig((c) => { c.theme = v; });
      renderConfig();
    }
  );
  const clock = selectControl(
    [
      { value: 'false', label: '24h' },
      { value: 'true', label: '12h' }
    ],
    String(cfg.clock12h),
    (v) => updateConfig((c) => { c.clock12h = v === 'true'; })
  );
  const dateFormat = selectControl(
    [
      { value: 'terminal', label: 'terminal (thu dec 24)' },
      { value: 'locale', label: 'system locale' }
    ],
    cfg.dateFormat,
    (v) => updateConfig((c) => { c.dateFormat = v; })
  );
  const hints = selectControl(
    [
      { value: 'auto', label: 'auto (first 5 opens)' },
      { value: 'always', label: 'always' },
      { value: 'never', label: 'never' }
    ],
    cfg.showHints,
    (v) => updateConfig((c) => { c.showHints = v; })
  );
  const scale = selectControl(
    [
      { value: 'compact', label: 'compact' },
      { value: 'normal', label: 'normal' },
      { value: 'wide', label: 'wide' }
    ],
    cfg.uiScale,
    (v) => updateConfig((c) => { c.uiScale = v; })
  );
  const themeField = make('div', 'cfg-theme-field');
  themeField.append(theme, buildThemeSwatches(cfg));
  const resolved = resolveTheme(cfg.theme, {
    custom: cfg.customTheme,
    prefersDark: prefersDarkScheme(),
    firefoxTheme: getState().firefoxTheme
  });
  if (cfg.theme === 'firefox' && resolved.note) {
    const note = make('p', 'cfg-hint cfg-note', resolved.note);
    note.setAttribute('role', 'status');
    themeField.append(note);
  }
  return section('General', [
    row('theme', themeField),
    row('clock', clock),
    row('date format', dateFormat, 'dateFormat: terminal keeps the lowercase monospace date; locale uses the browser language'),
    row('hint row', hints, 'showHints: auto shows the first 5 page opens and hides after any slash command; always or never override'),
    row('layout size', scale, 'uiScale: compact / normal / wide text scale and column width')
  ]);
}

export function nextThemeChoice(current) {
  const order = THEME_CHOICES.filter((id) => id !== 'custom');
  const i = order.indexOf(normalizeThemeChoice(current));
  return order[(i + 1) % order.length];
}

export function applyThemeCommand(arg) {
  const raw = String(arg ?? '').trim().toLowerCase();
  const cfg = getState().config;
  if (!cfg) return null;
  if (!raw) {
    const next = nextThemeChoice(cfg.theme);
    updateConfig((c) => { c.theme = next; });
    const label = themeLabel(next);
    showToast(`theme: ${label}`);
    return next;
  }
  if (!THEME_CHOICES.includes(raw)) {
    showToast(`unknown theme "${raw}"`);
    return null;
  }
  updateConfig((c) => { c.theme = raw; });
  showToast(`theme: ${themeLabel(raw)}`);
  return raw;
}

function themeLabel(id) {
  if (id === 'auto') return 'auto';
  if (id === 'custom') return 'custom';
  if (id === 'firefox') return 'follow firefox theme';
  return THEMES[id]?.name || id;
}

function buildTabsSection(cfg) {
  const stale = numberControl(cfg.staleDays, 1, 30, (v) => updateConfig((c) => { c.staleDays = v; }));
  const scope = selectControl(
    [
      { value: 'window', label: 'current window' },
      { value: 'all', label: 'all windows' }
    ],
    cfg.tabScope,
    (v) => updateConfig((c) => { c.tabScope = v; })
  );
  const cap = numberControl(cfg.sweptMax, 1, 100, (v) => updateConfig((c) => { c.sweptMax = v; }));
  const retention = numberControl(cfg.sweptRetentionDays, 1, 365, (v) => updateConfig((c) => { c.sweptRetentionDays = v; }));
  const recent = numberControl(cfg.recentTabCount, 3, 8, (v) => updateConfig((c) => { c.recentTabCount = v; }));
  // Review period accepts 0 (feature off) or 3 to 90 days; 1 and 2 snap up to 3.
  const review = numberControl(cfg.readLaterReviewDays, 0, 90, (v) => {
    const next = v === 0 ? 0 : Math.min(90, Math.max(3, v));
    review.value = String(next);
    updateConfig((c) => { c.readLaterReviewDays = next; });
  });
  const keepOnOpen = selectControl(
    [
      { value: 'false', label: 'remove it from read later' },
      { value: 'true', label: 'keep it and reset its timer' }
    ],
    String(cfg.keepAfterOpening),
    (v) => updateConfig((c) => { c.keepAfterOpening = v === 'true'; })
  );
  const singleClosed = selectControl(
    [
      { value: 'false', label: 'hide' },
      { value: 'true', label: 'show in Continue' }
    ],
    String(Boolean(cfg.showSingleClosedTabs)),
    (v) => updateConfig((c) => { c.showSingleClosedTabs = v === 'true'; })
  );
  return section('Tabs', [
    row('stale after (days)', stale),
    row('scope', scope),
    row('cleanup cap', cap),
    row('cleanup retention (days)', retention),
    row('recent tabs on empty prompt', recent, '3 to 8; newest first, current window ahead of the rest'),
    row('single closed tabs', singleClosed, 'closed windows, parked sessions and swept sessions always show; single closed tabs are hidden by default'),
    row('read later review (days)', review, 'due after this many days; archived after twice as many; 0 turns review off (3 to 90)'),
    row('after opening a saved item', keepOnOpen, 'keepAfterOpening: true keeps it and resets its timer; false removes it on open (no undo)')
  ]);
}

export function triggerDownload(filename, text, type = 'application/json') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildDataSection() {
  const actions = make('div', 'cfg-row');
  actions.append(make('span', 'cfg-label', 'data'));

  const buttons = make('div', 'cfg-field');

  const exportBtn = make('button', 'cfg-btn', 'export JSON');
  exportBtn.type = 'button';
  exportBtn.addEventListener('click', () => {
    const cfg = getState().config;
    if (cfg) triggerDownload('ttytab-config.json', `${JSON.stringify(cfg, null, 2)}\n`);
  });
  buttons.append(exportBtn);

  const importBtn = make('button', 'cfg-btn', 'import JSON');
  importBtn.type = 'button';
  const fileInput = make('input');
  fileInput.type = 'file';
  fileInput.accept = 'application/json,.json';
  fileInput.hidden = true;
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    importErrors = [];
    if (!file) return;
    if (file.size > 262144) {
      importErrors = ['file is too large (max 256 KB)'];
      renderConfig();
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (err) {
      importErrors = [`invalid JSON: ${err.message}`];
      renderConfig();
      return;
    }
    const res = validateConfig(parsed);
    if (!res.ok) {
      importErrors = res.errors;
      renderConfig();
      return;
    }
    applyConfig(res.config);
    showToast('config imported');
    renderConfig();
  });
  importBtn.addEventListener('click', () => fileInput.click());
  buttons.append(importBtn, fileInput);

  const resetBtn = make('button', 'cfg-btn', 'reset all data');
  resetBtn.type = 'button';
  let armed = false;
  let resetTimer = null;
  resetBtn.addEventListener('click', async () => {
    if (!armed) {
      armed = true;
      resetBtn.textContent = 'press again to reset everything';
      resetTimer = setTimeout(() => {
        armed = false;
        if (resetBtn.isConnected) resetBtn.textContent = 'reset all data';
      }, 4000);
      return;
    }
    clearTimeout(resetTimer);
    armed = false;
    await resetAllData();
  });
  buttons.append(resetBtn);
  actions.append(buttons);

  const children = [actions];

  const reclaimed = getState().reclaimedTabs || 0;
  if (reclaimed > 0) {
    children.push(
      make(
        'p',
        'cfg-hint cfg-reclaimed',
        `reclaimed locally: ${reclaimed} ${reclaimed === 1 ? 'tab' : 'tabs'} cleaned up or deduplicated`
      )
    );
  }

  const savedRow = make('div', 'cfg-row');
  savedRow.append(make('span', 'cfg-label', 'saved data'));
  const savedField = make('div', 'cfg-field');
  const exportSaved = make('button', 'cfg-btn cfg-export-saved', 'export saved data');
  exportSaved.type = 'button';
  exportSaved.addEventListener('click', async () => {
    savedErrors = [];
    const ctx = await currentTabContext();
    if (ctx.incognito) {
      savedErrors = ['saved-data backup is available in regular windows only'];
      renderConfig();
      return;
    }
    const st = getState();
    const storedEpoch = await getStored('readLaterEpoch');
    const payload = buildSavedBackup({ ...st, readLaterEpoch: storedEpoch.readLaterEpoch }, Date.now());
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(`ttytab-saved-${stamp}.json`, `${JSON.stringify(payload, null, 2)}\n`);
    showToast('saved data exported');
  });
  const importSaved = make('button', 'cfg-btn cfg-import-saved', 'import saved data');
  importSaved.type = 'button';
  const savedInput = make('input');
  savedInput.type = 'file';
  savedInput.accept = 'application/json,.json';
  savedInput.hidden = true;
  savedInput.addEventListener('change', async () => {
    const file = savedInput.files && savedInput.files[0];
    savedInput.value = '';
    savedErrors = [];
    if (!file) return;
    const ctx = await currentTabContext();
    if (ctx.incognito) {
      savedErrors = ['saved-data backup is available in regular windows only'];
      renderConfig();
      return;
    }
    if (file.size > SAVED_BACKUP_MAX_BYTES) {
      savedErrors = ['backup file is too large (max 2 MB)'];
      renderConfig();
      return;
    }
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (err) {
      savedErrors = [`invalid JSON: ${err.message}`];
      renderConfig();
      return;
    }
    const validated = validateSavedBackup(parsed, Date.now());
    if (!validated.ok) {
      savedErrors = validated.errors;
      renderConfig();
      return;
    }
    const st = getState();
    const cfg = st.config || defaultConfig();
    const curEpoch = await getStored('readLaterEpoch');
    const merged = mergeSavedBackup(
      {
        namedSessions: st.namedSessions || [],
        swept: st.swept || [],
        savedPages: st.savedPages || [],
        readArchive: st.readArchive || [],
        readLaterEpoch: curEpoch.readLaterEpoch
      },
      validated.data,
      {
        now: Date.now(),
        maxNamed: MAX_NAMED_SESSIONS,
        sweptMax: cfg.sweptMax,
        sweptRetentionDays: cfg.sweptRetentionDays
      }
    );
    const ok = await setStoredChecked({
      namedSessions: merged.next.namedSessions,
      swept: merged.next.swept,
      savedPages: merged.next.savedPages,
      readArchive: merged.next.readArchive,
      ...(merged.next.readLaterEpoch ? { readLaterEpoch: merged.next.readLaterEpoch } : {})
    });
    if (!ok) {
      savedErrors = ["couldn't save imported data"];
      renderConfig();
      return;
    }
    setState({
      namedSessions: merged.next.namedSessions,
      swept: merged.next.swept,
      savedPages: merged.next.savedPages,
      readArchive: merged.next.readArchive
    });
    await refreshContinue();
    const totalAdded =
      merged.added.namedSessions + merged.added.swept + merged.added.savedPages + merged.added.readArchive;
    const rejected = validated.invalid;
    showToast(
      `imported ${totalAdded} ${totalAdded === 1 ? 'entry' : 'entries'}` +
        (rejected ? ` · skipped ${rejected} invalid` : '') +
        (merged.skipped.limit ? ` · ${merged.skipped.limit} over session limit` : '')
    );
    renderConfig();
  });
  importSaved.addEventListener('click', () => savedInput.click());
  savedField.append(exportSaved, importSaved, savedInput);
  savedRow.append(savedField);
  children.push(savedRow);
  children.push(
    make('p', 'cfg-hint', 'saved data backup covers sessions and read later; regular windows only. import merges without overwriting.')
  );
  if (savedErrors.length) children.push(errorBlock(savedErrors));

  for (const session of getState().namedSessions || []) {
    const r = make('div', 'cfg-row cfg-named-session');
    const slotNote = session.pinnedSlot ? ` (Continue slot ${session.pinnedSlot})` : '';
    r.append(make('span', 'cfg-label', `session: ${session.name}${slotNote}`));
    const field = make('div', 'cfg-field');
    const remove = make('button', 'cfg-btn cfg-remove-session', 'remove');
    remove.type = 'button';
    remove.setAttribute('aria-label', `Remove named session ${session.name}`);
    remove.addEventListener('click', async () => {
      await removeNamedSession(session.id);
      renderConfig();
    });
    field.append(remove);
    r.append(field);
    children.push(r);
  }

  const rawRow = make('div', 'cfg-row');
  rawRow.append(make('span', 'cfg-label', 'raw JSON'));
  const rawField = make('div', 'cfg-field');
  const rawBtn = make('button', 'cfg-btn', 'edit raw JSON');
  rawBtn.type = 'button';
  rawBtn.addEventListener('click', () => {
    rawMode = true;
    rawErrors = [];
    importErrors = [];
    rawText = JSON.stringify(getState().config, null, 2);
    renderConfig();
  });
  rawField.append(rawBtn);
  rawRow.append(rawField);
  children.push(rawRow);

  if (rawErrors.length) children.push(errorBlock(rawErrors));
  if (importErrors.length) children.push(errorBlock(importErrors));

  return section('Data', children);
}

function buildRawView() {
  const frag = document.createDocumentFragment();
  const sec = make('section', 'cfg-section');
  sec.append(make('h3', 'cfg-section-title', 'raw JSON'));
  sec.append(make('p', 'cfg-hint', 'the whole config; validated against the schema before saving'));

  const area = make('textarea', 'cfg-textarea');
  area.spellcheck = false;
  area.value = rawText;
  area.setAttribute('aria-label', 'Raw config JSON');
  area.addEventListener('input', () => {
    rawText = area.value;
  });
  sec.append(area);

  if (rawErrors.length) sec.append(errorBlock(rawErrors));

  const buttons = make('div', 'cfg-field');
  buttons.style.marginTop = '12px';
  const applyBtn = make('button', 'cfg-btn is-primary', 'apply JSON');
  applyBtn.type = 'button';
  applyBtn.addEventListener('click', applyRawJson);
  const backBtn = make('button', 'cfg-btn', 'back to settings');
  backBtn.type = 'button';
  backBtn.addEventListener('click', () => {
    rawMode = false;
    rawErrors = [];
    renderConfig();
  });
  buttons.append(applyBtn, backBtn);
  sec.append(buttons);
  frag.append(sec);
  return frag;
}

function applyRawJson() {
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    rawErrors = [`invalid JSON: ${err.message}`];
    renderConfig();
    return;
  }
  const res = validateConfig(parsed);
  if (!res.ok) {
    rawErrors = res.errors;
    renderConfig();
    return;
  }
  rawErrors = [];
  rawText = JSON.stringify(res.config, null, 2);
  applyConfig(res.config);
  renderConfig();
  showToast('config applied');
}

export function renderConfig() {
  const body = document.getElementById('config-body');
  if (!body) return;
  if (rawMode) {
    body.replaceChildren(buildRawView());
    if (rawErrors.length) {
      const area = body.querySelector('textarea');
      if (area) area.focus();
    }
    return;
  }
  const live = getState().config || {};
  const base = defaultConfig();
  const cfg = {
    ...base,
    ...live,
    links: Array.isArray(live.links) && live.links.length ? live.links : base.links,
    customTheme: {
      mode: live.customTheme?.mode === 'light' ? 'light' : 'dark',
      tokens: { ...(live.customTheme?.tokens || {}) }
    }
  };
  const frag = document.createDocumentFragment();
  frag.append(buildGeneralSection(cfg));
  const customSection = buildCustomThemeSection(cfg);
  if (customSection) frag.append(customSection);
  frag.append(buildTabsSection(cfg));
  frag.append(buildLinksSection(cfg));
  frag.append(buildBangsSection(cfg));
  frag.append(buildDataSection());
  body.replaceChildren(frag);
}

export async function resetAllData() {
  try {
    await browser.storage.local.remove(
      allDataStorageKeys([
        'config',
        'reclaimedStats',
        'swept',
        'namedSessions',
        'savedPages',
        'readArchive',
        'readLaterEpoch',
        'ownClosed',
        'continueDismissed',
        'newsCache',
        KEEP_AFTER_OPEN_MIGRATION_KEY
      ])
    );
  } catch {
  }
  clearCache();
  const cfg = defaultConfig();
  await setStored({ config: cfg });
  setState({
    config: cfg,
    reclaimedTabs: 0,
    swept: [],
    namedSessions: [],
    savedPages: [],
    readArchive: [],
    drawerOpen: false,
    drawerMode: 'active',
    continueSlots: [],
    toast: null,
    hintOpens: 1,
    hintDismissed: false
  });
  writeCache({
    ...themeCachePatch(cfg),
    clock12h: false,
    dateFormat: 'terminal',
    links: cfg.links,
    showHints: cfg.showHints,
    uiScale: cfg.uiScale
  });
  importErrors = [];
  rawErrors = [];
  rawMode = false;
  linkDrafts = [];
  savedErrors = [];
  await refreshCounts();
  await refreshContinue();
  refreshPalette();
  renderConfig();
  showToast('reset to defaults');
}

export function openConfigOverlay({ addLink = false, prefill = null } = {}) {
  const dialog = document.getElementById('config-dialog');
  if (!dialog) return;
  rawMode = false;
  rawErrors = [];
  importErrors = [];
  linkDrafts = [];
  renderConfig();
  if (!dialog.open) dialog.showModal();
  if (addLink) addDraft(prefill);
}

export async function initConfig() {
  setAddLinkHandler(() => openConfigOverlay({ addLink: true }));
  registerKey({
    id: 'config',
    key: ',',
    display: ',',
    label: 'Open config',
    group: 'View',
    mode: 'normal',
    run: () => openConfigOverlay()
  });
  registerCommand({
    name: 'config',
    usage: '/config',
    description: 'Open settings',
    run: () => openConfigOverlay()
  });
  registerCommand({
    name: 'theme',
    usage: '/theme <name>',
    description: 'Switch theme; pick a palette or type /theme <name>',
    takesArg: true,
    build: (arg) => {
      const current = getState().config?.theme || 'auto';
      const q = String(arg ?? '').trim().toLowerCase();
      const ids = THEME_CHOICES.filter(
        (id) => !q || id.startsWith(q) || themeLabel(id).toLowerCase().includes(q)
      );
      if (!ids.length) {
        return [{ tag: 'cmd', title: 'no matching theme', note: THEME_CHOICES.join(' '), positions: [], kind: 'info', payload: {} }];
      }
      return ids.map((id) => ({
        tag: 'cmd',
        title: id === 'auto' ? '/theme auto' : `/theme ${id}`,
        note: (id === 'auto' ? 'auto (follow system)' : themeLabel(id)) + (current === id ? ' \u00b7 current' : ''),
        positions: [],
        kind: 'run',
        payload: { name: 'theme', arg: id }
      }));
    },
    run: (arg) => {
      applyThemeCommand(arg);
    }
  });
  registerKey({
    id: 'cmd-config',
    display: '/config',
    label: 'Open settings',
    group: 'Slash commands',
    mode: 'command'
  });
  registerKey({
    id: 'cmd-theme',
    display: '/theme',
    label: 'Switch theme (palette list, or /theme <name>)',
    group: 'Slash commands',
    mode: 'command'
  });
  registerCommand({
    name: 'link',
    usage: '/link',
    description: 'Open the quick-link editor for the highlighted tab',
    run: async () => {
      const st = getState();
      const current = st.rows[st.selected];
      const row = current && current.kind === 'tab' ? current : getLastHighlightedRow();
      if (!row || row.kind !== 'tab' || !row.payload || !row.payload.url) {
        showToast('select an open tab first');
        return;
      }
      const url = row.payload.url;
      let title = '';
      try {
        const tab = await browser.tabs.get(row.payload.id);
        title = String((tab && tab.title) || '').trim();
      } catch {
        title = String(row.payload.title || '').trim();
      }
      if (!title) {
        try {
          title = new URL(url).hostname.replace(/^www\./, '');
        } catch {
          title = '';
        }
      }
      if (!title) title = url;
      const name = title.slice(0, 24);
      const hotkey = suggestHotkey(name, currentLinks(), null);
      openConfigOverlay({ addLink: true, prefill: { name, url, hotkey } });
    }
  });
  registerKey({
    id: 'cmd-link',
    display: '/link',
    label: 'Open the quick-link editor for the highlighted tab',
    group: 'Slash commands',
    mode: 'command'
  });

  const dialog = document.getElementById('config-dialog');
  if (dialog) {
    dialog.addEventListener('close', () => {
      rawMode = false;
      rawErrors = [];
      importErrors = [];
      savedErrors = [];
      linkDrafts = [];
    });
  }

  const stored = await getStored('config');
  let cfg = stored.config ? coerceConfig(stored.config) : defaultConfig();
  if (!stored.config) {
    await setStored({ config: cfg });
  } else if (JSON.stringify(stored.config) !== JSON.stringify(cfg)) {
    // v3 migration: persist the cleaned config (no news/containers/container).
    await setStored({ config: cfg });
  }
  try {
    await browser.storage.local.remove('newsCache');
  } catch {
    // legacy news cache cleanup is best effort
  }
  // The Today note feature was removed; drop its stored keys (including the
  // private-window variants) once so old profiles do not keep dead data.
  try {
    await browser.storage.local.remove([
      'today',
      'todayDay',
      'todayHistory',
      'priv:today',
      'priv:todayDay',
      'priv:todayHistory'
    ]);
  } catch {
  }
  try {
    const migration = await browser.storage.local.get(KEEP_AFTER_OPEN_MIGRATION_KEY);
    if (!migration[KEEP_AFTER_OPEN_MIGRATION_KEY]) {
      const next = applyKeepAfterOpeningDefault(cfg, false);
      await browser.storage.local.set({ [KEEP_AFTER_OPEN_MIGRATION_KEY]: true, config: next });
      cfg = next;
    }
  } catch {
  }
  setState({ config: cfg });
  writeCache({
    ...themeCachePatch(cfg, prefersDarkScheme(), getState().firefoxTheme),
    clock12h: cfg.clock12h,
    dateFormat: cfg.dateFormat,
    links: cfg.links,
    showHints: cfg.showHints,
    uiScale: cfg.uiScale
  });
}
