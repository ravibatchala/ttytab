import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { defaultConfig, validateConfig, coerceConfig, validateLinksList, applyKeepAfterOpeningDefault } from '../src/config.js';
import { hintRowVisible } from '../src/storage.js';

function validRaw(overrides = {}) {
  return { ...defaultConfig(), ...overrides };
}

test('bang settings default cleanly and validate', () => {
  const cfg = defaultConfig();
  assert.equal(cfg.bangsEnabled, true);
  assert.deepEqual(cfg.bangs.map((b) => b.prefix), ['yt', 'gh', 'w', 'mdn', 'x']);
  assert.equal(validateConfig(cfg).ok, true);
  assert.equal(validateConfig(validRaw({ bangsEnabled: 'yes' })).ok, false);
  const bad = validateConfig(validRaw({ bangs: [
    { prefix: 'TOO_LONG', name: '', template: 'http://example.com/?q={q}', extra: 1 },
    { prefix: 'yt', name: 'One', template: 'https://a.example/?q={q}' },
    { prefix: 'yt', name: 'Two', template: 'https://b.example/?q={q}' }
  ] }));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some((e) => e.includes('bangs[0].prefix')));
  assert.ok(bad.errors.some((e) => e.includes('bangs[0].name')));
  assert.ok(bad.errors.some((e) => e.includes('bangs[0].template')));
  assert.ok(bad.errors.some((e) => e.includes('unknown field "extra"')));
  assert.ok(bad.errors.some((e) => e.includes('duplicate prefix "yt"')));
  const good = validateConfig(validRaw({ bangs: [{ prefix: 'x1', name: 'X', template: 'https://x.example/?q={q}' }], bangsEnabled: false }));
  assert.equal(good.ok, true);
  assert.deepEqual(good.config.bangs, [{ prefix: 'x1', name: 'X', template: 'https://x.example/?q={q}' }]);
  assert.equal(good.config.bangsEnabled, false);
  const legacy = { ...defaultConfig() };
  delete legacy.bangs;
  delete legacy.bangsEnabled;
  const coerced = coerceConfig(legacy);
  assert.equal(coerced.bangsEnabled, true);
  assert.equal(coerced.bangs.length, 5);
});

test('showHints defaults to auto and the hint row precedence follows it', () => {
  assert.equal(defaultConfig().showHints, 'auto');
  for (const good of ['auto', 'always', 'never']) {
    assert.equal(validateConfig(validRaw({ showHints: good })).ok, true, good);
  }
  for (const bad of ['sometimes', '', true, null]) {
    const res = validateConfig(validRaw({ showHints: bad }));
    assert.equal(res.ok, false, String(bad));
    assert.ok(res.errors.some((e) => e.startsWith('showHints:')));
  }
  const legacy = { ...defaultConfig() };
  delete legacy.showHints;
  assert.equal(coerceConfig(legacy).showHints, 'auto');
  assert.equal(hintRowVisible('auto', 1, false), true);
  assert.equal(hintRowVisible('auto', 5, false), true);
  assert.equal(hintRowVisible('auto', 6, false), false);
  assert.equal(hintRowVisible('auto', 2, true), false);
  assert.equal(hintRowVisible('always', 99, true), true);
  assert.equal(hintRowVisible('never', 1, false), false);
});

test('showSingleClosedTabs defaults off and validates as a boolean', () => {
  assert.equal(defaultConfig().showSingleClosedTabs, false);
  assert.equal(validateConfig(validRaw({ showSingleClosedTabs: true })).ok, true);
  assert.equal(validateConfig(validRaw({ showSingleClosedTabs: false })).ok, true);
  for (const bad of ['yes', 1, null]) {
    const res = validateConfig(validRaw({ showSingleClosedTabs: bad }));
    assert.equal(res.ok, false);
    assert.ok(res.errors.some((e) => e.startsWith('showSingleClosedTabs:')));
  }
  const legacy = defaultConfig();
  delete legacy.syncSettings;
  assert.equal(coerceConfig(legacy).showSingleClosedTabs, false);
  assert.equal('syncSettings' in validateConfig(validRaw({})).config, false);
});

test('uiScale defaults to normal and validates compact / normal / wide', () => {
  assert.equal(defaultConfig().uiScale, 'normal');
  for (const good of ['compact', 'normal', 'wide']) {
    const res = validateConfig(validRaw({ uiScale: good }));
    assert.equal(res.ok, true, good);
    assert.equal(res.config.uiScale, good);
  }
  for (const bad of ['large', '', 1, null, true]) {
    const res = validateConfig(validRaw({ uiScale: bad }));
    assert.equal(res.ok, false, String(bad));
    assert.ok(res.errors.some((e) => e.startsWith('uiScale:')), String(bad));
  }
  const legacy = { ...defaultConfig() };
  delete legacy.uiScale;
  assert.equal(coerceConfig(legacy).uiScale, 'normal');
});

