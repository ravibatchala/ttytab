import { subscribe, setState, getState } from './state.js';
import { clickRow } from './palette.js';
import { enterInsert } from './focus.js';
import { openConfigOverlay, renderConfig } from './config.js';
import {
  restoreSlot,
  dismissContinueSlot,
  relativeTime,
  removeNamedSession,
  restoreNamedSession,
  renameNamedSession,
  setNamedPin,
  CONTINUE_SLOTS,
  confirmParkFlow,
  cancelParkFlow,
  parkToggleTab,
  parkToggleSite,
  parkSelectAll,
  parkSetFilter,
  previewParkSelection,
  parkFilteredTabs,
  parkSelectedCount,
  openNamedSessionTab,
  openParkPicker,
  restoreSwept
} from './sessions.js';
import { undoLast } from './undo.js';
import { sweepStale, debtFooterParts } from './tabdebt.js';
import { openLink, requestAddLink, quickLinkParts } from './links.js';
import { registerKey, openKeysOverlay, runLeaderAction, dismissWelcome } from './keys.js';
import { getStored, setStored, writeCache, hintRowVisible, markParkTipDismissed } from './storage.js';
import {
  savedSummary,
  toggleDrawer,
  removeArchived,
  keepReadLater,
  dropReadLater,
  keepDueItems,
  dropDueItems,
  snoozeReadLater,
  touchReadLater,
  openReadLaterItem,
  openSweptTab,
  snoozePresets,
  formatWake,
  readLaterStatus,
  isActivelySnoozed,
  dueReadLaterItems,
  reviewDaysFor,
  openArchived,
  restoreArchived
} from './readlater.js';
import { APP_NAME } from './brand.js';
import { slashCompletion } from './parse.js';
import { resolveTheme, TOKEN_KEYS, normalizeThemeChoice, themeCachePatch } from './themes.js';

const els = {};
let lastContinueSig = '';

const PILLS = {
  urlbar: 'ADDRESS BAR \u00b7 esc',
  normal: 'SHORTCUTS',
  insert: 'TYPING'
};

const PILL_TITLES = {
  urlbar: 'Focus is in the address bar. Press Esc to use ttytab shortcuts.',
  normal: 'Shortcuts are active. Press / to search.',
  insert: 'Typing in the prompt.'
};

const PLACEHOLDERS = {
  urlbar: 'address bar focused \u00b7 press Esc for shortcuts',
  normal: 'Search, or press a link key',
  insert: 'search tabs, bookmarks and history, or type /'
};

const prefersDark = () =>
  typeof matchMedia === 'function' ? !matchMedia('(prefers-color-scheme: light)').matches : true;

// Paint a resolved palette as inline custom properties. Setting them on the
// root before first paint is what keeps theme switches and reloads flash-free.
export function applyTokens(resolved) {
  const root = document.documentElement;
  if (!resolved || !resolved.tokens) return;
  for (const key of TOKEN_KEYS) {
    const value = resolved.tokens[key];
    if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) {
      root.style.setProperty(`--${key}`, value);
    }
  }
  const mode = resolved.mode === 'light' ? 'light' : 'dark';
  root.dataset.theme = mode;
  root.style.colorScheme = mode;
}

// Accepts a theme choice from config (auto, a built-in id or custom), or a
// pre-resolved palette from the synchronous cache. Legacy v1 dark/light values
// still resolve to the default themes.
export function applyUiScale(scale) {
  const value = scale === 'compact' || scale === 'wide' ? scale : 'normal';
  if (document.documentElement.dataset.uiScale !== value) {
    document.documentElement.dataset.uiScale = value;
  }
}

export function applyTheme(theme, custom = null, firefoxTheme = null) {
  const resolved =
    theme && typeof theme === 'object' && theme.tokens
      ? theme
      : resolveTheme(theme || 'auto', { custom, prefersDark: prefersDark(), firefoxTheme });
  applyTokens(resolved);
  return resolved;
}

// --- follow Firefox theme -------------------------------------------------

let lastThemeChoice;
let firefoxFetchSeq = 0;

// Read the current Firefox theme, apply its tokens and refresh the render
// cache so the next open paints from cache before this async call resolves.
export async function refreshFirefoxTheme() {
  if (typeof browser === 'undefined' || !browser.theme || typeof browser.theme.getCurrent !== 'function') return null;
  const seq = ++firefoxFetchSeq;
  let current = {};
  try {
    current = (await browser.theme.getCurrent()) || {};
  } catch {
    current = {};
  }
  if (seq !== firefoxFetchSeq) return current;
  setState({ firefoxTheme: current });
  const st = getState();
  if (st.config) {
    writeCache({
      ...themeCachePatch(st.config, prefersDark(), current),
      clock12h: st.config.clock12h,
      links: st.config.links
    });
  }
  const dialog = document.getElementById('config-dialog');
  if (dialog && dialog.open) renderConfig();
  return current;
}

function syncFirefoxTheme(state) {
  const choice = normalizeThemeChoice(state.config?.theme);
  if (choice === lastThemeChoice) return;
  lastThemeChoice = choice;
  if (choice === 'firefox') refreshFirefoxTheme();
}

const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function formatDate(now) {
  return `${WEEKDAYS[now.getDay()]} ${MONTHS[now.getMonth()]} ${now.getDate()}`;
}

export function formatClock(now, clock12h) {
  const minutes = String(now.getMinutes()).padStart(2, '0');
  if (!clock12h) {
    return `${String(now.getHours()).padStart(2, '0')}:${minutes}`;
  }
  const hours = now.getHours() % 12 || 12;
  return `${hours}:${minutes} ${now.getHours() < 12 ? 'am' : 'pm'}`;
}

let clockMode12 = false;

function paintClock() {
  const now = new Date();
  if (els.date) els.date.textContent = formatDate(now);
  if (els.clock) els.clock.textContent = formatClock(now, clockMode12);
}

function scheduleClock() {
  paintClock();
  const delay = 60000 - (Date.now() % 60000) + 25;
  setTimeout(() => scheduleClock(), delay);
}

