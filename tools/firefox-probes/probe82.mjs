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
const todayInfo = () => content(`
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, right: Math.round(r.right * 10) / 10, bottom: Math.round(r.bottom * 10) / 10 };
  };
  const host = document.getElementById('today-note');
  const btn = host?.querySelector('.today-note-btn');
  const input = host?.querySelector('.today-input');
  const key = host?.querySelector('.today-key');
  const value = host?.querySelector('.today-value');
  const placeholder = host?.querySelector('.today-placeholder');
  const foot = document.querySelector('.footbar');
  const grid = document.querySelector('.links-grid');
  const vStyle = value ? getComputedStyle(value) : null;
  const iStyle = input ? getComputedStyle(input) : null;
  const kStyle = key ? getComputedStyle(key) : null;
  const footerButtons = [...document.querySelectorAll('#foot-actions .keybtn')].map((b) => ({
    label: b.querySelector('.keytext')?.textContent || '',
    key: b.querySelector('.keycap')?.textContent || ''
  }));
  return {
    host: { rect: box(host), minHeight: host ? getComputedStyle(host).minHeight : '', display: host ? getComputedStyle(host).display : '', justify: host ? getComputedStyle(host).justifyContent : '' },
    btn: Boolean(btn),
    empty: btn ? btn.classList.contains('is-empty') : null,
    value: value?.textContent || '',
    shown: Boolean(value && value.getBoundingClientRect().width > 0),
    placeholder: placeholder?.textContent || '',
    placeholderShown: Boolean(placeholder && placeholder.getBoundingClientRect().width > 0),
    key: key?.textContent || '',
    keyTag: key?.tagName || '',
    keyBox: box(key),
    keyStyle: kStyle ? { display: kStyle.display, border: kStyle.borderTopWidth, radius: kStyle.borderTopLeftRadius, bg: kStyle.backgroundColor, color: kStyle.color, fontSize: kStyle.fontSize } : null,
    title: btn?.title || '',
    aria: btn?.getAttribute('aria-label') || '',
    input: Boolean(input),
    inputValue: input?.value || '',
    active: document.activeElement?.className || '',
    textarea: input && iStyle ? { fontSize: iStyle.fontSize, lineHeight: iStyle.lineHeight, textAlign: iStyle.textAlign, color: iStyle.color, width: box(input).w, height: box(input).h, scrollHeight: input.scrollHeight, clientHeight: input.clientHeight, overflowX: iStyle.overflowX, overflowY: iStyle.overflowY, borderBottom: iStyle.borderBottomColor, borderBottomWidth: iStyle.borderBottomWidth, placeholder: input.placeholder, aria: input.getAttribute('aria-label') } : null,
    valueStyle: vStyle ? { fontSize: vStyle.fontSize, lineHeight: vStyle.lineHeight, fontWeight: vStyle.fontWeight, textAlign: vStyle.textAlign, color: vStyle.color, width: box(value).w, height: box(value).h } : null,
    footerButtons,
    alignRight: foot && host ? Math.round((foot.getBoundingClientRect().right - host.getBoundingClientRect().right) * 10) / 10 : null,
    gapToFooter: foot && host ? Math.round((foot.getBoundingClientRect().top - host.getBoundingClientRect().bottom) * 10) / 10 : null,
    gapFromLinks: grid && host ? Math.round((host.getBoundingClientRect().top - grid.getBoundingClientRect().bottom) * 10) / 10 : null,
    overlapsLinks: grid && host ? host.getBoundingClientRect().top < grid.getBoundingClientRect().bottom - 0.5 : null,
    menuHidden: document.getElementById('leader-menu').hidden,
    menuT: document.querySelector('#leader-menu .leader-item[data-leader-key="t"]')?.textContent.replace(/\\s+/g, ' ').trim() || '',
    doc: { scrollWidth: document.documentElement.scrollWidth, innerWidth: window.innerWidth, scrollHeight: document.documentElement.scrollHeight, innerHeight: window.innerHeight }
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

  // Empty Today note sits right-aligned above the footer; footer no longer has a Focus button.
  log.todayInitial = await todayInfo();
  await shot('today-empty-1600.png');
  // (Space menu label is populated once opened; kept for the final snapshot.)

  // Click the note, type with a real Space, save with Enter.
  await content(`document.querySelector('.today-note-btn').click(); return true;`);
  await wait(250);
  log.todayEditing = await todayInfo();
  await driver.actions().sendKeys('ship today goal').perform();
  await wait(250);
  log.todayTyping = await todayInfo();
  await shot('today-editing-1600.png');
  await driver.actions().sendKeys(Key.ENTER).perform();
  await wait(500);
  log.todayAfterEnter = await todayInfo();
  log.todayStoredEnter = await storedToday();
  await shot('today-filled-1600.png');
  await reloadNewtab();
  await content(`document.body.click(); return true;`);
  await wait(300);
  log.todayAfterReload = await todayInfo();
  log.todayStoredReload = await storedToday();

  // Real click-away saves and shows; Escape cancels.
  await content(`document.querySelector('.today-note-btn').click(); return true;`);
  await wait(200);
  await driver.actions().sendKeys('saved by click away').perform();
  const brand = await driver.findElement(By.css('.brand'));
  await driver.actions().move({ origin: brand }).click().perform();
  await wait(500);
  log.todayAfterClickAway = await todayInfo();
  log.todayStoredClickAway = await storedToday();
  await content(`document.querySelector('.today-note-btn').click(); return true;`);
  await wait(200);
  await driver.actions().sendKeys('discard this edit').perform();
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  await wait(400);
  log.todayAfterEscape = await todayInfo();
  log.todayStoredEscape = await storedToday();

  // Space t opens the same editor and the Space menu says "today".
  await content(`document.body.click(); return true;`);
  await wait(150);
  await content(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })); return true;`);
  await wait(200);
  log.menu = await content(`return { open: !document.getElementById('leader-menu').hidden, text: document.getElementById('leader-menu').textContent.replace(/\\s+/g, ' ').trim(), t: document.querySelector('#leader-menu .leader-item[data-leader-key="t"]')?.textContent.replace(/\\s+/g, ' ').trim() || '' };`);
  await content(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 't', code: 'KeyT', bubbles: true, cancelable: true })); return true;`);
  await wait(350);
  log.spaceT = await todayInfo();
  // Leave the editor before seeding a long saved value, otherwise the editor's
  // blur-save correctly writes its own text back during reload.
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  await wait(300);

  // Long value wraps right-aligned, stays above the footer and never causes horizontal overflow.
  const longText = 'a long today goal that should wrap cleanly on the right side without colliding with the quick links or footer';
  await contentAsync(`await browser.storage.local.set({ today: ${JSON.stringify(longText)} }); return true;`);
  await reloadNewtab();
  await content(`document.body.click(); return true;`);
  await wait(300);
  log.todayLongWide = await todayInfo();
  await shot('today-long-1600.png');
  // Editing the long value shows the whole wrapped textarea (no clipped lines).
  await content(`document.querySelector('.today-note-btn').click(); return true;`);
  await wait(300);
  log.todayLongEditing = await todayInfo();
  await shot('today-long-editing-1600.png');
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  await wait(300);
  try { await driver.manage().window().setRect({ width: 520, height: 1085 }); } catch {}
  await wait(400);
  log.todayLongNarrow = await todayInfo();
  await shot('today-long-520.png');

  // Responsive alignment and footer layout at key widths.
  log.widths = {};
  await contentAsync(`await browser.storage.local.set({ today: 'Ship the launch checklist' }); return true;`);
  for (const width of [1600, 1280, 900, 760, 720, 680, 520]) {
    try { await driver.manage().window().setRect({ width, height: 1085 }); } catch {}
    await reloadNewtab();
    await content(`document.body.click(); return true;`);
    await wait(300);
    const info = await todayInfo();
    const foot = await content(`
      const f = document.querySelector('.footbar');
      const a = document.getElementById('foot-actions');
      const buttons = [...a.querySelectorAll('.keybtn')].map((b) => { const r = b.getBoundingClientRect(); return { label: b.querySelector('.keytext')?.textContent || '', key: b.querySelector('.keycap')?.textContent || '', x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 }; });
      const cols = [...a.querySelectorAll('.foot-actions-col')].map((c) => { const r = c.getBoundingClientRect(); return { x: Math.round(r.x * 10) / 10, w: Math.round(r.width * 10) / 10, display: getComputedStyle(c).display, labels: [...c.querySelectorAll('.keytext')].map((b) => b.textContent) }; });
      return { foot: { x: Math.round(f.getBoundingClientRect().x), right: Math.round(f.getBoundingClientRect().right), top: Math.round(f.getBoundingClientRect().top), h: Math.round(f.getBoundingClientRect().height * 10) / 10 }, actionsDisplay: getComputedStyle(a).display, gridCols: getComputedStyle(a).gridTemplateColumns, cols, buttons, docW: document.documentElement.scrollWidth, winW: window.innerWidth };
    `);
    log.widths[width] = {
      actualWidth: info.doc.innerWidth,
      actualHeight: info.doc.innerHeight,
      today: { rect: info.host.rect, alignRight: info.alignRight, gapToFooter: info.gapToFooter, gapFromLinks: info.gapFromLinks, overlapsLinks: info.overlapsLinks, valueHeight: info.valueStyle?.height || 0, fontSize: info.valueStyle?.fontSize || '', keyBox: info.keyBox },
      foot,
      doc: info.doc
    };
    if ([1600, 720, 680, 520].includes(width)) await shot(`today-width-${width}.png`);
  }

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
    log[`today_${scale}`] = await todayInfo();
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
