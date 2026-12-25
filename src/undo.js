// Unified multi-step undo. Every destructive action pushes onto a short
// stack; `u` (or the toast's undo button) pops the newest entry while its
// toast is visible (10 seconds by default). When an undo succeeds and an
// earlier entry has not expired, its toast re-arms so repeated `u` walks back
// through the stack.

import { getState, showToast, hideToast } from './state.js';
import { registerKey } from './keys.js';

export const UNDO_WINDOW = 10000;
export const UNDO_STACK_LIMIT = 8;

let stack = [];
let topTimer = null;

function clearTopTimer() {
  if (topTimer) {
    clearTimeout(topTimer);
    topTimer = null;
  }
}

// Entries are pushed newest last, so the newest entry also has the latest
// expiry. Dropping expired entries from the front is therefore enough.
function prune(now = Date.now()) {
  while (stack.length && stack[0].expiresAt <= now) stack.shift();
}

function top() {
  return stack.length ? stack[stack.length - 1] : null;
}

function scheduleTopExpiry() {
  clearTopTimer();
  const entry = top();
  if (!entry) return;
  const delay = Math.max(0, entry.expiresAt - Date.now());
  topTimer = setTimeout(() => {
    topTimer = null;
    prune();
    if (!stack.length && getState().toast && getState().toast.undo) hideToast();
  }, delay);
}

// Arm a new undo entry and show its toast. The stored entry shape is
// { label, undoFn, expiresAt }.
export function armUndo({ label, undoFn, duration = UNDO_WINDOW, now = Date.now() } = {}) {
  if (typeof label !== 'string' || !label || typeof undoFn !== 'function') return null;
  prune(now);
  const ms = Number.isFinite(duration) && duration > 0 ? duration : UNDO_WINDOW;
  const entry = { label, undoFn, expiresAt: now + ms };
  stack.push(entry);
  if (stack.length > UNDO_STACK_LIMIT) stack = stack.slice(-UNDO_STACK_LIMIT);
  scheduleTopExpiry();
  showToast(label, { undo: true, duration: ms });
  return { ...entry };
}

export function getPendingUndo(now = Date.now()) {
  prune(now);
  const entry = top();
  return entry ? { ...entry } : null;
}

export function hasPendingUndo(now = Date.now()) {
  prune(now);
  return Boolean(stack.length && getState().toast && getState().toast.undo);
}

export function clearUndo() {
  clearTopTimer();
  stack = [];
}

// Run the newest armed undo (if its toast is still visible and it has not
// expired). Undo errors are reported as a toast rather than thrown to the key
// handler.
export async function undoLast() {
  const now = Date.now();
  prune(now);
  const toast = getState().toast;
  if (!stack.length || !toast || !toast.undo) {
    showToast('nothing to undo', { duration: 2000 });
    return false;
  }
  const entry = stack.pop();
  clearTopTimer();
  hideToast();
  try {
    await entry.undoFn();
  } catch (err) {
    const message = err && typeof err.message === 'string' && err.message ? err.message : String(err || '');
    showToast(message ? `undo failed: ${message}` : 'undo failed', { duration: 3000 });
    return false;
  }
  // Re-arm the toast for the previous entry so u can be pressed again.
  const previous = top();
  if (previous) {
    const remaining = previous.expiresAt - Date.now();
    if (remaining > 250) {
      scheduleTopExpiry();
      showToast(previous.label, { undo: true, duration: remaining });
    } else {
      prune();
    }
  }
  return true;
}

export function initUndo() {
  registerKey({
    id: 'undo',
    key: 'u',
    display: 'u',
    label: 'Undo the last action (press again to step back)',
    group: 'Tabs',
    mode: 'normal',
    run: () => undoLast()
  });
}
