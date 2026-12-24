import { initUI, applyTheme, applyTokens, initToday } from '../src/ui.js';
import { initConfig } from '../src/config.js';
import { initFocus } from '../src/focus.js';
import { initKeys } from '../src/keys.js';
import { initPalette } from '../src/palette.js';
import { initSessions } from '../src/sessions.js';
import { initTabDebt } from '../src/tabdebt.js';
import { initLinks } from '../src/links.js';
import { initReadLater } from '../src/readlater.js';
import { initUndo } from '../src/undo.js';
import { readCache, readHintDismissed, recordHintOpen, readWelcomeSeen, readParkTipDismissed } from '../src/storage.js';
import { setState } from '../src/state.js';
import { normalizeThemeChoice, TOKEN_KEYS, isHexColor } from '../src/themes.js';
import { readCacheEntries, recentRows } from '../src/recents.js';

const startedAt = performance.now();

// Paint from the synchronous localStorage cache first: theme, clock format,
// quick links, today line, last counts and last continue slots. Everything is
// validated defensively because localStorage is user-writable.
const cache = readCache();
const seed = {};

function validResolved(value) {
  return Boolean(
    value &&
      (value.mode === 'dark' || value.mode === 'light') &&
      value.tokens &&
      TOKEN_KEYS.every((k) => isHexColor(value.tokens[k]))
  );
}

if (cache && typeof cache === 'object' && !Array.isArray(cache)) {
  const cachedTheme = normalizeThemeChoice(cache.theme);
  // v2 caches the fully resolved palette (including custom tokens), so the
  // first paint never waits on storage.local or flash-falls back to auto.
  if (validResolved(cache.themeResolved)) applyTokens(cache.themeResolved);
  else applyTheme(cachedTheme, cache.customTheme);
  const cachedScale = cache.uiScale === 'compact' || cache.uiScale === 'wide' ? cache.uiScale : 'normal';
  document.documentElement.dataset.uiScale = cachedScale;
  seed.config = {
    theme: cachedTheme,
    showHints: cache.showHints === 'always' || cache.showHints === 'never' ? cache.showHints : 'auto',
    uiScale: cachedScale,
    customTheme:
      cache.customTheme && typeof cache.customTheme === 'object'
        ? cache.customTheme
        : { mode: 'dark', tokens: {} },
    clock12h: Boolean(cache.clock12h),
    links: Array.isArray(cache.links)
      ? cache.links.filter(
          (l) =>
            l &&
            typeof l.id === 'string' &&
            typeof l.name === 'string' &&
            typeof l.url === 'string' &&
            typeof l.hotkey === 'string'
        )
      : []
  };
  if (typeof cache.today === 'string') seed.today = cache.today.slice(0, 80);
  if (cache.counts && typeof cache.counts === 'object' && Number.isFinite(cache.counts.tabs)) {
    seed.counts = {
      tabs: Math.max(0, Math.floor(cache.counts.tabs)),
      stale: Number.isFinite(cache.counts.stale) ? Math.max(0, Math.floor(cache.counts.stale)) : 0,
      dupes: Number.isFinite(cache.counts.dupes) ? Math.max(0, Math.floor(cache.counts.dupes)) : 0
    };
  }
  if (Array.isArray(cache.continueSlots)) {
    seed.continueSlots = cache.continueSlots
      .filter(
        (s) =>
          s &&
          (s.kind === 'closed' || s.kind === 'swept' || s.kind === 'snoozed' || s.kind === 'named') &&
          typeof s.title === 'string' &&
          typeof s.meta === 'string' &&
          typeof s.minor === 'string' &&
          typeof s.action === 'string'
      )
      .map((s, i) => {
        const slot = Number.isInteger(s.slot) && s.slot >= 1 && s.slot <= 3 ? s.slot : i + 1;
        return {
          ...s,
          slot,
          ...(typeof s.tag === 'string' && s.tag ? { tag: s.tag } : {}),
          ...(Number.isInteger(s.pinnedSlot) && s.pinnedSlot >= 1 && s.pinnedSlot <= 3
            ? { pinnedSlot: s.pinnedSlot }
            : {})
        };
      });
  }
}

// Last painted recent tabs: shown under the empty prompt before tabs.query
// resolves, then replaced by the live list.
if (Array.isArray(cache?.recents)) {
  const cachedRecents = readCacheEntries(cache.recents);
  const rows = recentRows(cachedRecents, { limit: 8 });
  if (rows.length) {
    seed.rows = rows;
    seed.rowsLabel = 'recent tabs';
  }
}

const hintState = recordHintOpen();
seed.hintOpens = hintState.opens;
seed.hintDismissed = hintState.dismissed;
if (readHintDismissed()) seed.firstRunHint = false;
if (!readWelcomeSeen()) seed.welcomeOpen = true;
if (readParkTipDismissed()) seed.parkTipDismissed = true;
if (Object.keys(seed).length) setState(seed);

// initUI paints the seed synchronously; the async modules below hydrate from
// browser.storage.local and the live APIs and patch the DOM in place.
initConfig();
initUI();
initFocus();
initKeys();
initUndo();
initPalette();
initSessions();
initTabDebt();
initLinks();
initToday();
initReadLater();

requestAnimationFrame(() => {
  console.debug(`[ttytab] first paint ${Math.round(performance.now())}ms (boot ${(startedAt).toFixed(1)}ms, ${cache ? 'cache hit' : 'cold'})`);
});
