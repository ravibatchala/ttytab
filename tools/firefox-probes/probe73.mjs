import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const BASE = 'http://127.0.0.1:8791';
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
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
  await wait(1300);
  await selectNewtab();
  await wait(500);
}
async function state() {
  return contentAsync(`
    const tabs = await browser.tabs.query({});
    const slots = [...document.querySelectorAll('.slot')].map(s => ({
      slot: s.dataset.slot,
      tag: s.querySelector('.slot-tag')?.textContent || '',
      title: s.querySelector('.slot-title')?.textContent || '',
      meta: s.querySelector('.slot-meta')?.textContent || '',
      tagW: Math.round(s.querySelector('.slot-tag')?.getBoundingClientRect().width || 0),
      titleW: Math.round(s.querySelector('.slot-title')?.getBoundingClientRect().width || 0)
    }));
    return {
      tabs: tabs.map(t => ({ id: t.id, url: t.url, active: t.active })),
      activeUrl: tabs.find(t => t.active)?.url || '',
      slots
    };
  `);
}
try {
  await driver.installAddon(ZIP, true);
  await wait(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await wait(1700);
  await driver.setContext('content');
  await selectNewtab();
  await wait(500);
  const log = {};

  // Fresh profile migration marker is written and config is true.
  log.fresh = await contentAsync(`
    const s = await browser.storage.local.get(['config', 'ttytab.keepAfterOpening.defaultAppliedV3']);
    return { keep: s.config?.keepAfterOpening, marker: s['ttytab.keepAfterOpening.defaultAppliedV3'] === true };
  `);

  // /park work with two background local tabs
  log.park = await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    for (const u of ['alpha', 'beta']) await browser.tabs.create({ url: '${BASE}/' + u, active: false, windowId: cur.windowId });
    const p = document.getElementById('prompt');
    p.focus();
    p.value = '/park work';
    p.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 150));
    p.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 800));
    const st = await browser.storage.local.get(['namedSessions', 'swept']);
    return { named: (st.namedSessions || []).map(s => ({ name: s.name, origin: s.origin, n: s.tabs.length })), swept: (st.swept || []).length };
  `);
  await wait(600);
  log.afterPark = await state();
  log.afterPark.focus = await content('return { cls: document.body.className, active: document.activeElement && document.activeElement.id };');

  // Seed a swept session, reload, then manually close a tab, reload.
  await contentAsync(`
    const st = await browser.storage.local.get('swept');
    const swept = Array.isArray(st.swept) ? st.swept : [];
    swept.push({ id: 'sweep-probe', createdAt: Date.now() - 60000, tabs: [{ url: '${BASE}/swept-one', title: 'Swept One' }] });
    await browser.storage.local.set({ swept });
    return true;
  `);
  await reloadNewtab();
  log.seededSwept = await state();
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    const tab = await browser.tabs.create({ url: '${BASE}/closed-one', active: false, windowId: cur.windowId });
    await new Promise(r => setTimeout(r, 300));
    await browser.tabs.remove(tab.id);
    await new Promise(r => setTimeout(r, 300));
    return true;
  `);
  await reloadNewtab();
  log.threeSlots = await state();

  // Layout at 900 and 760 widths
  log.layout = await content(`
    const slots = document.querySelector('.slots');
    const r = slots.getBoundingClientRect();
    const clipped = [...document.querySelectorAll('.slot')].some(s => s.scrollWidth > s.clientWidth + 1);
    return { w: Math.round(r.width), clipped, slots: [...document.querySelectorAll('.slot')].map(s => ({ tag: s.querySelector('.slot-tag').textContent, tagOpacity: getComputedStyle(s.querySelector('.slot-tag')).color })) };
  `);

  // Open drawer and rename 'work'
  log.drawerOpen = await content(`
    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true, cancelable: true }));
    return true;
  `);
  await wait(700);
  log.beforeRename = await content(`
    const row = document.querySelector('#drawer [data-item-kind="namedSession"]');
    return {
      drawerHidden: document.getElementById('drawer').hidden,
      row: row ? row.textContent.replace(/\\s+/g, ' ').trim() : null,
      renameBtn: Boolean(row && row.querySelector('.drawer-rename')),
      closeBtnLabel: row && row.querySelector('.drawer-rename')?.getAttribute('aria-label')
    };
  `);
  await content(`
    const row = document.querySelector('#drawer [data-item-kind="namedSession"]');
    row.querySelector('.drawer-rename').click();
    return true;
  `);
  await wait(200);
  log.editStart = await content(`
    const inp = document.querySelector('.drawer-rename-input');
    return { active: document.activeElement === inp, value: inp && inp.value, selStart: inp && inp.selectionStart, selEnd: inp && inp.selectionEnd };
  `);
  await content(`
    const inp = document.querySelector('.drawer-rename-input');
    inp.value = 'renamed work';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    return true;
  `);
  await wait(800);
  log.afterRename = await contentAsync(`
    const st = await browser.storage.local.get('namedSessions');
    const row = document.querySelector('#drawer [data-item-kind="namedSession"]');
    return {
      stored: (st.namedSessions || []).map(s => s.name),
      drawerRow: row ? row.textContent.replace(/\\s+/g, ' ').trim() : null,
      inputGone: !document.querySelector('.drawer-rename-input'),
      toast: document.getElementById('toast')?.textContent?.replace(/\\s+/g, ' ').trim() || '',
      slots: [...document.querySelectorAll('.slot')].map(s => ({ tag: s.querySelector('.slot-tag')?.textContent, title: s.querySelector('.slot-title')?.textContent }))
    };
  `);

  // Rename cancel with Esc
  await content(`
    const row = document.querySelector('#drawer [data-item-kind="namedSession"]');
    row.querySelector('.drawer-rename').click();
    return true;
  `);
  await wait(200);
  log.escapeCancel = await content(`
    const inp = document.querySelector('.drawer-rename-input');
    inp.value = 'should not save';
    inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    return true;
  `);
  await wait(500);
  log.escapeCancel = await contentAsync(`
    const st = await browser.storage.local.get(['namedSessions', 'config']);
    return { names: (st.namedSessions || []).map(s => s.name), drawerHidden: document.getElementById('drawer').hidden, inputGone: !document.querySelector('.drawer-rename-input') };
  `);
  await content(`document.body.click(); return true;`);

  // Update first quick link to local URL with whenOpen new, reload.
  await contentAsync(`
    const st = await browser.storage.local.get('config');
    const config = st.config;
    config.links[0] = { ...config.links[0], url: '${BASE}/alt-bg', whenOpen: 'new' };
    await browser.storage.local.set({ config });
    return true;
  `);
  await reloadNewtab();
  await content(`document.body.click(); return true;`);
  await wait(300);
  const beforeAlt = await state();
  await driver.actions().keyDown(Key.ALT).sendKeys('g').keyUp(Key.ALT).perform();
  await wait(1000);
  const afterAlt = await state();
  log.altHotkey = {
    beforeCount: beforeAlt.tabs.length,
    afterCount: afterAlt.tabs.length,
    activeUrl: afterAlt.activeUrl,
    newUrls: afterAlt.tabs.map((t) => t.url).filter((u) => u.includes('/alt-bg') || u.includes('github'))
  };

  // Alt+click quick-link tile (real pointer with Alt held)
  const tile = await driver.findElement({ css: '.ql' });
  const beforeClick = await state();
  await driver.actions().keyDown(Key.ALT).click(tile).keyUp(Key.ALT).perform();
  await wait(1000);
  const afterClick = await state();
  log.altClick = {
    beforeCount: beforeClick.tabs.length,
    afterCount: afterClick.tabs.length,
    activeUrl: afterClick.activeUrl,
    altBgTabs: afterClick.tabs.filter((t) => t.url.includes('/alt-bg')).length
  };

  // Keys overlay mentions alt-click
  log.overlay = await content(`
    document.body.click();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true, cancelable: true }));
    const d = document.getElementById('keys-dialog');
    const text = d ? d.textContent.replace(/\\s+/g, ' ') : '';
    if (d && d.open) d.close();
    return { open: Boolean(d && d.open), hasAlt: /alt-click/.test(text), hasBackground: /background tab/.test(text) };
  `);

  // Migration once: simulate legacy false, remove marker, reload -> true; set false again, reload -> stays false
  await contentAsync(`
    const st = await browser.storage.local.get('config');
    const config = { ...st.config, keepAfterOpening: false };
    await browser.storage.local.set({ config });
    await browser.storage.local.remove('ttytab.keepAfterOpening.defaultAppliedV3');
    return true;
  `);
  await reloadNewtab();
  log.migrateFirst = await contentAsync(`
    const s = await browser.storage.local.get(['config', 'ttytab.keepAfterOpening.defaultAppliedV3']);
    return { keep: s.config?.keepAfterOpening, marker: s['ttytab.keepAfterOpening.defaultAppliedV3'] === true };
  `);
  await contentAsync(`
    const st = await browser.storage.local.get('config');
    const config = { ...st.config, keepAfterOpening: false };
    await browser.storage.local.set({ config });
    return true;
  `);
  await reloadNewtab();
  log.migrateRespect = await contentAsync(`
    const s = await browser.storage.local.get(['config', 'ttytab.keepAfterOpening.defaultAppliedV3']);
    return { keep: s.config?.keepAfterOpening, marker: s['ttytab.keepAfterOpening.defaultAppliedV3'] === true };
  `);

  console.log('probe73', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
