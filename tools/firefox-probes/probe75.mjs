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
    if (url.includes('ttytab.html')) return h;
  }
  return null;
}
async function reloadNewtab() {
  await content('location.reload(); return true;').catch(() => {});
  await wait(1500);
  await selectNewtab();
  await wait(500);
}
async function runPrompt(text) {
  await contentAsync(`
    const p = document.getElementById('prompt');
    p.focus();
    p.value = ${JSON.stringify(text)};
    p.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 160));
    p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 850));
    return true;
  `);
  await selectNewtab();
  await wait(300);
}
async function slots() {
  return content(`
    return [...document.querySelectorAll('.slot')].map(s => ({
      slot: s.dataset.slot,
      tag: s.querySelector('.slot-tag')?.textContent || '',
      title: s.querySelector('.slot-title')?.textContent || '',
      meta: s.querySelector('.slot-meta')?.textContent || ''
    }));
  `);
}
async function footer() {
  const btn = await content(`return document.querySelector('#foot-right .keybtn')?.textContent.replace(/\\s+/g, ' ').trim() || '';`);
  return btn;
}
async function openDrawer() {
  await content(`document.body.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true, cancelable: true })); return true;`);
  await wait(800);
}
async function closeDrawer() {
  await content(`const b = document.querySelector('.drawer-close'); if (b) b.click(); return true;`);
  await wait(300);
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
  const log = {};

  // Park two local tabs as named session 'work'.
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    for (const u of ['work-1', 'work-2']) await browser.tabs.create({ url: '${BASE}/' + u, active: false, windowId: cur.windowId });
    return true;
  `);
  await runPrompt('/park work');
  log.afterPark = {
    slots: await slots(),
    footer: await footer(),
    stored: await contentAsync(`
      const st = await browser.storage.local.get('namedSessions');
      return (st.namedSessions || []).map(s => ({ name: s.name, origin: s.origin, pinnedSlot: s.pinnedSlot || 0, restored: s.lastRestoredAt || 0, tabs: s.tabs.length }));
    `),
    tabs: await contentAsync(`return (await browser.tabs.query({})).map(t => t.url);`)
  };

  // First reopen via Continue slot 1: tabs come back, unpinned parked row leaves Continue.
  await content(`document.querySelector('.slot')?.click(); return true;`);
  await wait(1000);
  await selectNewtab();
  await wait(400);
  log.afterFirstRestore = {
    slots: await slots(),
    footer: await footer(),
    stored: await contentAsync(`
      const st = await browser.storage.local.get('namedSessions');
      return (st.namedSessions || []).map(s => ({ name: s.name, origin: s.origin, pinnedSlot: s.pinnedSlot || 0, restored: Boolean(s.lastRestoredAt && s.lastRestoredAt > 0), lastRestoredAt: s.lastRestoredAt || 0, tabs: s.tabs.length }));
    `),
    tabs: await contentAsync(`return (await browser.tabs.query({})).map(t => t.url);`)
  };
  await openDrawer();
  log.drawerAfterRestore = await content(`
    return {
      title: document.querySelector('.drawer-title')?.textContent || '',
      groups: [...document.querySelectorAll('.drawer-group-title')].map(g => g.textContent),
      rows: [...document.querySelectorAll('#drawer [data-item-kind="namedSession"]')].map(r => r.textContent.replace(/\\s+/g, ' ').trim())
    };
  `);
  await closeDrawer();

  // Palette ses search still finds the saved workspace.
  log.paletteSes = await content(`
    document.body.click();
    const p = document.getElementById('prompt');
    p.focus();
    p.value = 'work';
    p.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise(resolve => setTimeout(() => {
      resolve([...document.querySelectorAll('#palette-rows .prow')].map(r => ({ tag: r.querySelector('.ptag')?.textContent || '', text: r.textContent.replace(/\\s+/g, ' ').trim() })));
    }, 500));
  `);
  await content(`document.getElementById('prompt').value = ''; document.getElementById('prompt').blur(); document.body.click(); return true;`);
  await wait(300);

  // Reload: unpinned reopened session stays out of Continue, still saved.
  await reloadNewtab();
  log.afterReload = { slots: await slots(), footer: await footer() };
  await openDrawer();
  log.drawerAfterReload = await content(`
    return {
      title: document.querySelector('.drawer-title')?.textContent || '',
      groups: [...document.querySelectorAll('.drawer-group-title')].map(g => g.textContent),
      named: [...document.querySelectorAll('#drawer [data-item-kind="namedSession"]')].map(r => r.textContent.replace(/\\s+/g, ' ').trim())
    };
  `);

  // Pin to slot 2 from the drawer: pinned session returns to Continue and survives reopen.
  await content(`
    const row = document.querySelector('#drawer [data-item-kind="namedSession"]');
    const btn = [...row.querySelectorAll('.drawer-slot')].find(b => b.textContent.trim() === '2');
    if (btn) btn.click();
    return Boolean(btn);
  `);
  await wait(900);
  log.afterPin = { slots: await slots(), footer: await footer() };
  await closeDrawer();
  const slotsBeforeSecond = await slots();
  const restoredBefore = await contentAsync(`
    const st = await browser.storage.local.get('namedSessions');
    return (st.namedSessions || [])[0]?.lastRestoredAt || 0;
  `);
  await content(`document.querySelector('.slot[data-slot="2"]')?.click(); return true;`);
  await wait(1000);
  await selectNewtab();
  await wait(400);
  log.afterSecondRestore = {
    slotsBefore: slotsBeforeSecond,
    slotsAfter: await slots(),
    footer: await footer(),
    stored: await contentAsync(`
      const st = await browser.storage.local.get('namedSessions');
      return (st.namedSessions || []).map(s => ({ name: s.name, pinnedSlot: s.pinnedSlot || 0, lastRestoredAt: s.lastRestoredAt || 0, tabs: s.tabs.length }));
    `),
    restoredBefore,
    tabs: await contentAsync(`return (await browser.tabs.query({})).map(t => t.url);`)
  };
  await openDrawer();
  log.drawerAfterPinnedRestore = await content(`
    return {
      groups: [...document.querySelectorAll('.drawer-group-title')].map(g => g.textContent),
      named: [...document.querySelectorAll('#drawer [data-item-kind="namedSession"]')].map(r => r.textContent.replace(/\\s+/g, ' ').trim())
    };
  `);
  await closeDrawer();

  console.log('probe75', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
