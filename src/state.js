// Single source of truth for the page. Modules update it, ui.js renders it.

const state = {
  focus: 'urlbar',
  query: '',
  rows: [],
  selected: 0,
  paletteOpen: false,
  paletteFoot: '',
  config: null,
  today: '',
  todayEditing: false,
  counts: { tabs: 0, stale: 0, dupes: 0 },
  continueSlots: [],
  swept: [],
  savedPages: [],
  drawerOpen: false,
  toast: null,
  containers: {},
  firstRunHint: true
};

const subscribers = new Set();

export function getState() {
  return state;
}

export function setState(patch) {
  Object.assign(state, patch);
  for (const fn of subscribers) fn(state);
}

export function subscribe(fn) {
  subscribers.add(fn);
  fn(state);
  return () => subscribers.delete(fn);
}
