import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).usingServer('http://127.0.0.1:4445').build();
const contentAsync = (body, ...args) => driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{${body}})(...${JSON.stringify(args)}).then(v=>done(v)).catch(e=>done({__error:String(e&&e.message||e)}));`, ...args);
async function switchUrl(part) {
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const url = await driver.executeScript('return location.href').catch(() => '');
    if (url.includes(part)) return h;
  }
  return null;
}
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  // allow private browsing for extension
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{
    const ext = WebExtensionPolicy.getByID('ttytab@ravibatchala');
    const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
    await ExtensionPermissions.add('ttytab@ravibatchala', { permissions: ['internal:privateBrowsingAllowed'], origins: [] }, ext.extension);
    await new Promise(r=>setTimeout(r,600));
    return { privateAllowed: ext.privateBrowsingAllowed };
  })().then(done).catch(e=>done({error:String(e&&e.stack||e)}));`);
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(1700);
  await driver.setContext('content');
  await switchUrl('ttytab.html');
  // create normal background tab with identifiable title
  await contentAsync(`await browser.tabs.create({url:'http://127.0.0.1:8791/normal-one',active:false}); return true;`);
  await driver.sleep(400);
  // open private window with private tab
  await driver.setContext('chrome');
  const privOpen = await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{
    const win=Services.wm.getMostRecentWindow('navigator:browser');
    const p = Services.scriptSecurityManager.getSystemPrincipal();
    const pwin = (win.OpenBrowserWindow || OpenBrowserWindow).call(win,{private:true});
    await new Promise(r=>setTimeout(r,1200));
    const tab = pwin.gBrowser.addTab('http://127.0.0.1:8791/private-secret', { triggeringPrincipal: p });
    pwin.gBrowser.selectedTab = tab;
    await new Promise(r=>setTimeout(r,700));
    return { tabs: pwin.gBrowser.tabs.map(t=>({uri:t.linkedBrowser.currentURI.spec,title:t.label})) };
  })().then(done).catch(e=>done({error:String(e&&e.stack||e)}));`);
  console.log('privOpen', JSON.stringify(privOpen));
  await driver.sleep(1000);
  // Normal extension page query
  await driver.setContext('content');
  let normalHandle = null;
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const info = await driver.executeScript(`return { href: location.href, title: document.title }`).catch(() => ({}));
    if ((info.href || '').includes('ttytab.html')) { normalHandle = h; break; }
  }
  const normalTabs = await contentAsync(`
    const tabs = await browser.tabs.query({});
    const cur = await browser.tabs.getCurrent().catch(e=>({error:String(e)}));
    const win = await browser.windows.getCurrent().catch(e=>({error:String(e)}));
    return { tabs: tabs.map(t=>({id:t.id,windowId:t.windowId,url:t.url,title:t.title,incognito:t.incognito})), current: cur && {id:cur.id, incognito:cur.incognito, windowId:cur.windowId}, window: {id:win.id, incognito:win.incognito, type:win.type} };
  `);
  console.log('normalApi', JSON.stringify(normalTabs));
  // Check palette on normal page for private-secret
  await contentAsync(`const p=document.getElementById('prompt'); p.focus(); p.value='private-secret'; p.dispatchEvent(new Event('input',{bubbles:true})); return true;`);
  await driver.sleep(700);
  const paletteRows = await driver.executeScript(`return [...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim())`);
  console.log('normalPalettePrivate', JSON.stringify(paletteRows));
  // Recents empty prompt
  await contentAsync(`const p=document.getElementById('prompt'); p.value=''; p.dispatchEvent(new Event('input',{bubbles:true})); return true;`);
  await driver.sleep(500);
  const recents = await driver.executeScript(`return [...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim())`);
  console.log('normalRecents', JSON.stringify(recents));
  // Find private window content handle and inspect API there
  let privTabs = null;
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const info = await driver.executeScript(`const t=document.getElementById('mode-pill'); return { href: location.href, pill: t && t.textContent }`).catch(() => ({}));
    if ((info.href || '').includes('ttytab.html') && info.pill) {
      // could be normal or private; query current window incognito
      const res = await contentAsync(`const win=await browser.windows.getCurrent(); const cur=await browser.tabs.getCurrent().catch(()=>null); const tabs=await browser.tabs.query({}); return { winIncognito:win.incognito, curIncognito:cur&&cur.incognito, tabs:tabs.map(t=>({title:t.title,url:t.url,incognito:t.incognito,windowId:t.windowId})) };`);
      if (res.winIncognito) { privTabs = res; break; }
    }
  }
  console.log('privateExtensionPage', JSON.stringify(privTabs));
  // Close private /private-secret tab and check recentlyClosed from normal page
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{
    const wins=[...Services.wm.getEnumerator('navigator:browser')];
    const pwin=wins.find(w=>PrivateBrowsingUtils.isWindowPrivate(w));
    if(!pwin) return {error:'no private window'};
    for(const t of pwin.gBrowser.tabs){ if(t.linkedBrowser.currentURI.spec.includes('private-secret')) pwin.gBrowser.removeTab(t); }
    await new Promise(r=>setTimeout(r,800));
    return {ended:true};
  })().then(done).catch(e=>done({error:String(e&&e.stack||e)}));`);
  await driver.setContext('content');
  await driver.switchTo().window(normalHandle);
  await driver.sleep(700);
  const recentClosed = await contentAsync(`
    const list = await browser.sessions.getRecentlyClosed({maxResults:25});
    return list.map(s=>({ closed: s.tab ? {url:s.tab.url,title:s.tab.title,incognito:s.tab.incognito} : null, winTabs: s.window ? s.window.tabs.map(t=>({url:t.url,title:t.title,incognito:t.incognito})) : null, hasSession: !!(s.tab?.sessionId||s.window?.sessionId) }));
  `);
  console.log('recentClosedNormal', JSON.stringify(recentClosed));
  await driver.navigate().refresh();
  await driver.sleep(1400);
  const continueText = await driver.executeScript(`return [...document.querySelectorAll('#continue-body .slot, #continue-body .empty-line')].map(e=>e.textContent.replace(/\\s+/g,' ').trim())`);
  console.log('continueNormal', JSON.stringify(continueText));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
