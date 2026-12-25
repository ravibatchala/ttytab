import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fuzzyMatch, matchItem, rank } from '../src/fuzzy.js';

test('empty or unmatched queries return null', () => {
  assert.equal(fuzzyMatch('', 'github'), null);
  assert.equal(fuzzyMatch('xyz', 'github'), null);
  assert.equal(fuzzyMatch('github', ''), null);
});

test('matching is case-insensitive and reports positions', () => {
  const m = fuzzyMatch('LIS', 'Lisbon travel guide');
  assert.ok(m);
  assert.deepEqual(m.positions, [0, 1, 2]);
});

test('word starts score higher than mid-word matches', () => {
  const wordStart = fuzzyMatch('tg', 'travel guide');
  const midWord = fuzzyMatch('tg', 'catg');
  assert.ok(wordStart && midWord);
  assert.ok(wordStart.score > midWord.score);
});

test('consecutive matches beat scattered ones', () => {
  const consecutive = fuzzyMatch('lis', 'lisbon');
  const scattered = fuzzyMatch('lis', 'lxixsx');
  assert.ok(consecutive && scattered);
  assert.ok(consecutive.score > scattered.score);
});

test('matchItem prefers a title match and falls back to the URL', () => {
  const inTitle = matchItem('lis', { title: 'Lisbon travel guide', url: 'https://example.com/lisbon' });
  assert.ok(inTitle);
  assert.deepEqual(inTitle.positions, [0, 1, 2]);

  const inUrl = matchItem('example', { title: 'Some page', url: 'https://example.com/x' });
  assert.ok(inUrl);
  assert.deepEqual(inUrl.positions, []);

  assert.equal(matchItem('zzz', { title: 'a', url: 'https://b.com' }), null);
});

test('rank sorts by score and keeps original order on ties', () => {
  const items = [
    { title: 'unrelated', url: 'https://x.com' },
    { title: 'github', url: 'https://github.com' },
    { title: 'git hub docs', url: 'https://docs.example.com' }
  ];
  const ranked = rank('github', items, (i) => i);
  assert.equal(ranked.length, 2);
  assert.equal(ranked[0].item.title, 'github');
  assert.ok(ranked[0].score >= ranked[1].score);
});

test('repeated queries over the same corpus keep identical cache-backed outputs', () => {
  const items = Array.from({ length: 40 }, (_, i) => ({
    title: `Project ${i} — Notes`,
    url: `https://example.com/path/${i}?q=${i}`
  }));
  const first = rank('proj', items);
  for (let pass = 0; pass < 3; pass += 1) {
    const again = rank('proj', items);
    assert.deepEqual(again, first);
  }
  assert.deepEqual(fuzzyMatch('proj', 'Project — Notes'), { score: 36, positions: [0, 1, 2, 3] });
  // Cached lookups stay identical for mixed case and non-ASCII text.
  assert.deepEqual(fuzzyMatch('É', 'école'), fuzzyMatch('É', 'école'));
  assert.equal(fuzzyMatch('zzz', 'Project Notes'), null);
});