test('manifest overrides only the new tab with the bundled raster icons', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.chrome_url_overrides.newtab, 'ttytab/ttytab.html');
  // The redundant homepage override (and its install prompt) is intentionally gone.
  assert.equal('chrome_settings_overrides' in manifest, false);
  // Android is not declared until a touch UI exists.
  assert.equal('gecko_android' in manifest.browser_specific_settings, false);
  assert.equal(fs.existsSync(new URL('../ttytab/ttytab.html', import.meta.url)), true);
  for (const size of ['16', '32', '48', '96', '128']) {
    assert.equal(manifest.icons[size], `icons/icon-${size}.png`);
    assert.equal(fs.existsSync(new URL(`../icons/icon-${size}.png`, import.meta.url)), true, size);
  }
  const icon = fs.readFileSync(new URL('../icons/icon.svg', import.meta.url), 'utf8');
  assert.match(icon, /fill='#262523'/);
  assert.match(icon, /stroke='#57534E'/);
  assert.equal('host_permissions' in manifest, false);
  assert.equal('optional_permissions' in manifest, false);
});

test('defaults validate cleanly and contain no removed v2 fields', () => {
  const cfg = defaultConfig();
  assert.equal('news' in cfg, false);
  assert.equal('containers' in cfg, false);
  assert.equal(cfg.links.length, 7);
  for (const link of cfg.links) assert.equal('container' in link, false);
  const res = validateConfig(cfg);
  assert.equal(res.ok, true);
  assert.deepEqual(res.errors, []);
  assert.deepEqual(res.config, cfg);
  // background install defaults must lose the same fields
  const background = fs.readFileSync(new URL('../background.js', import.meta.url), 'utf8');
  assert.equal(/\bnews\b/.test(background), false);
  assert.equal(/\bcontainers\b/.test(background), false);
  assert.equal(/\bcontainer\b/.test(background), false);
});

test('schema rejects missing fields, wrong types and unknown keys', () => {
  assert.equal(validateConfig(null).ok, false);
  assert.equal(validateConfig([]).ok, false);
  assert.equal(validateConfig('text').ok, false);

  const unknown = validateConfig({ ...validRaw(), extra: 1, news: { enabled: false, feeds: [] }, containers: { enabled: true } });
  assert.equal(unknown.ok, false);
  assert.ok(unknown.errors.some((e) => e.includes('unknown field "extra"')));
  assert.ok(unknown.errors.some((e) => e.includes('unknown field "news"')));
  assert.ok(unknown.errors.some((e) => e.includes('unknown field "containers"')));

  const bad = validateConfig(
    validRaw({ theme: 'neon', clock12h: 'yes', staleDays: 0, tabScope: 'everywhere', sweptMax: 1.5, sweptRetentionDays: 999, jumpToExisting: 1 })
  );
  assert.equal(bad.ok, false);
  for (const key of ['theme', 'clock12h', 'staleDays', 'tabScope', 'sweptMax', 'sweptRetentionDays', 'jumpToExisting']) {
    assert.ok(bad.errors.some((e) => e.startsWith(`${key}:`)), `expected an error for ${key}`);
  }
});

test('numeric bounds are enforced', () => {
  assert.equal(validateConfig(validRaw({ staleDays: 1 })).ok, true);
  assert.equal(validateConfig(validRaw({ staleDays: 30 })).ok, true);
  assert.equal(validateConfig(validRaw({ staleDays: 31 })).ok, false);
  assert.equal(validateConfig(validRaw({ sweptMax: 0 })).ok, false);
  assert.equal(validateConfig(validRaw({ sweptMax: 100 })).ok, true);
  assert.equal(validateConfig(validRaw({ sweptRetentionDays: 365 })).ok, true);
  assert.equal(validateConfig(validRaw({ sweptRetentionDays: 0 })).ok, false);
});

