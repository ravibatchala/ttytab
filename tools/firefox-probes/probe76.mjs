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
async function seed(patch) {
  await contentAsync(`
    await browser.storage.local.set(${JSON.stringify(patch)});
    return true;
  `);
  await reloadNewtab();
}
async function snapshot() {
  return content(`
    const slots = [...document.querySelectorAll('.slot-row')].map((row) => {
      const btn = row.querySelector('.slot');
      const x = row.querySelector('.slot-dismiss');
      const r = row.getBoundingClientRect();
      const xr = x ? x.getBoundingClientRect() : null;
      return {
        slot: row.dataset.slot,
        tag: btn?.querySelector('.slot-tag')?.textContent || '',
        title: btn?.querySelector('.slot-title')?.textContent || '',
        meta: btn?.querySelector('.slot-meta')?.textContent || '',
        pinnedDot: Boolean(btn?.querySelector('.pin-dot')),
        nestedButton: Boolean(btn?.querySelector('button')),
        dismissText: x?.textContent || '',
        dismissAria: x?.getAttribute('aria-label') || '',
        dismissTitle: x?.getAttribute('title') || '',
        rowHeight: Math.round(r.height),
        btnHeight: btn ? Math.round(btn.getBoundingClientRect().height) : 0,
        dismissRect: xr ? { right: Math.round(xr.right), width: Math.round(xr.width), height: Math.round(xr.height) } : null
      };
    });
    const footer = document.querySelector('#foot-right .keybtn');
    return {
      slots,
      slotsWidth: Math.round(document.querySelector('.slots')?.getBoundingClientRect().width || 0),
      footerText: footer?.textContent.replace(/\\s+/g, ' ').trim() || '',
      toast: document.getElementById('toast')?.textContent.replace(/\\s+/g, ' ').trim() || '',
      hasUndoBtn: Boolean(document.querySelector('#toast .toast-undo'))
    };
  `);
}
async function markerKeys() {
  return contentAsync(`
    const st = await browser.storage.local.get('continueDismissed');
    return (st.continueDismissed || []).map(e => e.key);
  `);
}
async function clickDismiss(slotNo = 1) {
  const clicked = await content(`
    const row = document.querySelector('.slot-row[data-slot="${slotNo}"]');
    const x = row?.querySelector('.slot-dismiss');
    if (!x) return false;
    x.click();
    return true;
  `);
  await wait(900);
  return clicked;
}
async function clickUndoToast() {
  const clicked = await content(`
    const b = document.querySelector('#toast .toast-undo');
    if (!b) return false;
    b.click();
    return true;
  `);
  await wait(900);
  return clicked;
}
async function openDrawer() {
  await content(`document.body.click(); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'l', bubbles: true, cancelable: true })); return true;`);
  await wait(700);
}
async function drawerInfo() {
  return content(`
    const d = document.getElementById('drawer');
    return {
      title: d.querySelector('.drawer-title')?.textContent || '',
      groups: [...d.querySelectorAll('.drawer-group-title')].map(g => g.textContent),
      named: [...d.querySelectorAll('#drawer [data-item-kind="namedSession"]')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()),
      pages: [...d.querySelectorAll('#drawer [data-item-kind="page"]')].map(r => r.textContent.replace(/\\s+/g, ' ').trim()),
      swept: [...d.querySelectorAll('#drawer [data-item-kind="swept"]')].map(r => r.textContent.replace(/\\s+/g, ' ').trim())
    };
  `);
}
async function closeDrawer() {
  await content(`document.querySelector('.drawer-close')?.click(); return true;`);
  await wait(250);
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

  // A. Closed tab row: markup, dismiss, browser recent list untouched, undo, persistence.
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    const t = await browser.tabs.create({ url: '${BASE}/closed-dismiss', active: false, windowId: cur.windowId });
    await new Promise(r => setTimeout(r, 350));
    await browser.tabs.remove(t.id);
    await new Promise(r => setTimeout(r, 300));
    return true;
  `);
  await reloadNewtab();
  log.closedBefore = await snapshot();
  const markerBefore = await markerKeys();
  const closedMarkers = markerBefore.filter((k) => k.startsWith('closed:'));
  log.closedDismissed = await clickDismiss(1);
  log.closedAfter = await snapshot();
  log.closedMarker = await markerKeys();
  log.firefoxRecentStillHasClosed = await contentAsync(`
    const recent = await browser.sessions.getRecentlyClosed({ maxResults: 25 });
    return JSON.stringify(recent).includes('closed-dismiss');
  `);
  log.closedUndoClicked = await clickUndoToast();
  log.closedAfterUndo = await snapshot();
  log.closedAfterUndoMarker = await markerKeys();
  // Dismiss again and verify persistence across reload.
  await clickDismiss(1);
  await reloadNewtab();
  log.closedAfterReload = await snapshot();
  const baseDismissed = await contentAsync(`
    const st = await browser.storage.local.get('continueDismissed');
    return st.continueDismissed || [];
  `);
  log.baseDismissedKeys = baseDismissed.map((e) => e.key);

  // B. Swept session: hides from Continue, stays in saved, undo restores, persists after reload.
  const now = Date.now();
  const D = 86400000;
  await seed({
    continueDismissed: baseDismissed,
    namedSessions: [],
    savedPages: [],
    readArchive: [],
    swept: [
      {
        id: 'sw1',
        createdAt: now - 60000,
        savedAt: now - 60000,
        lastTouchedAt: now - 60000,
        tabs: [{ url: 'https://swept.example/a', title: 'Swept One' }]
      }
    ]
  });
  log.sweptBefore = await snapshot();
  await clickDismiss(1);
  log.sweptAfter = await snapshot();
  log.sweptMarker = await markerKeys();
  await openDrawer();
  log.sweptDrawer = await drawerInfo();
  await closeDrawer();
  await clickUndoToast();
  log.sweptAfterUndo = await snapshot();
  log.sweptUndoMarker = await markerKeys();
  await clickDismiss(1);
  await reloadNewtab();
  log.sweptAfterReload = await snapshot();

  // C. Unpinned parked named session: hides from Continue, stays saved, undo restores, persists.
  await seed({
    continueDismissed: baseDismissed,
    swept: [],
    savedPages: [],
    readArchive: [],
    namedSessions: [
      {
        id: 'work',
        name: 'work',
        origin: 'park',
        createdAt: now - 60000,
        savedAt: now - 60000,
        lastTouchedAt: now - 60000,
        tabs: [{ url: 'https://work.example/a', title: 'Work A' }]
      }
    ]
  });
  log.namedBefore = await snapshot();
  await clickDismiss(1);
  log.namedAfter = await snapshot();
  log.namedMarker = await markerKeys();
  await openDrawer();
  log.namedDrawer = await drawerInfo();
  await closeDrawer();
  await clickUndoToast();
  log.namedAfterUndo = await snapshot();
  log.namedUndoMarker = await markerKeys();
  await clickDismiss(1);
  await reloadNewtab();
  log.namedAfterReload = await snapshot();

  // D. Pinned named session: dismiss unpins + hides; undo restores pin and marker removal.
  await seed({
    continueDismissed: baseDismissed,
    swept: [],
    savedPages: [],
    readArchive: [],
    namedSessions: [
      {
        id: 'pinned',
        name: 'pinned work',
        origin: 'park',
        createdAt: now - 60000,
        savedAt: now - 60000,
        lastTouchedAt: now - 60000,
        pinnedSlot: 2,
        tabs: [{ url: 'https://pinned.example/a', title: 'Pinned A' }]
      }
    ]
  });
  log.pinnedBefore = await snapshot();
  await clickDismiss(2);
  log.pinnedAfter = await snapshot();
  log.pinnedAfterStorage = await contentAsync(`
    const st = await browser.storage.local.get('namedSessions');
    return (st.namedSessions || []).map(s => ({ name: s.name, pinnedSlot: s.pinnedSlot || 0 }));
  `);
  await openDrawer();
  log.pinnedDrawer = await drawerInfo();
  // Re-pinning from the saved drawer clears the dismissal marker and shows the row again.
  await content(`
    const row = document.querySelector('#drawer [data-item-kind="namedSession"]');
    const btn = [...row.querySelectorAll('.drawer-slot')].find(b => b.textContent.trim() === '2');
    if (btn) btn.click();
    return Boolean(btn);
  `);
  await wait(900);
  log.pinnedAfterRepin = { snap: await snapshot(), markers: await markerKeys() };
  await closeDrawer();
  // Dismiss again, then undo to prove pinned restore + marker cleanup.
  await clickDismiss(2);
  await clickUndoToast();
  log.pinnedAfterUndo = await snapshot();
  log.pinnedAfterUndoStorage = await contentAsync(`
    const st = await browser.storage.local.get(['namedSessions', 'continueDismissed']);
    return { named: (st.namedSessions || []).map(s => ({ name: s.name, pinnedSlot: s.pinnedSlot || 0 })), markers: (st.continueDismissed || []).map(e => e.key) };
  `);
  await clickDismiss(2);
  await reloadNewtab();
  log.pinnedAfterReload = await snapshot();

  // E. Snoozed due page: dismiss clears snooze + keeps fresh saved page; undo restores snooze.
  await seed({
    continueDismissed: baseDismissed,
    namedSessions: [],
    swept: [],
    readArchive: [],
    savedPages: [
      {
        id: 'duep',
        url: 'https://due.example/a',
        title: 'Due page',
        savedAt: now - 20 * D,
        lastTouchedAt: now - 15 * D,
        snoozedUntil: now - 3600000
      }
    ]
  });
  log.snoozedPageBefore = await snapshot();
  await clickDismiss(1);
  log.snoozedPageAfter = await snapshot();
  log.snoozedPageStorage = await contentAsync(`
    const st = await browser.storage.local.get(['savedPages', 'continueDismissed']);
    const p = (st.savedPages || [])[0] || {};
    return { hasSnooze: 'snoozedUntil' in p, touchedRecent: (p.lastTouchedAt || 0) > Date.now() - 60000, markers: (st.continueDismissed || []).map(e => e.key) };
  `);
  await openDrawer();
  log.snoozedPageDrawer = await drawerInfo();
  await closeDrawer();
  await clickUndoToast();
  log.snoozedPageAfterUndo = await snapshot();
  log.snoozedPageUndoStorage = await contentAsync(`
    const st = await browser.storage.local.get('savedPages');
    const p = (st.savedPages || [])[0] || {};
    return { restoredSnooze: typeof p.snoozedUntil === 'number' && p.snoozedUntil < Date.now(), oldTouch: p.lastTouchedAt };
  `);

  // F. Snoozed due swept reminder: dismiss clears snooze + uses swept marker; undo restores.
  await seed({
    continueDismissed: baseDismissed,
    namedSessions: [],
    savedPages: [],
    readArchive: [],
    swept: [
      {
        id: 'duesw',
        createdAt: now - 20 * D,
        savedAt: now - 20 * D,
        lastTouchedAt: now - 15 * D,
        snoozedUntil: now - 3600000,
        tabs: [{ url: 'https://due-swept.example/a', title: 'Due Swept A' }]
      }
    ]
  });
  log.snoozedSweptBefore = await snapshot();
  await clickDismiss(1);
  log.snoozedSweptAfter = await snapshot();
  log.snoozedSweptStorage = await contentAsync(`
    const st = await browser.storage.local.get(['swept', 'continueDismissed']);
    const s = (st.swept || [])[0] || {};
    return { hasSnooze: 'snoozedUntil' in s, touchedRecent: (s.lastTouchedAt || 0) > Date.now() - 60000, markers: (st.continueDismissed || []).map(e => e.key) };
  `);
  await openDrawer();
  log.snoozedSweptDrawer = await drawerInfo();
  await closeDrawer();
  await clickUndoToast();
  log.snoozedSweptAfterUndo = await snapshot();
  log.snoozedSweptUndoMarker = await markerKeys();

  // G. Keyboard focus reaches the dismiss button.
  log.focus = await content(`
    const x = document.querySelector('.slot-dismiss');
    if (!x) return { missing: true };
    x.focus();
    return { activeClass: document.activeElement?.className || '', activeAria: document.activeElement?.getAttribute('aria-label') || '' };
  `);

  console.log('probe76', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
