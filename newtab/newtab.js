import { initUI, applyTheme, initToday } from '../src/ui.js';
import { initConfig } from '../src/config.js';
import { initFocus } from '../src/focus.js';
import { initKeys } from '../src/keys.js';
import { initPalette } from '../src/palette.js';
import { initSessions } from '../src/sessions.js';
import { initTabDebt } from '../src/tabdebt.js';
import { initLinks } from '../src/links.js';
import { initReadLater } from '../src/readlater.js';
import { readCache, readHintDismissed } from '../src/storage.js';
import { setState } from '../src/state.js';
import { initNews } from '../src/news.js';
import { initContainers } from '../src/containers.js';

const startedAt = performance.now();

// Paint theme from the synchronous cache before anything else runs.
const cache = readCache();
if (cache && cache.theme) applyTheme(cache.theme);

if (readHintDismissed()) setState({ firstRunHint: false });

initConfig();
initUI();
initFocus();
initKeys();
initPalette();
initSessions();
initNews();
initContainers();
initTabDebt();
initLinks();
initToday();
initReadLater();

console.debug(`[newtab] first paint ${Math.round(performance.now() - startedAt)}ms`);