test('links list rejects hostile, duplicate and reserved entries', () => {
  const errors = [];
  assert.equal(validateLinksList('nope', errors), null);
  assert.ok(errors.length);

  const e2 = [];
  const out = validateLinksList(
    [
      { id: 'ok', name: 'Docs', url: 'docs.example', hotkey: 'o' },
      { id: 'bad-url', name: 'Evil', url: 'javascript:alert(1)', hotkey: 'e' },
      { id: 'reserved', name: 'Undo', url: 'https://undo.example', hotkey: 'u' },
      { id: 'clash', name: 'Other', url: 'https://other.example', hotkey: 'o' },
      { id: 'extra', name: 'X', url: 'https://x.example', hotkey: 'x', onclick: 'evil' },
      { id: 'ok', name: 'Dup id', url: 'https://dup.example', hotkey: 'q' }
    ],
    e2
  );
  // the unknown-field entry is reported as an error; the list is still returned
  assert.deepEqual(out.map((l) => l.id), ['ok', 'extra']);
  assert.ok(e2.some((e) => e.includes('url')));
  assert.ok(e2.some((e) => e.includes('reserved')));
  assert.ok(e2.some((e) => e.includes('already used')));
  assert.ok(e2.some((e) => e.includes('unknown field "onclick"')));
  assert.ok(e2.some((e) => e.includes('duplicate id')));
});

test('links list enforces the cap and rejects the removed container field', () => {
  const e1 = [];
  const many = Array.from({ length: 31 }, (_, i) => ({ id: `l${i}`, name: `L${i}`, url: `https://l${i}.example`, hotkey: i === 0 ? '0' : String(4 + (i % 6)) }));
  assert.equal(validateLinksList(many, e1), null);
  assert.ok(e1[0].includes('at most'));

  const e2 = [];
  const out = validateLinksList(
    [
      { id: 'c1', name: 'Work mail', url: 'https://mail.example', hotkey: 'm', container: null },
      { id: 'c2', name: 'Blank', url: 'https://blank.example', hotkey: 'b' }
    ],
    e2
  );
  assert.equal(out.length, 2);
  assert.equal('container' in out[0], false);
  assert.ok(e2.some((e) => e.includes('unknown field "container"')));
});

test('coerceConfig keeps valid fields and drops invalid ones', () => {
  const raw = {
    ...defaultConfig(),
    theme: 'light',
    staleDays: 500,
    links: 'broken'
  };
  const cfg = coerceConfig(raw);
  // v1 dark/light values migrate to the v2 named palettes
  assert.equal(cfg.theme, 'default-light');
  assert.equal(cfg.staleDays, 3);
  assert.equal(cfg.links.length, 7);

  assert.deepEqual(coerceConfig(null), defaultConfig());
  assert.deepEqual(coerceConfig('junk'), defaultConfig());

  // v2 config migrates by dropping news, containers and link containers,
  // while keeping the rest of the valid preferences.
  const v2 = {
    ...defaultConfig(),
    theme: 'nord',
    clock12h: true,
    staleDays: 5,
    news: { enabled: true, feeds: ['https://feed.example/rss'] },
    containers: { enabled: true, openInContainer: true },
    links: [
      { id: 'a', name: 'A', url: 'https://a.example', hotkey: 'a', container: null, whenOpen: 'jump' },
      { id: 'b', name: 'B', url: 'https://b.example', hotkey: 'b', container: 'firefox-container-1', whenOpen: 'exact' }
    ]
  };
  const migrated = coerceConfig(v2);
  assert.equal(migrated.theme, 'nord');
  assert.equal(migrated.clock12h, true);
  assert.equal(migrated.staleDays, 5);
  assert.equal('news' in migrated, false);
  assert.equal('containers' in migrated, false);
  assert.equal(migrated.links.length, 2);
  for (const link of migrated.links) assert.equal('container' in link, false);
  assert.equal(migrated.links[1].whenOpen, 'exact');

  // v1 global jump-to-existing=false migrates to per-link whenOpen=new,
  // while links that already have whenOpen keep it.
  const oldLinks = coerceConfig({
    ...defaultConfig(),
    jumpToExisting: false,
    links: [
      { id: 'a', name: 'A', url: 'https://a.example', hotkey: 'a' },
      { id: 'b', name: 'B', url: 'https://b.example', hotkey: 'b', whenOpen: 'exact' }
    ]
  });
  assert.equal(oldLinks.links[0].whenOpen, 'new');
  assert.equal(oldLinks.links[1].whenOpen, 'exact');
});

test('strings that look like code never pass as urls', () => {
  const evil = ['${alert(1)}', 'file:///etc/passwd', 'data:text/html,<script>alert(1)</script>', 'javascript:alert(1)'];
  for (const url of evil) {
    const res = validateConfig(validRaw({ links: [{ id: 'x', name: 'x', url, hotkey: 'x' }] }));
    assert.equal(res.ok, false, url);
  }
  const link = validateConfig(validRaw({ links: [{ id: 'x', name: 'x', url: 'javascript:alert(1)', hotkey: 'x' }] }));
  assert.equal(link.ok, false);
  const title = validateConfig(validRaw({ links: [{ id: 'x', name: '<img src=x onerror=alert(1)>', url: 'https://x.example', hotkey: 'x' }] }));
  assert.equal(title.ok, true); // stored as text, rendered with textContent
  assert.equal(title.config.links[0].name, '<img src=x onerror=alert(1)>');
});

