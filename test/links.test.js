import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LINKS,
  normalizeLinkUrl,
  suggestHotkey,
  validateLinkInput,
  linkForHotkey,
  findJumpTarget,
  linkHasOpenTab,
  openLinkIdsFor,
  quickLinkParts
} from '../src/links.js';

test('default links cover the seven expected hotkeys', () => {
  assert.deepEqual(DEFAULT_LINKS.map((l) => l.hotkey).join(''), 'gmycdnr');
  assert.equal(new Set(DEFAULT_LINKS.map((l) => l.id)).size, DEFAULT_LINKS.length);
});

test('normalizeLinkUrl adds https and rejects non-http urls', () => {
  assert.equal(normalizeLinkUrl('github.com'), 'https://github.com');
  assert.equal(normalizeLinkUrl('https://mail.google.com/mail/u/0/'), 'https://mail.google.com/mail/u/0');
  assert.equal(normalizeLinkUrl('http://localhost:3000/'), 'http://localhost:3000');
  assert.equal(normalizeLinkUrl('localhost:3000'), 'http://localhost:3000');
  assert.equal(normalizeLinkUrl('127.0.0.1:8080/a'), 'http://127.0.0.1:8080/a');
  assert.equal(normalizeLinkUrl('example.com:8080/a'), 'https://example.com:8080/a');
  assert.equal(normalizeLinkUrl('https://example.com/article?id=42&ref=abc#section'), 'https://example.com/article?id=42&ref=abc');
  assert.equal(normalizeLinkUrl('https://example.com/?q=firefox'), 'https://example.com?q=firefox');
  assert.equal(normalizeLinkUrl('javascript:alert(1)'), null);
  assert.equal(normalizeLinkUrl('not a url'), null);
  assert.equal(normalizeLinkUrl(''), null);
});

test('suggestHotkey picks the first unused letter and never a reserved key', () => {
  const links = [{ id: 'a', hotkey: 'c' }];
  assert.equal(suggestHotkey('calendar', links), 'a');
  // s/l/t/c/p are ordinary link keys now; only u and 1-3 are reserved.
  assert.equal(suggestHotkey('sweep', [{ id: 's1', hotkey: 'x' }, { id: 's2', hotkey: 'w' }]), 's');
  assert.equal(suggestHotkey('links', [{ id: 's1', hotkey: 'l' }]), 'i');
  // editing a link ignores its own hotkey
  assert.equal(suggestHotkey('calendar', [{ id: 'a', hotkey: 'c' }], 'a'), 'c');
  // all free letters taken -> digits 0, 4-9 only
  const allFreeLetters = 'abcdefghijklmnopqrstuvwxyz'.split('').filter((h) => h !== 'u').map((h, i) => ({ id: `l${i}`, hotkey: h }));
  assert.equal(suggestHotkey('anything', allFreeLetters), '0');
  // reserved keys never suggested
  for (const name of ['sweep', 'links', 'today', 'undo', 'config']) {
    const h = suggestHotkey(name, []);
    assert.ok(!['u', '1', '2', '3', '/', '?', ','].includes(h), `bad suggestion ${h} for ${name}`);
  }
});

test('validateLinkInput rejects reserved, invalid and duplicate hotkeys', () => {
  const links = [{ id: 'github', name: 'github', url: 'https://github.com', hotkey: 'g' }];

  const reserved = validateLinkInput({ name: 'undo', url: 'https://undo.example', hotkey: 'u' }, links);
  assert.equal(reserved.ok, false);
  assert.match(reserved.errors.hotkey, /reserved/);

  for (const k of ['1', '2', '3', '/', '?', ',', 'u']) {
    assert.equal(validateLinkInput({ name: 'x', url: 'https://x.example', hotkey: k }, links).ok, false, k);
  }
  for (const k of ['s', 'l', 't', 'c', 'p', '0', '4', '9']) {
    assert.equal(validateLinkInput({ name: 'x', url: 'https://x.example', hotkey: k }, links).ok, true, k);
  }

  const dup = validateLinkInput({ name: 'gitlab', url: 'https://gitlab.com', hotkey: 'g' }, links);
  assert.equal(dup.ok, false);
  assert.match(dup.errors.hotkey, /already used/);

  const editing = validateLinkInput({ name: 'github', url: 'https://github.com', hotkey: 'g' }, links, 'github');
  assert.equal(editing.ok, true);

  const bad = validateLinkInput({ name: '', url: 'nope', hotkey: '!' }, links);
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.name && bad.errors.url && bad.errors.hotkey);

  const good = validateLinkInput({ name: 'Docs', url: 'docs.example', hotkey: 'o' }, links);
  assert.equal(good.ok, true);
  assert.deepEqual(good.link, {
    id: 'docs',
    name: 'Docs',
    url: 'https://docs.example',
    hotkey: 'o',
    whenOpen: 'jump'
  });

  assert.equal(validateLinkInput({ name: 'Docs', url: 'docs.example', hotkey: 'o', whenOpen: 'exact' }, links).link.whenOpen, 'exact');
  assert.equal(validateLinkInput({ name: 'Docs', url: 'docs.example', hotkey: 'o', whenOpen: 'new' }, links).link.whenOpen, 'new');
  const badMode = validateLinkInput({ name: 'Docs', url: 'docs.example', hotkey: 'o', whenOpen: 'sometimes' }, links);
  assert.equal(badMode.ok, false);
  assert.match(badMode.errors.whenOpen, /jump, exact or new/);
});

