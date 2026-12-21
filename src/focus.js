// Explicit focus state machine. Three states: urlbar, normal, insert.
// Firefox puts focus in the address bar on a new tab, so the page starts in
// urlbar and only moves on when the window actually gains focus.

import { getState, setState } from './state.js';

export const FOCUS = {
  URLBAR: 'urlbar',
  NORMAL: 'normal',
  INSERT: 'insert'
};

// Pure reducer, unit-tested without a DOM.
export function reduceFocus(current, event) {
  switch (event.type) {
    case 'window-focus':
      return current === FOCUS.INSERT ? FOCUS.INSERT : FOCUS.NORMAL;
    case 'window-blur':
    case 'hidden':
      return FOCUS.URLBAR;
    case 'page-click':
      return FOCUS.NORMAL;
    case 'insert':
      return FOCUS.INSERT;
    case 'input-blur':
      return event.hasFocus ? FOCUS.NORMAL : FOCUS.URLBAR;
    default:
      return current;
  }
}

function dispatch(event) {
  const current = getState().focus;
  const next = reduceFocus(current, event);
  if (next !== current) setState({ focus: next });
}

export function promptInput() {
  return document.getElementById('prompt');
}

// Enter INSERT: focus the prompt and point the caret at the end.
export function enterInsert({ select = false } = {}) {
  const input = promptInput();
  if (!input) return;
  dispatch({ type: 'insert' });
  input.focus();
  if (select) input.select();
  else input.setSelectionRange(input.value.length, input.value.length);
}

export function initFocus() {
  const input = promptInput();
  dispatch({ type: document.hasFocus() ? 'window-focus' : 'window-blur' });

  window.addEventListener('focus', () => {
    if (document.hasFocus()) dispatch({ type: 'window-focus' });
  });

  window.addEventListener('blur', () => {
    if (!document.hasFocus()) dispatch({ type: 'window-blur' });
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) dispatch({ type: 'hidden' });
    else dispatch({ type: document.hasFocus() ? 'window-focus' : 'window-blur' });
  });

  // Any click on the page leaves URL BAR and INSERT. Clicks inside a modal
  // dialog or on the prompt are handled by their own listeners.
  document.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('dialog')) return;
    // Clicks on the prompt, a hint, or a palette row leave focus in the input.
    if (document.activeElement === promptInput()) {
      dispatch({ type: 'insert' });
      return;
    }
    dispatch({ type: 'page-click' });
  });

  if (input) {
    input.addEventListener('focus', () => dispatch({ type: 'insert' }));
    input.addEventListener('blur', () => {
      if (getState().focus === FOCUS.INSERT) {
        dispatch({ type: 'input-blur', hasFocus: document.hasFocus() });
      }
    });
  }
}