function cacheElements() {
  els.brandName = document.querySelector('.brand-name');
  els.pill = document.getElementById('mode-pill');
  els.prompt = document.getElementById('prompt');
  els.promptKeycap = document.getElementById('prompt-keycap');
  els.date = document.getElementById('date');
  els.clock = document.getElementById('clock');
  els.hints = document.getElementById('hints');
  els.palette = document.getElementById('palette');
  els.paletteLabel = document.getElementById('palette-label');
  els.paletteMeta = document.getElementById('palette-meta');
  els.rows = document.getElementById('palette-rows');
  els.paletteFoot = document.getElementById('palette-foot');
  els.toast = document.getElementById('toast');
  els.continueBody = document.getElementById('continue-body');
  els.continueHelper = document.getElementById('continue-helper');
  els.continueNote = document.getElementById('continue-note');
  els.continueSection = document.querySelector('.continue');
  els.linksSection = document.querySelector('.links');
  els.todayNote = document.getElementById('today-note');
  els.footStatus = document.getElementById('foot-status');
  els.footPageActions = document.getElementById('foot-page-actions');
  els.footSystemActions = document.getElementById('foot-system-actions');
  els.links = document.getElementById('links');
  els.addLink = document.getElementById('add-link');
  els.drawer = document.getElementById('drawer');
  els.parkDialog = document.getElementById('park-dialog');
  els.leaderMenu = document.getElementById('leader-menu');
  els.welcomeCard = document.getElementById('welcome-card');
  els.welcomeGot = document.getElementById('welcome-got');
  els.parkTip = document.getElementById('park-tip');
  els.parkTipAction = document.getElementById('park-tip-action');
  els.parkTipClose = document.getElementById('park-tip-close');
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function keycap(text) {
  const kbd = document.createElement('kbd');
  kbd.className = 'keycap';
  kbd.textContent = text;
  return kbd;
}

function renderContinue(state) {
  const body = els.continueBody;
  if (!body) return;
  const slots = state.continueSlots || [];
  const pinned = (state.namedSessions || []).some((s) => s && s.pinnedSlot);
  const sig = JSON.stringify([
    slots.map((s) => [s.kind, s.slot || '', s.pinnedSlot || '', s.title, s.meta, s.action, s.sessionId || s.id || '', s.tag || '']),
    state.firstRunHint,
    pinned
  ]);
  if (sig === lastContinueSig) return;
  lastContinueSig = sig;

  if (els.continueNote) els.continueNote.hidden = !pinned;
  if (els.continueHelper) els.continueHelper.hidden = !slots.length;
  const frag = document.createDocumentFragment();

  if (!slots.length) {
    frag.append(make('p', 'empty-line', 'Parked tabs and closed windows appear here.'));
    const parkAction = make('button', 'empty-action', 'park tabs');
    parkAction.type = 'button';
    parkAction.addEventListener('click', () => openParkPicker());
    frag.append(parkAction);
    body.replaceChildren(frag);
    return;
  }

  const list = make('div', 'slots');
  slots.forEach((slot, index) => {
    const slotNo = Number.isInteger(slot.slot) ? slot.slot : index + 1;
    const pinned = slot.kind === 'named' && slot.pinnedSlot ? slot.pinnedSlot : 0;
    const row = make('div', 'slot-row');
    row.dataset.slot = String(slotNo);
    const btn = make('button', 'slot');
    btn.type = 'button';
    btn.dataset.slot = String(slotNo);
    btn.title = slot.title;
    btn.setAttribute(
      'aria-label',
      `Restore ${slot.title}, ${slot.meta}, key ${slotNo}${pinned ? `, pinned slot ${pinned}` : ''}`
    );
    btn.append(keycap(String(slotNo)));
    const tag = slot.tag || (slot.kind === 'closed' ? 'closed' : slot.kind === 'swept' ? 'cleaned' : slot.kind === 'snoozed' ? 'snoozed' : 'parked');
    btn.append(make('span', 'slot-tag', tag), make('span', 'slot-title', slot.title));
    if (pinned) {
      const pin = make('span', 'pin-dot');
      pin.setAttribute('aria-hidden', 'true');
      pin.title = `pinned slot ${pinned}`;
      btn.append(pin);
    }
    btn.append(make('span', 'slot-gap'), make('span', 'slot-meta', slot.meta));
    btn.addEventListener('click', () => restoreSlot(slotNo - 1));
    const dismiss = make('button', 'slot-dismiss', '\u00d7');
    dismiss.type = 'button';
    dismiss.title = `remove ${slot.title} from Continue`;
    dismiss.setAttribute('aria-label', `Remove ${slot.title} from Continue`);
    dismiss.addEventListener('click', () => dismissContinueSlot(slotNo - 1));
    row.append(btn, dismiss);
    list.append(row);
  });
  frag.append(list);
  body.replaceChildren(frag);
}

function appendHighlighted(parent, text, positions) {
  if (!positions || !positions.length) {
    parent.textContent = text;
    return;
  }
  const set = new Set(positions);
  let buffer = '';
  let bufferMatched = false;
  const flush = () => {
    if (!buffer) return;
    if (bufferMatched) {
      const span = document.createElement('span');
      span.className = 'match';
      span.textContent = buffer;
      parent.append(span);
    } else {
      parent.append(document.createTextNode(buffer));
    }
    buffer = '';
  };
  for (let i = 0; i < text.length; i++) {
    const matched = set.has(i);
    if (buffer && matched !== bufferMatched) flush();
    bufferMatched = matched;
    buffer += text[i];
  }
  flush();
}

function renderPalette(state) {
  const open = Boolean(state.paletteOpen);
  if (els.palette) els.palette.hidden = !open;
  if (!els.palette || !els.rows) return;

  if (!open) {
    els.rows.replaceChildren();
    if (els.paletteFoot) els.paletteFoot.replaceChildren();
    if (els.paletteLabel) els.paletteLabel.textContent = '';
    if (els.paletteMeta) els.paletteMeta.textContent = '';
    if (els.prompt) els.prompt.removeAttribute('aria-activedescendant');
    return;
  }

  const raw = String(state.query ?? '').trim();
  const slash = raw.startsWith('/');
  if (els.paletteLabel) els.paletteLabel.textContent = state.rowsLabel || (slash ? 'commands' : 'results');
  if (els.paletteMeta) {
    els.paletteMeta.textContent = state.rowsLabel
      ? 'tabs'
      : slash
        ? 'slash commands'
        : 'tabs \u00b7 bookmarks \u00b7 history \u00b7 web';
  }

  const frag = document.createDocumentFragment();
  state.rows.forEach((row, index) => {
    const li = document.createElement('li');
    li.className = 'prow';
    li.id = `prow-${index}`;
    li.setAttribute('role', 'option');
    li.setAttribute('aria-selected', index === state.selected ? 'true' : 'false');

    const tag = document.createElement('span');
    tag.className = 'ptag';
    tag.textContent = row.tag;
    li.append(tag);

    if (row.dot) {
      const dot = document.createElement('span');
      dot.className = 'pdot';
      dot.style.setProperty('--dot-color', row.dot.color);
      dot.setAttribute('aria-hidden', 'true');
      li.append(dot);
    }

    const title = document.createElement('span');
    title.className = 'ptitle';
    appendHighlighted(title, row.title, row.positions);
    li.append(title);

    if (row.note) {
      const note = document.createElement('span');
      note.className = 'pnote';
      note.textContent = row.note;
      li.append(note);
    }

    frag.append(li);
  });
  els.rows.replaceChildren(frag);
  const selectedRow = els.rows.children[state.selected];
  if (selectedRow) {
    const listRect = els.rows.getBoundingClientRect();
    const rowRect = selectedRow.getBoundingClientRect();
    if (rowRect.top < listRect.top) els.rows.scrollTop -= listRect.top - rowRect.top;
    else if (rowRect.bottom > listRect.bottom) els.rows.scrollTop += rowRect.bottom - listRect.bottom;
  }

  if (els.paletteFoot) {
    const foot = document.createDocumentFragment();
    const addHint = (keys, label) => {
      const hint = make('span', 'hint');
      hint.append(make('kbd', 'minik', keys), document.createTextNode(label));
      foot.append(hint);
    };
    addHint('\u2191\u2193', 'move');
    addHint('\u23ce', 'open');
    addHint('shift \u23ce', 'new tab');
    if (slashCompletion(state.query, state.rows[state.selected])) addHint('tab', 'complete');
    addHint('esc', 'leave');
    const count = state.rows.length;
    foot.append(make('span', 'count', `${count} ${count === 1 ? 'result' : 'results'}`));
    els.paletteFoot.replaceChildren(foot);
  }
  if (els.prompt && state.rows.length) {
    els.prompt.setAttribute('aria-activedescendant', `prow-${state.selected}`);
  } else if (els.prompt) {
    els.prompt.removeAttribute('aria-activedescendant');
  }
}

let lastLinksSig = '';
function renderLinks(state) {
  if (!els.links) return;
  const links = state.config?.links || [];
  const openIds = new Set(state.openLinkIds || []);
  const sig = JSON.stringify([
    links.map((l) => [l.id, l.name, l.url, l.hotkey, l.whenOpen || 'jump']),
    [...openIds]
  ]);
  if (sig === lastLinksSig) return;
  lastLinksSig = sig;

  const frag = document.createDocumentFragment();
  for (const link of links) {
    const btn = make('button', 'ql');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Open ${link.name} (${link.url}), key ${link.hotkey}`);
    btn.title = link.url;
    for (const part of quickLinkParts(link)) {
      if (part.className === 'ql-key') btn.append(make('kbd', 'keycap ql-key', part.text));
      else btn.append(make('span', part.className, part.text));
    }
    if ((link.whenOpen || 'jump') !== 'new' && openIds.has(link.id)) {
      const dot = make('span', 'ql-open-dot');
      dot.setAttribute('aria-hidden', 'true');
      btn.append(dot);
    }
    btn.addEventListener('click', (event) => {
      if (event.altKey) {
        openLink(link, { background: true });
        return;
      }
      openLink(link, { forceFresh: event.shiftKey });
    });
    btn.addEventListener('auxclick', (event) => {
      if (event.button === 1) {
        event.preventDefault();
        openLink(link, { background: true });
      }
    });
    frag.append(btn);
  }
  els.links.replaceChildren(frag);
}

// --- today note -----------------------------------------------------------

let lastTodaySig = '';

export function startTodayEdit() {
  if (getState().todayEditing) return;
  setState({ todayEditing: true });
}

async function saveToday(value) {
  const today = String(value ?? '').slice(0, 80).trim();
  setState({ today, todayEditing: false });
  await setStored({ today });
  writeCache({ today });
}

function cancelTodayEdit() {
  setState({ todayEditing: false });
}

function resizeTodayInput(input) {
  input.style.height = 'auto';
  input.style.height = `${input.scrollHeight + 2}px`;
}

function buildTodayInput(state) {
  const input = document.createElement('textarea');
  input.className = 'today-input';
  input.rows = 1;
  input.maxLength = 80;
  input.value = state.today || '';
  input.placeholder = 'today';
  input.setAttribute('aria-label', 'Edit today');
  let done = false;
  input.addEventListener('input', () => resizeTodayInput(input));
  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      done = true;
      saveToday(input.value);
      input.blur();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      done = true;
      cancelTodayEdit();
    }
  });
  input.addEventListener('blur', () => {
    if (!done) {
      done = true;
      saveToday(input.value);
    }
  });
  return input;
}

export async function initToday() {
  registerKey({
    id: 'today',
    key: 't',
    display: 'space t',
    label: 'Edit today',
    group: 'Today',
    mode: 'leader',
    run: () => startTodayEdit()
  });
  const stored = await getStored('today');
  if (typeof stored.today === 'string' && stored.today !== getState().today) {
    const today = stored.today.slice(0, 80);
    setState({ today });
    writeCache({ today });
  }
}

function renderToday(state) {
  const host = els.todayNote;
  if (!host) return;
  const sig = JSON.stringify([state.today || '', Boolean(state.todayEditing)]);
  if (sig === lastTodaySig) return;
  lastTodaySig = sig;

  if (state.todayEditing) {
    const editor = make('div', 'today-editor');
    const input = buildTodayInput(state);
    const k = keycap('t');
    k.classList.add('today-key');
    k.setAttribute('aria-hidden', 'true');
    editor.append(input, k);
    host.replaceChildren(editor);
    resizeTodayInput(input);
    input.focus();
    input.select();
    return;
  }

  const value = String(state.today || '');
  const btn = make('button', `today-note-btn${value ? '' : ' is-empty'}`);
  btn.type = 'button';
  btn.title = value ? `Edit today: ${value}` : 'Set today';
  btn.setAttribute('aria-label', value ? `Edit today: ${value}` : 'Set today, press Space then T');
  if (value) btn.append(make('span', 'today-value', value));
  else btn.append(make('span', 'today-placeholder', 'today'));
  const k = keycap('t');
  k.classList.add('today-key');
  k.setAttribute('aria-hidden', 'true');
  btn.append(k);
  btn.addEventListener('click', () => startTodayEdit());
  host.replaceChildren(btn);
}

let lastFootSig = '';

function footButton({ label, key, ariaLabel, title, className = '', due = '', onClick }) {
  const btn = make('button', `keybtn${className ? ` ${className}` : ''}`);
  btn.type = 'button';
  btn.setAttribute('aria-label', ariaLabel);
  btn.title = title || ariaLabel;
  const text = make('span', 'foot-label');
  text.append(make('span', 'keytext', label));
  if (due) text.append(make('span', 'foot-due', due));
  const k = keycap(key);
  k.setAttribute('aria-hidden', 'true');
  btn.append(text, k);
  btn.addEventListener('click', onClick);
  return btn;
}

function renderFooter(state) {
  if (!els.footStatus || !els.footPageActions || !els.footSystemActions) return;
  const c = state.counts || { tabs: 0, stale: 0, dupes: 0 };
  const savedInfo = savedSummary(state);
  const savedCount = savedInfo.count;
  const due = savedInfo.due;
  const hasContinue = (state.continueSlots || []).length > 0;
  const sig = JSON.stringify([c.tabs, c.stale, c.dupes, savedCount, due, hasContinue]);
  if (sig === lastFootSig) return;
  lastFootSig = sig;

  // One status line: always the tab count, plus only the work that needs doing.
  const status = document.createDocumentFragment();
  const stats = make('div', 'foot-stats');
  stats.append(
    make(
      'span',
      `stat-tabs${c.tabs > 0 ? '' : ' is-zero'}`,
      `${c.tabs} ${c.tabs === 1 ? 'tab' : 'tabs'}`
    )
  );
  for (const part of debtFooterParts(c)) {
    const cls = part.key === 'stale' ? 'stat-stale' : 'stat-dupes';
    stats.append(make('span', cls, `${part.value} ${part.label}`));
  }
  status.append(stats, make('span', 'foot-legend', 'press Space, then the letter'));
  els.footStatus.replaceChildren(status);

  // Page actions. Park belongs to the footer only while Continue has rows;
  // the empty Continue state carries its own clickable "park tabs" button.
  const pageActions = document.createDocumentFragment();
  if (hasContinue) {
    pageActions.append(
      footButton({
        label: 'park',
        key: 'p',
        ariaLabel: 'Park tabs, press Space then P',
        title: 'Park tabs, press Space then P',
        className: 'park-btn',
        onClick: () => openParkPicker()
      })
    );
  }
  pageActions.append(
    footButton({
      label: 'clean up',
      key: 'c',
      ariaLabel: 'Clean up old tabs, press Space then C',
      title: 'Clean up old tabs, press Space then C',
      className: 'cleanup-btn',
      onClick: () => sweepStale()
    })
  );
  els.footPageActions.replaceChildren(pageActions);

  // Saved, config and keys. Config/comma and keys/? are single keys, not
  // Space chords, so their labels name those keys directly.
  const systemActions = document.createDocumentFragment();
  systemActions.append(
    footButton({
      label: `saved (${savedCount})`,
      key: 's',
      due: due > 0 ? `${due} due` : '',
      ariaLabel: `Toggle saved, press Space then S, ${savedCount} ${savedCount === 1 ? 'entry' : 'entries'}${due ? `, ${due} due` : ''}`,
      title: due > 0 ? `Saved library: ${due} due` : 'Saved library',
      className: 'saved-btn',
      onClick: () => toggleDrawer()
    })
  );
  systemActions.append(
    footButton({
      label: 'config',
      key: ',',
      ariaLabel: 'Open config, key comma',
      title: 'Open config, key comma',
      className: 'config-btn',
      onClick: () => openConfigOverlay()
    })
  );
  systemActions.append(
    footButton({
      label: 'keys',
      key: '?',
      ariaLabel: 'Show keys, key question mark',
      title: 'Show keys, key question mark',
      className: 'keys-btn',
      onClick: () => openKeysOverlay()
    })
  );
  els.footSystemActions.replaceChildren(systemActions);
}

// --- saved drawer (sessions + read later) ---------------------------------

let drawerSig = '';
let editingSessionId = null;
const expandedSwept = new Set();
const expandedNamed = new Set();

function drawerStatusLine(kind, item, now, reviewDays) {
  const st = readLaterStatus(item, now, reviewDays);
  if (st.status === 'snoozed') return { status: st.status, text: `snoozed \u00b7 until ${formatWake(st.until, now)}`, cls: 'drawer-sub is-snoozed' };
  if (st.status === 'due') return { status: st.status, text: 'due \u00b7 review', cls: 'drawer-sub is-due' };
  const saved = kind === 'page' ? relativeTime(item.savedAt, now) : '';
  return { status: 'fresh', text: saved, cls: 'drawer-sub' };
}

function itemActionButton(text, cls, label, onClick, title) {
  const b = make('button', cls, text);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  if (title) b.title = title;
  b.addEventListener('click', onClick);
  return b;
}

// Due items get keep and drop; fresh items only need a way to drop. Every
// item also offers the three local-time snooze presets.
function appendLifecycleActions(row, kind, item, status, now) {
  const titleText = kind === 'page' ? item.title || item.url : `cleaned up session ${item.id}`;
  const actions = make('div', 'drawer-actions');
  if (status === 'due') {
    actions.append(
      itemActionButton('keep', 'drawer-act drawer-keep', `Keep ${titleText}, key k`, () => keepReadLater(kind, item.id), 'keep for another review period (k)'),
      itemActionButton('drop', 'drawer-remove', `Drop ${titleText} from read later, key x`, () => dropReadLater(kind, item.id), 'drop with undo (x)')
    );
  } else {
    actions.append(
      itemActionButton('remove', 'drawer-remove', `Drop ${titleText} from read later`, () => dropReadLater(kind, item.id), 'drop from read later')
    );
  }
  const snooze = make('span', 'drawer-snooze');
  snooze.append(make('span', 'drawer-snooze-label', 'snooze'));
  for (const preset of snoozePresets(now)) {
    const isDefault = preset.id === 'tomorrow';
    snooze.append(
      itemActionButton(
        preset.label,
        'drawer-act drawer-snooze',
        `Snooze ${titleText} until ${preset.label}${isDefault ? ', key z' : ''}`,
        () => snoozeReadLater(kind, item.id, preset.id),
        `snooze until ${preset.label}${isDefault ? ' (z)' : ''}`
      )
    );
  }
  actions.append(snooze);
  row.append(actions);
}

let drawerRenderedMode = 'active';

function renderDrawer(state) {
  if (!els.drawer) return;
  const wasOpen = !els.drawer.hidden;
  els.drawer.hidden = !state.drawerOpen;
  if (!state.drawerOpen) return;

  const archive = state.readArchive || [];
  const mode = state.drawerMode === 'archive' ? 'archive' : 'active';
  const now = Date.now();
  const swept = (state.swept || []).filter(Boolean);
  const allSavedPages = (state.savedPages || []).filter(Boolean);
  const snoozedPages = allSavedPages.filter((p) => isActivelySnoozed(p, now));
  const saved = allSavedPages.filter((p) => !isActivelySnoozed(p, now));
  const named = [...(state.namedSessions || [])].sort(
    (a, b) => (a.pinnedSlot || 99) - (b.pinnedSlot || 99) || (b.createdAt || 0) - (a.createdAt || 0)
  );
  const readLaterRows = saved.length;
  const sig = JSON.stringify([
    mode,
    (state.swept || []).map((s) => [s.id, s.title || '', s.createdAt, s.savedAt, s.lastTouchedAt, s.snoozedUntil, s.tabs.length]),
    (state.savedPages || []).map((p) => [p.id, p.url, p.title, p.savedAt, p.lastTouchedAt, p.snoozedUntil]),
    named.map((n) => [n.id, n.name, n.origin, n.createdAt, n.tabs.length, n.pinnedSlot || 0]),
    archive.map((a) => [a.id, a.kind, a.archivedAt, a.url || '', a.tabs ? a.tabs.length : 0]),
    editingSessionId,
    [...expandedSwept],
    [...expandedNamed],
    reviewDaysFor(state.config),
    Math.floor(now / 60000)
  ]);
  const prevBody = els.drawer.querySelector('.drawer-body');
  if (sig === drawerSig) {
    if (!wasOpen && prevBody) prevBody.scrollTop = 0;
    return;
  }
  const keepScroll = wasOpen && drawerRenderedMode === mode && prevBody ? prevBody.scrollTop : 0;
  drawerSig = sig;

  const frag = document.createDocumentFragment();
  let renameInput = null;
  const head = make('div', 'drawer-head');
  head.append(make('h2', 'drawer-title', mode === 'archive' ? 'saved \u00b7 read later archive' : 'saved'));
  const headActions = make('div', 'drawer-head-actions');
  if (mode === 'archive') {
    const back = make('button', 'drawer-mode', 'back');
    back.type = 'button';
    back.setAttribute('aria-label', 'Back to saved');
    back.addEventListener('click', () => {
      setState({ drawerMode: 'active' });
    });
    headActions.append(back);
  } else if (archive.length) {
    const arch = make('button', 'drawer-mode', `read later archive (${archive.length})`);
    arch.type = 'button';
    arch.setAttribute(
      'aria-label',
      `Show read later archive, ${archive.length} ${archive.length === 1 ? 'item' : 'items'}`
    );
    arch.addEventListener('click', () => {
      setState({ drawerMode: 'archive' });
    });
    headActions.append(arch);
  }
  const close = make('button', 'drawer-close', 'esc');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close saved');
  close.addEventListener('click', () => toggleDrawer(false));
  headActions.append(close);
  head.append(headActions);
  frag.append(head);

  const body = make('div', 'drawer-body');
  let dueBlock = null;

  if (mode === 'archive') {
    if (!archive.length) {
      body.append(make('p', 'empty-line', 'archive is empty'));
      body.append(make('p', 'empty-line', 'old read-later pages appear here after review'));
    } else {
      const group = make('section', 'drawer-group');
      group.append(make('h3', 'drawer-group-title', `archived (${archive.length})`));
      for (const entry of archive) {
        const isSwept = entry.kind === 'swept';
        const n = isSwept && Array.isArray(entry.tabs) ? entry.tabs.length : 0;
        const label = isSwept ? `cleaned up \u00b7 ${n} ${n === 1 ? 'tab' : 'tabs'}` : entry.title || entry.url;
        const row = make('div', 'drawer-item drawer-archived');
        row.dataset.itemKind = 'archive';
        row.dataset.itemId = entry.id;
        const name = isSwept
          ? make('span', 'drawer-open drawer-static', label)
          : make('button', 'drawer-open', label);
        if (!isSwept) {
          name.type = 'button';
          name.title = entry.url;
          name.setAttribute('aria-label', `Open archived page ${label}`);
          name.addEventListener('click', () => openArchived(entry.id));
        } else {
          name.title = `${n} ${n === 1 ? 'tab' : 'tabs'} from a cleaned up session`;
        }
        const sub = make('span', 'drawer-sub', `archived ${relativeTime(entry.archivedAt, now)}`);
        const restore = make('button', 'drawer-act drawer-restore-archived', 'restore');
        restore.type = 'button';
        restore.setAttribute('aria-label', `Restore ${label} from the archive`);
        restore.addEventListener('click', () => restoreArchived(entry.id));
        const remove = make('button', 'drawer-remove', 'remove');
        remove.type = 'button';
        remove.setAttribute('aria-label', `Remove ${label} from the archive`);
        remove.addEventListener('click', () => removeArchived(entry.id));
        row.append(name, sub, restore, remove);
        group.append(row);
      }
      body.append(group);
    }
  } else {
    const reviewDays = reviewDaysFor(state.config);
    const due = dueReadLaterItems(state.savedPages || [], state.swept || [], now, reviewDays);
    if (readLaterRows > 0) {
      dueBlock = make('div', 'drawer-due');
      if (due.length) {
        const n = due.length;
        dueBlock.append(
          make('span', 'drawer-sub drawer-due-line', `${n} ${n === 1 ? 'item is' : 'items are'} older than ${reviewDays} days`)
        );
        const keepAll = make('button', 'drawer-act drawer-due-btn', `keep ${reviewDays} more days`);
        keepAll.type = 'button';
        keepAll.setAttribute('aria-label', `Keep due items for ${reviewDays} more days`);
        keepAll.addEventListener('click', () => keepDueItems());
        const dropAll = make('button', 'drawer-act drawer-due-btn', 'drop due items');
        dropAll.type = 'button';
        dropAll.setAttribute('aria-label', 'Drop all due items, undo with u');
        dropAll.addEventListener('click', () => dropDueItems());
        dueBlock.append(keepAll, dropAll);
      } else {
        dueBlock.append(make('span', 'drawer-sub drawer-due-none', 'read later \u00b7 nothing due'));
      }
    }

    if (!swept.length && !saved.length && !named.length && !snoozedPages.length) {
      body.append(make('p', 'empty-line', 'nothing saved yet'));
      body.append(make('p', 'empty-line', 'parked sessions and read-later pages appear here'));
      body.append(make('p', 'empty-line', 'press space p to park tabs \u00b7 /read <url> saves a page'));
      const parkEmpty = make('button', 'empty-action', 'park tabs');
      parkEmpty.type = 'button';
      parkEmpty.addEventListener('click', () => openParkPicker());
      body.append(parkEmpty);
    } else {
      if (named.length) {
        const group = make('section', 'drawer-group');
        group.append(make('h3', 'drawer-group-title', `sessions (${named.length})`));
        for (const session of named) {
          const n = Array.isArray(session.tabs) ? session.tabs.length : 0;
          const row = make('div', 'drawer-item');
          row.dataset.itemKind = 'namedSession';
          row.dataset.itemId = session.id;
          const origin =
            session.origin === 'park'
              ? session.lastRestoredAt
                ? 'parked (reopened)'
                : 'parked (closed)'
              : 'saved (kept open)';
          const sub = make(
            'span',
            'drawer-sub',
            `${n} ${n === 1 ? 'tab' : 'tabs'} \u00b7 ${relativeTime(session.createdAt, now)} \u00b7 ${origin}${session.pinnedSlot ? ` \u00b7 pinned slot ${session.pinnedSlot}` : ''}`
          );
          const slotControls = make('span', 'drawer-pin');
          slotControls.append(make('span', 'drawer-pin-label', 'pin'));
          for (const slotNo of CONTINUE_SLOTS) {
            const active = session.pinnedSlot === slotNo;
            const slotBtn = make('button', `drawer-slot${active ? ' is-active' : ''}`, String(slotNo));
            slotBtn.type = 'button';
            slotBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
            slotBtn.setAttribute(
              'aria-label',
              active
                ? `Unpin named session ${session.name} from Continue slot ${slotNo}`
                : `Pin named session ${session.name} to Continue slot ${slotNo}`
            );
            slotBtn.title = active ? `unpin from Continue slot ${slotNo}` : `pin to Continue slot ${slotNo}`;
            slotBtn.addEventListener('click', () => setNamedPin(session.id, active ? 0 : slotNo));
            slotControls.append(slotBtn);
          }
          const remove = make('button', 'drawer-remove', 'remove');
          remove.type = 'button';
          remove.setAttribute('aria-label', `Remove named session ${session.name}`);
          remove.addEventListener('click', () => removeNamedSession(session.id));
          const rename = make('button', 'drawer-remove drawer-rename', 'rename');
          rename.type = 'button';
          rename.setAttribute('aria-label', `Rename named session ${session.name}`);
          rename.addEventListener('click', () => {
            editingSessionId = session.id;
            setState({});
          });
          const expanded = expandedNamed.has(session.id);
          const expand = make('button', 'drawer-remove drawer-expand', expanded ? 'hide tabs' : 'show tabs');
          expand.type = 'button';
          expand.setAttribute('aria-expanded', expanded ? 'true' : 'false');
          expand.setAttribute('aria-label', `${expanded ? 'Hide' : 'Show'} tabs in named session ${session.name}`);
          expand.title = expanded ? 'hide tabs' : `show ${n} ${n === 1 ? 'tab' : 'tabs'}`;
          expand.addEventListener('click', () => {
            if (expandedNamed.has(session.id)) expandedNamed.delete(session.id);
            else expandedNamed.add(session.id);
            drawerSig = '';
            renderDrawer(getState());
          });
          if (editingSessionId === session.id) {
            const input = make('input', 'drawer-rename-input');
            input.type = 'text';
            input.maxLength = 40;
            input.value = session.name;
            input.setAttribute('aria-label', `Rename named session ${session.name}`);
            let done = false;
            const finish = (cancel) => {
              if (done) return;
              done = true;
              if (!cancel) void renameNamedSession(session.id, input.value);
              editingSessionId = null;
              setState({});
            };
            input.addEventListener('keydown', (event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                finish(false);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                finish(true);
              }
            });
            input.addEventListener('blur', () => finish(false));
            row.append(input, expand, sub, rename, slotControls, remove);
            renameInput = input;
          } else {
            const name = make('button', 'drawer-open', session.name);
            name.type = 'button';
            name.title = `Restore ${session.name}`;
            name.setAttribute('aria-label', `Restore named session ${session.name}`);
            name.addEventListener('click', () => restoreNamedSession(session.id));
            row.append(name, expand, sub, rename, slotControls, remove);
          }
          group.append(row);
          if (expanded && n > 0) {
            const list = make('ul', 'drawer-tabs');
            for (const tab of session.tabs) {
              const li = document.createElement('li');
              li.className = 'drawer-item';
              const tabBtn = make('button', 'drawer-open', tab.title || tab.url);
              tabBtn.type = 'button';
              tabBtn.title = tab.url;
              tabBtn.setAttribute('aria-label', `Open ${tab.title || tab.url} from ${session.name}`);
              tabBtn.addEventListener('click', () => openNamedSessionTab(session.id, tab.url));
              li.append(tabBtn);
              list.append(li);
            }
            group.append(list);
          } else if (expanded) {
            group.append(make('p', 'empty-line', 'no tabs in this session'));
          }
        }
        body.append(group);
      }

      if (swept.length) {
        const group = make('section', 'drawer-group');
        group.append(make('h3', 'drawer-group-title', `cleaned up tabs (${swept.length})`));
        for (const session of swept) {
          const n = Array.isArray(session.tabs) ? session.tabs.length : 0;
          const base = session.title
            ? `${session.title} \u00b7 ${n} ${n === 1 ? 'tab' : 'tabs'}`
            : `cleaned up \u00b7 ${n} stale ${n === 1 ? 'tab' : 'tabs'}`;
          const label = `${base} \u00b7 ${relativeTime(session.createdAt, now)}`;
          const expanded = expandedSwept.has(session.id);

          const row = make('div', 'drawer-item');
          row.dataset.itemKind = 'swept';
          row.dataset.itemId = session.id;
          const open = make('button', 'drawer-open', label);
          open.type = 'button';
          open.setAttribute('aria-expanded', expanded ? 'true' : 'false');
          open.setAttribute('aria-label', `${expanded ? 'Hide' : 'Show'} tabs in ${base}`);
          open.addEventListener('click', () => {
            if (expandedSwept.has(session.id)) {
              expandedSwept.delete(session.id);
            } else {
              expandedSwept.add(session.id);
            }
            drawerSig = '';
            renderDrawer(getState());
          });
          row.append(open);
          const actions = make('span', 'drawer-actions');
          const restoreAll = itemActionButton(
            'restore',
            'drawer-act drawer-restore-swept',
            `Restore all tabs from ${base}`,
            () => restoreSwept(session.id),
            'restore all tabs'
          );
          const removeSwept = itemActionButton(
            'remove',
            'drawer-remove',
            `Remove ${base} from saved`,
            () => dropReadLater('swept', session.id),
            'remove from saved'
          );
          actions.append(restoreAll, removeSwept);
          row.append(actions);
          group.append(row);

          if (expanded && n > 0) {
            const list = make('ul', 'drawer-tabs');
            for (const tab of session.tabs) {
              const li = document.createElement('li');
              li.className = 'drawer-item';
              const tabBtn = make('button', 'drawer-open', tab.title || tab.url);
              tabBtn.type = 'button';
              tabBtn.title = tab.url;
              tabBtn.addEventListener('click', () => openSweptTab(session.id, tab.url));
              li.append(tabBtn);
              list.append(li);
            }
            group.append(list);
          } else if (expanded) {
            group.append(make('p', 'empty-line', 'no tabs in this session'));
          }
        }
        body.append(group);
      }

      if (saved.length) {
        const group = make('section', 'drawer-group');
        group.append(make('h3', 'drawer-group-title', `saved pages (${saved.length})`));
        for (const page of saved) {
          const lifecycle = drawerStatusLine('page', page, now, reviewDays);
          const row = make('div', 'drawer-item');
          row.dataset.itemKind = 'page';
          row.dataset.itemId = page.id;
          const open = make('button', 'drawer-open', page.title || page.url);
          open.type = 'button';
          open.title = page.url;
          open.addEventListener('click', () => openReadLaterItem('page', page.id));
          row.append(open);
          if (lifecycle.text) row.append(make('span', lifecycle.cls, lifecycle.text));
          appendLifecycleActions(row, 'page', page, lifecycle.status, now);
          group.append(row);
        }
        body.append(group);
      }

      if (snoozedPages.length) {
        const group = make('section', 'drawer-group');
        group.append(make('h3', 'drawer-group-title', `snoozed (${snoozedPages.length})`));
        for (const page of snoozedPages) {
          const row = make('div', 'drawer-item');
          row.dataset.itemKind = 'page';
          row.dataset.itemId = page.id;
          const open = make('button', 'drawer-open', page.title || page.url);
          open.type = 'button';
          open.title = page.url;
          open.addEventListener('click', () => openReadLaterItem('page', page.id));
          const sub = make('span', 'drawer-sub', `snoozed \u00b7 until ${formatWake(page.snoozedUntil, now)}`);
          const actions = make('span', 'drawer-actions');
          const wake = itemActionButton(
            'wake now',
            'drawer-act drawer-wake',
            `Wake ${page.title || page.url} now and reset its timer`,
            () => keepReadLater('page', page.id),
            'wake now and reset review timer'
          );
          const drop = itemActionButton(
            'drop',
            'drawer-remove',
            `Drop ${page.title || page.url} from read later, undo with u`,
            () => dropReadLater('page', page.id),
            'drop with undo'
          );
          actions.append(wake, drop);
          row.append(open, sub, actions);
          group.append(row);
        }
        body.append(group);
      }
    }
  }

  if (dueBlock) frag.append(dueBlock);
  frag.append(body);
  els.drawer.replaceChildren(frag);
  drawerRenderedMode = mode;
  body.scrollTop = keepScroll;
  if (renameInput) {
    renameInput.focus();
    renameInput.select();
  }
}

let lastParkFocus = null;

function parkHint(display, text) {
  const span = make('span', 'park-hint');
  span.append(keycap(display), make('span', '', text));
  return span;
}

function renderParkFlow(state) {
  const dialog = els.parkDialog;
  if (!dialog) return;
  const flow = state.parkFlow;
  if (!flow) {
    lastParkFocus = null;
    if (dialog.open) dialog.close();
    return;
  }

  // Remember focus inside the dialog before replacing content so typing in
  // the filter or tabbing through rows keeps its place.
  const active = document.activeElement;
  let focusInfo = null;
  if (dialog.contains(active)) {
    if (active.id === 'park-filter') {
      focusInfo = { id: 'park-filter', start: active.selectionStart, end: active.selectionEnd };
    } else if (active.dataset && active.dataset.parkKey) {
      focusInfo = { parkKey: active.dataset.parkKey };
    } else if (active.dataset && active.dataset.parkAction) {
      focusInfo = { parkAction: active.dataset.parkAction };
    }
  }
  if (!dialog.open) {
    if (flow.mode === 'confirm') focusInfo = { parkAction: 'confirm' };
    else focusInfo = { id: 'park-filter' };
  }

  const head = make('div', 'overlay-head');
  const title = make('h2', 'overlay-title', 'park tabs');
  title.id = 'park-title';
  head.append(title, make('span', 'overlay-esc', flow.mode === 'confirm' ? 'Enter confirm · esc cancel' : 'esc cancel'));
  const body = make('div', 'overlay-body park-body');

  if (flow.mode === 'picker') {
    const filter = make('input', 'park-filter');
    filter.id = 'park-filter';
    filter.type = 'text';
    filter.placeholder = 'filter tabs';
    filter.setAttribute('aria-label', 'Filter tabs');
    filter.value = flow.filter || '';
    filter.addEventListener('input', () => parkSetFilter(filter.value));
    body.append(filter);

    const visible = parkFilteredTabs(flow);
    const selected = new Set(flow.selectedIds || []);
    const selectedCount = parkSelectedCount(flow);
    const total = (flow.tabs || []).length;

    const tools = make('div', 'park-tools');
    tools.append(make('span', '', `${selectedCount} of ${total} selected`));
    const toolButtons = make('span', 'park-tool-buttons');
    const allVisibleSelected = visible.length > 0 && visible.every((t) => selected.has(t.id));
    const selectAllBtn = make('button', 'drawer-act', allVisibleSelected ? 'clear' : 'select all');
    selectAllBtn.type = 'button';
    selectAllBtn.dataset.parkAction = 'toggle-all';
    selectAllBtn.addEventListener('click', () => parkSelectAll(!allVisibleSelected));
    toolButtons.append(selectAllBtn);
    tools.append(toolButtons);
    body.append(tools);

    const list = make('div', 'park-list');
    const siteOrder = [];
    const bySite = new Map();
    for (const tab of visible) {
      const site = tab.site || 'other';
      if (!bySite.has(site)) {
        bySite.set(site, []);
        siteOrder.push(site);
      }
      bySite.get(site).push(tab);
    }
    for (const site of siteOrder) {
      const tabs = bySite.get(site);
      const allSiteSelected = tabs.every((t) => selected.has(t.id));
      const anySiteSelected = tabs.some((t) => selected.has(t.id));
      const siteRow = make('button', 'park-row park-site');
      siteRow.type = 'button';
      siteRow.dataset.parkKey = `site:${site}`;
      siteRow.setAttribute('aria-pressed', allSiteSelected ? 'true' : 'false');
      if (!allSiteSelected && anySiteSelected) siteRow.dataset.partial = 'true';
      siteRow.append(
        make('span', 'park-check', allSiteSelected ? '[x]' : anySiteSelected ? '[-]' : '[ ]'),
        make('span', 'park-row-name', `${site} (${tabs.length} ${tabs.length === 1 ? 'tab' : 'tabs'})`),
        make('span', 'park-row-meta', 'site')
      );
      siteRow.addEventListener('click', () => parkToggleSite(site));
      list.append(siteRow);
      for (const tab of tabs) {
        const isSel = selected.has(tab.id);
        const row = make('button', 'park-row park-tab');
        row.type = 'button';
        row.dataset.parkKey = `tab:${tab.id}`;
        row.setAttribute('aria-pressed', isSel ? 'true' : 'false');
        row.title = tab.url || '';
        row.append(
          make('span', 'park-check', isSel ? '[x]' : '[ ]'),
          make('span', 'park-row-name', tab.title || tab.url || 'untitled'),
          make('span', 'park-row-meta', tab.site || '')
        );
        row.addEventListener('click', () => parkToggleTab(tab.id));
        list.append(row);
      }
    }
    if (!visible.length) list.append(make('p', 'empty-line', 'no tabs match this filter'));
    body.append(list);

    if (flow.error) body.append(make('p', 'cfg-inline-error', flow.error));

    const hints = make('div', 'park-hints');
    hints.append(parkHint('space', 'toggle'), parkHint('enter', 'preview'), parkHint('esc', 'cancel'));
    body.append(hints);

    const actions = make('div', 'park-actions');
    const cancel = make('button', 'cfg-btn', 'cancel');
    cancel.type = 'button';
    cancel.dataset.parkAction = 'cancel';
    cancel.addEventListener('click', () => cancelParkFlow());
    const preview = make('button', 'cfg-btn is-primary', 'preview');
    preview.type = 'button';
    preview.dataset.parkAction = 'preview';
    preview.disabled = selectedCount === 0;
    preview.addEventListener('click', () => void previewParkSelection());
    actions.append(cancel, preview);
    body.append(actions);
  } else {
    const n = Array.isArray(flow.tabs) ? flow.tabs.length : 0;
    const words = `${n} ${n === 1 ? 'tab' : 'tabs'}`;
    let message = '';
    if (flow.existingId) {
      message = `Add ${words} to existing '${flow.existingName}'? Enter to confirm · Esc cancel`;
    } else if (flow.requestedName) {
      message = `Close and save ${words} as '${flow.name}'? Enter to confirm · Esc cancel`;
    } else {
      message = `Close and save ${words}? Enter to confirm · Esc cancel`;
    }
    body.append(make('p', 'park-message', message));
    const details = [];
    if (flow.existingId && flow.duplicateCount > 0) {
      details.push(`${flow.duplicateCount} already in the session and won't be added twice.`);
      if (flow.addCount === 0) details.push('All selected tabs are already saved there.');
    }
    if (flow.existingOrigin === 'save') details.push(`'${flow.existingName}' will become a parked session.`);
    if (details.length) body.append(make('p', 'park-detail', details.join(' ')));
    const list = make('ul', 'park-preview-list');
    for (const tab of flow.tabs || []) {
      const li = document.createElement('li');
      li.textContent = `${tab.title || tab.url} — ${tab.url}`;
      list.append(li);
    }
    body.append(list);
    if (flow.error) body.append(make('p', 'cfg-inline-error', flow.error));
    const hints = make('div', 'park-hints');
    hints.append(parkHint('enter', 'confirm'), parkHint('esc', 'cancel'));
    body.append(hints);
    const actions = make('div', 'park-actions');
    const cancel = make('button', 'cfg-btn', 'cancel');
    cancel.type = 'button';
    cancel.dataset.parkAction = 'cancel';
    cancel.addEventListener('click', () => cancelParkFlow());
    const confirm = make('button', 'cfg-btn is-primary', 'confirm');
    confirm.type = 'button';
    confirm.dataset.parkAction = 'confirm';
    confirm.addEventListener('click', () => void confirmParkFlow());
    actions.append(cancel, confirm);
    body.append(actions);
  }

  dialog.replaceChildren(head, body);
  if (!dialog.open) {
    try {
      dialog.showModal();
    } catch {
      // ignore if another dialog is already modal
    }
  }

  let target = null;
  if (focusInfo) {
    if (focusInfo.id) target = dialog.querySelector(`#${focusInfo.id}`);
    else if (focusInfo.parkKey) target = [...dialog.querySelectorAll('[data-park-key]')].find((el) => el.dataset.parkKey === focusInfo.parkKey) || null;
    else if (focusInfo.parkAction) target = dialog.querySelector(`[data-park-action="${focusInfo.parkAction}"]`);
  }
  if (!target) {
    target =
      flow.mode === 'picker'
        ? dialog.querySelector('#park-filter')
        : dialog.querySelector('[data-park-action="confirm"]') || dialog.querySelector('[data-park-action="cancel"]');
  }
  if (target) {
    target.focus();
    if (target.id === 'park-filter' && focusInfo && focusInfo.id) {
      const len = target.value.length;
      const start = Math.min(Number.isInteger(focusInfo.start) ? focusInfo.start : len, len);
      const end = Math.min(Number.isInteger(focusInfo.end) ? focusInfo.end : len, len);
      try {
        target.setSelectionRange(start, end);
      } catch {
        // ignore
      }
    }
  }
  lastParkFocus = focusInfo;
}

