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
const type = (text) => content(`const p=document.getElementById('prompt'); p.focus(); p.value=${JSON.stringify(text)}; p.dispatchEvent(new Event('input',{bubbles:true}));`);
const press = (key, id='prompt') => content(`const el=document.getElementById(${JSON.stringify(id)})||document.body; el.dispatchEvent(new KeyboardEvent('keydown',{key:${JSON.stringify(key)},bubbles:true,cancelable:true}));`);
async function extPages() {
  const list = [];
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const info = await driver.executeScript(`const p=document.getElementById('prompt'); const m=document.getElementById('mode-pill'); return { href: location.href, hasPrompt: Boolean(p), pill: m && m.textContent }`).catch(() => ({}));
    if ((info.href || '').includes('newtab.html') && info.hasPrompt) {
      const ctx = await contentAsync(`const t=await browser.tabs.getCurrent(); const w=await browser.windows.getCurrent(); return { tabIncog:Boolean(t&&t.incognito), winIncog:Boolean(w&&w.incognito) };`);
      list.push({ handle: h, incognito: ctx.tabIncog || ctx.winIncog, ctx, info });
    }
  }
  return list;
}
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{
    const ext = WebExtensionPolicy.getByID('ttytab@ravibatchala');
    const { ExtensionPermissions } = ChromeUtils.importESModule("resource://gre/modules/ExtensionPermissions.sys.mjs");
    await ExtensionPermissions.add('ttytab@ravibatchala', { permissions: ['internal:privateBrowsingAllowed'], origins: [] }, ext.extension);
    await new Promise(r=>setTimeout(r,500));
    const win = Services.wm.getMostRecentWindow('navigator:browser');
    const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");
    win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');
    return true;
  })().then(done).catch(e=>done({error:String(e&&e.stack||e)}));`);
  await driver.sleep(1700);
  await driver.setContext('content');
  await driver.sleep(500);
  let pages = await extPages();
  let normal = pages.find(p => !p.incognito);
  await driver.switchTo().window(normal.handle);
  await contentAsync(`await browser.tabs.create({ url:'http://127.0.0.1:8791/normal-one', active:false }); return true;`);
  await contentAsync(`
    const st=await browser.storage.local.get('config'); const cfg=st.config||{};
    cfg.links=[
      { id:'normal', name:'normal', url:'http://127.0.0.1:8791/normal-one', hotkey:'n', whenOpen:'jump' },
      { id:'secret', name:'secret', url:'http://127.0.0.1:8791/private-secret', hotkey:'p', whenOpen:'jump' }
    ];
    await browser.storage.local.set({config:cfg});
    return true;
  `);
  // open private window with private-secret and private extension page
  await driver.setContext('chrome');
  const privOpen = await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{
    const win=Services.wm.getMostRecentWindow('navigator:browser');
    const p=Services.scriptSecurityManager.getSystemPrincipal();
    const pwin=(win.OpenBrowserWindow||OpenBrowserWindow).call(win,{private:true});
    await new Promise(r=>setTimeout(r,1000));
    const t=pwin.gBrowser.addTab('http://127.0.0.1:8791/private-secret',{triggeringPrincipal:p});
    pwin.gBrowser.selectedTab=t;
    await new Promise(r=>setTimeout(r,400));
    const t2=pwin.gBrowser.addTab(pwin.BROWSER_NEW_TAB_URL,{triggeringPrincipal:p});
    pwin.gBrowser.selectedTab=t2;
    await new Promise(r=>setTimeout(r,1200));
    return { tabs:pwin.gBrowser.tabs.map(t=>({uri:t.linkedBrowser.currentURI.spec,title:t.label})) };
  })().then(done).catch(e=>done({error:String(e&&e.stack||e)}));`);
  await driver.sleep(900);
  await driver.setContext('content');
  pages = await extPages();
  let priv = pages.filter(p => p.incognito).at(-1);
  console.log('pages', JSON.stringify({privOpen, pages: pages.map(p=>({incognito:p.incognito,ctx:p.ctx,info:p.info}))}));
  if (!priv) { console.log('NO_PRIVATE_PAGE', JSON.stringify(privOpen)); }
  // Normal page queries
  await driver.switchTo().window(normal.handle);
  await contentAsync(`window.__reload=1; return true;`);
  await driver.navigate().refresh();
  await driver.sleep(1300);
  const normalInfo = await content(`
    const dots=[...document.querySelectorAll('#links .ql')].map(e=>({text:e.textContent,dot:Boolean(e.querySelector('.ql-open-dot'))}));
    return { pageUrl: location.href, tabsSeen: document.getElementById('continue-body').textContent, dots };
  `);
  const normalStorage = await contentAsync(`
    const all=await browser.storage.local.get(null);
    return { keys:Object.keys(all).sort(), savedPages:all.savedPages||null, privSavedPages:all['priv:savedPages']||null, privToday:all['priv:today']||null, normalToday:all.today||null, ls:localStorage.getItem('ttytab.test.isolation') };
  `);
  console.log('normalInitial', JSON.stringify({ normalInfo, normalStorage }));
  if (priv) {
    await driver.switchTo().window(priv.handle);
    console.log('switchedPriv', await driver.executeScript(`return {href:location.href, has:Boolean(document.getElementById('prompt'))}`));
    const privInfo = await contentAsync(`
      const p=document.getElementById('prompt'); if(!p) return {noprompt:location.href}; p.focus(); p.value=''; p.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(r=>setTimeout(r,300));
      return {ok:true, href:location.href};
    `);
    console.log('privInfo', JSON.stringify(privInfo));
    const privPageInfo = await content(`
      const dots=[...document.querySelectorAll('#links .ql')].map(e=>({text:e.textContent,dot:Boolean(e.querySelector('.ql-open-dot'))}));
      return { pageUrl: location.href, dots };
    `);
    // set localStorage marker
    await content(`localStorage.setItem('ttytab.test.isolation','private'); return true;`);
    // save read-later in private context
    await type('/read http://127.0.0.1:8791/private-read');
    await driver.sleep(200);
    await press('Enter');
    await driver.sleep(600);
    // search palette for private-secret and normal-one
    await type('private-secret');
    await driver.sleep(500);
    const privSearch = await content(`return [...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim());`);
    await type('normal-one');
    await driver.sleep(500);
    const privSearchNormal = await content(`return [...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim());`);
    // recents
    await type('');
    await driver.sleep(500);
    const privRecents = await content(`return [...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim());`);
    const privStorage = await contentAsync(`const all=await browser.storage.local.get(null); return { keys:Object.keys(all).sort(), savedPages:all.savedPages||null, privSavedPages:all['priv:savedPages']||null, ls:localStorage.getItem('ttytab.test.isolation') };`);
    console.log('privatePage', JSON.stringify({ privPageInfo, privSearch, privSearchNormal, privRecents, privStorage }));
    // Close private-secret tab
    await driver.setContext('chrome');
    await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const wins=[...Services.wm.getEnumerator('navigator:browser')]; const pwin=wins.find(w=>PrivateBrowsingUtils.isWindowPrivate(w)); if(!pwin) return {error:'no private'}; for(const t of pwin.gBrowser.tabs){ if(t.linkedBrowser.currentURI.spec.includes('private-secret')) pwin.gBrowser.removeTab(t);} await new Promise(r=>setTimeout(r,700)); return true;})().then(done).catch(e=>done({error:String(e&&e.stack||e)}));`);
    await driver.setContext('content');
  }
  // Normal page refresh/check after private activity
  await driver.switchTo().window(normal.handle);
  await driver.navigate().refresh();
  await driver.sleep(1400);
  const normalSearch = await contentAsync(`
    const p=document.getElementById('prompt'); p.focus(); p.value='private-secret'; p.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,500));
    const rows=[...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim());
    p.value='normal-one'; p.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,400));
    const rowsNormal=[...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim());
    p.value=''; p.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,400));
    const recents=[...document.querySelectorAll('#palette-rows .prow')].map(r=>r.textContent.replace(/\\s+/g,' ').trim());
    return { rows, rowsNormal, recents };
  `);
  const normalAfter = await content(`
    const cont=document.getElementById('continue-body').textContent.replace(/\\s+/g,' ').trim();
    const dots=[...document.querySelectorAll('#links .ql')].map(e=>({text:e.textContent,dot:Boolean(e.querySelector('.ql-open-dot'))}));
    return { cont, dots, ls: localStorage.getItem('ttytab.test.isolation') };
  `);
  console.log('normalAfter', JSON.stringify({ normalSearch, normalAfter }));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
