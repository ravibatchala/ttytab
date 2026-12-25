import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armUndo, undoLast, hasPendingUndo, getPendingUndo, clearUndo } from '../src/undo.js';
import { getState, showToast, hideToast } from '../src/state.js';

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('new destructive actions stack and u walks back through them', async () => {
  const calls = [];
  armUndo({ label: 'first action', undoFn: async () => calls.push('first'), duration: 500 });
  const slot = getPendingUndo();
  assert.deepEqual(Object.keys(slot).sort(), ['expiresAt', 'label', 'undoFn']);
  assert.equal(slot.label, 'first action');
  assert.equal(typeof slot.expiresAt, 'number');
  assert.equal(getState().toast.text, 'first action');
  assert.equal(getState().toast.undo, true);

  armUndo({ label: 'second action', undoFn: async () => calls.push('second'), duration: 500 });
  assert.equal(getPendingUndo().label, 'second action');
  assert.equal(getState().toast.text, 'second action');
  assert.equal(await undoLast(), true);
  assert.deepEqual(calls, ['second']);
  // The earlier entry is still available; its toast re-arms for a second u.
  assert.equal(getPendingUndo().label, 'first action');
  assert.equal(getState().toast.text, 'first action');
  assert.equal(getState().toast.undo, true);
  assert.equal(await undoLast(), true);
  assert.deepEqual(calls, ['second', 'first']);
  assert.equal(getPendingUndo(), null);
  assert.equal(getState().toast, null);
  assert.equal(await undoLast(), false);
  assert.equal(getState().toast.text, 'nothing to undo');
  hideToast();
});

test('the undo stack is capped at its limit', async () => {
  clearUndo();
  hideToast();
  for (let i = 0; i < 12; i += 1) {
    armUndo({ label: `action ${i}`, undoFn: async () => {}, duration: 5000 });
  }
  let count = 0;
  while (await undoLast()) count += 1;
  assert.equal(count, 8);
  hideToast();
});

test('undo expires after its window and hides the slot', async () => {
  let called = false;
  armUndo({ label: 'short lived', undoFn: async () => { called = true; }, duration: 20 });
  assert.equal(hasPendingUndo(), true);
  await wait(45);
  assert.equal(hasPendingUndo(), false);
  assert.equal(getPendingUndo(), null);
  assert.equal(await undoLast(), false);
  assert.equal(called, false);
  assert.equal(getState().toast.text, 'nothing to undo');
  hideToast();
});

test('undo errors are shown as a toast instead of throwing', async () => {
  armUndo({
    label: 'dropped item',
    undoFn: async () => { throw new Error('tab 9 no longer exists'); },
    duration: 500
  });
  assert.equal(await undoLast(), false);
  const toast = getState().toast;
  assert.ok(toast);
  assert.equal(toast.undo, false);
  assert.match(toast.text, /undo failed/);
  assert.match(toast.text, /tab 9 no longer exists/);
  assert.equal(getPendingUndo(), null);
  hideToast();
});

test('a non-undo toast makes the slot unavailable and nothing to undo is shown', async () => {
  let called = false;
  armUndo({ label: 'drop', undoFn: async () => { called = true; }, duration: 500 });
  showToast('some other message');
  assert.equal(hasPendingUndo(), false);
  assert.equal(await undoLast(), false);
  assert.equal(called, false);
  assert.equal(getState().toast.text, 'nothing to undo');
  clearUndo();
  hideToast();
});

test('invalid undo arguments are ignored', () => {
  clearUndo();
  assert.equal(armUndo({ label: '', undoFn: () => {} }), null);
  assert.equal(armUndo({ label: 'x', undoFn: null }), null);
  assert.equal(getPendingUndo(), null);
});