test('linkForHotkey is case-insensitive', () => {
  assert.equal(linkForHotkey(DEFAULT_LINKS, 'G').id, 'github');
  assert.equal(linkForHotkey(DEFAULT_LINKS, 'z'), null);
});

test('whenOpen modes: jump by site, exact by normalised url, new never jumps', () => {
  const tabs = [
    { id: 1, windowId: 1, url: 'https://github.com/org/repo', lastAccessed: 300 },
    { id: 2, windowId: 1, url: 'https://github.com/?utm_source=x', lastAccessed: 100 }
  ];
  const jump = { url: 'https://github.com', whenOpen: 'jump' };
  const exact = { url: 'https://github.com', whenOpen: 'exact' };
  const fresh = { url: 'https://github.com', whenOpen: 'new' };
  assert.equal(findJumpTarget(jump, tabs, 1).id, 1);
  assert.equal(findJumpTarget(exact, tabs, 1).id, 2);
  assert.equal(findJumpTarget(exact, [{ id: 3, windowId: 1, url: 'https://github.com/org/repo' }], 1), null);
  assert.equal(findJumpTarget(fresh, tabs, 1), null);
  assert.equal(findJumpTarget({ url: 'https://github.com/org/docs', whenOpen: 'exact' }, [
    { id: 4, windowId: 1, url: 'https://github.com/org/docs/issues' }
  ], 1), null);
});

test('quick-link open dots skip new links and report matching links', () => {
  const tabs = [{ id: 1, windowId: 1, url: 'https://github.com/org/repo', lastAccessed: 1 }];
  const links = [
    { id: 'gh', url: 'https://github.com', whenOpen: 'jump' },
    { id: 'gh-new', url: 'https://github.com', whenOpen: 'new' },
    { id: 'gh-exact', url: 'https://github.com/org/repo', whenOpen: 'exact' },
    { id: 'other', url: 'https://example.com', whenOpen: 'jump' }
  ];
  assert.deepEqual(openLinkIdsFor(links, tabs, 1), ['gh', 'gh-exact']);
  assert.equal(linkHasOpenTab(links[1], tabs, 1), false);
});

test('quick-link parts always separate the hotkey and a readable name', () => {
  assert.deepEqual(quickLinkParts({ name: 'x', url: 'https://x.com', hotkey: 'x' }), [
    { className: 'ql-key', text: 'x' },
    { className: 'ql-name', text: 'x.com' }
  ]);
  assert.deepEqual(quickLinkParts({ name: 'X', url: 'https://www.x.com/path', hotkey: 'x' }), [
    { className: 'ql-key', text: 'x' },
    { className: 'ql-name', text: 'x.com' }
  ]);
  assert.deepEqual(quickLinkParts({ name: 'x', hotkey: 'x' }), [
    { className: 'ql-key', text: 'x' },
    { className: 'ql-name', text: 'x' }
  ]);
  assert.deepEqual(quickLinkParts({ name: 'github', url: 'https://github.com', hotkey: 'g' }), [
    { className: 'ql-key', text: 'g' },
    { className: 'ql-name', text: 'github' }
  ]);
});

test('findJumpTarget matches origin and path prefix, preferring the current window', () => {
  const link = { url: 'https://github.com' };
  const tabs = [
    { id: 1, windowId: 2, url: 'https://github.com/org/repo', lastAccessed: 300 },
    { id: 2, windowId: 1, url: 'https://github.com/me', lastAccessed: 100 },
    { id: 3, windowId: 1, url: 'https://github.com.evil.example/', lastAccessed: 900 },
    { id: 4, windowId: 1, url: 'https://gitlab.com/', lastAccessed: 900 }
  ];
  const target = findJumpTarget(link, tabs, 1);
  assert.equal(target.id, 2);

  // without a current-window match, most recently accessed wins
  assert.equal(findJumpTarget(link, tabs, 9).id, 1);

  // path-prefixed links only jump to tabs under that path
  const docs = { url: 'https://github.com/org/docs' };
  assert.equal(findJumpTarget(docs, [{ id: 5, windowId: 1, url: 'https://github.com/org/repo', lastAccessed: 5 }], 1), null);
  assert.equal(
    findJumpTarget(docs, [{ id: 6, windowId: 1, url: 'https://github.com/org/docs/issues?utm_source=x', lastAccessed: 5 }], 1).id,
    6
  );
});
