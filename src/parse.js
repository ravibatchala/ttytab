// Pure parsing helpers shared by the palette page and the omnibox
// background: slash commands, bangs, URL queries and search-result URLs.
// No DOM or browser APIs so every rule is unit-testable.

export const DEFAULT_BANGS = [
  { prefix: 'yt', name: 'YouTube', template: 'https://www.youtube.com/results?search_query={q}' },
  { prefix: 'gh', name: 'GitHub', template: 'https://github.com/search?q={q}' },
  { prefix: 'w', name: 'Wikipedia', template: 'https://en.wikipedia.org/wiki/Special:Search?search={q}' },
  { prefix: 'mdn', name: 'MDN', template: 'https://developer.mozilla.org/en-US/search?q={q}' }
];

export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Accept explicit http(s) URLs, localhost, and domain-like strings.
export function urlFromQuery(query) {
  const q = String(query ?? '').trim();
  if (!q || /\s/.test(q)) return null;
  if (/^https?:\/\//i.test(q)) {
    try {
      return new URL(q).href;
    } catch {
      return null;
    }
  }
  try {
    if (/^localhost(:\d+)?(\/.*)?$/i.test(q)) return new URL(`http://${q}`).href;
    if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(q)) return new URL(`https://${q}`).href;
  } catch {
    return null;
  }
  return null;
}

// Bangs: config { prefix, name, template }. A query applies only as
// "<prefix> <non-empty term>"; the term is URL-encoded into {q}.
export function validateBangsList(list, errors = []) {
  if (!Array.isArray(list)) {
    errors.push('bangs: must be an array');
    return null;
  }
  const out = [];
  const seen = new Set();
  list.forEach((item, i) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      errors.push(`bangs[${i}]: must be an object`);
      return;
    }
    for (const k of Object.keys(item)) {
      if (!['prefix', 'name', 'template'].includes(k)) errors.push(`bangs[${i}]: unknown field "${k}"`);
    }
    const prefix = typeof item.prefix === 'string' ? item.prefix : '';
    const name = typeof item.name === 'string' ? item.name.trim() : '';
    const template = typeof item.template === 'string' ? item.template.trim() : '';
    let ok = true;
    if (!/^[a-z0-9]{1,8}$/.test(prefix)) {
      errors.push(`bangs[${i}].prefix: must be 1 to 8 characters of a-z or 0-9`);
      ok = false;
    } else if (seen.has(prefix)) {
      errors.push(`bangs[${i}].prefix: duplicate prefix "${prefix}"`);
      ok = false;
    } else {
      seen.add(prefix);
    }
    if (!name) {
      errors.push(`bangs[${i}].name: name is required`);
      ok = false;
    } else if (name.length > 40) {
      errors.push(`bangs[${i}].name: name is too long`);
      ok = false;
    }
    if (!template.startsWith('https://') || !template.includes('{q}')) {
      errors.push(`bangs[${i}].template: must start with https:// and contain {q}`);
      ok = false;
    }
    if (ok) out.push({ prefix, name, template });
  });
  return out;
}

export function matchBang(query, bangs, enabled = true) {
  if (!enabled || !Array.isArray(bangs)) return null;
  const q = String(query ?? '').trim();
  const m = /^(\S+) ([\s\S]+)$/.exec(q);
  if (!m) return null;
  const term = m[2].trim();
  if (!term) return null;
  const prefix = m[1].toLowerCase();
  const bang = bangs.find((b) => b && b.prefix === prefix);
  return bang ? { bang, prefix, term } : null;
}

export function bangUrl(bang, term) {
  return String(bang.template).replace(/\{q\}/g, encodeURIComponent(term));
}

export function bangRow(bang, term) {
  return {
    tag: 'web',
    title: `search ${bang.name} for '${term}'`,
    note: '',
    positions: [],
    kind: 'url',
    payload: { url: bangUrl(bang, term) }
  };
}

// Search-result pages are noise in default history matches. Scoped /hist
// still shows everything.
export function isSearchResultUrl(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const path = u.pathname.replace(/\/+$/, '') || '/';
  const p = path.toLowerCase();
  if (/^google(\.[a-z0-9-]+)+$/.test(host) && p === '/search') return true;
  if (host === 'bing.com' && p === '/search') return true;
  if (host === 'duckduckgo.com' && (p === '/' || p === '/html') && u.searchParams.has('q')) return true;
  if (host === 'youtube.com' && p === '/results') return true;
  if (host === 'search.brave.com' && p === '/search') return true;
  return false;
}

// Split a slash command on the first space only. The command token is
// case-insensitive; the argument keeps internal spaces and case, trimmed at
// the ends only.
export function parseSlash(raw) {
  const trimmed = String(raw ?? '').replace(/^\s+/, '');
  if (!trimmed.startsWith('/')) return null;
  const rest = trimmed.slice(1);
  const idx = rest.indexOf(' ');
  if (idx < 0) return { name: rest.toLowerCase(), arg: '', hasArg: false };
  const name = rest.slice(0, idx).toLowerCase();
  const arg = rest.slice(idx + 1).trim();
  return { name, arg, hasArg: true };
}
