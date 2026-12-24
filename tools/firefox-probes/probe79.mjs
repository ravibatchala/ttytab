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
const press = (key, code, mods = {}) => content(`
  document.dispatchEvent(new KeyboardEvent('keydown', Object.assign({ key: ${JSON.stringify(key)}, code: ${JSON.stringify(code)}, bubbles: true, cancelable: true }, ${JSON.stringify(mods)})));
  return true;
`);
const tabs = () => contentAsync(`return (await browser.tabs.query({})).map(t => ({ id: t.id, url: t.url, active: t.active }));`);
const drawer = (key, code) => (async () => {
  await press(' ', 'Space');
  await wait(120);
  await press(key, code);
  await wait(350);
})();
try {
  await driver.installAddon(ZIP, true);
  await wait(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await wait(1800);
  await driver.setContext('content');
  await selectNewtab();
  await wait(500);
  await content(`const b = document.getElementById('welcome-got'); if (b && !document.getElementById('welcome-card').hidden) b.click(); document.body.click(); return true;`);
  await wait(250);
  const ttytabUrl = await content(`return location.href;`);
  // Seed links on c,p,s,l,t,4,9 plus k,x,z to test drawer suppression.
  await contentAsync(`
    const st = await browser.storage.local.get('config');
    const cfg = st.config;
    const mk = (id, hotkey) => ({ id, name: 'link ' + id, url: '${BASE}/link-' + id, hotkey, whenOpen: 'jump' });
    cfg.links = [mk('c','c'), mk('p','p'), mk('s','s'), mk('l','l'), mk('t','t'), mk('4','4'), mk('9','9'), mk('k','k'), mk('x','x'), mk('z','z')];
    await browser.storage.local.set({ config: cfg, namedSessions: [], swept: [], savedPages: [{ id: 'page1', url: 'https://saved.example/a', title: 'Saved A', savedAt: Date.now() - 1000, lastTouchedAt: Date.now() - 1000 }], continueDismissed: [] });
    location.reload();
    return true;
  `);
  await wait(1600);
  await selectNewtab();
  await wait(500);
  await content(`document.body.click(); return true;`);
  await wait(200);
  const log = {};
  log.linksLoaded = await contentAsync(`const st = await browser.storage.local.get('config'); return st.config.links.map(l => l.hotkey);`);

  const restore = async () => {
    await driver.get(ttytabUrl);
    await wait(1200);
    await content(`document.body.click(); return true;`);
    await wait(200);
  };

  // Space + actions never open a link or website.
  log.spaceActions = {};
  for (const [k, code] of [['c','KeyC'], ['p','KeyP'], ['s','KeyS'], ['t','KeyT']]) {
    const before = await tabs();
    await press(' ', 'Space');
    await wait(100);
    await press(k, code);
    await wait(450);
    const after = await tabs();
    const openUrl = await content(`return location.href;`);
    log.spaceActions[k] = { url: openUrl, tabsDelta: after.length - before.length, dialogOpen: await content(`const d=document.getElementById('park-dialog'); return Boolean(d && d.open);`), drawerOpen: await content(`return !document.getElementById('drawer').hidden;`) };
    // Close any opened UI without navigating.
    if (k === 'p') {
      await content(`const el = document.activeElement || document.getElementById('park-dialog'); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true;`);
      await wait(200);
    } else if (k === 's') {
      await press('Escape', 'Escape');
      await wait(200);
    } else if (k === 't') {
      await press('Escape', 'Escape');
      await wait(150);
      await content(`document.body.click(); return true;`);
    }
  }
  for (const [k, code] of [['l','KeyL'], ['4','Digit4'], ['9','Digit9']]) {
    const before = await tabs();
    await press(' ', 'Space');
    await wait(100);
    await press(k, code);
    await wait(250);
    const after = await tabs();
    log.spaceActions[k] = { url: await content(`return location.href;`), tabsDelta: after.length - before.length, menuHidden: await content(`return document.getElementById('leader-menu').hidden;`) };
  }

  // Plain keys c,p,s,l,t,4,9 open their links (and nothing moved).
  log.plain = {};
  for (const [k, code] of [['c','KeyC'], ['p','KeyP'], ['s','KeyS'], ['l','KeyL'], ['t','KeyT'], ['4','Digit4'], ['9','Digit9']]) {
    await restore();
    await press(k, code);
    await wait(650);
    log.plain[k] = await content(`return location.href;`).catch((e) => 'ERR ' + e.message);
  }
  await restore();

  // Alt+letter and Alt+digit open background tabs; Shift+letter/digit navigate fresh.
  const beforeAlt = await tabs();
  await press('ç', 'KeyC', { altKey: true });
  await wait(450);
  await press('¡', 'Digit4', { altKey: true });
  await wait(450);
  const afterAlt = await tabs();
  log.altChords = {
    activeUrl: (await content(`return location.href;`)),
    added: afterAlt.filter((t) => !beforeAlt.some((b) => b.id === t.id)).map((t) => t.url),
    active: afterAlt.find((t) => t.active)?.url,
  };
  await restore();
  await press('C', 'KeyC', { shiftKey: true });
  await wait(650);
  log.shiftLetter = await content(`return location.href;`).catch(() => null);
  await restore();
  await press('$', 'Digit4', { shiftKey: true });
  await wait(650);
  log.shiftDigit = await content(`return location.href;`).catch(() => null);
  await restore();

  // Drawer open: plain link keys must not fire; k keeps the focused read-later item.
  await drawer('s', 'KeyS');
  log.drawerOpen = await content(`return { open: !document.getElementById('drawer').hidden, active: document.activeElement?.textContent?.trim().slice(0, 20) || '' };`);
  const urlBefore = await content(`return location.href;`);
  const beforeTabs = await tabs();
  await content(`const el = document.activeElement || document.body; el.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', bubbles: true, cancelable: true })); return true;`);
  await wait(350);
  await content(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', code: 'KeyC', bubbles: true, cancelable: true })); return true;`);
  await wait(350);
  log.drawerLinksSuppressed = { url: await content(`return location.href;`), sameAsBefore: (await content(`return location.href;`)) === urlBefore, tabsDelta: (await tabs()).length - beforeTabs.length };
  await content(`const btn = document.querySelector('#drawer [data-item-id="page1"] .drawer-open'); if (btn) btn.focus(); return true;`);
  await content(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', code: 'KeyK', bubbles: true, cancelable: true })); return true;`);
  await wait(500);
  log.drawerKeyK = { url: await content(`return location.href;`), drawerOpen: await content(`return !document.getElementById('drawer').hidden;`) };

  console.log('probe79', JSON.stringify(log));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