let lastToastRef = null;
function renderToast(state) {
  if (!els.toast) return;
  const toast = state.toast;
  if (toast === lastToastRef) return;
  lastToastRef = toast;
  els.toast.hidden = !toast;
  if (!toast) {
    els.toast.replaceChildren();
    return;
  }
  const text = document.createElement('span');
  text.textContent = toast.text;
  els.toast.replaceChildren(text);
  if (toast.undo) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'toast-undo';
    const kbd = document.createElement('kbd');
    kbd.className = 'keycap';
    kbd.textContent = 'u';
    const label = document.createElement('span');
    label.textContent = 'undo';
    btn.append(kbd, label);
    btn.setAttribute('aria-label', 'Undo, key u');
    btn.addEventListener('click', () => undoLast());
    els.toast.append(btn);

    const progress = document.createElement('span');
    progress.className = 'toast-progress';
    progress.setAttribute('aria-hidden', 'true');
    const duration = Number.isFinite(toast.duration) && toast.duration > 0 ? toast.duration : 10000;
    progress.style.animationDuration = `${duration}ms`;
    els.toast.append(progress);
  }
}

function wirePromptInteractions() {
  if (els.hints) {
    els.hints.addEventListener('click', (event) => {
      const btn = event.target instanceof Element ? event.target.closest('[data-fill]') : null;
      if (!btn || !els.prompt) return;
      const value = btn.dataset.fill || '';
      els.prompt.value = value;
      enterInsert();
      // Notify listeners (palette) that the value changed programmatically.
      els.prompt.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }

  if (els.rows) {
    // Keep focus in the prompt while clicking a row.
    els.rows.addEventListener('mousedown', (event) => event.preventDefault());
    els.rows.addEventListener('click', (event) => {
      const rowEl = event.target instanceof Element ? event.target.closest('.prow') : null;
      if (!rowEl) return;
      const index = Number(rowEl.id.replace('prow-', ''));
      if (Number.isInteger(index)) clickRow(index);
    });
  }
}

function renderHintRow(state) {
  if (!els.hints) return;
  const visible = hintRowVisible(state.config?.showHints || 'auto', state.hintOpens, state.hintDismissed);
  els.hints.classList.toggle('is-hidden', !visible);
  els.hints.setAttribute('aria-hidden', visible ? 'false' : 'true');
}

function renderWelcome(state) {
  if (els.welcomeCard) els.welcomeCard.hidden = !state.welcomeOpen;
}

function renderParkTip(state) {
  if (!els.parkTip || !els.parkTipAction || !els.parkTipClose) return;
  const count = Number.isFinite(state.counts?.tabs) ? state.counts.tabs : 0;
  const visible = !state.parkTipDismissed && count >= 8 && !state.welcomeOpen;
  els.parkTip.hidden = !visible;
  if (visible) {
    els.parkTipAction.textContent = `${count} tabs open \u00b7 press space p to park some`;
    els.parkTipAction.setAttribute('aria-label', `${count} tabs open. Park some tabs, space then p.`);
  }
}

function render(state) {
  applyUiScale(state.config?.uiScale || 'normal');
  if (state.config) applyTheme(state.config.theme, state.config.customTheme, state.firefoxTheme);
  renderHintRow(state);
  renderWelcome(state);
  syncFirefoxTheme(state);
  const want12 = Boolean(state.config?.clock12h);
  if (want12 !== clockMode12) {
    clockMode12 = want12;
    paintClock();
  }
  document.body.className = `state-${state.focus}${state.paletteOpen ? ' palette-open' : ''}${state.leaderOpen ? ' leader-open' : ''}`;
  const behindPalette = Boolean(state.paletteOpen);
  for (const el of [els.hints, els.continueSection, els.linksSection, els.todayNote]) {
    if (el) el.inert = behindPalette;
  }
  if (els.pill) {
    els.pill.textContent = PILLS[state.focus] || PILLS.normal;
    els.pill.title = PILL_TITLES[state.focus] || '';
  }
  if (els.prompt) {
    els.prompt.placeholder = PLACEHOLDERS[state.focus] || PLACEHOLDERS.normal;
    els.prompt.setAttribute('aria-expanded', state.paletteOpen ? 'true' : 'false');
  }
  if (els.promptKeycap) els.promptKeycap.textContent = state.focus === 'insert' ? '\u23ce' : '/';
  renderPalette(state);
  renderContinue(state);
  renderLinks(state);
  renderToday(state);
  renderFooter(state);
  renderDrawer(state);
  renderParkTip(state);
  renderLeader(state);
  renderParkFlow(state);
  renderToast(state);
}

function wireWelcomeAndTip() {
  if (els.welcomeGot) els.welcomeGot.addEventListener('click', () => dismissWelcome());
  if (els.parkTipAction) {
    els.parkTipAction.addEventListener('click', () => {
      markParkTipDismissed();
      setState({ parkTipDismissed: true });
      void openParkPicker();
    });
  }
  if (els.parkTipClose) {
    els.parkTipClose.addEventListener('click', () => {
      markParkTipDismissed();
      setState({ parkTipDismissed: true });
    });
  }
}

function wireParkDialog() {
  const dialog = els.parkDialog;
  if (!dialog) return;
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    cancelParkFlow();
  });
  dialog.addEventListener('keydown', (event) => {
    const flow = getState().parkFlow;
    if (!flow) return;
    const target = event.target instanceof Element ? event.target : null;
    const isInput = target && target.id === 'park-filter';
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      cancelParkFlow();
      return;
    }
    if (flow.mode === 'confirm') {
      if (event.key === 'Enter' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        if (target && target.dataset && target.dataset.parkAction === 'cancel') return;
        event.preventDefault();
        void confirmParkFlow();
      }
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
      if (target && target.closest && target.closest('.park-row')) return;
      if (target && target.dataset && target.dataset.parkAction) return;
      event.preventDefault();
      void previewParkSelection();
      return;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const rows = [...dialog.querySelectorAll('.park-row')];
      if (!rows.length) return;
      const idx = rows.indexOf(document.activeElement);
      if (idx >= 0 || isInput) {
        event.preventDefault();
        const next = event.key === 'ArrowDown' ? (idx >= 0 ? Math.min(rows.length - 1, idx + 1) : 0) : idx >= 0 ? Math.max(0, idx - 1) : 0;
        rows[next].focus();
      }
      return;
    }
    if (event.key === 'a' && !isInput && !event.altKey && !event.ctrlKey && !event.metaKey) {
      const current = getState().parkFlow;
      if (!current || current.mode !== 'picker') return;
      const visible = parkFilteredTabs(current);
      const selected = new Set(current.selectedIds || []);
      const all = visible.length > 0 && visible.every((t) => selected.has(t.id));
      event.preventDefault();
      parkSelectAll(!all);
    }
  });
}

