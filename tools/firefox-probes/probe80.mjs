import { Builder, By } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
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
const press = (key, code, mods = {}) => content(`
  document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, bubbles: true, cancelable: true }, ${JSON.stringify(mods)})));
  return true;
`);
const space = async (key, code) => {
  await press(' ', 'Space');
  await wait(120);
  await press(key, code);
  await wait(500);
};
const drawerInfo = () => content(`
  const d = document.getElementById('drawer');
  const due = d.querySelector('.drawer-due');
  return {
    hidden: d.hidden,
    title: d.querySelector('.drawer-title')?.textContent || '',
    groups: [...d.querySelectorAll('.drawer-group-title')].map(g => g.textContent),
    dueText: due ? due.textContent.replace(/\\s+/g, ' ').trim() : '',
    rows: [...d.querySelectorAll('.drawer-item')].map(r => r.textContent.replace(/\\s+/g, ' ').trim().slice(0, 110))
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

  // Initial welcome and empty states.
  log.welcome = await content(`return { hidden: document.getElementById('welcome-card').hidden, text: document.getElementById('welcome-card').textContent.replace(/\\s+/g, ' ').trim() };`);
  await content(`document.getElementById('welcome-got').click(); return true;`);
  await wait(300);
  log.welcomeDismissed = await content(`return { hidden: document.getElementById('welcome-card').hidden, stored: localStorage.getItem('newtab.welcome.v1') };`);
  log.emptyContinue = await content(`return document.getElementById('continue-body').textContent.replace(/\\s+/g, ' ').trim();`);
  // Saved drawer empty via one click on saved footer button.
  await content(`document.querySelector('#foot-actions .saved-btn').click(); return true;`);
  await wait(600);
  log.emptyDrawer = await drawerInfo();
  await content(`document.querySelector('.drawer-close').click(); return true;`);
  await wait(250);

  // Seed saved library items.
  await contentAsync(`
    const now = Date.now(), D = 86400000;
    await browser.storage.local.set({
      namedSessions: [{ id: 'n1', name: 'workspace', origin: 'park', createdAt: now - D, savedAt: now - D, lastTouchedAt: now - D, tabs: [{ url: '${BASE}/ws', title: 'Workspace tab' }] }],
      savedPages: [
        { id: 'fresh', url: '${BASE}/fresh', title: 'Fresh page', savedAt: now - 3600000, lastTouchedAt: now - 3600000 },
        { id: 'due', url: '${BASE}/due', title: 'Due page', savedAt: now - 20 * D, lastTouchedAt: now - 15 * D },
        { id: 'snoozed', url: '${BASE}/snoozed', title: 'Snoozed page', savedAt: now - 2 * D, lastTouchedAt: now - D, snoozedUntil: now + 2 * D }
      ],
      swept: [{ id: 'sw1', createdAt: now - 3600000, savedAt: now - 3600000, lastTouchedAt: now - 3600000, tabs: [{ url: '${BASE}/clean1', title: 'Clean One' }] }],
      readArchive: [
        { id: 'arch1', kind: 'page', url: '${BASE}/arch', title: 'Archived page', savedAt: now - 40 * D, lastTouchedAt: now - 30 * D, archivedAt: now - 2 * D },
        { id: 'arch-s', kind: 'swept', createdAt: now - 40 * D, savedAt: now - 40 * D, lastTouchedAt: now - 40 * D, archivedAt: now - 3 * D, tabs: [{ url: '${BASE}/arch-clean', title: 'Arch Clean' }] }
      ],
      readLaterEpoch: now - 1000
    });
    return true;
  `);
  await reloadNewtab();
  await wait(500);
  log.seededFooter = await content(`return { status: document.getElementById('foot-status').textContent.replace(/\\s+/g, ' ').trim(), actions: document.getElementById('foot-actions').textContent.replace(/\\s+/g, ' ').trim() };`);
  await space('s', 'KeyS');
  log.drawerSeeded = await drawerInfo();

  // Wake snoozed item via its wake button.
  await content(`document.querySelector('.drawer-wake')?.click(); return true;`);
  await wait(700);
  log.afterWake = await drawerInfo();

  // Archive: rows openable/restorable/removable.
  await content(`document.querySelector('.drawer-mode')?.click(); return true;`);
  await wait(500);
  log.archiveView = await drawerInfo();
  log.archiveButtons = await content(`
    return [...document.querySelectorAll('#drawer .drawer-archived')].map(row => ({
      kind: row.querySelector('.drawer-open')?.tagName || '',
      actions: [...row.querySelectorAll('button')].map(b => b.textContent.trim())
    }));
  `);
  // Restore archived page arch1.
  await content(`
    const row = document.querySelector('#drawer .drawer-item[data-item-id="arch1"]');
    const btn = [...row.querySelectorAll('button')].find(b => b.textContent.trim() === 'restore');
    btn.click();
    return true;
  `);
  await wait(800);
  log.afterArchiveRestore = { drawer: await drawerInfo(), footer: await content(`return document.getElementById('foot-actions').textContent.replace(/\\s+/g, ' ').trim();`) };
  // Back to saved and close drawer.
  await content(`document.querySelector('.drawer-mode')?.click(); return true;`);
  await wait(400);
  log.backSaved = await drawerInfo();
  await content(`document.querySelector('.drawer-close')?.click(); return true;`);
  await wait(250);

  // /read tab saves the highlighted open tab.
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    await browser.tabs.create({ url: '${BASE}/tab-to-save', active: false, windowId: cur.windowId });
    await new Promise(r => setTimeout(r, 400));
    return true;
  `);
  await content(`
    document.body.click();
    const p = document.getElementById('prompt');
    p.focus();
    p.value = 'tab-to-save';
    p.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  `);
  await wait(500);
  log.paletteTabSelection = await content(`return { selected: document.querySelectorAll('#palette-rows .prow')[document.querySelectorAll('#palette-rows .prow').length ? 0 : -1]?.textContent.replace(/\\s+/g, ' ').trim() || '', rows: [...document.querySelectorAll('#palette-rows .prow')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()) };`).catch(() => null);
  // Use the recent/tab list selection, then switch query to /read tab.
  const selectedRow = await content(`
    const rows = [...document.querySelectorAll('#palette-rows .prow')];
    const tabRow = rows.find(r => (r.querySelector('.ptag')?.textContent || '') === 'tab');
    if (!tabRow) return null;
    tabRow.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    return tabRow.textContent.replace(/\\s+/g, ' ').trim();
  `);
  log.tabRowPicked = selectedRow;
  // Return query to command then run /read tab (last highlighted row remains the tab).
  await content(`
    const p = document.getElementById('prompt');
    p.value = '/read tab';
    p.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  `);
  await wait(200);
  await content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return true;`);
  await wait(900);
  log.readTab = await contentAsync(`
    const st = await browser.storage.local.get('savedPages');
    return { saved: (st.savedPages || []).map(p => p.url), urlNow: location.href };
  `);

  // Saved-data backup export (capture Blob) and import (via temp file).
  await press(',', 'Comma');
  await wait(400);
  log.configSavedControls = await content(`
    return { labels: [...document.querySelectorAll('#config-dialog .cfg-label')].map(e => e.textContent), savedButtons: [...document.querySelectorAll('#config-dialog .cfg-export-saved, #config-dialog .cfg-import-saved')].map(b => b.textContent), syncAbsent: !/sync/i.test(document.getElementById('config-dialog').textContent) };
  `);
  log.export = await contentAsync(`
    const origCreate = URL.createObjectURL;
    const origClick = HTMLAnchorElement.prototype.click;
    let captured = null, name = '';
    URL.createObjectURL = (blob) => { captured = blob; return 'blob:probe'; };
    HTMLAnchorElement.prototype.click = function () { name = this.download || ''; };
    document.querySelector('.cfg-export-saved').click();
    await new Promise(r => setTimeout(r, 300));
    let text = '';
    if (captured) text = await captured.text();
    URL.createObjectURL = origCreate;
    HTMLAnchorElement.prototype.click = origClick;
    let parsed = null;
    try { parsed = JSON.parse(text); } catch {}
    return { name, keys: parsed ? Object.keys(parsed) : [], format: parsed?.format, counts: parsed ? { named: parsed.namedSessions?.length, pages: parsed.savedPages?.length, swept: parsed.swept?.length, archive: parsed.readArchive?.length } : null };
  `);
  const backupFile = path.join(os.tmpdir(), `ttytab-backup-probe-${Date.now()}.json`);
  fs.writeFileSync(backupFile, JSON.stringify({
    format: 'ttytab-saved',
    version: 1,
    exportedAt: Date.now(),
    namedSessions: [{ id: 'imported-named', name: 'imported', origin: 'park', createdAt: Date.now() - 1000, savedAt: Date.now() - 1000, lastTouchedAt: Date.now() - 1000, tabs: [{ url: 'https://imported.example/a', title: 'Imported tab' }] }],
    savedPages: [{ id: 'imported-page', url: 'https://imported.example/page', title: 'Imported page', savedAt: Date.now() - 1000, lastTouchedAt: Date.now() - 1000 }],
    swept: [],
    readArchive: [],
    readLaterEpoch: null
  }));
  try {
    const fileInputs = await driver.findElements(By.css('#config-dialog input[type=file]'));
    await fileInputs[fileInputs.length - 1].sendKeys(backupFile);
    await wait(900);
    log.import = await contentAsync(`
      const st = await browser.storage.local.get(['namedSessions', 'savedPages']);
      return { named: (st.namedSessions || []).map(s => s.name), saved: (st.savedPages || []).map(p => p.url), toast: document.getElementById('toast')?.textContent.replace(/\\s+/g, ' ').trim() || '' };
    `);
  } finally {
    fs.unlinkSync(backupFile);
  }
  await content(`const d = document.getElementById('config-dialog'); if (d && d.open) d.close(); document.body.click(); return true;`);
  await wait(300);

  // Reload: welcome stays hidden; contextual park tip appears with >=8 tabs then dismisses permanently.
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    for (let i = 0; i < 8; i++) await browser.tabs.create({ url: '${BASE}/many-' + i, active: false, windowId: cur.windowId });
    return true;
  `);
  await reloadNewtab();
  await wait(900);
  log.tip = await content(`
    const tip = document.getElementById('park-tip');
    return { welcomeHidden: document.getElementById('welcome-card').hidden, visible: !tip.hidden, text: document.getElementById('park-tip-action')?.textContent || '', tabsText: document.getElementById('foot-status').textContent.replace(/\\s+/g, ' ').trim() };
  `);
  await content(`document.getElementById('park-tip-close')?.click(); return true;`);
  await wait(200);
  await reloadNewtab();
  log.tipAfterReload = await content(`return { hidden: document.getElementById('park-tip').hidden, stored: localStorage.getItem('newtab.tip.park.v1') };`);

  console.log('probe80', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
