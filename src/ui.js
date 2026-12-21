import { subscribe } from './state.js';
import { clickRow } from './palette.js';
import { enterInsert } from './focus.js';
import { restoreSlot } from './sessions.js';
import { undoLast, sweepStale } from './tabdebt.js';
import { openLink, requestAddLink } from './links.js';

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

export function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'dark' || theme === 'light') {
    root.dataset.theme = theme;
  } else {
    delete root.dataset.theme;
  }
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

function paintClock(clock12h) {
  const now = new Date();
  if (els.date) els.date.textContent = formatDate(now);
  if (els.clock) els.clock.textContent = formatClock(now, Boolean(clock12h));
}

function scheduleClock(clock12h) {
  paintClock(clock12h);
  const delay = 60000 - (Date.now() % 60000) + 25;
  setTimeout(() => scheduleClock(clock12h), delay);
}

function cacheElements() {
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
  const sig = JSON.stringify(links.map((l) => [l.id, l.name, l.url, l.hotkey, l.container || '']));
  if (sig === lastLinksSig) return;
  lastLinksSig = sig;

  const frag = document.createDocumentFragment();
  for (const link of links) {
    const btn = make('button', 'ql');
    btn.type = 'button';
    btn.setAttribute('aria-label', `Open ${link.name} (${link.url}), key ${link.hotkey}`);
    btn.title = link.url;
    btn.append(make('span', 'ql-key', String(link.hotkey).toLowerCase()), make('span', 'ql-name', link.name));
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

let lastFootSig = '';
function renderFooter(state) {
  if (!els.footLeft) return;
  const c = state.counts || { tabs: 0, stale: 0, dupes: 0 };
  const sig = JSON.stringify([c.tabs, c.stale, c.dupes]);
  if (sig === lastFootSig) return;
  lastFootSig = sig;

  const left = document.createDocumentFragment();
  const addCount = (value, label) => {
    const span = make('span');
    span.append(make('span', 'num', String(value)), document.createTextNode(` ${label}`));
    left.append(span);
  };
  addCount(c.tabs, 'tabs');
  left.append(make('span', 'sep', '\u00b7'));
  addCount(c.stale, 'stale');
  left.append(make('span', 'sep', '\u00b7'));
  addCount(c.dupes, 'dupes');
  left.append(make('span', 'sep', '\u00b7'));
  const sweep = make('button', 'keybtn');
  sweep.type = 'button';
  sweep.setAttribute('aria-label', 'Sweep stale tabs, key s');
  sweep.append(keycap('s'), document.createTextNode('sweep'));
  sweep.addEventListener('click', () => sweepStale());
  left.append(sweep);
  els.footLeft.replaceChildren(left);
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
  if (state.config) applyTheme(state.config.theme);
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
  renderToast(state);
}

export function initUI() {
  cacheElements();
  wirePromptInteractions();
  subscribe(render);
  scheduleClock(false);
}
