// probe82 — quick-link keycaps and removed Today note.
// Historical name: `npm run probe:focus`. Today's note was removed, so this
// probe now verifies quick-link keycap rendering at every width/scale and
// asserts the Today note, its Space action and its storage keys are gone.
import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import fs from 'node:fs';
import path from 'node:path';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const BASE = 'http://127.0.0.1:8791';
const SHOTS = process.env.PROBE_SHOTS || '';
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
options.setPreference('layout.css.devPixelsPerPx', '1.0');
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).usingServer('http://127.0.0.1:4445').build();
const content = (body, ...args) => driver.executeScript(body, ...args);
const contentAsync = (body, ...args) => driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{${body}})(...${JSON.stringify(args)}).then(v=>done(v)).catch(e=>done({__error:String(e&&e.stack||e)}));`, ...args);
const wait = (ms) => driver.sleep(ms);
async function selectNewtab() {
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const url = await driver.executeScript('return location.href');
    if (url.includes('ttytab.html')) return h;
  }
  return null;
}
async function reloadNewtab() {
  await content('location.reload(); return true;').catch(() => {});
  await wait(1600);
  await selectNewtab();
  await wait(500);
}
async function shot(name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  fs.writeFileSync(path.join(SHOTS, name), Buffer.from(await driver.takeScreenshot(), 'base64'));
}
const linkInfo = () => content(`
  const tiles = [...document.querySelectorAll('.ql')];
  return {
    count: tiles.length,
    keys: tiles.map((t) => {
      const k = t.querySelector('.ql-key');
      const n = t.querySelector('.ql-name');
      const s = k ? getComputedStyle(k) : null;
      const tr = t.getBoundingClientRect();
      return {
        key: k?.textContent || '',
        tag: k?.tagName || '',
        cls: k?.className || '',
        name: n?.textContent || '',
        keyBox: k ? (() => { const r = k.getBoundingClientRect(); return { w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; })() : null,
        display: s?.display || '',
        borderWidth: s?.borderTopWidth || '',
        borderRadius: s?.borderTopLeftRadius || '',
        bg: s?.backgroundColor || '',
        color: s?.color || '',
        tile: { w: Math.round(tr.width * 10) / 10, h: Math.round(tr.height * 10) / 10 },
        nameFits: n ? n.scrollWidth <= n.clientWidth + 1 : false,
        tileFits: t.scrollWidth <= t.clientWidth + 1,
        keyInside: Boolean(k && n && k.getBoundingClientRect().right <= n.getBoundingClientRect().left + 0.5)
      };
    }),
    doc: { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth }
  };
`);
const removedInfo = () => content(`
  const foot = document.querySelector('.footbar');
  return {
    todayNote: Boolean(document.getElementById('today-note')),
    todayNodes: document.querySelectorAll('[class*="today"], [id*="today"]').length,
    footerHasToday: /\\btoday\\b/i.test(foot?.textContent || ''),
    footerButtons: [...document.querySelectorAll('#foot-actions .keybtn')].map((b) => b.querySelector('.keytext')?.textContent || '')
  };
`);
try {
  await driver.installAddon(ZIP, true);
  await wait(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await wait(1800);
  await driver.setContext('content');
  await selectNewtab();
  try { await driver.manage().window().setRect({ width: 1600, height: 1085 }); } catch {}
  await wait(500);
  const log = {};
  await content(`document.getElementById('welcome-got').click(); document.body.click(); return true;`);
  await wait(300);

  // Removed Today note: no element, no footer entry, no Space t action, keys cleaned.
  log.removed = await removedInfo();
  log.oldStorage = await contentAsync(`
    const s = await browser.storage.local.get(['today', 'todayDay', 'todayHistory']);
    return { today: s.today ?? null, todayDay: s.todayDay ?? null, todayHistory: s.todayHistory ?? null };
  `);
  await content(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })); return true;`);
  await wait(200);
  log.leaderMenu = await content(`
    const menu = document.getElementById('leader-menu');
    return {
      open: !menu.hidden,
      text: menu.textContent.replace(/\\s+/g, ' ').trim(),
      keys: [...menu.querySelectorAll('.leader-item')].map((b) => b.dataset.leaderKey)
    };
  `);
  await content(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true, cancelable: true })); return true;`);
  await wait(300);
  log.afterSpaceT = await content(`return { menuHidden: document.getElementById('leader-menu').hidden, active: document.activeElement?.tagName || '', notes: document.querySelectorAll('textarea, .today-input').length };`);
  await content(`document.body.click(); return true;`);
  await wait(150);

  // Quick-link hotkeys use the same boxed keycap treatment as footer buttons.
  log.linksNormal = await linkInfo();
  await shot('quicklinks-1600.png');

  // Widths: quick-link tiles stay inside the viewport.
  log.widths = {};
  for (const width of [1600, 1280, 900, 760, 720, 680, 520]) {
    try { await driver.manage().window().setRect({ width, height: 1085 }); } catch {}
    await reloadNewtab();
    await content(`document.body.click(); return true;`);
    await wait(300);
    const info = await linkInfo();
    const foot = await content(`
      const f = document.querySelector('.footbar');
      const a = document.getElementById('foot-actions');
      return { foot: { h: Math.round(f.getBoundingClientRect().height * 10) / 10, top: Math.round(f.getBoundingClientRect().top) }, actionsDisplay: getComputedStyle(a).display, actionsFlexWrap: getComputedStyle(a).flexWrap, statusFlex: getComputedStyle(document.getElementById('foot-status')).flex, docW: document.documentElement.scrollWidth, winW: window.innerWidth };
    `);
    log.widths[width] = { actualWidth: info.doc.innerWidth, count: info.count, doc: info.doc, foot };
    if ([1600, 720, 520].includes(width)) await shot(`quicklinks-width-${width}.png`);
  }

  // UI scales: quick-link keycaps stay aligned and default names fit.
  for (const scale of ['normal', 'compact', 'wide']) {
    try { await driver.manage().window().setRect({ width: 1600, height: 1085 }); } catch {}
    await contentAsync(`
      const st = await browser.storage.local.get('config');
      const cfg = st.config || {};
      cfg.uiScale = ${JSON.stringify(scale)};
      await browser.storage.local.set({ config: cfg });
      return true;
    `);
    await reloadNewtab();
    await content(`document.body.click(); return true;`);
    await wait(350);
    log[`links_${scale}`] = await linkInfo();
    await shot(`quicklinks-${scale}.png`);
  }

  // Narrow 520px: four columns, names fit.
  try { await driver.manage().window().setRect({ width: 520, height: 1085 }); } catch {}
  await wait(400);
  log.linksNarrow = await linkInfo();

  console.log('probe82', JSON.stringify(log));
} catch (e) {
  console.error('PROBE ERROR', e);
} finally {
  await driver.quit();
}
