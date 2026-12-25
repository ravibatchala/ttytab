// One key registry drives both dispatch and the `?` overlay so the list can
// never drift from the behaviour.

import { getState, setState } from './state.js';
import { FOCUS, enterInsert, promptInput } from './focus.js';
import { dismissHint, markWelcomeSeen, markLeaderUsed } from './storage.js';
import { slashCompletion } from './parse.js';

export const RESERVED_KEYS = ['u', ',', '?', '/', '1', '2', '3'];

export function isReservedKey(key) {
  return RESERVED_KEYS.includes(String(key).toLowerCase());
}

export function isAssignableHotkey(key) {
  const k = String(key).toLowerCase();
  return /^[a-z0-9]$/.test(k) && !isReservedKey(k);
}

const GROUP_ORDER = ['Navigate', 'Continue', 'Tabs', 'Saved', 'View', 'Quick links'];

const registry = [
  {
    id: 'search',
    key: '/',
    display: '/',
    label: 'Search tabs, bookmarks and history',
    group: 'Navigate',
    mode: 'normal',
    run: () => enterInsert()
  },
  {
    id: 'escape',
    key: 'Escape',
    display: 'esc',
    label: 'Clear the prompt, then leave typing',
    group: 'Navigate',
    mode: 'any'
  },
  {
    id: 'help',
    key: '?',
    display: '?',
    label: 'Show this keymap',
    group: 'View',
    mode: 'normal',
    run: () => openKeysOverlay()
  }
];

const paletteHints = [
  { display: '\u2191 \u2193', label: 'Move selection' },
  { display: '\u23ce', label: 'Open' },
  { display: 'shift \u23ce', label: 'Open in a new tab' },
  { display: 'alt \u23ce', label: 'Toggle mute on the selected open tab' },
  { display: 'ctrl j / ctrl k', label: 'Move selection' },
  { display: 'tab', label: 'Complete a slash command' },
  { display: 'esc', label: 'Clear, then leave typing' }
];

export function registerKey(action) {
  if (!action || !action.id) return;
  const existing = registry.findIndex((a) => a.id === action.id);
  if (existing >= 0) registry[existing] = action;
  else registry.push(action);
}

export function getKeymap() {
  return registry.slice();
}

const paletteHooks = {
  move() {},
  open() {},
  clear() {},
  toggleMute() {},
  complete() {},
  recall() {
    return false;
  }
};

export function setPaletteHooks(hooks) {
  Object.assign(paletteHooks, hooks);
}

let linkHandler = null;

export function setLinkHandler(fn) {
  linkHandler = fn;
}

// readlater.js registers the drawer's k/x/z handler here; it only runs while
// keyboard focus is inside the open drawer.
let drawerKeyHandler = null;

export function setDrawerKeyHandler(fn) {
  drawerKeyHandler = typeof fn === 'function' ? fn : null;
}

function isEditable(target) {
  if (!(target instanceof Element)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

function isInteractiveTarget(target) {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest(
      'a[href], button, input, textarea, select, summary, [contenteditable=""], [contenteditable="true"], [role="button"], [tabindex]'
    )
  );
}

function keyFromCode(code) {
  if (typeof code !== 'string') return '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  return '';
}

function linkKeyForEvent(event, plainKey) {
  if (event.shiftKey || event.altKey) {
    const fromCode = keyFromCode(event.code);
    if (fromCode) return fromCode;
  }
  return plainKey;
}

function modalOpen() {
  return Boolean(document.querySelector('dialog[open]'));
}

function runAction(action, event) {
  if (!action) return false;
  if (typeof action.run !== 'function') return false;
  event.preventDefault();
  action.run(event);
  return true;
}

function onPromptKey(event, input) {
  const key = event.key;
  if (key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    if (getState().query) paletteHooks.clear();
    else input.blur();
    return;
  }
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    if (key === 'ArrowUp' && !getState().query && !getState().paletteOpen) {
      if (paletteHooks.recall()) {
        event.preventDefault();
        return;
      }
    }
    if (getState().paletteOpen) {
      event.preventDefault();
      paletteHooks.move(key === 'ArrowDown' ? 1 : -1);
    }
    return;
  }
  if (key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
    const st = getState();
    if (st.paletteOpen) {
      const completion = slashCompletion(st.query, st.rows[st.selected]);
      if (completion) {
        event.preventDefault();
        paletteHooks.complete(completion);
      }
    }
    return;
  }
  if (key === 'Enter' && !event.isComposing) {
    if (event.altKey && !event.ctrlKey && !event.metaKey) {
      if (getState().paletteOpen) {
        event.preventDefault();
        paletteHooks.toggleMute();
      }
      return;
    }
    if (getState().paletteOpen) {
      event.preventDefault();
      paletteHooks.open({ newTab: event.shiftKey });
    }
  }
}

