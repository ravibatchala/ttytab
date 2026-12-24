import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const BASE = 'http://127.0.0.1:8791';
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
const key = (k, extra = {}) => content(`
  const opts = ${JSON.stringify(extra)};
  document.dispatchEvent(new KeyboardEvent('keydown', { key: opts.key, code: opts.code || '', repeat: Boolean(opts.repeat), bubbles: true, cancelable: true }));
  return true;
`).catch(() => {});
const keyWith = (k, code, extra = {}) => content(`
  document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: ${JSON.stringify(k)}, code: ${JSON.stringify(code)}, bubbles: true, cancelable: true }, ${JSON.stringify(extra)})));
  return true;
`);
try {
  await driver.installAddon(ZIP, true);
  await wait(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await wait(1800);
  await driver.setContext('content');
  await selectNewtab();
  await wait(600);
  const log = {};
  log.initial = await content(`
    return {
      welcomeHidden: document.getElementById('welcome-card').hidden,
      welcomeText: document.getElementById('welcome-card').textContent.replace(/\\s+/g, ' ').trim(),
      footerStatus: document.getElementById('foot-status').textContent.replace(/\\s+/g, ' ').trim(),
      footerActions: document.getElementById('foot-actions').textContent.replace(/\\s+/g, ' ').trim(),
      footerButtons: [...document.querySelectorAll('#foot-actions .keybtn')].map(e => ({ text: e.textContent.replace(/\\s+/g, ' ').trim(), aria: e.getAttribute('aria-label') })),
      keycaps: [...document.querySelectorAll('#foot-status .keycap, #foot-actions .keycap')].map(e => e.textContent.trim()).slice(0, 12),
      pill: document.getElementById('mode-pill').textContent,
      firstRunCopy: document.getElementById('continue-body').textContent.replace(/\\s+/g, ' ').trim()
    };
  `);
  // Dismiss welcome with Enter.
  await keyWith('Enter', 'Enter');
  await wait(300);
  log.welcomeDismissed = await content(`return { hidden: document.getElementById('welcome-card').hidden, body: document.body.className };`);
  // Activate page focus.
  await content(`document.body.click(); return true;`);
  await wait(200);
  log.normal = await content(`return { pill: document.getElementById('mode-pill').textContent, cls: document.body.className };`);

  // Create some local tabs for park picker.
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    for (const u of ['work-1', 'work-2', 'other-1']) await browser.tabs.create({ url: '${BASE}/' + u, active: false, windowId: cur.windowId });
    return true;
  `);
  await wait(500);

  // Space opens leader menu.
  await keyWith(' ', 'Space');
  await wait(250);
  log.leaderOpen = await content(`
    const menu = document.getElementById('leader-menu');
    const items = [...menu.querySelectorAll('.leader-item')].map(b => ({ key: b.dataset.leaderKey, text: b.textContent.replace(/\\s+/g, ' ').trim(), rect: { w: Math.round(b.getBoundingClientRect().width), h: Math.round(b.getBoundingClientRect().height) } }));
    return { hidden: menu.hidden, cls: document.body.className, items, text: menu.textContent.replace(/\\s+/g, ' ').trim(), rect: (() => { const r = menu.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), width: Math.round(r.width), height: Math.round(r.height) }; })() };
  `);
  // No timeout: still open after 1.2s.
  await wait(1250);
  log.leaderStillOpen = await content(`return !document.getElementById('leader-menu').hidden;`);
  // Held repeat of Space keeps menu open and does not toggle.
  await keyWith(' ', 'Space', { repeat: true });
  await wait(120);
  log.leaderAfterRepeat = await content(`return !document.getElementById('leader-menu').hidden;`);
  // Unknown key closes and never opens link/website.
  await keyWith('g', 'KeyG');
  await wait(250);
  log.leaderUnknown = await contentAsync(`return { hidden: document.getElementById('leader-menu').hidden, tabs: (await browser.tabs.query({})).map(t => t.url) };`);
  // Escape closes.
  await keyWith(' ', 'Space');
  await keyWith('Escape', 'Escape');
  await wait(150);
  log.leaderEsc = await content(`return document.getElementById('leader-menu').hidden;`);
  // Second Space closes.
  await keyWith(' ', 'Space');
  await keyWith(' ', 'Space');
  await wait(150);
  log.leaderSecondSpace = await content(`return document.getElementById('leader-menu').hidden;`);
  // Click outside closes.
  await keyWith(' ', 'Space');
  await content(`document.getElementById('continue-body').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return true;`);
  await wait(150);
  log.leaderOutside = await content(`return document.getElementById('leader-menu').hidden;`);
  // Space c runs clean up.
  await keyWith(' ', 'Space');
  await keyWith('c', 'KeyC');
  await wait(400);
  log.spaceC = await content(`return { menuHidden: document.getElementById('leader-menu').hidden, toast: document.getElementById('toast')?.textContent.replace(/\\s+/g, ' ').trim() || '' };`);
  // Space s toggles saved.
  await keyWith(' ', 'Space');
  await keyWith('s', 'KeyS');
  await wait(600);
  log.spaceS = await content(`return { menuHidden: document.getElementById('leader-menu').hidden, drawerHidden: document.getElementById('drawer').hidden, title: document.querySelector('.drawer-title')?.textContent || '' };`);
  await keyWith('Escape', 'Escape');
  await wait(250);
  // Space t opens today input.
  await keyWith(' ', 'Space');
  await keyWith('t', 'KeyT');
  await wait(250);
  log.spaceT = await content(`return { menuHidden: document.getElementById('leader-menu').hidden, activeClass: document.activeElement?.className || '', activeTag: document.activeElement?.tagName || '', todayInput: Boolean(document.querySelector('.today-input')) };`);
  await keyWith('Escape', 'Escape');
  await wait(200);
  await content(`document.body.click(); return true;`);

  // Space p opens park picker.
  await keyWith(' ', 'Space');
  await keyWith('p', 'KeyP');
  await wait(500);
  log.spaceP = await content(`
    const d = document.getElementById('park-dialog');
    const list = document.querySelector('.park-list');
    const rows = [...document.querySelectorAll('.park-row')].map(r => r.textContent.replace(/\\s+/g, ' ').trim());
    return { open: d.open, title: document.querySelector('#park-dialog .overlay-title')?.textContent, selected: document.querySelector('.park-tools span')?.textContent, rows, filters: Boolean(document.getElementById('park-filter')), focusId: document.activeElement?.id || '' };
  `);
  // Filter works.
  await content(`
    const inp = document.getElementById('park-filter');
    inp.value = 'work';
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  `);
  await wait(200);
  log.parkFilter = await content(`
    return { rows: [...document.querySelectorAll('.park-row')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()), selected: document.querySelector('.park-tools span')?.textContent, value: document.getElementById('park-filter')?.value };
  `);
  // Escape closes picker (dispatch on focused element inside modal dialog).
  await content(`
    const el = document.activeElement || document.getElementById('park-filter');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
    return true;
  `);
  await wait(300);
  log.parkEsc = await content(`return { open: document.getElementById('park-dialog').open };`);

  // Typing Space in prompt works normally.
  await content(`document.body.click(); const p = document.getElementById('prompt'); p.focus(); p.value = ''; return true;`);
  await driver.actions().sendKeys('a b').perform();
  await wait(200);
  log.promptSpace = await content(`return { value: document.getElementById('prompt').value, menuHidden: document.getElementById('leader-menu').hidden, cls: document.body.className };`);
  await content(`const p = document.getElementById('prompt'); p.value=''; p.dispatchEvent(new Event('input',{bubbles:true})); p.blur(); document.body.click(); return true;`);
  await wait(200);

  // Focused footer button: real Space presses it and does not open leader.
  await content(`
    const keysBtn = document.querySelector('#foot-actions .keys-btn');
    keysBtn.focus();
    return document.activeElement === keysBtn;
  `);
  await driver.actions().sendKeys(' ').perform();
  await wait(400);
  log.buttonSpace = await content(`return { menuHidden: document.getElementById('leader-menu').hidden, keysDialogOpen: document.getElementById('keys-dialog').open, active: document.activeElement?.textContent?.trim().slice(0, 30) || '' };`);
  await content(`const d = document.getElementById('keys-dialog'); if (d && d.open) d.close(); document.body.click(); return true;`);
  await wait(200);

  console.log('probe77', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
