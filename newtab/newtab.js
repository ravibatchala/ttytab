import { initUI, applyTheme } from '../src/ui.js';
import { initFocus } from '../src/focus.js';
import { readCache } from '../src/storage.js';

const startedAt = performance.now();

// Paint theme from the synchronous cache before anything else runs.
const cache = readCache();
if (cache && cache.theme) applyTheme(cache.theme);

initUI();
initFocus();

console.debug(`[newtab] first paint ${Math.round(performance.now() - startedAt)}ms`);
