import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).usingServer('http://127.0.0.1:4445').build();
const contentAsync = (body, ...args) => driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{${body}})(...${JSON.stringify(args)}).then(v=>done(v)).catch(e=>done({__error:String(e&&e.message||e)}));`, ...args);
async function selectNewtab() {
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const url = await driver.executeScript('return location.href');
    if (url.includes('ttytab.html')) return h;
  }
  return null;
}
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(1700);
  await driver.setContext('content');
  await selectNewtab();
  const res = await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    const before = (await browser.tabs.query({})).map(t=>({id:t.id,url:t.url,active:t.active}));
    const tab = await browser.tabs.create({ active: false, url: 'about:blank' });
    await browser.search.search({ query: 'zzunmatched', tabId: tab.id });
    await browser.tabs.update(tab.id, { active: true });
    await new Promise(r=>setTimeout(r,1200));
    const after = (await browser.tabs.query({})).map(t=>({id:t.id,url:t.url,active:t.active}));
    return { curId: cur && cur.id, newId: tab.id, before, after };
  `).catch(e => ({ error: String(e) }));
  console.log('probe72', JSON.stringify(res).slice(0, 6000));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