function onKeyDown(event) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  if (modalOpen()) return;

  const state = getState();
  const target = event.target instanceof Element ? event.target : null;
  const input = promptInput();
  const onPrompt = target === input;
  const inDrawer = Boolean(state.drawerOpen && target && target.closest('#drawer'));

  // One-time welcome: Enter or Esc dismisses it before anything else.
  if (state.welcomeOpen && (event.key === 'Enter' || event.key === 'Escape') && !event.ctrlKey && !event.metaKey && !event.altKey) {
    event.preventDefault();
    dismissWelcome();
    return;
  }

  // Space leader menu: next key is consumed here and never reaches links.
  if (state.leaderOpen) {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      setState({ leaderOpen: false });
      return;
    }
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    event.preventDefault();
    setState({ leaderOpen: false });
    if (event.key === 'Escape' || event.key === ' ' || event.code === 'Space') return;
    if (event.shiftKey) return;
    const leaderKey = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    runLeaderAction(leaderKey);
    return;
  }

  // Ctrl+J / Ctrl+K move through the palette while typing.
  if (event.ctrlKey && !event.altKey && !event.metaKey) {
    const k = event.key.toLowerCase();
    if (onPrompt && (k === 'j' || k === 'k')) {
      if (state.paletteOpen) {
        event.preventDefault();
        paletteHooks.move(k === 'j' ? 1 : -1);
      }
    }
    return;
  }

  // Alt+Enter on a selected open-tab row toggles mute; Alt+<hotkey> in NORMAL
  // opens a quick link in a background tab. Every other modified key is left
  // to the browser. Use event.code so macOS Option-modified letters still map
  // to their physical key.
  const altEnter = event.altKey && !event.ctrlKey && !event.metaKey && event.key === 'Enter';
  const altHotkey =
    event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !onPrompt &&
    typeof event.code === 'string' && /^(Key[A-Z]|Digit[0-9])$/.test(event.code);
  if (event.ctrlKey || event.metaKey || (event.altKey && !altEnter && !altHotkey)) return;

  if (onPrompt) {
    onPromptKey(event, input);
    return;
  }

  if (isEditable(target)) return;

  if (event.key === 'Escape') {
    if (state.drawerOpen) {
      event.preventDefault();
      setState({ drawerOpen: false, drawerMode: 'active' });
    }
    return;
  }

  // Focus inside the saved drawer: k/x/z act on the focused read-later item and
  // every global hotkey is suppressed so keys cannot act on the page behind.
  if (inDrawer) {
    if (drawerKeyHandler && event.key.length === 1) {
      const handled = drawerKeyHandler(event.key.toLowerCase(), event);
      if (handled) event.preventDefault();
    }
    return;
  }

  if (state.focus !== FOCUS.NORMAL) return;
  if (event.repeat) return;

  // Space opens the page-action leader menu only on the page itself, never
  // while typing, on a control, or while the saved drawer is open.
  if ((event.key === ' ' || event.code === 'Space') && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    if (state.drawerOpen || isInteractiveTarget(target)) return;
    event.preventDefault();
    setState({ leaderOpen: true, leaderUsed: true });
    markLeaderUsed();
    return;
  }

  if (altHotkey) {
    const key = keyFromCode(event.code);
    if (key && linkHandler && linkHandler(key, { alt: true, event })) event.preventDefault();
    return;
  }

  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  const action = registry.find((a) => a.mode === 'normal' && a.key === key && a.run);
  if (action && runAction(action, event)) return;

  if (!state.drawerOpen && linkHandler) {
    const linkKey = linkKeyForEvent(event, key);
    if (linkKey.length === 1) {
      if (linkHandler(linkKey, { shift: event.shiftKey, event })) event.preventDefault();
    }
  }
}

export function dismissWelcome() {
  if (!getState().welcomeOpen) return false;
  setState({ welcomeOpen: false });
  markWelcomeSeen();
  return true;
}

