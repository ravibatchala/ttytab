import { Builder } from 'selenium-webdriver';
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
async function dismissWelcome() {
  await content(`const b = document.getElementById('welcome-got'); if (b && !document.getElementById('welcome-card').hidden) b.click(); document.body.click(); return true;`);
  await wait(250);
}
async function runPrompt(text) {
  await contentAsync(`
    const p = document.getElementById('prompt');
    p.focus();
    p.value = ${JSON.stringify(text)};
    p.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 150));
    p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 400));
    return true;
  `);
}
async function dialogKey(key, code = key) {
  return content(`
    const el = document.activeElement || document.getElementById('park-dialog');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, bubbles: true, cancelable: true }));
    return true;
  `);
}
async function dialogInfo() {
  return content(`
    const d = document.getElementById('park-dialog');
    return {
      open: d.open,
      title: d.querySelector('.overlay-title')?.textContent || '',
      message: d.querySelector('.park-message')?.textContent || '',
      detail: d.querySelector('.park-detail')?.textContent || '',
      rows: [...d.querySelectorAll('.park-row')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()),
      selectedLabel: d.querySelector('.park-tools span')?.textContent || '',
      actions: [...d.querySelectorAll('[data-park-action]')].map(b => ({ action: b.dataset.parkAction, text: b.textContent.trim(), disabled: Boolean(b.disabled) })),
      error: d.querySelector('.cfg-inline-error')?.textContent || ''
    };
  `);
}
async function tabsUrls() {
  return contentAsync(`return (await browser.tabs.query({})).map(t => ({ id: t.id, url: t.url, active: t.active }));`);
}
async function storageState() {
  return contentAsync(`
    const st = await browser.storage.local.get(['namedSessions', 'swept', 'continueDismissed']);
    return {
      named: (st.namedSessions || []).map(s => ({ id: s.id, name: s.name, origin: s.origin, lastRestoredAt: s.lastRestoredAt || 0, pinnedSlot: s.pinnedSlot || 0, tabs: (s.tabs || []).map(t => t.url), lastTouchedAt: s.lastTouchedAt })),
      swept: (st.swept || []).map(s => ({ id: s.id, title: s.title || '' })),
      markers: (st.continueDismissed || []).map(e => e.key)
    };
  `);
}
async function createTabs(urls) {
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    for (const u of ${JSON.stringify(urls)}) await browser.tabs.create({ url: u, active: false, windowId: cur.windowId });
    await new Promise(r => setTimeout(r, 350));
    return true;
  `);
}
try {
  await driver.installAddon(ZIP, true);
  await wait(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await wait(1800);
  await driver.setContext('content');
  await selectNewtab();
  try { await driver.manage().window().setRect({ width: 1600, height: 1085 }); } catch {}
  await wait(400);
  await dismissWelcome();
  const log = {};

  // Picker: mixed sites, toggle site and individual tab, preview, confirm unnamed park.
  await createTabs([`${BASE}/work-a`, `${BASE}/work-b`, 'http://localhost:8791/local-c']);
  await content(`document.body.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })); return true;`);
  await wait(150);
  await content(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'p', code: 'KeyP', bubbles: true, cancelable: true })); return true;`);
  await wait(500);
  log.picker = await dialogInfo();
  // Toggle the 127.0.0.1 site off, then toggle one individual tab back on.
  await content(`
    const site = [...document.querySelectorAll('.park-row.park-site')].find(r => r.textContent.includes('127.0.0.1'));
    site.click();
    return true;
  `);
  await wait(200);
  log.afterSiteOff = await dialogInfo();
  await content(`
    const row = [...document.querySelectorAll('.park-row.park-tab')].find(r => r.textContent.includes('/work-a'));
    row.click();
    return true;
  `);
  await wait(200);
  log.afterOneBack = await dialogInfo();
  await content(`document.querySelector('[data-park-action="preview"]').click(); return true;`);
  await wait(350);
  log.previewUnnamed = await dialogInfo();
  log.previewTabsStillOpen = await tabsUrls();
  await dialogKey('Enter', 'Enter');
  await wait(900);
  await selectNewtab();
  await wait(300);
  log.afterConfirm = {
    dialog: await dialogInfo(),
    storage: await storageState(),
    tabs: await tabsUrls(),
    slots: await content(`return [...document.querySelectorAll('.slot')].map(s => ({ tag: s.querySelector('.slot-tag')?.textContent, title: s.querySelector('.slot-title')?.textContent, meta: s.querySelector('.slot-meta')?.textContent }));`),
    toast: await content(`return document.getElementById('toast')?.textContent.replace(/\\s+/g, ' ').trim() || '';`),
    footer: await content(`return document.getElementById('foot-actions').textContent.replace(/\\s+/g, ' ').trim();`)
  };
  // Undo unnamed park, then redo for persistence check? Undo -> tabs reopen and session removed.
  await content(`document.querySelector('#toast .toast-undo')?.click(); return true;`);
  await wait(900);
  log.afterUndoUnnamed = { storage: await storageState(), tabs: await tabsUrls() };
  // Close reopened tabs? Select all local tabs and remove via browser.tabs.remove to clean up, keeping newtab.
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    const tabs = await browser.tabs.query({});
    for (const t of tabs) if (t.id !== cur.id && t.url.includes('127.0.0.1') || t.id !== cur.id && t.url.includes('localhost')) await browser.tabs.remove(t.id).catch(()=>{});
    return true;
  `);
  await wait(300);

  // Named preview: Enter confirms, Esc cancels.
  await createTabs([`${BASE}/named-a`, `${BASE}/named-b`]);
  await runPrompt('/park cancelme');
  await wait(300);
  log.namedPreview = await dialogInfo();
  log.namedPreviewTabsStillOpen = (await tabsUrls()).filter(t => t.url.includes('/named-')).length;
  await dialogKey('Escape', 'Escape');
  await wait(250);
  log.namedEsc = { dialog: await dialogInfo(), storage: await storageState(), tabs: (await tabsUrls()).filter(t => t.url.includes('/named-')).length };
  await runPrompt('/park research');
  await wait(250);
  log.researchPreview = await dialogInfo();
  await dialogKey('Enter', 'Enter');
  await wait(900);
  await selectNewtab();
  await wait(300);
  log.afterResearch = { storage: await storageState(), tabs: (await tabsUrls()).filter(t => t.url.includes('/named-')).length, toast: await content(`return document.getElementById('toast')?.textContent.replace(/\\s+/g, ' ').trim() || '';`) };

  // Add to existing /save session with lastRestoredAt + dismissal marker; exact URL dedupe.
  await contentAsync(`
    const now = Date.now();
    await browser.storage.local.set({
      namedSessions: [{
        id: 'sess-research',
        name: 'research',
        origin: 'save',
        createdAt: now - 86400000,
        savedAt: now - 86400000,
        lastTouchedAt: now - 86400000,
        lastRestoredAt: now - 3600000,
        pinnedSlot: 3,
        tabs: [{ url: '${BASE}/alpha', title: 'Alpha' }, { url: '${BASE}/hash#/x', title: 'Hash X' }]
      }],
      swept: [],
      continueDismissed: [{ key: 'named:sess-research', at: now - 1000 }]
    });
    return true;
  `);
  await reloadNewtab();
  await dismissWelcome();
  await createTabs([`${BASE}/alpha`, `${BASE}/hash#/y`]);
  await runPrompt('/park Research');
  await wait(350);
  log.addPreview = await dialogInfo();
  await dialogKey('Enter', 'Enter');
  await wait(900);
  await selectNewtab();
  await wait(300);
  log.afterAdd = {
    storage: await storageState(),
    tabs: (await tabsUrls()).filter(t => t.url.includes('/alpha') || t.url.includes('/hash')),
    slots: await content(`return [...document.querySelectorAll('.slot')].map(s => ({ tag: s.querySelector('.slot-tag')?.textContent, title: s.querySelector('.slot-title')?.textContent, meta: s.querySelector('.slot-meta')?.textContent }));`),
    toast: await content(`return document.getElementById('toast')?.textContent.replace(/\\s+/g, ' ').trim() || '';`)
  };
  await content(`document.querySelector('#toast .toast-undo')?.click(); return true;`);
  await wait(900);
  log.afterAddUndo = { storage: await storageState(), slots: await content(`return [...document.querySelectorAll('.slot')].map(s => ({ tag: s.querySelector('.slot-tag')?.textContent, title: s.querySelector('.slot-title')?.textContent }));`), tabs: (await tabsUrls()).filter(t => t.url.includes('/alpha') || t.url.includes('/hash')).length };

  // Single-tab restore from named session in saved drawer.
  await content(`document.body.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, cancelable: true })); return true;`);
  await wait(150);
  await content(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 's', code: 'KeyS', bubbles: true, cancelable: true })); return true;`);
  await wait(600);
  log.drawerNamed = await content(`
    return {
      title: document.querySelector('.drawer-title')?.textContent || '',
      groups: [...document.querySelectorAll('.drawer-group-title')].map(g => g.textContent),
      namedRows: [...document.querySelectorAll('#drawer [data-item-kind="namedSession"]')].map(r => r.querySelector('.drawer-open')?.textContent || ''),
      hasExpand: Boolean(document.querySelector('#drawer [data-item-kind="namedSession"] .drawer-expand'))
    };
  `);
  await content(`document.querySelector('#drawer [data-item-kind="namedSession"] .drawer-expand')?.click(); return true;`);
  await wait(300);
  log.drawerExpanded = await content(`return [...document.querySelectorAll('#drawer .drawer-tabs .drawer-open')].map(b => b.textContent);`);
  await content(`document.querySelector('#drawer .drawer-tabs .drawer-open')?.click(); return true;`);
  await wait(700);
  await selectNewtab();
  await wait(300);
  log.afterOpenOneTab = { storage: await storageState(), tabs: (await tabsUrls()).filter(t => t.url.includes('/alpha') || t.url.includes('/hash')) };

  // Limit 50: refuses without closing.
  await contentAsync(`
    const list = Array.from({ length: 50 }, (_, i) => ({ id: 'lim-' + i, name: 's' + i, origin: 'save', createdAt: Date.now() - i * 1000, savedAt: Date.now(), lastTouchedAt: Date.now(), tabs: [{ url: 'https://x.example/' + i, title: 'X' + i }] }));
    await browser.storage.local.set({ namedSessions: list, swept: [], continueDismissed: [] });
    return true;
  `);
  await reloadNewtab();
  await dismissWelcome();
  await createTabs([`${BASE}/over-limit`]);
  await runPrompt('/park over-limit');
  await wait(400);
  log.limit = {
    dialog: await dialogInfo(),
    storageCount: (await storageState()).named.length,
    tabStillOpen: (await tabsUrls()).some(t => t.url.includes('/over-limit')),
    toast: await content(`return document.getElementById('toast')?.textContent.replace(/\\s+/g, ' ').trim() || '';`)
  };

  // Legacy unnamed park migration from swept to namedSessions.
  await contentAsync(`
    await browser.storage.local.set({
      namedSessions: [],
      swept: [{ id: 'legacy-park', title: 'parked \\u00b7 2026-12-01 09:00', createdAt: 1764579600000, savedAt: 1764579600000, lastTouchedAt: 1764579600000, tabs: [{ url: 'http://localhost:8791/legacy', title: 'Legacy' }] }],
      continueDismissed: []
    });
    return true;
  `);
  await reloadNewtab();
  log.migration = await storageState();

  console.log('probe78', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
