import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).usingServer('http://127.0.0.1:4445').build();
const contentAsync = (body, ...args) => driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{${body}})(...${JSON.stringify(args)}).then(v=>done(v)).catch(e=>done({__error:String(e&&e.message||e)}));`, ...args);
async function rows() {
  await driver.setContext('chrome');
  try {
    return await driver.executeScript(`const win=Services.wm.getMostRecentWindow('navigator:browser'); return [...win.document.querySelectorAll('#urlbar-results .urlbarView-row')].map(r=>({content:r.result?.payload?.content||'', title:r.querySelector('.urlbarView-title')?.textContent||'', action:r.querySelector('.urlbarView-action')?.textContent||''}));`);
  } finally { await driver.setContext('content'); }
}
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{
    const ext=WebExtensionPolicy.getByID('ttytab@ravibatchala');
    const { ExtensionPermissions }=ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
    await ExtensionPermissions.add('ttytab@ravibatchala',{permissions:['internal:privateBrowsingAllowed'],origins:[]},ext.extension);
    await new Promise(r=>setTimeout(r,400));
    const win=Services.wm.getMostRecentWindow('navigator:browser'); const p=Services.scriptSecurityManager.getSystemPrincipal();
    win.gBrowser.addTab('http://127.0.0.1:8791/normal-one',{triggeringPrincipal:p,inBackground:true});
    const pwin=(win.OpenBrowserWindow||OpenBrowserWindow).call(win,{private:true});
    await new Promise(r=>setTimeout(r,900));
    pwin.gBrowser.addTab('http://127.0.0.1:8791/private-secret',{triggeringPrincipal:p});
    await new Promise(r=>setTimeout(r,600));
    // focus normal window and its URL bar
    win.focus();
    win.gURLBar.focus(); win.gURLBar.select();
    return true;
  })().then(done).catch(e=>done({error:String(e&&e.stack||e)}));`);
  await driver.sleep(500);
  await driver.actions().sendKeys('tt private-secret').perform();
  await driver.sleep(1000);
  const normalSearch = await rows();
  await driver.setContext('chrome');
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  await driver.sleep(250);
  await driver.executeScript(`const win=Services.wm.getMostRecentWindow('navigator:browser'); win.gURLBar.focus(); win.gURLBar.select();`);
  await driver.actions().sendKeys('tt ').perform();
  await driver.sleep(900);
  const normalEmpty = await rows();
  await driver.setContext('chrome');
  await driver.actions().sendKeys(Key.ESCAPE).perform();
  console.log('omniboxIso', JSON.stringify({ normalSearch, normalEmpty }));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
