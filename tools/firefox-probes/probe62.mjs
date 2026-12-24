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
const snap = () => content(`
  const $=s=>document.querySelector(s); const r=e=>{if(!e)return null;const b=e.getBoundingClientRect();return {x:Math.round(b.x*10)/10,y:Math.round(b.y*10)/10,w:Math.round(b.width),h:Math.round(b.height)};};
  return { bodyClass: document.body.className, pill:$('#mode-pill')?.textContent, placeholder:$('#prompt')?.placeholder, query:$('#prompt')?.value, prompt:r($('.prompt')), cont:r($('.continue')), paletteHidden:$('#palette')?.hidden, palette:r($('#palette')), contOp:getComputedStyle($('.continue')).opacity, linksOp:getComputedStyle($('.links')).opacity, paletteLabel:$('#palette-label')?.textContent, rows:[...document.querySelectorAll('#palette-rows .prow')].map(e=>e.textContent.replace(/\\s+/g,' ').trim()) };
`);
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(1800);
  await driver.setContext('content');
  await selectNewtab();
  // URL BAR state via real chrome URL bar focus
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser'); win.gURLBar.focus(); win.gURLBar.select(); return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(350);
  await driver.setContext('content');
  const urlbar = await snap();
  await normalMode();
  async function normalMode() { await content(`const p=document.getElementById('prompt'); if(p)p.blur(); document.body.click();`); await driver.sleep(220); }
  const normal = await snap();
  await content(`document.getElementById('prompt').focus();`);
  await content(`const p=document.getElementById('prompt'); p.value='auth'; p.dispatchEvent(new Event('input',{bubbles:true}));`);
  await driver.sleep(600);
  const insert = await snap();
  await content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));`);
  await driver.sleep(350);
  const esc1 = await snap();
  await content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));`);
  await driver.sleep(350);
  const esc2 = await snap();
  console.log('states', JSON.stringify({ urlbar, normal, insert, esc1, esc2 }));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
