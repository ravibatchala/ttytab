import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  THEMES,
  THEME_IDS,
  THEME_CHOICES,
  LEGACY_TOKENS,
  FIREFOX_FALLBACK_NOTE,
  TOKEN_KEYS,
  CUSTOM_KEYS,
  resolveTheme,
  normalizeThemeChoice,
  validateCustomTheme,
  contrastReport,
  contrastRatio,
  relativeLuminance,
  isHexColor,
  themeCachePatch,
  parseThemeColor,
  colorToHex,
  mixHex,
  resolveFirefoxTheme
} from '../src/themes.js';
import { defaultConfig, validateConfig, coerceConfig } from '../src/config.js';

test('built-in themes cover the nine expected palettes', () => {
  assert.deepEqual(THEME_IDS, [
    'default-dark',
    'default-light',
    'catppuccin-mocha',
    'catppuccin-latte',
    'nord',
    'gruvbox-dark',
    'gruvbox-light',
    'tokyo-night',
    'solarized-light'
  ]);
  assert.deepEqual(THEME_CHOICES, ['auto', ...THEME_IDS, 'firefox', 'custom']);
  for (const id of THEME_IDS) {
    const t = THEMES[id];
    assert.ok(t.name);
    assert.ok(t.mode === 'dark' || t.mode === 'light');
    for (const key of TOKEN_KEYS) assert.ok(isHexColor(t.tokens[key]), `${id} ${key}`);
    assert.equal(Object.keys(t.tokens).length, TOKEN_KEYS.length);
  }
});

test('every built-in palette meets its contrast targets', () => {
  for (const id of THEME_IDS) {
    const bad = contrastReport(THEMES[id].tokens).filter((r) => !r.ok);
    assert.deepEqual(
      bad.map((r) => `${id} ${r.fg}/${r.bg} ${r.ratio.toFixed(2)} < ${r.min}`),
      []
    );
  }
});

test('contrast ratio follows WCAG and rejects non-hex input', () => {
  assert.ok(Math.abs(contrastRatio('#000000', '#ffffff') - 21) < 0.01);
  assert.equal(contrastRatio('#777777', '#777777'), 1);
  assert.equal(contrastRatio('nope', '#ffffff'), null);
  assert.equal(isHexColor('#fff'), false);
  assert.equal(isHexColor('#ff8800'), true);
  assert.equal(isHexColor('#FF8800'), true);
});

test('auto resolves from the system preference, explicit ids stay put', () => {
  assert.equal(resolveTheme('auto', { prefersDark: true }).id, 'default-dark');
  assert.equal(resolveTheme('auto', { prefersDark: false }).id, 'default-light');
  assert.equal(resolveTheme('nord').id, 'nord');
  assert.equal(resolveTheme('nord').mode, 'dark');
  assert.equal(resolveTheme('gruvbox-light').mode, 'light');
  assert.equal(resolveTheme('default-dark').tokens.bg, '#0f0f0e');
  assert.equal(resolveTheme('default-light').tokens.bg, '#f6f5f2');
});

test('v1 dark and light choices migrate to the default palettes', () => {
  assert.equal(normalizeThemeChoice('dark'), 'default-dark');
  assert.equal(normalizeThemeChoice('light'), 'default-light');
  assert.equal(normalizeThemeChoice('catppuccin-mocha'), 'catppuccin-mocha');
  assert.equal(normalizeThemeChoice('bogus'), 'auto');
  const migrated = coerceConfig({ ...defaultConfig(), theme: 'dark' });
  assert.equal(migrated.theme, 'default-dark');
});

test('custom theme merges valid tokens over its base and ignores junk', () => {
  const resolved = resolveTheme('custom', {
    custom: { mode: 'light', tokens: { bg: '#102030', accent: '#AABBCC', bogus: '#ffffff', text: 'red' } }
  });
  assert.equal(resolved.id, 'custom');
  assert.equal(resolved.mode, 'light');
  assert.equal(resolved.tokens.bg, '#102030');
  assert.equal(resolved.tokens.accent, '#aabbcc');
  assert.equal(resolved.tokens.text, THEMES['default-light'].tokens.text);
  assert.equal(resolved.tokens.panel, THEMES['default-light'].tokens.panel);
  assert.equal('c-blue' in resolved.tokens, false);
  assert.equal(resolveTheme('custom', {}).mode, 'dark');
  assert.equal(resolveTheme('custom', {}).tokens.bg, THEMES['default-dark'].tokens.bg);
  assert.equal(CUSTOM_KEYS.length, 9);
});