test('recentTabCount defaults to 5 and accepts only 3 through 8', () => {
  assert.equal(defaultConfig().recentTabCount, 5);
  assert.equal(validateConfig(validRaw({ recentTabCount: 3 })).ok, true);
  assert.equal(validateConfig(validRaw({ recentTabCount: 8 })).ok, true);
  assert.equal(validateConfig(validRaw({ recentTabCount: 2 })).ok, false);
  assert.equal(validateConfig(validRaw({ recentTabCount: 9 })).ok, false);
  assert.equal(validateConfig(validRaw({ recentTabCount: 4.5 })).ok, false);
  const legacy = { ...defaultConfig() };
  delete legacy.recentTabCount;
  assert.equal(coerceConfig(legacy).recentTabCount, 5);
});

test('read later settings validate and default cleanly', () => {
  const cfg = defaultConfig();
  assert.equal(cfg.readLaterReviewDays, 14);
  assert.equal(cfg.keepAfterOpening, true);
  for (const good of [0, 3, 14, 90]) {
    assert.equal(validateConfig(validRaw({ readLaterReviewDays: good })).ok, true, String(good));
  }
  for (const bad of [1, 2, 91, 365, 2.5, -1, '14']) {
    const res = validateConfig(validRaw({ readLaterReviewDays: bad }));
    assert.equal(res.ok, false, String(bad));
    assert.ok(res.errors.some((e) => e.startsWith('readLaterReviewDays:')), String(bad));
  }
  for (const bad of ['true', 1, null]) {
    const res = validateConfig(validRaw({ keepAfterOpening: bad }));
    assert.equal(res.ok, false, String(bad));
    assert.ok(res.errors.some((e) => e.startsWith('keepAfterOpening:')));
  }
  const legacy = { ...defaultConfig() };
  delete legacy.readLaterReviewDays;
  delete legacy.keepAfterOpening;
  const coerced = coerceConfig(legacy);
  assert.equal(coerced.readLaterReviewDays, 14);
  assert.equal(coerced.keepAfterOpening, true);
  // a draft value outside 0 or 3..90 falls back to the default on load
  assert.equal(coerceConfig({ ...defaultConfig(), readLaterReviewDays: 1 }).readLaterReviewDays, 14);
  assert.equal(coerceConfig({ ...defaultConfig(), readLaterReviewDays: 0 }).readLaterReviewDays, 0);
  assert.equal(coerceConfig({ ...defaultConfig(), keepAfterOpening: false }).keepAfterOpening, false);
});


test('keepAfterOpening default migration only applies once to legacy false', () => {
  const legacy = { ...defaultConfig(), keepAfterOpening: false };
  assert.equal(applyKeepAfterOpeningDefault(legacy, false).keepAfterOpening, true);
  assert.equal(applyKeepAfterOpeningDefault(legacy, true).keepAfterOpening, false);
  assert.equal(applyKeepAfterOpeningDefault({ ...defaultConfig(), keepAfterOpening: true }, false).keepAfterOpening, true);
});

test('dateFormat defaults to terminal and accepts terminal or locale', () => {
  assert.equal(defaultConfig().dateFormat, 'terminal');
  for (const good of ['terminal', 'locale']) {
    const res = validateConfig(validRaw({ dateFormat: good }));
    assert.equal(res.ok, true, good);
    assert.equal(res.config.dateFormat, good);
  }
  for (const bad of ['iso', '', 1, null, true]) {
    const res = validateConfig(validRaw({ dateFormat: bad }));
    assert.equal(res.ok, false, String(bad));
    assert.ok(res.errors.some((e) => e.startsWith('dateFormat:')), String(bad));
  }
  const legacy = { ...defaultConfig() };
  delete legacy.dateFormat;
  assert.equal(coerceConfig(legacy).dateFormat, 'terminal');
  // validateConfig still rejects duplicates-free known keys only.
  const res = validateConfig({ ...defaultConfig(), showSingleClosedTabs: true });
  assert.equal(res.ok, true);
});

test('manifest declares the toolbar action and shortcut commands without widening permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  assert.equal(manifest.action.default_title, 'Open ttytab');
  assert.equal(manifest.action.default_icon['32'], 'icons/icon-32.png');
  assert.deepEqual(Object.keys(manifest.commands).sort(), ['open-saved', 'open-ttytab']);
  assert.equal(manifest.commands['open-saved'].suggested_key.default, 'Alt+Shift+S');
  assert.equal('optional_permissions' in manifest, false);
  assert.equal('host_permissions' in manifest, false);
  assert.equal('optional_host_permissions' in manifest, false);
});
