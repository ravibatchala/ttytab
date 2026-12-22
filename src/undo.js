// Unified single-slot undo. A new destructive action replaces the previous
// slot; `u` runs it while its toast is visible (10 seconds by default).

import { getState, showToast, hideToast } from './state.js';
import { registerKey } from './keys.js';

export const UNDO_WINDOW = 10000;

let slot = null;
let expireTimer = null;

function clearSlot() {
  if (expireTimer) {
    clearTimeout(expireTimer);
    expireTimer = null;
  }
  slot = null;
}

// Arm the single undo slot and show its toast. The stored slot shape is
// { label, undoFn, expiresAt }.
export function armUndo({ label, undoFn, duration = UNDO_WINDOW, now = Date.now() } = {}) {
  if (typeof label !== 'string' || !label || typeof undoFn !== 'function') return null;
  clearSlot();
  const ms = Number.isFinite(duration) && duration > 0 ? duration : UNDO_WINDOW;
  slot = { label, undoFn, expiresAt: now + ms };
  const entry = slot;
  expireTimer = setTimeout(() => {
    if (slot === entry) clearSlot();
  }, ms);
  showToast(label, { undo: true, duration: ms });
  return slot;
}

export function getPendingUndo() {
  return slot ? { ...slot } : null;
}

export function hasPendingUndo(now = Date.now()) {
  return Boolean(slot && slot.expiresAt > now && getState().toast && getState().toast.undo);
}

export function clearUndo() {
  clearSlot();
}

// Run the armed undo (if its toast is still visible and it has not expired).
// Undo errors are reported as a toast rather than thrown to the key handler.
export async function undoLast() {
  const toast = getState().toast;
  if (!slot || slot.expiresAt <= Date.now() || !toast || !toast.undo) {
    showToast('nothing to undo', { duration: 2000 });
    return false;
  }
  const entry = slot;
  clearSlot();
  hideToast();
  try {
    await entry.undoFn();
    return true;
  } catch (err) {
    const message = err && typeof err.message === 'string' && err.message ? err.message : String(err || '');
    showToast(message ? `undo failed: ${message}` : 'undo failed', { duration: 3000 });
    return false;
  }
}

export function initUndo() {
  registerKey({
    id: 'undo',
    key: 'u',
    display: 'u',
    label: 'Undo the last action',
    group: 'Tabs',
    mode: 'normal',
    run: () => undoLast()
  });
}