const LEADER_ITEMS = [
  { key: 'c', label: 'clean up' },
  { key: 'p', label: 'park' },
  { key: 's', label: 'saved' },
  { key: 't', label: 'today' }
];

function renderLeader(state) {
  if (!els.leaderMenu) return;
  els.leaderMenu.hidden = !state.leaderOpen;
}

function wireLeaderMenu() {
  const menu = els.leaderMenu;
  if (!menu) return;
  const frag = document.createDocumentFragment();
  for (const item of LEADER_ITEMS) {
    const btn = make('button', 'leader-item');
    btn.type = 'button';
    btn.dataset.leaderKey = item.key;
    btn.setAttribute('aria-label', `Space ${item.key}: ${item.label}`);
    btn.append(keycap(item.key), make('span', '', item.label));
    btn.addEventListener('click', () => runLeaderAction(item.key));
    frag.append(btn);
  }
  frag.append(make('span', 'leader-esc', 'esc cancel'));
  menu.replaceChildren(frag);
  document.addEventListener('pointerdown', (event) => {
    if (!getState().leaderOpen) return;
    if (event.target instanceof Element && event.target.closest('#leader-menu')) return;
    setState({ leaderOpen: false });
  });
}

export function initUI() {
  document.title = APP_NAME;
  cacheElements();
  if (els.brandName) els.brandName.textContent = APP_NAME;
  if (els.addLink) els.addLink.addEventListener('click', () => requestAddLink());
  wireParkDialog();
  wireLeaderMenu();
  wireWelcomeAndTip();
  wirePromptInteractions();
  subscribe(render);
  scheduleClock();
  if (typeof matchMedia === 'function') {
    const mq = matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      const state = getState();
      const cfg = state.config;
      if (cfg && (cfg.theme === 'auto' || cfg.theme === 'firefox')) {
        applyTheme(cfg.theme, cfg.customTheme, state.firefoxTheme);
      }
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
    else if (typeof mq.addListener === 'function') mq.addListener(onChange);
  }
  if (typeof browser !== 'undefined' && browser.theme && browser.theme.onUpdated?.addListener) {
    try {
      browser.theme.onUpdated.addListener(() => {
        if (getState().config?.theme === 'firefox') refreshFirefoxTheme();
      });
    } catch {
      // Theme updates are best effort when the API is unavailable.
    }
  }
}
