// Theme catalog and colour maths. Built-in palettes are plain token maps; the
// page paints them as CSS custom properties so every surface shares one source.
// Pure module: no DOM, no browser APIs.

export const CUSTOM_KEYS = ['bg', 'panel', 'line', 'text', 'dim', 'accent', 'selected', 'off'];
export const COLOR_KEYS = [
  'c-blue',
  'c-turquoise',
  'c-green',
  'c-yellow',
  'c-orange',
  'c-red',
  'c-pink',
  'c-purple'
];
export const TOKEN_KEYS = [...CUSTOM_KEYS, ...COLOR_KEYS];

// A few upstream palette accents/dims fall under WCAG AA on their own
// surfaces (Catppuccin Latte's orange, its and Nord's/Gruvbox Dark's dim text).
// Those values are nudged just enough to pass the contrast tests below; every
// other token is the published palette value.
export const THEMES = {
  'default-dark': {
    name: 'Default Dark',
    mode: 'dark',
    tokens: {
      bg: '#0f0f0e',
      panel: '#171716',
      line: '#2e2d2a',
      text: '#e8e6e1',
      dim: '#8f8c85',
      accent: '#ff8a3d',
      selected: '#24211d',
      off: '#55534e',
      'c-blue': '#6aa9ff',
      'c-turquoise': '#4fd1c5',
      'c-green': '#5fd08a',
      'c-yellow': '#e5c07b',
      'c-orange': '#ff8a3d',
      'c-red': '#f87171',
      'c-pink': '#f472b6',
      'c-purple': '#b794f4'
    }
  },
  'default-light': {
    name: 'Default Light',
    mode: 'light',
    tokens: {
      bg: '#f6f5f2',
      panel: '#ffffff',
      line: '#d9d7d1',
      text: '#1b1b1a',
      dim: '#6b6a66',
      accent: '#c2410c',
      selected: '#efede8',
      off: '#b5b2aa',
      'c-blue': '#1d4ed8',
      'c-turquoise': '#0e7490',
      'c-green': '#15803d',
      'c-yellow': '#a16207',
      'c-orange': '#c2410c',
      'c-red': '#b91c1c',
      'c-pink': '#be185d',
      'c-purple': '#6d28d9'
    }
  },
  'catppuccin-mocha': {
    name: 'Catppuccin Mocha',
    mode: 'dark',
    tokens: {
      bg: '#1e1e2e',
      panel: '#181825',
      line: '#313244',
      text: '#cdd6f4',
      dim: '#a6adc8',
      accent: '#fab387',
      selected: '#313244',
      off: '#6c7086',
      'c-blue': '#89b4fa',
      'c-turquoise': '#94e2d5',
      'c-green': '#a6e3a1',
      'c-yellow': '#f9e2af',
      'c-orange': '#fab387',
      'c-red': '#f38ba8',
      'c-pink': '#f5c2e7',
      'c-purple': '#cba6f7'
    }
  },
  'catppuccin-latte': {
    name: 'Catppuccin Latte',
    mode: 'light',
    tokens: {
      bg: '#eff1f5',
      panel: '#e6e9ef',
      line: '#bcc0cc',
      text: '#42455c',
      dim: '#5f6278',
      accent: '#b93c08',
      selected: '#dce0e8',
      off: '#9ca0b0',
      'c-blue': '#1e66f5',
      'c-turquoise': '#179299',
      'c-green': '#40a02b',
      'c-yellow': '#df8e1d',
      'c-orange': '#fe640b',
      'c-red': '#d20f39',
      'c-pink': '#ea76cb',
      'c-purple': '#8839ef'
    }
  },
  nord: {
    name: 'Nord',
    mode: 'dark',
    tokens: {
      bg: '#2e3440',
      panel: '#3b4252',
      line: '#434c5e',
      text: '#eceff4',
      dim: '#b5bccd',
      accent: '#88c0d0',
      selected: '#434c5e',
      off: '#5e687a',
      'c-blue': '#81a1c1',
      'c-turquoise': '#8fbcbb',
      'c-green': '#a3be8c',
      'c-yellow': '#ebcb8b',
      'c-orange': '#d08770',
      'c-red': '#bf616a',
      'c-pink': '#b48ead',
      'c-purple': '#b48ead'
    }
  },
  'gruvbox-dark': {
    name: 'Gruvbox Dark',
    mode: 'dark',
    tokens: {
      bg: '#282828',
      panel: '#3c3836',
      line: '#504945',
      text: '#ebdbb2',
      dim: '#aea08b',
      accent: '#fe8019',
      selected: '#3c3836',
      off: '#6b6159',
      'c-blue': '#83a598',
      'c-turquoise': '#8ec07c',
      'c-green': '#b8bb26',
      'c-yellow': '#fabd2f',
      'c-orange': '#fe8019',
      'c-red': '#fb4934',
      'c-pink': '#d3869b',
      'c-purple': '#d3869b'
    }
  },
  'gruvbox-light': {
    name: 'Gruvbox Light',
    mode: 'light',
    tokens: {
      bg: '#fbf1c7',
      panel: '#f2e5bc',
      line: '#d5c4a1',
      text: '#3c3836',
      dim: '#5e5749',
      accent: '#af3a03',
      selected: '#ebdbb2',
      off: '#a29680',
      'c-blue': '#076678',
      'c-turquoise': '#427b58',
      'c-green': '#79740e',
      'c-yellow': '#b57614',
      'c-orange': '#af3a03',
      'c-red': '#9d0006',
      'c-pink': '#8f3f71',
      'c-purple': '#8f3f71'
    }
  }
};

