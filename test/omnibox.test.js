import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_BANGS,
  OMNIBOX_COMMAND_WORDS,
  OMNIBOX_HINT,
  withXBang,
  parseOmniboxInput,
  encodeTabContent,
  encodeUrlContent,
  encodeOpenContent,
  encodeCmdContent,
  encodeSearchContent,
  decodeOmniboxContent,
  commandHash,
  decodeCommandHash,
  escapeOmniboxText,
  omniboxDescription
} from '../src/parse.js';

test('default bangs include x and the upgrade helper only adds it when missing', () => {
  assert.deepEqual(DEFAULT_BANGS.map((b) => b.prefix), ['yt', 'gh', 'w', 'mdn', 'x']);
  assert.equal(DEFAULT_BANGS.find((b) => b.prefix === 'x').template, 'https://x.com/search?q={q}');
  const withoutX = [{ prefix: 'yt', name: 'YouTube', template: 'https://y.example/?q={q}' }];
  const upgraded = withXBang(withoutX);
  assert.equal(upgraded.length, 2);
  assert.deepEqual(upgraded[1], { prefix: 'x', name: 'X', template: 'https://x.com/search?q={q}' });
  assert.equal(withoutX.length, 1); // does not mutate the input list
  const customX = [{ prefix: 'x', name: 'Custom X', template: 'https://custom.example/?q={q}' }];
  assert.equal(withXBang(customX), customX); // existing x is preserved untouched
  assert.equal(withXBang(undefined), undefined);
});

test('address-bar parser handles empty, bang, command and plain text inputs', () => {
  assert.deepEqual(parseOmniboxInput(''), { kind: 'empty', text: '' });
  assert.deepEqual(parseOmniboxInput('   '), { kind: 'empty', text: '' });

  const yt = parseOmniboxInput('yt ambient');
  assert.equal(yt.kind, 'bang');
  assert.equal(yt.term, 'ambient');
  assert.equal(yt.url, 'https://www.youtube.com/results?search_query=ambient');
  assert.equal(yt.title, "Search YouTube for 'ambient'");
  const gh = parseOmniboxInput('gh react');
  assert.equal(gh.url, 'https://github.com/search?q=react');
  const x = parseOmniboxInput('x firefox');
  assert.equal(x.url, 'https://x.com/search?q=firefox');
  assert.equal(x.title, "Search X for 'firefox'");
  const mdn = parseOmniboxInput('mdn array.map');
  assert.equal(mdn.url, 'https://developer.mozilla.org/en-US/search?q=array.map');
  assert.equal(parseOmniboxInput('yt ambient', DEFAULT_BANGS, false).kind, 'search');
  assert.equal(parseOmniboxInput('yt', DEFAULT_BANGS).kind, 'search');
  assert.equal(parseOmniboxInput('yt   ', DEFAULT_BANGS).kind, 'search');
  assert.equal(parseOmniboxInput('nope term', DEFAULT_BANGS).kind, 'search');

  for (const word of OMNIBOX_COMMAND_WORDS) {
    const parsed = parseOmniboxInput(word);
    assert.equal(parsed.kind, 'command', word);
    assert.equal(parsed.command, word);
    assert.equal(parsed.title, `Run /${word} in ttytab`);
  }
  const park = parseOmniboxInput('park design review');
  assert.equal(park.kind, 'command');
  assert.equal(park.command, 'park design review');
  assert.equal(park.title, 'Run /park design review in ttytab');
  const save = parseOmniboxInput('SAVE  My Set ');
  assert.equal(save.kind, 'command');
  assert.equal(save.command, 'save My Set');
  const copy = parseOmniboxInput('copy all');
  assert.equal(copy.command, 'copy all');

  const plain = parseOmniboxInput('auth');
  assert.deepEqual(plain, { kind: 'search', text: 'auth' });
  assert.deepEqual(parseOmniboxInput('  tt auth  query '), { kind: 'search', text: 'tt auth  query' });
});

