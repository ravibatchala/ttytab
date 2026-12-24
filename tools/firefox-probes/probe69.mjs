import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).usingServer('http://127.0.0.1:4445').build();
const content = (body, ...args) => driver.executeScript(body, ...args);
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
  await contentAsync(`
    await browser.tabs.create({url:'http://127.0.0.1:8791/dupe?x=1',active:false});
    await browser.tabs.create({url:'http://127.0.0.1:8791/dupe?x=1',active:false});
    await browser.tabs.create({url:'http://127.0.0.1:8791/unique',active:false});
    return true;
  `);
  await driver.sleep(700);
  await content(`document.body.click(); document.getElementById('prompt').focus(); const p=document.getElementById('prompt'); p.value='/dupe'; p.dispatchEvent(new Event('input',{bubbles:true})); return true;`);
  await driver.sleep(300);
  await content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); return true;`);
  await driver.sleep(1100);
  const result = await contentAsync(`
    const slots=[...document.querySelectorAll('#continue-body .slot')].map(e=>({title:e.querySelector('.slot-title')?.textContent, meta:e.querySelector('.slot-meta')?.textContent, key:e.querySelector('.keycap')?.textContent}));
    const recent=await browser.sessions.getRecentlyClosed({maxResults:25});
    return { slots, recent:recent.map(s=>({title:s.tab?.title,url:s.tab?.url,lastModified:s.tab?.lastModified})), toast: document.getElementById('toast').textContent.replace(/\\s+/g,' ').trim() };
  `);
  console.log('dupeCheck', JSON.stringify(result));
  await driver.navigate().refresh();
  await driver.sleep(1400);
  const afterReload = await content(`return [...document.querySelectorAll('#continue-body .slot')].map(e=>({title:e.querySelector('.slot-title')?.textContent, meta:e.querySelector('.slot-meta')?.textContent, key:e.querySelector('.keycap')?.textContent}));`);
  console.log('dupeAfterReload', JSON.stringify(afterReload));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
