import { subscribe, setState, getState } from './state.js';
import { clickRow } from './palette.js';
import { enterInsert } from './focus.js';
import { openConfigOverlay } from './config.js';
import { restoreSlot, relativeTime } from './sessions.js';
import { undoLast, sweepStale, debtFooterParts } from './tabdebt.js';
import { openLink, requestAddLink, quickLinkParts } from './links.js';
import { registerKey, openKeysOverlay } from './keys.js';
import { getStored, setStored, writeCache } from './storage.js';
import {
  readLaterCount,
  toggleDrawer,
  removeSavedPage,
  removeSweptSession,
  openSavedPage
} from './readlater.js';
import { containerClassFor } from './containers.js';
import { APP_NAME } from './brand.js';
import { resolveTheme, TOKEN_KEYS } from './themes.js';

const els = {};
let lastContinueSig = '';

const PILLS = {
  urlbar: 'URL BAR \u00b7 esc',
  normal: 'NORMAL',
  insert: 'INSERT'
};

const PLACEHOLDERS = {
  urlbar: 'press esc, then / to search',
  normal: 'press / to search, or hit a key to jump',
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
export function applyTheme(theme, custom = null) {
  const resolved =
    theme && typeof theme === 'object' && theme.tokens
      ? theme
      : resolveTheme(theme || 'auto', { custom, prefersDark: prefersDark() });
  applyTokens(resolved);
  return resolved;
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
  els.rows = document.getElementById('palette-rows');
  els.paletteFoot = document.getElementById('palette-foot');
  els.toast = document.getElementById('toast');
  els.continueBody = document.getElementById('continue-body');
  els.footLeft = document.getElementById('foot-left');
  els.footMid = document.getElementById('foot-mid');
  els.footRight = document.getElementById('foot-right');
  els.links = document.getElementById('links');
  els.drawer = document.getElementById('drawer');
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
  const sig = JSON.stringify([
    slots.map((s) => [s.kind, s.title, s.meta, s.minor, s.action, s.sessionId || s.id || '']),
    state.firstRunHint
  ]);
  if (sig === lastContinueSig) return;
  lastContinueSig = sig;

  const frag = document.createDocumentFragment();

  if (!slots.length) {
    frag.append(make('p', 'empty-line', 'no closed sessions yet'));
    frag.append(make('p', 'empty-line', 'close a window and it will show up here'));
    if (state.firstRunHint) frag.append(make('p', 'empty-line', 'press ? for keys'));
    body.replaceChildren(frag);
    return;
  }

  const top = slots[0];
  const card = make('button', 'slot-main');
  card.type = 'button';
  card.setAttribute('aria-label', `Restore ${top.title}, key 1`);
  card.append(keycap('1'));
  const title = make('span', 'slot-title', top.title);
  title.title = top.title;
  card.append(title, make('span', 'slot-meta', top.meta), make('span', 'slot-gap'), make('span', 'slot-action', top.action));
  card.addEventListener('click', () => restoreSlot(0));
  frag.append(card);

  if (slots.length > 1) {
    const minor = make('div', 'slots-minor');
    slots.slice(1).forEach((slot, i) => {
      const btn = make('button', 'slot-minor');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Restore ${slot.minor}, key ${i + 2}`);
      btn.append(keycap(String(i + 2)), make('span', 'slot-text', slot.minor));
      btn.addEventListener('click', () => restoreSlot(i + 1));
      minor.append(btn);
    });
    frag.append(minor);
  }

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
    if (els.paletteFoot) els.paletteFoot.textContent = '';
    if (els.prompt) els.prompt.removeAttribute('aria-activedescendant');
    return;
  }

  const frag = document.createDocumentFragment();
  if (state.rowsLabel) {
    const label = document.createElement('li');
    label.className = 'palette-label';
    label.setAttribute('role', 'presentation');
    label.textContent = state.rowsLabel;
    frag.append(label);
  }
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

  if (els.paletteFoot) els.paletteFoot.textContent = state.paletteFoot;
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
    links.map((l) => [l.id, l.name, l.url, l.hotkey, l.container || '', l.whenOpen || 'jump']),
    [...openIds]
  ]);
  if (sig === lastLinksSig) return;
  lastLinksSig = sig;

  const frag = document.createDocumentFragment();
  for (const link of links) {
    const btn = make('button', 'ql');
    if (link.container) btn.classList.add(containerClassFor(link.container));
    btn.type = 'button';
    btn.setAttribute('aria-label', `Open ${link.name} (${link.url}), key ${link.hotkey}`);
    btn.title = link.url;
    for (const part of quickLinkParts(link)) {
      btn.append(make('span', part.className, part.text));
    }
    if ((link.whenOpen || 'jump') !== 'new' && openIds.has(link.id)) {
      const dot = make('span', 'ql-open-dot', '\u25cf');
      dot.setAttribute('aria-hidden', 'true');
      btn.append(dot);
    }
    btn.addEventListener('click', (event) => {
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
  const add = make('button', 'ql ql-add', '+ add');
  add.type = 'button';
  add.setAttribute('aria-label', 'Add a quick link');
  add.addEventListener('click', () => requestAddLink());
  frag.append(add);
  els.links.replaceChildren(frag);
}

// --- today line -----------------------------------------------------------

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

function buildTodayInput(state) {
  const input = document.createElement('input');
  input.className = 'today-input';
  input.type = 'text';
  input.maxLength = 80;
  input.value = state.today || '';
  input.setAttribute('aria-label', 'Today focus line');
  let done = false;
  input.addEventListener('keydown', (event) => {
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
    display: 't',
    label: 'Edit the today line',
    group: 'Focus',
    mode: 'normal',
    run: () => startTodayEdit()
  });
  const stored = await getStored('today');
  if (typeof stored.today === 'string' && stored.today !== getState().today) {
    setState({ today: stored.today.slice(0, 80) });
    writeCache({ today: stored.today.slice(0, 80) });
  }
}

let lastFootSig = '';
function renderFooter(state) {
  if (!els.footLeft) return;
  const c = state.counts || { tabs: 0, stale: 0, dupes: 0 };
  const readLater = readLaterCount(state);
  const sig = JSON.stringify([c.tabs, c.stale, c.dupes, state.today, state.todayEditing, readLater]);
  if (sig === lastFootSig) return;
  lastFootSig = sig;

  const left = document.createDocumentFragment();
  const addCount = (value, label) => {
    const span = make('span');
    const num = make('span', `num${value > 0 ? '' : ' is-zero'}`, String(value));
    span.append(num, document.createTextNode(` ${label}`));
    left.append(span);
  };
  addCount(c.tabs, 'tabs');
  left.append(make('span', 'sep', '\u00b7'));
  const parts = debtFooterParts(c);
  parts.forEach((part, i) => {
    if (i > 0) left.append(make('span', 'sep', '\u00b7'));
    if (part.kind === 'clear') left.append(make('span', 'all-clear', part.text));
    else addCount(part.value, part.label);
  });
  left.append(make('span', 'sep', '\u00b7'));
  const sweep = make('button', 'keybtn');
  sweep.type = 'button';
  sweep.setAttribute('aria-label', 'Sweep stale tabs, key s');
  sweep.append(keycap('s'), document.createTextNode('sweep'));
  sweep.addEventListener('click', () => sweepStale());
  left.append(sweep);
  els.footLeft.replaceChildren(left);

  if (els.footMid) {
    let todayNode;
    if (state.todayEditing) {
      todayNode = buildTodayInput(state);
    } else {
      todayNode = make('button', 'keybtn today-btn');
      todayNode.type = 'button';
      todayNode.setAttribute('aria-label', 'Edit the today line, key t');
      const text = make('span', 'today-text', state.today || 'press t to set a focus');
      if (!state.today) text.classList.add('is-empty');
      todayNode.append(make('span', 'today-label', 'today: '), text, keycap('t'));
      todayNode.addEventListener('click', () => startTodayEdit());
    }
    els.footMid.replaceChildren(todayNode);
    if (state.todayEditing) {
      todayNode.focus();
      todayNode.select();
    }
  }

  if (els.footRight) {
    const right = document.createDocumentFragment();

    const readBtn = make('button', 'keybtn');
    readBtn.type = 'button';
    readBtn.setAttribute('aria-label', `Toggle read later, key l, ${readLater} items`);
    readBtn.append(keycap('l'), document.createTextNode(`read later (${readLater})`));
    readBtn.addEventListener('click', () => toggleDrawer());
    right.append(readBtn);

    const cfgBtn = make('button', 'keybtn');
    cfgBtn.type = 'button';
    cfgBtn.setAttribute('aria-label', 'Open config, key ,');
    cfgBtn.append(keycap(','), document.createTextNode('config'));
    cfgBtn.addEventListener('click', () => openConfigOverlay());
    right.append(cfgBtn);

    const keysBtn = make('button', 'keybtn');
    keysBtn.type = 'button';
    keysBtn.setAttribute('aria-label', 'Show keys, key ?');
    keysBtn.append(keycap('?'), document.createTextNode('keys'));
    keysBtn.addEventListener('click', () => openKeysOverlay());
    right.append(keysBtn);

    els.footRight.replaceChildren(right);
  }
}

// --- read later drawer ----------------------------------------------------

let drawerSig = '';
const expandedSwept = new Set();

function renderDrawer(state) {
  if (!els.drawer) return;
  els.drawer.hidden = !state.drawerOpen;
  if (!state.drawerOpen) return;

  const swept = state.swept || [];
  const saved = state.savedPages || [];
  const sig = JSON.stringify([
    swept.map((s) => [s.id, s.createdAt, s.tabs.length]),
    saved.map((p) => [p.id, p.url, p.title]),
    [...expandedSwept]
  ]);
  if (sig === drawerSig) return;
  drawerSig = sig;

  const frag = document.createDocumentFragment();
  const head = make('div', 'drawer-head');
  head.append(make('h2', 'drawer-title', 'read later'));
  const close = make('button', 'drawer-close', 'esc');
  close.type = 'button';
  close.setAttribute('aria-label', 'Close read later');
  close.addEventListener('click', () => toggleDrawer(false));
  head.append(close);
  frag.append(head);

  if (!swept.length && !saved.length) {
    frag.append(make('p', 'empty-line', 'nothing saved yet'));
    els.drawer.replaceChildren(frag);
    return;
  }

  if (swept.length) {
    const group = make('section', 'drawer-group');
    group.append(make('h3', 'drawer-group-title', 'swept sessions'));
    for (const session of swept) {
      const n = session.tabs.length;
      const label = `swept \u00b7 ${n} stale ${n === 1 ? 'tab' : 'tabs'} \u00b7 ${relativeTime(session.createdAt)}`;
      const expanded = expandedSwept.has(session.id);

      const row = make('div', 'drawer-item');
      const open = make('button', 'drawer-open', label);
      open.type = 'button';
      open.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      open.addEventListener('click', () => {
        if (expandedSwept.has(session.id)) expandedSwept.delete(session.id);
        else expandedSwept.add(session.id);
        drawerSig = '';
        renderDrawer(state);
      });
      const remove = make('button', 'drawer-remove', 'remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${label} from read later`);
      remove.addEventListener('click', () => removeSweptSession(session.id));
      row.append(open, remove);
      group.append(row);

      if (expanded && n > 0) {
        const list = make('ul', 'drawer-tabs');
        for (const tab of session.tabs) {
          const li = document.createElement('li');
          li.className = 'drawer-item';
          const tabBtn = make('button', 'drawer-open', tab.title || tab.url);
          tabBtn.type = 'button';
          tabBtn.title = tab.url;
          tabBtn.addEventListener('click', () => openSavedPage(tab.url));
          li.append(tabBtn);
          list.append(li);
        }
        group.append(list);
      } else if (expanded) {
        group.append(make('p', 'empty-line', 'no tabs in this session'));
      }
    }
    frag.append(group);
  }

  if (saved.length) {
    const group = make('section', 'drawer-group');
    group.append(make('h3', 'drawer-group-title', 'saved pages'));
    for (const page of saved) {
      const row = make('div', 'drawer-item');
      const open = make('button', 'drawer-open', page.title || page.url);
      open.type = 'button';
      open.title = page.url;
      open.addEventListener('click', () => openSavedPage(page.url));
      const sub = make('span', 'drawer-sub', relativeTime(page.savedAt));
      const remove = make('button', 'drawer-remove', 'remove');
      remove.type = 'button';
      remove.setAttribute('aria-label', `Remove ${page.title || page.url} from read later`);
      remove.addEventListener('click', () => removeSavedPage(page.id));
      row.append(open, sub, remove);
      group.append(row);
    }
    frag.append(group);
  }

  els.drawer.replaceChildren(frag);
}

function renderToast(state) {
  if (!els.toast) return;
  const toast = state.toast;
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

function render(state) {
  if (state.config) applyTheme(state.config.theme, state.config.customTheme);
  const want12 = Boolean(state.config?.clock12h);
  if (want12 !== clockMode12) {
    clockMode12 = want12;
    paintClock();
  }
  document.body.className = `state-${state.focus}`;
  if (els.pill) els.pill.textContent = PILLS[state.focus] || PILLS.normal;
  if (els.prompt) {
    els.prompt.placeholder = PLACEHOLDERS[state.focus] || PLACEHOLDERS.normal;
    els.prompt.setAttribute('aria-expanded', state.paletteOpen ? 'true' : 'false');
  }
  if (els.promptKeycap) els.promptKeycap.textContent = state.focus === 'insert' ? '\u23ce' : '/';
  renderPalette(state);
  renderContinue(state);
  renderLinks(state);
  renderFooter(state);
  renderDrawer(state);
  renderToast(state);
}

export function initUI() {
  document.title = APP_NAME;
  cacheElements();
  if (els.brandName) els.brandName.textContent = APP_NAME;
  wirePromptInteractions();
  subscribe(render);
  scheduleClock();
  if (typeof matchMedia === 'function') {
    const mq = matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      const cfg = getState().config;
      if (cfg && cfg.theme === 'auto') applyTheme('auto');
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange);
    else if (typeof mq.addListener === 'function') mq.addListener(onChange);
  }
}
