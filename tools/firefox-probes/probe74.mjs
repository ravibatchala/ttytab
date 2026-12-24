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
async function reloadNewtab() {
  await content('location.reload(); return true;').catch(() => {});
  await wait(1600);
  await selectNewtab();
  await wait(500);
}
async function openDrawer() {
  await content(`document.body.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true, cancelable: true })); return true;`);
  await wait(800);
}
async function closeDrawer() {
  await content(`const b = document.querySelector('.drawer-close'); if (b) b.click(); return true;`);
  await wait(300);
}
const runPrompt = (text) => contentAsync(`
  const p = document.getElementById('prompt');
  p.focus();
  p.value = ${JSON.stringify(text)};
  p.dispatchEvent(new Event('input', { bubbles: true }));
  await new Promise(r => setTimeout(r, 160));
  p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 800));
  return true;
`);
const footerInfo = () => content(`
  const btn = document.querySelector('#foot-right .keybtn');
  return {
    text: btn ? btn.textContent.replace(/\\s+/g, ' ').trim() : '',
    aria: btn ? btn.getAttribute('aria-label') : '',
    due: document.querySelector('#foot-right .foot-due')?.textContent.trim() || ''
  };
`);
const pageMetrics = () => content(`
  const f = document.querySelector('.footbar').getBoundingClientRect();
  const d = document.getElementById('drawer').getBoundingClientRect();
  const b = document.querySelector('.drawer-body');
  return {
    innerHeight: window.innerHeight,
    scrollHeight: document.documentElement.scrollHeight,
    scrollY: window.scrollY,
    footerTop: Math.round(f.top),
    footerBottom: Math.round(f.bottom),
    drawerTop: Math.round(d.top),
    drawerBottom: Math.round(d.bottom),
    drawerHeight: Math.round(d.height),
    drawerWidth: Math.round(d.width),
    bodyScrollTop: b ? Math.round(b.scrollTop) : null,
    bodyClientHeight: b ? b.clientHeight : null,
    bodyScrollHeight: b ? b.scrollHeight : null
  };
`);
const drawerInfo = () => content(`
  const drawer = document.getElementById('drawer');
  const body = drawer.querySelector('.drawer-body');
  const due = drawer.querySelector('.drawer-due');
  const archiveBtn = drawer.querySelector('.drawer-mode');
  return {
    hidden: drawer.hidden,
    aria: drawer.getAttribute('aria-label'),
    title: drawer.querySelector('.drawer-title')?.textContent || '',
    archiveBtn: archiveBtn ? archiveBtn.textContent.replace(/\\s+/g, ' ').trim() : '',
    hasDue: Boolean(due),
    dueText: due ? due.textContent.replace(/\\s+/g, ' ').trim() : '',
    groups: [...drawer.querySelectorAll('.drawer-group-title')].map(g => g.textContent.trim()),
    rows: [...drawer.querySelectorAll('.drawer-item')].map(r => r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 70)),
    empty: drawer.querySelector('.empty-line')?.textContent || '',
    footerText: document.querySelector('#foot-right .keybtn')?.textContent.replace(/\\s+/g, ' ').trim() || ''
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
  // 1600x1085 outer ≈ 1600x1001 page viewport (same parity as design probes)
  try { await driver.manage().window().setRect({ width: 1600, height: 1085 }); } catch {}
  await wait(500);
  const log = {};

  // 1. Emptiness
  log.initialFooter = await footerInfo();
  await openDrawer();
  log.emptyDrawer = await drawerInfo();
  await closeDrawer();

  // 2. /save alpha (only named session) — footer must not say read later (0)
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    for (const u of ['alpha', 'beta']) await browser.tabs.create({ url: '${BASE}/' + u, active: false, windowId: cur.windowId });
    return true;
  `);
  await runPrompt('/save alpha');
  log.afterSaveFooter = await footerInfo();
  await openDrawer();
  log.onlySessionDrawer = await drawerInfo();
  await closeDrawer();

  // 3. /park beta adds a second named session and a Continue card.
  await runPrompt('/park beta');
  log.afterParkFooter = await footerInfo();
  await openDrawer();
  log.twoSessionsDrawer = await drawerInfo();
  await closeDrawer();

  // 4. Seed many read-later rows + one archive entry; reload.
  await contentAsync(`
    const now = Date.now(), D = 86400000;
    const pages = [];
    for (let i = 0; i < 16; i++) pages.push({ id: 'p' + i, url: 'https://page' + i + '.example/a', title: 'Saved page ' + i, savedAt: now - 3600000, lastTouchedAt: now - 3600000 });
    pages.push({ id: 'hidden-page', url: 'https://hidden.example', title: 'Hidden snoozed page', savedAt: now - 15 * D, lastTouchedAt: now - 15 * D, snoozedUntil: now + D });
    const swept = [];
    for (let i = 0; i < 3; i++) swept.push({ id: 'sw' + i, createdAt: now - 3600000 - i * 1000, savedAt: now - 3600000, lastTouchedAt: now - 3600000, tabs: [{ url: 'https://swept' + i + '.example', title: 'Swept ' + i }, { url: 'https://swept' + i + '.example/2', title: 'Swept ' + i + 'b' }] });
    swept.push({ id: 'hidden-swept', createdAt: now - 15 * D, savedAt: now - 15 * D, lastTouchedAt: now - 15 * D, snoozedUntil: now + D, tabs: [{ url: 'https://hidden-swept.example', title: 'Hidden swept' }] });
    const readArchive = [{ id: 'arch1', kind: 'page', url: 'https://arch.example', title: 'Archived page', archivedAt: now - 2 * D }];
    await browser.storage.local.set({ savedPages: pages, swept, readArchive });
    return true;
  `);
  await reloadNewtab();
  log.afterSeedFooter = await footerInfo();
  const beforeOpen = await pageMetrics().catch(() => null);
  await openDrawer();
  const afterOpen = await pageMetrics();
  log.docked = {
    before: beforeOpen,
    after: afterOpen,
    info: await drawerInfo(),
    styles: await content(`
      const b = document.querySelector('.drawer-body');
      const cs = getComputedStyle(b);
      const d = getComputedStyle(document.getElementById('drawer'));
      return { overflowY: cs.overflowY, overscroll: cs.overscrollBehaviorY, scrollbarWidth: cs.scrollbarWidth, scrollbarGutter: cs.scrollbarGutter, scrollbarColor: cs.scrollbarColor, position: d.position, maxHeight: d.maxHeight };
    `)
  };

  // 5. Scroll only the drawer body; window stays put.
  log.scrollTest = await content(`
    const b = document.querySelector('.drawer-body');
    b.scrollTop = 150;
    return { bodyScrollTop: Math.round(b.scrollTop), windowScrollY: window.scrollY, pageScrollTop: document.documentElement.scrollTop };
  `);

  // 6. Dropping a page preserves drawer scroll position and updates the footer.
  log.beforeDrop = await content(`
    const b = document.querySelector('.drawer-body');
    const btn = document.querySelector('#drawer [data-item-kind="page"][data-item-id="p12"] .drawer-remove');
    const beforeTop = Math.round(b.scrollTop);
    if (btn) btn.click();
    return { clicked: Boolean(btn), beforeTop };
  `);
  await wait(800);
  log.afterDrop = await content(`
    const b = document.querySelector('.drawer-body');
    const row = document.querySelector('#drawer [data-item-id="p12"]');
    return { bodyScrollTop: Math.round(b.scrollTop), rowGone: !row, footerText: document.querySelector('#foot-right .keybtn')?.textContent.replace(/\\s+/g, ' ').trim() || '', windowScrollY: window.scrollY };
  `);

  // 7. Archive switch is bounded and resets scroll; back resets to top.
  await content(`document.querySelector('#drawer .drawer-mode')?.click(); return true;`);
  await wait(500);
  log.archiveMode = await pageMetrics().then(async (m) => ({ metrics: m, info: await drawerInfo() }));
  await content(`document.querySelector('#drawer .drawer-mode')?.click(); return true;`);
  await wait(500);
  log.backToSaved = { metrics: await pageMetrics(), info: await drawerInfo() };
  await closeDrawer();

  // 8. Due items surface in footer and fixed due line; named sessions never due.
  await contentAsync(`
    const now = Date.now(), D = 86400000;
    const st = await browser.storage.local.get(['savedPages', 'swept']);
    const savedPages = Array.isArray(st.savedPages) ? st.savedPages : [];
    const swept = Array.isArray(st.swept) ? st.swept : [];
    savedPages.push({ id: 'due-page', url: 'https://due.example/a', title: 'Due page', savedAt: now - 15 * D, lastTouchedAt: now - 15 * D });
    swept.push({ id: 'due-swept', createdAt: now - 15 * D, savedAt: now - 15 * D, lastTouchedAt: now - 15 * D, tabs: [{ url: 'https://due-swept.example/a', title: 'Due swept a' }, { url: 'https://due-swept.example/b', title: 'Due swept b' }] });
    await browser.storage.local.set({ savedPages, swept });
    return true;
  `);
  await reloadNewtab();
  log.dueFooter = await footerInfo();
  const beforeDue = await pageMetrics();
  await openDrawer();
  const afterDue = await pageMetrics();
  log.dueDrawer = { before: beforeDue, after: afterDue, info: await drawerInfo() };
  await closeDrawer();

  // 9. Shorter laptop-height viewport: footer stays put, page still does not grow.
  try { await driver.manage().window().setRect({ width: 1400, height: 884 }); } catch {}
  await wait(500);
  const shortBefore = await pageMetrics();
  await openDrawer();
  const shortAfter = await pageMetrics();
  log.shortViewport = { before: shortBefore, after: shortAfter, info: await drawerInfo() };
  await closeDrawer();

  console.log('probe74', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