test('custom theme validation ignores removed container tokens and rejects other unknown keys', () => {
  const legacy = { mode: 'dark', tokens: { bg: '#102030', 'c-blue': '#123456', 'c-green': 'nonsense' } };
  const errors = [];
  const clean = validateCustomTheme(legacy, errors);
  assert.deepEqual(errors, []);
  assert.deepEqual(clean.tokens, { bg: '#102030' });
  const bad = [];
  validateCustomTheme({ mode: 'dark', tokens: { 'c-blue': '#123456', sparkle: '#ffffff' } }, bad);
  assert.ok(bad.some((e) => e.includes('unknown token "sparkle"')));
  const resolved = resolveTheme('custom', { custom: legacy });
  assert.equal('c-blue' in resolved.tokens, false);
  assert.equal(resolved.tokens.bg, '#102030');
});

test('custom theme validation requires 6-digit hex tokens', () => {
  const errors = [];
  const ok = validateCustomTheme({ mode: 'dark', tokens: { bg: '#ABCDEF' } }, errors);
  assert.deepEqual(errors, []);
  assert.deepEqual(ok, { mode: 'dark', tokens: { bg: '#abcdef' } });

  const bad = [];
  validateCustomTheme({ mode: 'neon', tokens: { bg: '#12345', accent: 'orange', nope: '#ffffff' } }, bad);
  assert.ok(bad.includes('customTheme.mode: must be dark or light'));
  assert.ok(bad.some((e) => e.includes('customTheme.tokens.bg')));
  assert.ok(bad.some((e) => e.includes('customTheme.tokens.accent')));
  assert.ok(bad.some((e) => e.includes('unknown token "nope"')));
  assert.equal(validateCustomTheme('junk', []), null);
});

test('config schema accepts v2 theme choices and rejects legacy ones', () => {
  for (const theme of THEME_CHOICES) {
    const raw = { ...defaultConfig(), theme };
    assert.equal(validateConfig(raw).ok, true, theme);
  }
  assert.equal(validateConfig({ ...defaultConfig(), theme: 'dark' }).ok, false);
  assert.equal(validateConfig({ ...defaultConfig(), theme: 'neon' }).ok, false);
  const withCustom = {
    ...defaultConfig(),
    theme: 'custom',
    customTheme: { mode: 'light', tokens: { bg: '#123456', accent: '#abcdef' } }
  };
  const res = validateConfig(withCustom);
  assert.equal(res.ok, true);
  assert.deepEqual(res.config.customTheme, { mode: 'light', tokens: { bg: '#123456', accent: '#abcdef' } });
  const bad = validateConfig({ ...defaultConfig(), customTheme: { mode: 'dark', tokens: { bg: '#12' } } });
  assert.equal(bad.ok, false);
});

test('cache patch stores the resolved palette for first paint', () => {
  const patch = themeCachePatch({ theme: 'auto', customTheme: { mode: 'dark', tokens: {} } }, false);
  assert.equal(patch.theme, 'auto');
  assert.equal(patch.themeResolved.id, 'default-light');
  assert.equal(patch.themeResolved.tokens.bg, '#f6f5f2');
  const custom = themeCachePatch({ theme: 'custom', customTheme: { mode: 'dark', tokens: { bg: '#010203' } } });
  assert.equal(custom.themeResolved.tokens.bg, '#010203');
  assert.equal(custom.customTheme.tokens.bg, '#010203');
  const ff = themeCachePatch({ theme: 'firefox' }, true, {
    colors: { ntp_background: '#101010', ntp_text: '#f0f0f0' }
  });
  assert.equal(ff.theme, 'firefox');
  assert.equal(ff.themeResolved.id, 'firefox');
  assert.equal(ff.themeResolved.tokens.bg, '#101010');
  assert.equal(ff.themeResolved.fallback, false);
});

// --- follow Firefox theme ------------------------------------------------