test('suggestion content encoding and decoding never has to guess', () => {
  assert.equal(encodeTabContent(42), 'tab:42');
  assert.equal(encodeUrlContent('https://x.com/search?q=a:b'), 'url:https://x.com/search?q=a:b');
  assert.equal(encodeOpenContent('3'), 'open:3');
  assert.equal(encodeCmdContent('park design review'), 'cmd:park design review');
  assert.equal(encodeSearchContent('auth docs'), 'search:auth docs');

  assert.deepEqual(decodeOmniboxContent('tab:42'), { type: 'tab', id: 42 });
  assert.deepEqual(decodeOmniboxContent('tab:abc'), { type: 'tab', id: 'abc' });
  assert.deepEqual(decodeOmniboxContent('url:https://x.com/search?q=a:b'), {
    type: 'url',
    url: 'https://x.com/search?q=a:b'
  });
  assert.deepEqual(decodeOmniboxContent('open:3'), { type: 'open', token: '3' });
  assert.deepEqual(decodeOmniboxContent('open:'), { type: 'open', token: '' });
  assert.deepEqual(decodeOmniboxContent('cmd:park design review'), { type: 'cmd', text: 'park design review' });
  assert.deepEqual(decodeOmniboxContent('search:auth docs'), { type: 'search', text: 'auth docs' });
  assert.deepEqual(decodeOmniboxContent('plain query'), { type: 'search', text: 'plain query' });
  assert.deepEqual(decodeOmniboxContent(''), { type: 'search', text: '' });
});

test('a cmd: entry becomes a page hash and is never executed from the background', () => {
  const content = encodeCmdContent('sweep');
  const decoded = decodeOmniboxContent(content);
  assert.equal(decoded.type, 'cmd');
  assert.equal(decoded.text, 'sweep');
  assert.equal(commandHash(decoded.text), '#cmd=sweep');
  assert.equal(commandHash('park design review'), '#cmd=park%20design%20review');
  assert.equal(decodeCommandHash('#cmd=sweep'), 'sweep');
  assert.equal(decodeCommandHash('#cmd=park%20design%20review'), 'park design review');
  assert.equal(decodeCommandHash('#cmd=%E0%A4%A'), null);
  assert.equal(decodeCommandHash('#other'), null);
  assert.equal(decodeCommandHash(''), null);
  // The background only builds the location hash; no command runner exists in
  // the pure parse/ranking modules, so nothing runs until the page's Enter.
  assert.equal(decodeOmniboxContent('#cmd=park').type, 'search');
});

test('omnibox descriptions stay literal because Firefox treats them as plain text', () => {
  // Verified in real Firefox 162: description text is plain text; Firefox
  // escapes &, < and > itself, so escaping here would display &amp; literally.
  assert.equal(escapeOmniboxText('A & B <tag>'), 'A & B <tag>');
  assert.equal(escapeOmniboxText('plain'), 'plain');
  assert.match(OMNIBOX_HINT, /^ttytab: /);
  assert.match(OMNIBOX_HINT, /yt, gh, x, w, mdn/);
  assert.match(OMNIBOX_HINT, /command like park/);
});


test('omnibox descriptions use a trimmed host or short URL without tracking queries', () => {
  assert.equal(
    omniboxDescription({ title: 'Auth service dashboard', url: 'https://www.auth.example/app?utm_source=mail#top' }),
    'Auth service dashboard \u2014 auth.example'
  );
  assert.equal(
    omniboxDescription({ title: 'A & B <i>', url: 'https://docs.example/guide' }),
    'A & B <i> \u2014 docs.example'
  );
  assert.equal(
    omniboxDescription({ title: '', url: 'https://docs.example/guide?utm_medium=x#part' }),
    'docs.example/guide'
  );
  assert.equal(
    omniboxDescription({ title: 'https://x.example/path', url: 'https://x.example/path?q=1' }),
    'x.example/path'
  );
  assert.equal(
    omniboxDescription({ title: 'Local', url: 'http://127.0.0.1:8791/alpha?token=secret' }),
    'Local \u2014 127.0.0.1'
  );
  assert.equal(
    omniboxDescription({ title: '', url: 'http://127.0.0.1:8791/alpha' }),
    '127.0.0.1:8791/alpha'
  );
  const longPath = `https://example.com/${'a'.repeat(80)}?utm_source=x`;
  const desc = omniboxDescription({ title: '', url: longPath });
  assert.ok(desc.length <= 52, `length ${desc.length}`);
  assert.ok(desc.endsWith('\u2026'));
  assert.ok(!desc.includes('?'));
  assert.equal(omniboxDescription({ title: 'Plain title' }), 'Plain title');
  assert.equal(omniboxDescription({ title: 'javascript:alert(1)', url: 'javascript:alert(1)' }), 'javascript:alert(1)');
});
