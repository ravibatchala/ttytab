// Single source of truth for the page. Modules update it, ui.js renders it.

const state = {
  focus: 'urlbar',
  query: '',
  rows: [],
  rowsLabel: '',
  selected: 0,
  paletteOpen: false,
  paletteFoot: '',
  config: null,
  firefoxTheme: null,
  counts: { tabs: 0, stale: 0, dupes: 0 },
  reclaimedTabs: 0,
  continueSlots: [],
  parkFlow: null,
  leaderOpen: false,
  welcomeOpen: false,
  parkTipDismissed: false,
  swept: [],
  namedSessions: [],
  savedPages: [],
  readArchive: [],
  drawerOpen: false,
  drawerMode: 'active',
  toast: null,
  openLinkIds: [],
  firstRunHint: true,
  hintOpens: 1,
  hintDismissed: false,
  leaderUsed: false
};

const subscribers = new Set();

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, patch);
  for (const fn of subscribers) fn(state);
}

let toastTimer = null;

export function showToast(text, { undo = false, duration = 3000 } = {}) {
  clearTimeout(toastTimer);
  setState({ toast: { text, undo, duration } });
  toastTimer = setTimeout(() => {
    if (getState().toast) setState({ toast: null });
  }, duration);
}

export function hideToast() {
  clearTimeout(toastTimer);
  if (getState().toast) setState({ toast: null });
}

export function subscribe(fn) {
  subscribers.add(fn);
  fn(state);
  return () => subscribers.delete(fn);
}