export const THEME_IDS = Object.keys(THEMES);
export const FIREFOX_THEME = 'firefox';
export const THEME_CHOICES = ['auto', ...THEME_IDS, FIREFOX_THEME, 'custom'];
export const FIREFOX_FALLBACK_NOTE = 'this firefox theme is not readable here; using auto';

export function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function defaultModeFor(theme, prefersDark = true) {
  if (theme === 'auto' || theme === FIREFOX_THEME) return prefersDark ? 'dark' : 'light';
  if (typeof theme === 'string' && theme.startsWith('default-light')) return 'light';
  return THEMES[theme]?.mode || 'dark';
}

// What the select shows before the user picks anything: auto resolves from the
// OS preference, dark/light (v1 values) map to the matching default theme.
export function normalizeThemeChoice(theme) {
  if (theme === 'dark') return 'default-dark';
  if (theme === 'light') return 'default-light';
  if (theme === 'auto' || theme === FIREFOX_THEME || theme === 'custom' || THEMES[theme]) return theme;
  return 'auto';
}

export function validCustomTokens(tokens) {
  const out = {};
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) return out;
  for (const key of CUSTOM_KEYS) {
    if (isHexColor(tokens[key])) out[key] = tokens[key].toLowerCase();
  }
  return out;
}

// Resolve any stored theme value into a concrete palette. Auto maps to the
// default light or dark palette, custom merges over the defaults for its mode
// so a half-filled token map still paints every surface.
export function resolveTheme(theme, { custom = null, prefersDark = true, firefoxTheme = null } = {}) {
  const choice = normalizeThemeChoice(theme);
  if (choice === FIREFOX_THEME) {
    const ff = resolveFirefoxTheme(firefoxTheme, { prefersDark });
    return {
      id: FIREFOX_THEME,
      name: 'Follow Firefox theme',
      mode: ff.mode,
      tokens: ff.tokens,
      fallback: ff.fallback,
      note: ff.note
    };
  }
  if (choice === 'custom') {
    const mode = custom && custom.mode === 'light' ? 'light' : 'dark';
    const baseId = mode === 'light' ? 'default-light' : 'default-dark';
    const base = THEMES[baseId];
    return {
      id: 'custom',
      name: 'Custom',
      mode,
      tokens: { ...base.tokens, ...validCustomTokens(custom?.tokens) }
    };
  }
  const id = choice === 'auto' ? (prefersDark ? 'default-dark' : 'default-light') : choice;
  const def = THEMES[id] || THEMES['default-dark'];
  return { id, name: def.name, mode: def.mode, tokens: { ...def.tokens } };
}

// Validate custom theme blocks in raw JSON config. Missing block is fine.
export function validateCustomTheme(raw, errors) {
  if (raw === undefined) return { mode: 'dark', tokens: {} };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push('customTheme: must be an object');
    return null;
  }
  for (const k of Object.keys(raw)) {
    if (!['mode', 'tokens'].includes(k)) errors.push(`customTheme: unknown field "${k}"`);
  }
  const mode = raw.mode === undefined ? 'dark' : raw.mode;
  if (mode !== 'dark' && mode !== 'light') errors.push('customTheme.mode: must be dark or light');
  const tokens = {};
  const rawTokens = raw.tokens === undefined ? {} : raw.tokens;
  if (!rawTokens || typeof rawTokens !== 'object' || Array.isArray(rawTokens)) {
    errors.push('customTheme.tokens: must be an object');
  } else {
    for (const [k, v] of Object.entries(rawTokens)) {
      if (!CUSTOM_KEYS.includes(k)) errors.push(`customTheme.tokens: unknown token "${k}"`);
      else if (!isHexColor(v)) errors.push(`customTheme.tokens.${k}: must be a 6-digit hex colour`);
      else tokens[k] = v.toLowerCase();
    }
  }
  return { mode, tokens };
}

