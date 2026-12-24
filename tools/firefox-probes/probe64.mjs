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
async function normalMode() { await content(`const p=document.getElementById('prompt'); if(p) p.blur(); document.body.click();`); await driver.sleep(250); }
const type = (text) => content(`const p=document.getElementById('prompt'); p.focus(); p.value=${JSON.stringify(text)}; p.dispatchEvent(new Event('input',{bubbles:true}));`);
const press = (key, id='prompt') => content(`const el=document.getElementById(${JSON.stringify(id)})||document.body; el.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}));`);
async function setConfig(patch) { await contentAsync(`const st=await browser.storage.local.get('config'); const c=st.config||{}; Object.assign(c, ${JSON.stringify(patch)}); await browser.storage.local.set({config:c}); return true;`); }
async function reload() { await driver.navigate().refresh(); await driver.sleep(1300); await normalMode(); }
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(1700);
  await driver.setContext('content');
  await selectNewtab();
  await driver.manage().window().setRect({ width: 1600, height: 1085 });
  // compact tile fit
  await setConfig({ uiScale: 'compact', links: [
    { id:'github', name:'github', url:'https://github.com', hotkey:'g', whenOpen:'jump' },
    { id:'mail', name:'mail', url:'https://mail.google.com', hotkey:'m', whenOpen:'jump' },
    { id:'youtube', name:'youtube', url:'https://youtube.com', hotkey:'y', whenOpen:'jump' },
    { id:'reddit', name:'reddit', url:'https://reddit.com', hotkey:'r', whenOpen:'jump' },
    { id:'docs', name:'docs', url:'https://docs.example', hotkey:'d', whenOpen:'jump' },
    { id:'linkedin', name:'linkedin', url:'https://linkedin.com', hotkey:'i', whenOpen:'jump' },
    { id:'twitter', name:'twitter', url:'https://twitter.com', hotkey:'x', whenOpen:'jump' }
  ] });
  await reload();
  const compact = await content(`
    const tiles=[...document.querySelectorAll('#links .ql')].map(e=>{const n=e.querySelector('.ql-name'); return {text:e.textContent, nameOverflow:n.scrollWidth>n.clientWidth, tileOverflow:e.scrollWidth>e.clientWidth, w:Math.round(e.getBoundingClientRect().width)};});
    return { font:getComputedStyle(document.body).fontSize, center:Math.round(document.querySelector('.center').getBoundingClientRect().width), tiles };
  `);
  // back to normal + read later check
  await setConfig({ uiScale: 'normal' });
  await reload();
  await type('/read http://127.0.0.1:8791/read-final');
  await driver.sleep(200);
  await press('Enter');
  await driver.sleep(3500); // let save toast expire
  await normalMode();
  await press('l', 'body');
  await driver.sleep(600);
  await content(`const btn=[...document.querySelectorAll('#drawer .drawer-open')].find(b=>b.textContent.includes('read-final') || b.title.includes('read-final')); btn?.click();`);
  await driver.sleep(900);
  const keepTrue = {
    pages: await contentAsync(`return ((await browser.storage.local.get('savedPages')).savedPages || []).map(p=>p.url);`),
    toast: await content(`const t=document.getElementById('toast'); return { visible:Boolean(t && !t.hidden), hasUndo:Boolean(t && t.querySelector('.toast-undo')) };`)
  };
  await contentAsync(`const ts=await browser.tabs.query({}); for(const t of ts) if((t.url||'').includes('/read-final')) await browser.tabs.remove(t.id); return true;`);
  await driver.sleep(300);
  await driver.switchTo().window(await selectNewtab());
  await setConfig({ keepAfterOpening: false });
  await reload();
  await press('l', 'body');
  await driver.sleep(600);
  await content(`const btn=[...document.querySelectorAll('#drawer .drawer-open')].find(b=>b.textContent.includes('read-final') || b.title.includes('read-final')); btn?.click();`);
  await driver.sleep(900);
  const keepFalse = {
    pages: await contentAsync(`return ((await browser.storage.local.get('savedPages')).savedPages || []).map(p=>p.url);`),
    toast: await content(`const t=document.getElementById('toast'); return { visible:Boolean(t && !t.hidden), hasUndo:Boolean(t && t.querySelector('.toast-undo')) };`)
  };
  console.log('checks', JSON.stringify({ compact, keepTrue, keepFalse }));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
