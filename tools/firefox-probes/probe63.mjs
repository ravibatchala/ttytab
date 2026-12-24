import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import fs from 'node:fs';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const out = {};
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
options.setPreference('layout.css.devPixelsPerPx', '1.0');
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
async function normalMode() {
  await content(`const p=document.getElementById('prompt'); if(p) p.blur(); document.body.click();`);
  await driver.sleep(250);
}
const type = (text) => content(`
  const p = document.getElementById('prompt');
  p.focus(); p.value = ${JSON.stringify(text)};
  p.dispatchEvent(new Event('input', { bubbles: true }));
`);
const press = (key, targetId = 'prompt') => content(`
  const el = document.getElementById(${JSON.stringify(targetId)}) || document.body;
  el.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true }));
`);
async function setConfig(patch) {
  await contentAsync(`const st=await browser.storage.local.get('config'); const cfg=st.config||{}; Object.assign(cfg, ${JSON.stringify(patch)}); await browser.storage.local.set({config: cfg}); return true;`);
}
async function reload() { await driver.navigate().refresh(); await driver.sleep(1400); await normalMode(); }
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(1800);
  await driver.setContext('content');
  await selectNewtab();
  await driver.manage().window().setRect({ width: 1600, height: 1085 });
  await contentAsync(`await browser.tabs.create({ url: 'http://127.0.0.1:8791/alpha', active: false }); return true;`);
  await driver.sleep(500);
  const links = [
    { id:'github', name:'github', url:'https://github.com', hotkey:'g', whenOpen:'jump' },
    { id:'mail', name:'mail', url:'https://mail.google.com', hotkey:'m', whenOpen:'jump' },
    { id:'youtube', name:'youtube', url:'https://youtube.com', hotkey:'y', whenOpen:'jump' },
    { id:'reddit', name:'reddit', url:'https://reddit.com', hotkey:'r', whenOpen:'jump' },
    { id:'docs', name:'docs', url:'http://127.0.0.1:8791/alpha', hotkey:'d', whenOpen:'jump' },
    { id:'linkedin', name:'linkedin', url:'https://linkedin.com', hotkey:'i', whenOpen:'jump' },
    { id:'twitter', name:'twitter', url:'https://twitter.com', hotkey:'x', whenOpen:'jump' }
  ];
  await setConfig({ links, keepAfterOpening: true, uiScale: 'normal' });
  await reload();

  // 1. NORMAL tile metrics + screenshot
  out.normal = await content(`
    const $=s=>document.querySelector(s);
    const tiles=[...document.querySelectorAll('#links .ql')].map(e=>{const r=e.getBoundingClientRect(); const cs=getComputedStyle(e); const dot=e.querySelector('.ql-open-dot'); return {text:e.textContent, x:Math.round(r.x), w:Math.round(r.width), h:Math.round(r.height), border:cs.borderTopWidth+' '+cs.borderTopColor, radius:cs.borderRadius, bg:cs.backgroundColor, dot: dot ? (()=>{const dr=dot.getBoundingClientRect(); return {x:Math.round(dr.x), rightEdge:Math.round(r.right), dotRight:Math.round(dr.right)};})() : null, overflow:e.scrollWidth>e.clientWidth};});
    const hint=document.getElementById('continue-helper');
    const brandDot=getComputedStyle(document.querySelector('.brand-dot'));
    return { bodyClass:document.body.className, tiles, hintHidden:hint.hidden, brandOpacity:brandDot.opacity,
      urlbarHintsOpacity:null, gridGap:getComputedStyle(document.getElementById('links')).columnGap,
      paletteRowsOverflow:getComputedStyle(document.getElementById('palette-rows')).overflowY,
      paletteRowsMax:getComputedStyle(document.getElementById('palette-rows')).maxHeight };
  `);
  const shotN = await driver.takeScreenshot();
  fs.writeFileSync('designImages/actual-normal-v2.png', Buffer.from(shotN, 'base64'));

  // 2. URL BAR state via chrome focus
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser'); win.gURLBar.focus(); win.gURLBar.select(); return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(350);
  await driver.setContext('content');
  out.urlbar = await content(`
    const cs=getComputedStyle(document.getElementById('links'));
    return { bodyClass:document.body.className, pill:document.getElementById('mode-pill').textContent, placeholder:document.getElementById('prompt').placeholder,
      linksGridOpacity:cs.opacity, hintsOpacity:getComputedStyle(document.getElementById('hints')).opacity, brandOpacity:getComputedStyle(document.querySelector('.brand-dot')).opacity, dotShadow:getComputedStyle(document.querySelector('.brand-dot')).boxShadow };
  `);
  await normalMode();
  out.afterNormal = await content(`return { bodyClass:document.body.className, placeholder:document.getElementById('prompt').placeholder, linksGridOpacity:getComputedStyle(document.getElementById('links')).opacity, hintsOpacity:getComputedStyle(document.getElementById('hints')).opacity, brandOpacity:getComputedStyle(document.querySelector('.brand-dot')).opacity };`);

  // 3. Tab completion + inert dimmed sections + palette footer
  await content(`document.getElementById('prompt').focus();`);
  await type('/pa');
  await driver.sleep(350);
  out.beforeTab = await content(`
    return { query:document.getElementById('prompt').value, rows:[...document.querySelectorAll('#palette-rows .prow')].map(e=>e.textContent.replace(/\\s+/g,' ').trim()),
      footer:document.getElementById('palette-foot').textContent, contInert:document.querySelector('.continue').inert, linksInert:document.querySelector('.links').inert, hintsInert:document.getElementById('hints').inert, bodyClass:document.body.className };
  `);
  await press('Tab');
  await driver.sleep(350);
  out.afterTab = await content(`
    return { value:document.getElementById('prompt').value, active:document.activeElement?.id, rows:[...document.querySelectorAll('#palette-rows .prow')].map(e=>e.textContent.replace(/\\s+/g,' ').trim()), footer:document.getElementById('palette-foot').textContent, bodyClass:document.body.className };
  `);
  // clear and test /sa then escape to normal
  await type('/sa');
  await driver.sleep(300);
  await press('Tab');
  await driver.sleep(300);
  out.afterTabSave = await content(`return { value:document.getElementById('prompt').value, rows:[...document.querySelectorAll('#palette-rows .prow')].map(e=>e.textContent.replace(/\\s+/g,' ').trim()) };`);
  await press('Escape');
  await driver.sleep(250);
  await press('Escape');
  await driver.sleep(300);
  out.afterEsc = await content(`
    return { bodyClass:document.body.className, contInert:document.querySelector('.continue').inert, linksInert:document.querySelector('.links').inert, hintsInert:document.getElementById('hints').inert, contOpacity:getComputedStyle(document.querySelector('.continue')).opacity, linksOpacity:getComputedStyle(document.querySelector('.links')).opacity };
  `);

  // 4. Read later: default true keeps item, no toast, no undo slot; explicit false removes without toast
  out.defaultConfig = await contentAsync(`const c=(await browser.storage.local.get('config')).config; return { keepAfterOpening:c.keepAfterOpening };`);
  await normalMode();
  await type('/read http://127.0.0.1:8791/read-test');
  await driver.sleep(250);
  await press('Enter');
  await driver.sleep(600);
  out.afterReadSave = await contentAsync(`return { pages:(await browser.storage.local.get('savedPages')).savedPages || [] };`);
  await normalMode();
  await press('l', 'body');
  await driver.sleep(650);
  const tabsBefore = await contentAsync(`return (await browser.tabs.query({})).length;`);
  await content(`const btn=[...document.querySelectorAll('#drawer .drawer-open')].find(b=>b.textContent.includes('read-test') || b.title.includes('read-test')); btn?.click();`);
  await driver.sleep(900);
  out.keepTrueOpen = {
    tabsBefore,
    tabsAfter: await contentAsync(`return (await browser.tabs.query({})).length;`),
    pages: await contentAsync(`return ((await browser.storage.local.get('savedPages')).savedPages || []).map(p=>p.url);`),
    toastVisible: await content(`const t=document.getElementById('toast'); return t && !t.hidden;`)
  };
  // close opened test tab, focus ttytab
  await contentAsync(`const ts=await browser.tabs.query({}); for(const t of ts) if((t.url||'').includes('/read-test')) await browser.tabs.remove(t.id); return true;`);
  await driver.sleep(400);
  await driver.switchTo().window(await selectNewtab());
  // keep false
  await setConfig({ keepAfterOpening: false });
  await reload();
  await press('l', 'body');
  await driver.sleep(650);
  await content(`const btn=[...document.querySelectorAll('#drawer .drawer-open')].find(b=>b.textContent.includes('read-test') || b.title.includes('read-test')); btn?.click();`);
  await driver.sleep(900);
  out.keepFalseOpen = {
    pages: await contentAsync(`return ((await browser.storage.local.get('savedPages')).savedPages || []).map(p=>p.url);`),
    toastVisible: await content(`const t=document.getElementById('toast'); return t && !t.hidden;`),
    undoAvailable: await contentAsync(`const t=document.getElementById('toast'); return Boolean(t && !t.hidden && t.querySelector('.toast-undo'));`)
  };
  await contentAsync(`const ts=await browser.tabs.query({}); for(const t of ts) if((t.url||'').includes('/read-test')) await browser.tabs.remove(t.id); return true;`);
  await driver.sleep(300);
  await driver.switchTo().window(await selectNewtab());

  // 5. compact tile fit
  await setConfig({ keepAfterOpening: true, uiScale: 'compact' });
  await reload();
  out.compact = await content(`
    const tiles=[...document.querySelectorAll('#links .ql')].map(e=>({text:e.textContent, nameOverflow:e.querySelector('.ql-name')?.scrollWidth > e.querySelector('.ql-name')?.clientWidth, overflow:e.scrollWidth>e.clientWidth}));
    return { font:getComputedStyle(document.body).fontSize, center:Math.round(document.querySelector('.center').getBoundingClientRect().width), tiles };
  `);
  await setConfig({ uiScale: 'normal' });
  await reload();

  // 6. short viewport palette scroll: create tabs so query has 8 rows
  await contentAsync(`for(let i=1;i<=8;i++) await browser.tabs.create({ url:'http://127.0.0.1:8791/alpha-'+i, active:false }); return true;`);
  await driver.sleep(650);
  await driver.manage().window().setRect({ width: 1600, height: 720 });
  await driver.sleep(350);
  await content(`document.getElementById('prompt').focus();`);
  await type('alpha');
  await driver.sleep(600);
  for (let i = 0; i < 7; i++) { await press('ArrowDown'); await driver.sleep(70); }
  await driver.sleep(300);
  out.paletteScroll = await content(`
    const rows=document.getElementById('palette-rows'); const pal=document.getElementById('palette'); const foot=document.getElementById('palette-foot');
    const pr=pal.getBoundingClientRect(), fr=foot.getBoundingClientRect();
    const sel=rows.querySelector('.prow[aria-selected=true]');
    return { inner:[innerWidth,innerHeight], rowCount:rows.children.length, selected:sel?.id, scrollTop:Math.round(rows.scrollTop), scrollHeight:rows.scrollHeight, clientHeight:rows.clientHeight, overflow:getComputedStyle(rows).overflowY, footerVisible: fr.top < innerHeight && fr.bottom <= pr.bottom + 1, paletteRect:[Math.round(pr.y),Math.round(pr.bottom)] };
  `);
  fs.writeFileSync('tools/firefox-probes/probe63-report.json', JSON.stringify(out, null, 2));
  console.log('summary', JSON.stringify(out));
} catch (e) { console.error('PROBE ERROR', e); out.error = String(e && e.stack || e); }
finally { fs.writeFileSync('tools/firefox-probes/probe63-report.json', JSON.stringify(out, null, 2)); await driver.quit(); }
