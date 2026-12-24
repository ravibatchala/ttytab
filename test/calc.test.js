import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCalc, calcResult, formatNumber } from '../src/calc.js';

test('precedence, parentheses and decimals', () => {
  assert.equal(parseCalc('1+2*3'), 7);
  assert.equal(parseCalc('(1+2)*3'), 9);
  assert.equal(parseCalc('10 - 4 - 3'), 3);
  assert.equal(parseCalc('.5 + 1.25'), 1.75);
  assert.equal(parseCalc(' 2 * ( 3 + 4 ) '), 14);
});

test('power is right-associative and unary minus binds looser', () => {
  assert.equal(parseCalc('2^3^2'), 512);
  assert.equal(parseCalc('-2^2'), -4);
  assert.equal(parseCalc('2^-1'), 0.5);
  assert.equal(parseCalc('--5'), 5);
});

test('modulo and percent-style division by zero', () => {
  assert.equal(parseCalc('10 % 3'), 1);
  assert.equal(parseCalc('1/0'), null);
  assert.equal(parseCalc('5 % 0'), null);
  assert.equal(parseCalc('1/(2-2)'), null);
});

test('hostile input is rejected without eval', () => {
  for (const bad of ['', '   ', '((((', '2+', '1e3', 'alert(1)', 'process.exit()', '1..2', '0x10', '2^2^2^9', '9'.repeat(300)]) {
    assert.equal(parseCalc(bad), null, `expected null for ${JSON.stringify(bad)}`);
  }
});

test('calcResult formats numbers and ignores plain numbers', () => {
  assert.equal(calcResult('1480 * 0.18'), '266.4');
  assert.equal(calcResult('0.1 + 0.2'), '0.3');
  assert.equal(calcResult('42'), null);
  assert.equal(calcResult('hello'), null);
  assert.equal(calcResult('1/0'), null);
});

test('formatNumber keeps sensible precision', () => {
  assert.equal(formatNumber(0), '0');
  assert.equal(formatNumber(1 / 3), '0.333333333333');
  assert.equal(formatNumber(1e20), '1e20');
  assert.equal(formatNumber(Infinity), null);
});