// --- follow Firefox theme -------------------------------------------------

function clampByte(n) {
  return Math.min(255, Math.max(0, Math.round(n)));
}

function parseCssNumber(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)%?$/.test(s)) return null;
  const pct = s.endsWith('%');
  const n = parseFloat(s);
  if (!Number.isFinite(n)) return null;
  return pct ? (n / 100) * 255 : n;
}

// Firefox theme colours arrive as hex, rgb()/rgba() CSS strings or 0-255 /
// 0-1 numeric arrays. Return { r, g, b, a } or null; alpha below 1 is treated
// as missing by the theme resolver.
export function parseThemeColor(value) {
  if (Array.isArray(value)) {
    if (value.length !== 3 && value.length !== 4) return null;
    if (!value.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
    const scale = value.some((n) => n > 1) ? 1 : 255;
    const a = value.length === 4 ? Math.min(1, Math.max(0, value[3])) : 1;
    return {
      r: clampByte(value[0] * scale),
      g: clampByte(value[1] * scale),
      b: clampByte(value[2] * scale),
      a
    };
  }
  if (typeof value !== 'string') return null;
  const s = value.trim().toLowerCase();
  const hex = /^#([0-9a-f]+)$/.exec(s);
  if (hex) {
    const h = hex[1];
    if (h.length === 3 || h.length === 4) {
      return {
        r: parseInt(h[0] + h[0], 16),
        g: parseInt(h[1] + h[1], 16),
        b: parseInt(h[2] + h[2], 16),
        a: h.length === 4 ? parseInt(h[3] + h[3], 16) / 255 : 1
      };
    }
    if (h.length === 6 || h.length === 8) {
      return {
        r: parseInt(h.slice(0, 2), 16),
        g: parseInt(h.slice(2, 4), 16),
        b: parseInt(h.slice(4, 6), 16),
        a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1
      };
    }
    return null;
  }
  const fn = /^rgba?\(([^)]+)\)$/.exec(s);
  if (!fn) return null;
  const inner = fn[1].trim();
  let parts;
  if (inner.includes(',')) {
    parts = inner.split(',').map((p) => p.trim());
    if (parts.length !== 3 && parts.length !== 4) return null;
  } else {
    const chunks = inner.split('/').map((p) => p.trim());
    if (chunks.length > 2) return null;
    parts = chunks[0].split(/\s+/);
    if (chunks[1]) parts.push(chunks[1]);
    if (parts.length !== 3 && parts.length !== 4) return null;
  }
  const r = parseCssNumber(parts[0]);
  const g = parseCssNumber(parts[1]);
  const b = parseCssNumber(parts[2]);
  if (r == null || g == null || b == null) return null;
  let a = 1;
  if (parts.length === 4) {
    const raw = parts[3].trim();
    if (!/^[+-]?(?:\d+\.?\d*|\.\d+)%?$/.test(raw)) return null;
    const n = parseFloat(raw);
    if (!Number.isFinite(n)) return null;
    a = raw.endsWith('%') ? n / 100 : n;
  }
  return { r: clampByte(r), g: clampByte(g), b: clampByte(b), a: Math.min(1, Math.max(0, a)) };
}

export function colorToHex(color) {
  if (!color || !Number.isFinite(color.r) || !Number.isFinite(color.g) || !Number.isFinite(color.b)) return null;
  return (
    '#' +
    [color.r, color.g, color.b]
      .map((v) => clampByte(v).toString(16).padStart(2, '0'))
      .join('')
  );
}

function opaqueHex(value) {
  const c = parseThemeColor(value);
  return c && c.a >= 1 ? colorToHex(c) : null;
}

function mixRgb(a, b, t) {
  return {
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t
  };
}

// Mix two opaque hex colours; t is the fraction of the second colour.
export function mixHex(a, b, t) {
  const ca = opaqueHex(a);
  const cb = opaqueHex(b);
  if (!ca || !cb) return null;
  const rgb = (hex) => {
    const n = parseInt(hex.slice(1), 16);
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  };
  const at = Math.min(1, Math.max(0, Number(t)));
  return colorToHex(mixRgb(rgb(ca), rgb(cb), at));
}

