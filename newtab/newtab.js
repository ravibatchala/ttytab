import { initUI, applyTheme } from '../src/ui.js';
import { initFocus } from '../src/focus.js';
import { initKeys } from '../src/keys.js';
import { initPalette } from '../src/palette.js';
import { readCache } from '../src/storage.js';

const startedAt = performance.now();

// Paint theme from the synchronous cache before anything else runs.
const cache = readCache();
if (cache && cache.theme) applyTheme(cache.theme);

initUI();
initFocus();
initKeys();
initPalette();

console.debug(`[newtab] first paint ${Math.round(performance.now() - startedAt)}ms`);
