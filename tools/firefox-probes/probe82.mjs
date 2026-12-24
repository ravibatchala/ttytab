import { Builder, By, Key } from 'selenium-webdriver';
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
    if (url.includes('newtab.html')) return h;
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
const focusInfo = () => content(`
  const b = document.querySelector('#foot-actions .today-btn');
  const input = document.querySelector('.today-input');
  const value = b?.querySelector('.today-text');
  return {
    btn: Boolean(b),
    label: b?.querySelector('.keytext')?.textContent || '',
    key: b?.querySelector('.keycap')?.textContent || '',
    value: value?.textContent || '',
    shown: Boolean(value && value.getBoundingClientRect().width > 0),
    title: b?.title || '',
    aria: b?.getAttribute('aria-label') || '',
    input: Boolean(input),
    active: document.activeElement?.className || '',
    menuHidden: document.getElementById('leader-menu').hidden,
    btnFits: b ? b.scrollWidth <= b.clientWidth + 1 : null,
    valueFits: value ? value.scrollWidth <= value.clientWidth + 1 : null,
    docScrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth
  };
`);
const storedToday = () => contentAsync(`return (await browser.storage.local.get('today')).today || '';`);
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

  // Quick-link hotkeys use the same boxed keycap treatment as footer buttons.
  log.linksNormal = await linkInfo();
  await shot('focus-quicklinks-1600.png');

  // Empty focus, then type a focus with a real Space and save with Enter.
  log.focusInitial = await focusInfo();
  await content(`document.querySelector('#foot-actions .today-btn').click(); return true;`);
  await wait(200);
  log.focusEditing = await focusInfo();
  await driver.actions().sendKeys('ship the focus line').perform();
  await wait(200);
  await shot('focus-editing-1600.png');
  await driver.actions().sendKeys(Key.ENTER).perform();
  await wait(500);
  log.focusAfterEnter = await focusInfo();
  log.focusStoredEnter = await storedToday();
  await reloadNewtab();
  await content(`document.body.click(); return true;`);
  await wait(300);
  log.focusAfterReload = await focusInfo();
  log.focusStoredReload = await storedToday();

  // Real click away saves and shows; Escape cancels.
  await content(`document.querySelector('#foot-actions .today-btn').click(); return true;`);
  await wait(200);
  await driver.actions().sendKeys('saved by click away').perform();
  const brand = await driver.findElement(By.css('.brand'));
  await driver.actions().move({ origin: brand }).click().perform();
  await wait(500);
  log.afterClickAway = await focusInfo();
  log.storedClickAway = await storedToday();
  await content(`document.querySelector('#foot-actions .today-btn').click(); return true;`);
  await wait(200);
  await driver.actions().sendKeys('discard this edit').perform();
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  await wait(400);
  log.afterEscape = await focusInfo();
  log.storedEscape = await storedToday();

  // Long value truncates inside the button and never overflows the page.
  const longText = 'a long focus line that should truncate neatly inside the footer action button without breaking layout';
  await contentAsync(`await browser.storage.local.set({ today: ${JSON.stringify(longText)} }); return true;`);
  await reloadNewtab();
  await content(`document.body.click(); return true;`);
  await wait(300);
  log.focusLongWide = await focusInfo();
  try { await driver.manage().window().setRect({ width: 520, height: 1085 }); } catch {}
  await wait(400);
  log.focusLongNarrow = await focusInfo();
  await shot('focus-long-narrow-520.png');

  // UI scales: quick-link keycaps stay aligned and default names fit.
  for (const scale of ['normal', 'compact', 'wide']) {
    try { await driver.manage().window().setRect({ width: 1600, height: 1085 }); } catch {}
    await contentAsync(`
      const mod = await import(browser.runtime.getURL('src/config.js'));
      const st = await browser.storage.local.get('config');
      const cfg = st.config || mod.defaultConfig();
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
  await shot('quicklinks-narrow-520.png');

  console.log('probe82', JSON.stringify(log));
} catch (e) {
  console.error('PROBE ERROR', e);
} finally {
  await driver.quit();
}
