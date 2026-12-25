// Pure parsing helpers shared by the palette page and the omnibox
// background: slash commands, bangs, URL queries and search-result URLs.
// No DOM or browser APIs so every rule is unit-testable.

export const DEFAULT_BANGS = [
  { prefix: 'yt', name: 'YouTube', template: 'https://www.youtube.com/results?search_query={q}' },
  { prefix: 'gh', name: 'GitHub', template: 'https://github.com/search?q={q}' },
  { prefix: 'w', name: 'Wikipedia', template: 'https://en.wikipedia.org/wiki/Special:Search?search={q}' },
  { prefix: 'mdn', name: 'MDN', template: 'https://developer.mozilla.org/en-US/search?q={q}' },
  { prefix: 'x', name: 'X', template: 'https://x.com/search?q={q}' }
];

export const OMNIBOX_HINT =
  'ttytab: search your tabs, or try yt, gh, x, w, mdn, or a command like park';

export const OMNIBOX_COMMAND_WORDS = [
  'park',
  'save',
  'cleanup',
  'sweep',
  'dupe',
  'discard',
  'group',
  'copy',
  'read',
  'theme',
  'audio',
  'link',
  'config'
];

export function domainOf(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

// Address-bar suggestion description: title plus short hostname, never the
// full URL/query. Untitled rows use hostname + path with query/hash removed.
export function omniboxDescription(item) {
  const title = String(item?.title || '').trim();
  const rawUrl = String(item?.url || '').trim();
  let host = '';
  let short = '';
  if (rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        host = u.hostname.replace(/^www\./, '');
        const port = u.port ? `:${u.port}` : '';
        const path = u.pathname && u.pathname !== '/' ? u.pathname.replace(/\/+$/, '') : '';
        short = `${host}${port}${path}`;
        if (short.length > 52) short = `${short.slice(0, 51)}\u2026`;
      }
    } catch {
      // fall through to the raw text
    }
  }
  if (!short) short = rawUrl;
  const titleIsUrl = /^https?:\/\//i.test(title);
  const cleanTitle = title && !titleIsUrl && title !== rawUrl && title !== short && title !== host ? title : '';
  if (cleanTitle && host) return `${cleanTitle} \u2014 ${host}`;
  if (cleanTitle) return cleanTitle;
  return short || host || title || rawUrl;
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
const SEARCH_URL_CACHE_MAX = 2000;
const searchUrlCache = new Map();

function computeSearchResultUrl(url) {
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

export function isSearchResultUrl(url) {
  if (typeof url !== 'string') return false;
  if (searchUrlCache.has(url)) return searchUrlCache.get(url);
  const result = computeSearchResultUrl(url);
  if (searchUrlCache.size >= SEARCH_URL_CACHE_MAX) searchUrlCache.clear();
  searchUrlCache.set(url, result);
  return result;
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


// Tab completion for a slash command word. Returns the completed command plus a
// trailing space, or null when there is nothing safe to complete. Arguments are
// never touched (any whitespace in the query disables completion).
export function slashCompletion(text, row = null) {
  const raw = String(text ?? '').replace(/^\s+/, '');
  if (!raw.startsWith('/') || /\s/.test(raw)) return null;
  const typed = raw.slice(1).toLowerCase();
  if (!typed || !row || row.tag !== 'cmd' || !row.payload || typeof row.payload !== 'object') return null;
  let name = '';
  if (row.kind === 'run' && typeof row.payload.name === 'string') name = row.payload.name;
  else if (row.kind === 'fill' && typeof row.payload.text === 'string') {
    const first = row.payload.text.trim().replace(/^\//, '').split(/\s+/)[0];
    name = first || '';
  }
  if (!name || !name.toLowerCase().startsWith(typed)) return null;
  return `/${name.toLowerCase()} `;
}

// Upgrade helper: add the new x bang only when no x prefix already exists.
export function withXBang(bangs) {
  if (!Array.isArray(bangs)) return bangs;
  if (bangs.some((b) => b && b.prefix === 'x')) return bangs;
  const x = DEFAULT_BANGS.find((b) => b.prefix === 'x');
  return [...bangs, { ...x }];
}

// Firefox 162 treats omnibox descriptions as plain text (it escapes markup
// itself and only adds its own match highlighting). Keep this identity so
// titles containing &, < or > render literally instead of as &amp; / &lt;.
export function escapeOmniboxText(value) {
  return String(value ?? '');
}

// Address-bar input after the tt keyword. First word rules:
// empty -> recent tabs; enabled bang + non-empty term -> bang search;
// command word -> command suggestion (never executed from here); else search.
export function parseOmniboxInput(text, bangs = DEFAULT_BANGS, bangsEnabled = true) {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return { kind: 'empty', text: '' };
  const bang = matchBang(trimmed, bangs, bangsEnabled);
  if (bang) {
    const url = bangUrl(bang.bang, bang.term);
    return {
      kind: 'bang',
      prefix: bang.prefix,
      term: bang.term,
      bang: bang.bang,
      url,
      title: `Search ${bang.bang.name} for '${bang.term}'`
    };
  }
  const m = /^(\S+)(?:\s+([\s\S]*))?$/.exec(trimmed);
  const word = (m ? m[1] : trimmed).toLowerCase();
  const rest = m && m[2] ? m[2].trim() : '';
  if (OMNIBOX_COMMAND_WORDS.includes(word)) {
    const command = rest ? `${word} ${rest}` : word;
    return {
      kind: 'command',
      word,
      command,
      title: `Run /${command} in ttytab`
    };
  }
  return { kind: 'search', text: trimmed };
}

export function encodeTabContent(id) {
  return `tab:${id}`;
}

export function encodeUrlContent(url) {
  return `url:${url}`;
}

// URL suggestions are sent to Firefox as a short opaque token so its action
// line shows `tt open:1` instead of the full URL (and its query string).
export function encodeOpenContent(token) {
  return `open:${token}`;
}

export function encodeCmdContent(command) {
  return `cmd:${command}`;
}

// Web-search rows use an explicit search: prefix so they are not mistaken for
// the URL bar's own duplicate of the typed text; plain text still falls back
// to search in decodeOmniboxContent.
export function encodeSearchContent(text) {
  return `search:${text}`;
}

export function decodeOmniboxContent(content) {
  const s = String(content ?? '');
  if (s.startsWith('tab:')) {
    const raw = s.slice(4);
    const n = Number(raw);
    return { type: 'tab', id: raw !== '' && Number.isFinite(n) && String(n) === raw ? n : raw };
  }
  if (s.startsWith('url:')) return { type: 'url', url: s.slice(4) };
  if (s.startsWith('open:')) return { type: 'open', token: s.slice(5) };
  if (s.startsWith('cmd:')) return { type: 'cmd', text: s.slice(4) };
  if (s.startsWith('search:')) return { type: 'search', text: s.slice(7) };
  return { type: 'search', text: s };
}

export function commandHash(command) {
  return `#cmd=${encodeURIComponent(String(command ?? ''))}`;
}

export function decodeCommandHash(hash) {
  const s = String(hash ?? '');
  if (!s.startsWith('#cmd=')) return null;
  try {
    const text = decodeURIComponent(s.slice(5));
    return text || null;
  } catch {
    return null;
  }
}
