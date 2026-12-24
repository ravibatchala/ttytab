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
    if (url.includes('newtab.html')) return h;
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
  await content(`document.body.click(); document.getElementById('prompt').focus(); const p=document.getElementById('prompt'); p.value='/read http://127.0.0.1:8791/read-query?x=1&y=2'; p.dispatchEvent(new Event('input',{bubbles:true})); return true;`);
  await driver.sleep(250);
  await content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true})); return true;`);
  await driver.sleep(700);
  const saved = await contentAsync(`const s=await browser.storage.local.get('savedPages'); return { saved:Array.isArray(s.savedPages)?s.savedPages.map(p=>p.url):[] };`);
  await content(`document.body.click(); document.getElementById('prompt').focus(); const p=document.getElementById('prompt'); p.value='zzunmatched'; p.dispatchEvent(new Event('input',{bubbles:true})); return true;`);
  await driver.sleep(500);
  const before = await contentAsync(`const tabs=await browser.tabs.query({}); return { count:tabs.length, rows:[...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim()), selected:[...document.querySelectorAll('#palette-rows .prow')].findIndex(r=>r.getAttribute('aria-selected')==='true') };`);
  await content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',shiftKey:true,bubbles:true,cancelable:true})); return true;`);
  await driver.sleep(1600);
  await driver.setContext('chrome');
  const after = await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser'); const tabs=[...win.gBrowser.tabs].map(t=>({url:t.linkedBrowser.currentURI.spec,selected:t.selected})); return { count: tabs.length, urls: tabs.map(t=>t.url) }; })().then(done).catch(e=>done({error:String(e)}));`);
  console.log('probe70', JSON.stringify({ saved, before, after }));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
