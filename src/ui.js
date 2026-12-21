import { subscribe } from './state.js';

const els = {};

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
}

export function initUI() {
  cacheElements();
  subscribe(render);
  scheduleClock(false);
}