// Move a foreground colour toward text in 1% steps until it reaches 4.5:1 on
// the background. Text itself already passes, so this always terminates.
function ensureContrast(foreground, background, text, min = 4.5) {
  if ((contrastRatio(foreground, background) ?? 0) >= min) return foreground;
  const start = parseThemeColor(foreground);
  const target = parseThemeColor(text);
  if (!start || !target) return text;
  for (let step = 1; step <= 100; step++) {
    const candidate = colorToHex(mixRgb(start, target, step / 100));
    if ((contrastRatio(candidate, background) ?? 0) >= min) return candidate;
  }
  return text;
}

// Resolve browser.theme.getCurrent() to page tokens. An empty object behaves
// exactly like auto; unreadable text falls back to auto with a config note.
export function resolveFirefoxTheme(theme, { prefersDark = true } = {}) {
  const autoId = prefersDark ? 'default-dark' : 'default-light';
  const auto = { mode: THEMES[autoId].mode, tokens: { ...THEMES[autoId].tokens }, fallback: false, note: '' };
  const colors =
    theme && typeof theme === 'object'
      ? theme.colors && typeof theme.colors === 'object' && !Array.isArray(theme.colors)
        ? theme.colors
        : ['ntp_background', 'toolbar', 'frame', 'ntp_text', 'toolbar_text', 'tab_line'].some((k) => k in theme)
          ? theme
          : null
      : null;
  if (!colors) return auto;

  const pick = (keys) => {
    for (const key of keys) {
      const hex = opaqueHex(colors[key]);
      if (hex) return hex;
    }
    return null;
  };
  const bg = pick(['ntp_background', 'toolbar', 'frame']);
  const text = pick(['ntp_text', 'toolbar_text']);
  if (!bg || !text) return auto;

  if ((contrastRatio(text, bg) ?? 0) < 4.5) {
    return { ...auto, fallback: true, note: FIREFOX_FALLBACK_NOTE };
  }

  const lum = relativeLuminance(bg);
  const mode = lum != null && lum > 0.5 ? 'light' : 'dark';
  const modeDefaults = THEMES[mode === 'light' ? 'default-light' : 'default-dark'].tokens;
  const accent = ensureContrast(pick(['tab_line']) || modeDefaults.accent, bg, text);
  const dim = ensureContrast(mixHex(text, bg, 0.35), bg, text);
  const tokens = { ...modeDefaults };
  tokens.bg = bg;
  tokens.panel = mixHex(bg, text, 0.06);
  tokens.line = mixHex(bg, text, 0.14);
  tokens.text = text;
  tokens.dim = dim;
  tokens.accent = accent;
  tokens.selected = mixHex(bg, text, 0.1);
  tokens.off = mixHex(text, bg, 0.7);
  return { mode, tokens, fallback: false, note: '' };
}

export function themeCachePatch(config, prefersDark = true, firefoxTheme = null) {
  const theme = normalizeThemeChoice(config?.theme);
  const custom = config?.customTheme || { mode: 'dark', tokens: {} };
  return {
    theme,
    customTheme: custom,
    themeResolved: resolveTheme(theme, { custom, prefersDark, firefoxTheme })
  };
}

// --- colour maths for contrast tests -------------------------------------

export function hexToRgb(hex) {
  if (!isHexColor(hex)) return null;
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return null;
  const lin = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrastRatio(a, b) {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  if (la == null || lb == null) return null;
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

// Readable pairs the page actually paints. Body text and accent text target
// AAA-ish 7:1 where the palette allows it; secondary text and lines target AA.
export const CONTRAST_PAIRS = [
  { fg: 'text', bg: 'bg', min: 7 },
  { fg: 'text', bg: 'panel', min: 7 },
  { fg: 'text', bg: 'selected', min: 7 },
  { fg: 'accent', bg: 'bg', min: 4.5 },
  { fg: 'accent', bg: 'panel', min: 4.5 },
  { fg: 'accent', bg: 'selected', min: 3 },
  { fg: 'dim', bg: 'bg', min: 4.5 },
  { fg: 'dim', bg: 'panel', min: 4.5 },
  { fg: 'dim', bg: 'selected', min: 4.5 }
];

export function contrastReport(tokens) {
  const rows = [];
  for (const pair of CONTRAST_PAIRS) {
    const ratio = contrastRatio(tokens[pair.fg], tokens[pair.bg]);
    rows.push({ ...pair, ratio, ok: ratio != null && ratio >= pair.min });
  }
  return rows;
}