export function runLeaderAction(key) {
  const action = registry.find((a) => a.mode === 'leader' && a.key === String(key ?? '').toLowerCase() && typeof a.run === 'function');
  if (getState().leaderOpen) setState({ leaderOpen: false });
  if (!action) return false;
  action.run();
  return true;
}

// --- keys overlay -------------------------------------------------------

function keycap(text) {
  const kbd = document.createElement('kbd');
  kbd.className = 'keycap';
  kbd.textContent = text;
  return kbd;
}

function overlayRow(display, label, note, options = {}) {
  const row = document.createElement(options.command ? 'button' : 'div');
  if (options.command) {
    row.type = 'button';
    row.className = 'keys-row keys-cmd';
    row.setAttribute('aria-label', `Fill command ${display}`);
    row.addEventListener('click', () => fillPromptWithCommand(display));
  } else {
    row.className = 'keys-row';
  }
  row.append(keycap(display));
  const name = document.createElement('span');
  name.className = 'keys-name';
  name.textContent = label;
  row.append(name);
  if (note) {
    const n = document.createElement('span');
    n.className = 'keys-note';
    n.textContent = note;
    row.append(n);
  }
  return row;
}

// Clicking a slash command in the ? overlay only fills the prompt and enters
// INSERT; it never runs the command automatically.
function fillPromptWithCommand(display) {
  const dialog = document.getElementById('keys-dialog');
  if (dialog && dialog.open) dialog.close();
  const input = promptInput();
  if (!input) return;
  input.value = `${display} `;
  enterInsert();
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function overlayGroup(title, rows) {
  const group = document.createElement('section');
  group.className = 'keys-group';
  const h = document.createElement('h3');
  h.className = 'keys-group-title';
  h.textContent = title;
  group.append(h);
  for (const r of rows) group.append(r);
  return group;
}

function renderKeysOverlay() {
  const body = document.getElementById('keys-body');
  if (!body) return;
  body.replaceChildren();

  const state = getState();
  const groups = new Map();

  for (const action of registry) {
    if (!action.display) continue;
    const title = action.group || 'Other';
    if (!groups.has(title)) groups.set(title, []);
    const isSlashCommand = title === 'Slash commands';
    groups.get(title).push(
      overlayRow(action.display, action.label, action.note, { command: isSlashCommand })
    );
  }

  // Quick link hotkeys are live data, not static actions.
  if (Array.isArray(state.config?.links) && state.config.links.length) {
    const rows = state.config.links.map((link) =>
      overlayRow(link.hotkey, link.name)
    );
    rows.push(overlayRow('\u25cf', 'a matching tab is already open', 'enter jumps to it'));
    rows.push(overlayRow('shift', 'open a fresh page instead of jumping', 'quick links'));
    rows.push(overlayRow('alt', 'open a quick link in a background tab', 'quick links or alt-click'));
    rows.push(overlayRow('space', 'page actions never open a link', 'c clean up · p park · s saved'));
    groups.set('Quick links', rows);
  }

  groups.set('Palette', paletteHints.map((h) => overlayRow(h.display, h.label)));

  const ordered = [...groups.keys()].sort((a, b) => {
    const ia = GROUP_ORDER.indexOf(a);
    const ib = GROUP_ORDER.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });

  for (const title of ordered) {
    body.append(overlayGroup(title, groups.get(title)));
  }

  const note = document.createElement('p');
  note.className = 'empty-line';
  note.style.marginTop = '18px';
  note.textContent =
    'reserved for the page: u , ? / 1 2 3 esc \u00b7 space opens page actions \u00b7 quick-link keys are letters except u, plus 0 4-9';
  body.append(note);
}

export function openKeysOverlay() {
  const dialog = document.getElementById('keys-dialog');
  if (!dialog) return;
  renderKeysOverlay();
  if (!dialog.open) dialog.showModal();
  dismissHint();
  if (getState().firstRunHint) setState({ firstRunHint: false });
}

export function initKeys() {
  document.addEventListener('keydown', onKeyDown);
  window.addEventListener('blur', () => {
    if (getState().leaderOpen) setState({ leaderOpen: false });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && getState().leaderOpen) setState({ leaderOpen: false });
  });
  const dialog = document.getElementById('keys-dialog');
  if (dialog) {
    dialog.addEventListener('close', () => {
      if (getState().focus === FOCUS.URLBAR && document.hasFocus()) {
        setState({ focus: FOCUS.NORMAL });
      }
    });
  }
}
