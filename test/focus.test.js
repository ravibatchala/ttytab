import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reduceFocus, FOCUS } from '../src/focus.js';

test('urlbar moves to normal when the window gains focus', () => {
  assert.equal(reduceFocus(FOCUS.URLBAR, { type: 'window-focus' }), FOCUS.NORMAL);
});

test('window blur always falls back to urlbar', () => {
  assert.equal(reduceFocus(FOCUS.NORMAL, { type: 'window-blur' }), FOCUS.URLBAR);
  assert.equal(reduceFocus(FOCUS.INSERT, { type: 'window-blur' }), FOCUS.URLBAR);
  assert.equal(reduceFocus(FOCUS.NORMAL, { type: 'hidden' }), FOCUS.URLBAR);
});

test('insert is entered from any state and survives refocus', () => {
  assert.equal(reduceFocus(FOCUS.URLBAR, { type: 'insert' }), FOCUS.INSERT);
  assert.equal(reduceFocus(FOCUS.NORMAL, { type: 'insert' }), FOCUS.INSERT);
  assert.equal(reduceFocus(FOCUS.INSERT, { type: 'window-focus' }), FOCUS.INSERT);
});

test('a page click returns to normal', () => {
  assert.equal(reduceFocus(FOCUS.URLBAR, { type: 'page-click' }), FOCUS.NORMAL);
  assert.equal(reduceFocus(FOCUS.INSERT, { type: 'page-click' }), FOCUS.NORMAL);
});

test('input blur lands in normal with page focus, urlbar without', () => {
  assert.equal(reduceFocus(FOCUS.INSERT, { type: 'input-blur', hasFocus: true }), FOCUS.NORMAL);
  assert.equal(reduceFocus(FOCUS.INSERT, { type: 'input-blur', hasFocus: false }), FOCUS.URLBAR);
});

test('unknown events leave the state alone', () => {
  assert.equal(reduceFocus(FOCUS.NORMAL, { type: 'nope' }), FOCUS.NORMAL);
});
