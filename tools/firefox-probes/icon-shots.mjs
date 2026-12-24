import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import fs from 'node:fs';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const DOCS = process.env.ICON_OUT || 'docs';
const out = {};
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 0);
options.setPreference('browser.startup.homepage', 'about:blank');
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).usingServer('http://127.0.0.1:4445').build();
const chromeRun = async (body) => {
  await driver.setContext('chrome');
  try {
    return await driver.executeAsyncScript(`
      const done = arguments[arguments.length - 1];
      (async () => { ${body} })().then(v => done({ value: v })).catch(e => done({ error: String(e && e.stack || e) }));
    `);
  } finally { await driver.setContext('content'); }
};
const chromeShot = async (name) => {
  await driver.setContext('chrome');
  const b64 = await driver.takeScreenshot();
  await driver.setContext('content');
  const file = `${DOCS}/${name}`;
  fs.writeFileSync(file, Buffer.from(b64, 'base64'));
  return { file, bytes: fs.statSync(file).size };
};
async function selectTabByUrl(part) {
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const url = await driver.executeScript('return location.href');
    if (url.includes(part)) return url;
  }
  return null;
}
try {
  fs.mkdirSync(DOCS, { recursive: true });
  await driver.manage().window().setRect({ x: 80, y: 50, width: 1280, height: 783 });
  await driver.installAddon(ZIP, true);
  await driver.sleep(1400);
  await chromeRun(`
    const win = Services.wm.getMostRecentWindow('navigator:browser');
    const mod = ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");
    win.openTrustedLinkIn(mod.AboutNewTab.newTabURL, 'tab');
    return true;
  `);
  await driver.sleep(1500);
  for (const mode of ['dark', 'light']) {
    const themeId = mode === 'dark' ? 'firefox-compact-dark@mozilla.org' : 'firefox-compact-light@mozilla.org';
    await chromeRun(`
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      const a = await AddonManager.getAddonByID("${themeId}");
      if (a) await a.enable();
      const win = Services.wm.getMostRecentWindow('navigator:browser');
      const tab = [...win.gBrowser.tabs].find(t => t.linkedBrowser.currentURI.spec.includes('/ttytab/ttytab.html'));
      if (tab) win.gBrowser.selectedTab = tab;
      const sc = win.SidebarController;
      if (Services.prefs.getBoolPref('sidebar.verticalTabs', false)) sc.toggleVerticalTabs(false);
      sc.hide();
      await new Promise(r => setTimeout(r, 250));
      return { vertical: Services.prefs.getBoolPref('sidebar.verticalTabs', false), boxWidth: win.document.getElementById('sidebar-box')?.getBoundingClientRect().width || 0 };
    `);
    await selectTabByUrl('/ttytab/ttytab.html');
    await driver.executeAsyncScript(`
      const done = arguments[arguments.length - 1];
      (async () => {
        const st = await browser.storage.local.get('config');
        const config = { ...(st.config || {}), theme: '${mode === 'dark' ? 'default-dark' : 'default-light'}' };
        await browser.storage.local.set({ config });
        location.reload();
        done(true);
      })().catch(e => done({ error: String(e) }));
    `);
    await driver.sleep(1600);
    await selectTabByUrl('/ttytab/ttytab.html');
    await driver.sleep(700);
    await driver.executeScript(`const b = document.getElementById('welcome-got'); if (b && !document.getElementById('welcome-card').hidden) b.click(); document.body.click(); return true;`).catch(() => {});
    await driver.sleep(250);
    out[`tabstrip_${mode}`] = await chromeShot(`icon-${mode}-tabstrip.png`);
    // Vertical tabs sidebar
    const side = await chromeRun(`
      const win = Services.wm.getMostRecentWindow('navigator:browser');
      const sc = win.SidebarController;
      if (!Services.prefs.getBoolPref('sidebar.verticalTabs', false)) sc.toggleVerticalTabs(true);
      await new Promise(r => setTimeout(r, 350));
      sc.show('viewTabsSidebar');
      await new Promise(r => setTimeout(r, 500));
      return { open: Boolean(sc.isOpen), vertical: Services.prefs.getBoolPref('sidebar.verticalTabs', false), width: win.document.getElementById('sidebar-box')?.getBoundingClientRect().width || 0, boxHidden: win.document.getElementById('sidebar-box')?.hidden };
    `);
    out[`sidebar_${mode}`] = side;
    await driver.sleep(900);
    out[`sidebarShot_${mode}`] = await chromeShot(`icon-${mode}-sidebar.png`);
    // Close sidebar, open about:addons and click Extensions.
    await chromeRun(`
      const win = Services.wm.getMostRecentWindow('navigator:browser');
      const sc = win.SidebarController;
      if (Services.prefs.getBoolPref('sidebar.verticalTabs', false)) sc.toggleVerticalTabs(false);
      sc.hide();
      await new Promise(r => setTimeout(r, 350));
      win.openTrustedLinkIn('about:addons', 'tab');
      return { vertical: Services.prefs.getBoolPref('sidebar.verticalTabs', false), boxWidth: win.document.getElementById('sidebar-box')?.getBoundingClientRect().width || 0 };
    `);
    await driver.sleep(1600);
    await selectTabByUrl('about:addons');
    out[`addonsClick_${mode}`] = await driver.executeScript(`
      function find(root) {
        for (const el of root.querySelectorAll('*')) {
          if (el.tagName === 'MOZ-PAGE-NAV-BUTTON' && (el.textContent || '').trim() === 'Extensions') {
            return el.shadowRoot?.querySelector('button') || el;
          }
          if (el.shadowRoot) { const f = find(el.shadowRoot); if (f) return f; }
        }
        return null;
      }
      const btn = find(document);
      if (btn) { btn.click(); return true; }
      return false;
    `);
    await driver.sleep(1600);
    out[`addonsText_${mode}`] = await driver.executeScript(`return (document.body.innerText || '').slice(0, 300)`);
    await driver.sleep(400);
    out[`addonsShot_${mode}`] = await chromeShot(`icon-${mode}-addons.png`);
    // Close addons tab so next mode starts cleanly on the ttytab page.
    await chromeRun(`
      const win = Services.wm.getMostRecentWindow('navigator:browser');
      const tab = [...win.gBrowser.tabs].find(t => t.linkedBrowser.currentURI.spec.startsWith('about:addons'));
      if (tab) win.gBrowser.removeTab(tab);
      const nt = [...win.gBrowser.tabs].find(t => t.linkedBrowser.currentURI.spec.includes('/ttytab/ttytab.html'));
      if (nt) win.gBrowser.selectedTab = nt;
      return true;
    `);
    await driver.sleep(400);
  }
  console.log('iconShots', JSON.stringify(out, null, 1));
} catch (e) {
  console.error('ICON ERROR', e);
} finally { await driver.quit(); }
