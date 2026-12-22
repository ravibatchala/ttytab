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
export const THEME_CHOICES = ['auto', ...THEME_IDS, 'custom'];

export function isHexColor(value) {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function defaultModeFor(theme, prefersDark = true) {
  if (theme === 'auto') return prefersDark ? 'dark' : 'light';
  if (typeof theme === 'string' && theme.startsWith('default-light')) return 'light';
  return THEMES[theme]?.mode || 'dark';
}

// What the select shows before the user picks anything: auto resolves from the
// OS preference, dark/light (v1 values) map to the matching default theme.
export function normalizeThemeChoice(theme) {
  if (theme === 'dark') return 'default-dark';
  if (theme === 'light') return 'default-light';
  if (theme === 'auto' || theme === 'custom' || THEMES[theme]) return theme;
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
export function resolveTheme(theme, { custom = null, prefersDark = true } = {}) {
  const choice = normalizeThemeChoice(theme);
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

export function themeCachePatch(config, prefersDark = true) {
  const theme = normalizeThemeChoice(config?.theme);
  const custom = config?.customTheme || { mode: 'dark', tokens: {} };
  return {
    theme,
    customTheme: custom,
    themeResolved: resolveTheme(theme, { custom, prefersDark })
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