test('theme colour parsing accepts hex, rgb/rgba, arrays and reports alpha', () => {
  assert.deepEqual(parseThemeColor('#abc'), { r: 170, g: 187, b: 204, a: 1 });
  assert.deepEqual(parseThemeColor('#AABBCC'), { r: 170, g: 187, b: 204, a: 1 });
  const shortAlpha = parseThemeColor('#abcd');
  assert.equal(shortAlpha.a, 0xdd / 255);
  const longAlpha = parseThemeColor('#aabbcc80');
  assert.equal(longAlpha.a, 0x80 / 255);
  assert.deepEqual(parseThemeColor('rgb(255, 0, 128)'), { r: 255, g: 0, b: 128, a: 1 });
  assert.deepEqual(parseThemeColor('rgba(10, 20, 30, 0.5)'), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(parseThemeColor('rgba(10,20,30,1)'), { r: 10, g: 20, b: 30, a: 1 });
  assert.deepEqual(parseThemeColor('rgb(100% 0% 50% / 25%)'), { r: 255, g: 0, b: 128, a: 0.25 });
  assert.deepEqual(parseThemeColor('rgb(10 20 30 / 50%)'), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(parseThemeColor([255, 128, 0]), { r: 255, g: 128, b: 0, a: 1 });
  assert.deepEqual(parseThemeColor([0.5, 0, 1]), { r: 128, g: 0, b: 255, a: 1 });
  assert.deepEqual(parseThemeColor([255, 128, 0, 0.5]), { r: 255, g: 128, b: 0, a: 0.5 });
  for (const bad of [null, undefined, 42, {}, [], [1, 2], ['a', 'b', 'c'], '#12', '#12345', '#ggg', 'rgb(1, 2)', 'rgb(a, b, c)', 'orange', 'rgba(1,2,3,4,5)']) {
    assert.equal(parseThemeColor(bad), null, JSON.stringify(bad));
  }
  assert.equal(colorToHex({ r: 170, g: 187, b: 204 }), '#aabbcc');
  assert.equal(colorToHex(null), null);
});

test('mixHex interpolates channels and clamps the weight', () => {
  assert.equal(mixHex('#000000', '#ffffff', 0), '#000000');
  assert.equal(mixHex('#000000', '#ffffff', 1), '#ffffff');
  assert.equal(mixHex('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mixHex('#101010', '#f0f0f0', 0.06), '#1d1d1d');
  assert.equal(mixHex('#101010', '#f0f0f0', -1), '#101010');
  assert.equal(mixHex('#101010', '#f0f0f0', 2), '#f0f0f0');
  assert.equal(mixHex('rgba(0,0,0,1)', '#ffffff', 0.5), '#808080');
  assert.equal(mixHex('rgba(0,0,0,0.5)', '#ffffff', 0.5), null);
  assert.equal(mixHex('nope', '#ffffff', 0.5), null);
});

test('follow firefox uses the first matching colour sources and derives tokens', () => {
  // Background: ntp_background > toolbar > frame; text: ntp_text > toolbar_text.
  const base = resolveFirefoxTheme(
    {
      colors: {
        ntp_background: '#101010',
        toolbar: '#202020',
        frame: '#303030',
        ntp_text: '#f0f0f0',
        toolbar_text: '#dddddd',
        tab_line: '#ffff00'
      }
    },
    { prefersDark: true }
  );
  assert.equal(base.fallback, false);
  assert.equal(base.note, '');
  assert.equal(base.mode, 'dark');
  assert.equal(base.tokens.bg, '#101010');
  assert.equal(base.tokens.text, '#f0f0f0');
  assert.equal(base.tokens.panel, mixHex('#101010', '#f0f0f0', 0.06));
  assert.equal(base.tokens.line, mixHex('#101010', '#f0f0f0', 0.14));
  assert.equal(base.tokens.selected, mixHex('#101010', '#f0f0f0', 0.1));
  assert.equal(base.tokens.dim, mixHex('#f0f0f0', '#101010', 0.35));
  assert.equal(base.tokens.off, mixHex('#f0f0f0', '#101010', 0.7));
  assert.equal(base.tokens.accent, '#ffff00');
  assert.deepEqual(Object.keys(base.tokens).sort(), [...TOKEN_KEYS].sort());
  assert.equal(LEGACY_TOKENS.length, 8);
  for (const key of LEGACY_TOKENS) assert.equal(key in base.tokens, false);

  const fallbackBg = resolveFirefoxTheme({
    colors: { toolbar: '#212121', frame: '#313131', toolbar_text: '#efefef' }
  });
  assert.equal(fallbackBg.tokens.bg, '#212121');
  assert.equal(fallbackBg.tokens.text, '#efefef');
  assert.equal(fallbackBg.tokens.accent, THEMES['default-dark'].tokens.accent);

  const frameBg = resolveFirefoxTheme({ colors: { frame: '#222222', ntp_text: '#eeeeee' } });
  assert.equal(frameBg.tokens.bg, '#222222');
  assert.equal(frameBg.tokens.text, '#eeeeee');

  // Alpha below 1 counts as missing and falls through to the next source.
  const alpha = resolveFirefoxTheme({
    colors: {
      ntp_background: 'rgba(0, 0, 0, 0.5)',
      toolbar: '#202020',
      ntp_text: 'rgba(255, 255, 255, 0.2)',
      toolbar_text: 'rgb(238, 238, 238)',
      tab_line: '#ff00ff80'
    }
  });
  assert.equal(alpha.tokens.bg, '#202020');
  assert.equal(alpha.tokens.text, '#eeeeee');
  assert.equal(alpha.tokens.accent, THEMES['default-dark'].tokens.accent);

  // Numeric arrays work like strings.
  const arrays = resolveFirefoxTheme({ colors: { ntp_background: [16, 16, 16], ntp_text: [0.94, 0.94, 0.94] } });
  assert.equal(arrays.tokens.bg, '#101010');
  assert.equal(arrays.tokens.text, '#f0f0f0');

  // Light when the background luminance is above 0.5, dark otherwise.
  for (const bg of ['#ffffff', '#bcbcbc', '#bbbbbb', '#808080', '#000000']) {
    const lum = relativeLuminance(bg);
    const res = resolveFirefoxTheme({ colors: { ntp_background: bg, ntp_text: lum > 0.5 ? '#101010' : '#f0f0f0' } });
    assert.equal(res.mode, lum > 0.5 ? 'light' : 'dark', bg);
    if (lum > 0.5) {
      assert.equal(res.tokens.bg, bg);
      assert.equal(res.tokens.panel, mixHex(bg, res.tokens.text, 0.06));
    }
  }
});

test('follow firefox nudges dim and accent toward text to reach 4.5:1', () => {
  const bg = '#767676';
  const text = '#ffffff';
  assert.ok(contrastRatio(text, bg) >= 4.5);
  const rawDim = mixHex(text, bg, 0.35);
  const rawAccent = '#ff8800';
  assert.ok(contrastRatio(rawDim, bg) < 4.5);
  assert.ok(contrastRatio(rawAccent, bg) < 4.5);
  const res = resolveFirefoxTheme({ colors: { ntp_background: bg, ntp_text: text, tab_line: rawAccent } });
  assert.ok(contrastRatio(res.tokens.text, res.tokens.bg) >= 4.5);
  assert.ok(contrastRatio(res.tokens.dim, res.tokens.bg) >= 4.5, String(res.tokens.dim));
  assert.ok(contrastRatio(res.tokens.accent, res.tokens.bg) >= 4.5, String(res.tokens.accent));
  assert.notEqual(res.tokens.dim, rawDim);
  assert.notEqual(res.tokens.accent, rawAccent);
  assert.equal(res.tokens.bg, bg);
  assert.equal(res.tokens.text, text);
});

test('unreadable firefox colours fall back to auto with the config note', () => {
  const theme = { colors: { ntp_background: '#808080', ntp_text: '#999999', tab_line: '#00ff00' } };
  assert.ok(contrastRatio('#999999', '#808080') < 4.5);
  const dark = resolveFirefoxTheme(theme, { prefersDark: true });
  assert.equal(dark.fallback, true);
  assert.equal(dark.note, FIREFOX_FALLBACK_NOTE);
  assert.deepEqual(dark.tokens, THEMES['default-dark'].tokens);
  assert.equal(dark.mode, 'dark');
  const lightResolved = resolveTheme('firefox', { firefoxTheme: theme, prefersDark: false });
  assert.equal(lightResolved.fallback, true);
  assert.equal(lightResolved.note, 'this firefox theme is not readable here; using auto');
  assert.deepEqual(lightResolved.tokens, THEMES['default-light'].tokens);
  assert.equal(lightResolved.mode, 'light');
  assert.equal(resolveTheme('firefox', { firefoxTheme: theme }).note, FIREFOX_FALLBACK_NOTE);
});

test('an empty Firefox theme or missing colours behaves exactly like auto', () => {
  for (const empty of [{}, { colors: {} }, null, undefined, { colors: { ntp_background: 'rgba(0,0,0,0)' } }]) {
    for (const prefersDark of [true, false]) {
      const ff = resolveTheme('firefox', { firefoxTheme: empty, prefersDark });
      const auto = resolveTheme('auto', { prefersDark });
      assert.deepEqual(ff.tokens, auto.tokens, JSON.stringify(empty));
      assert.equal(ff.mode, auto.mode, JSON.stringify(empty));
      assert.equal(ff.fallback, false);
      assert.equal(ff.note, '');
      assert.equal(ff.id, 'firefox');
    }
  }
  // An unreadable fallback behaves like auto for the same system preference.
  const bad = { colors: { ntp_background: '#808080', ntp_text: '#888888' } };
  assert.deepEqual(resolveTheme('firefox', { firefoxTheme: bad, prefersDark: true }).tokens, resolveTheme('auto', { prefersDark: true }).tokens);
  assert.deepEqual(resolveTheme('firefox', { firefoxTheme: bad, prefersDark: false }).tokens, resolveTheme('auto', { prefersDark: false }).tokens);
});

test('firefox is a valid config choice and never the default', () => {
  assert.equal(defaultConfig().theme, 'auto');
  assert.equal(validateConfig({ ...defaultConfig(), theme: 'firefox' }).ok, true);
  assert.equal(coerceConfig({ ...defaultConfig(), theme: 'firefox' }).theme, 'firefox');
  assert.equal(normalizeThemeChoice('firefox'), 'firefox');
  assert.equal(coerceConfig({ ...defaultConfig(), theme: 'neon' }).theme, 'auto');
});
