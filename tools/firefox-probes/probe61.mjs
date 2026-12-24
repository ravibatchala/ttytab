import { Builder } from 'selenium-webdriver';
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
const normalMode = async () => {
  await content(`const p=document.getElementById('prompt'); if(p) p.blur(); document.body.click();`);
  await driver.sleep(220);
};
const type = (text) => content(`
  const p = document.getElementById('prompt');
  p.focus(); p.value = ${JSON.stringify(text)};
  p.dispatchEvent(new Event('input', { bubbles: true }));
`);
const enter = () => content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));`);
const toastText = () => content(`const t=document.getElementById('toast'); return t && !t.hidden ? t.textContent.replace(/\\s+/g,' ').trim() : '';`);
const linkDefs = [
  { id:'github', name:'github', url:'https://github.com', hotkey:'g', whenOpen:'jump' },
  { id:'mail', name:'mail', url:'https://mail.google.com', hotkey:'m', whenOpen:'jump' },
  { id:'youtube', name:'youtube', url:'https://youtube.com', hotkey:'y', whenOpen:'jump' },
  { id:'reddit', name:'reddit', url:'https://reddit.com', hotkey:'r', whenOpen:'jump' },
  { id:'docs', name:'docs', url:'http://127.0.0.1:8791/alpha', hotkey:'d', whenOpen:'jump' },
  { id:'linkedin', name:'linkedin', url:'https://linkedin.com', hotkey:'i', whenOpen:'jump' },
  { id:'twitter', name:'twitter', url:'https://twitter.com', hotkey:'x', whenOpen:'jump' }
];
async function setConfig(patch) {
  await contentAsync(`const st=await browser.storage.local.get('config'); const cfg=st.config||{}; Object.assign(cfg, ${JSON.stringify(patch)}); await browser.storage.local.set({config: cfg}); return true;`);
}
async function reload() {
  await driver.navigate().refresh();
  await driver.sleep(1300);
  await normalMode();
}
const gridInfo = () => content(`
  const grid=document.getElementById('links'); const gr=grid.getBoundingClientRect();
  const items=[...grid.querySelectorAll('.ql')].map(e=>{const r=e.getBoundingClientRect(); return {text:e.textContent, x:Math.round(r.x*10)/10, right:Math.round(r.right*10)/10, y:Math.round(r.y*10)/10, w:Math.round(r.width*10)/10, dot:Boolean(e.querySelector('.ql-open-dot'))};});
  return { grid:{x:Math.round(gr.x*10)/10,w:Math.round(gr.width*10)/10,right:Math.round(gr.right*10)/10}, items, rows:[...new Set(items.map(i=>i.y))], cols:getComputedStyle(grid).gridTemplateColumns };
`);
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
  await contentAsync(`
    const now = Date.now(), D = 86400000;
    const rec = (id, name, origin, age, pinnedSlot) => ({ id, name, origin, createdAt: now-age, savedAt: now-age, lastTouchedAt: now-age, ...(pinnedSlot ? {pinnedSlot} : {}), tabs:[{url:'http://127.0.0.1:8791/' + id + '1', title:name+' 1'},{url:'http://127.0.0.1:8791/' + id + '2', title:name+' 2'}] });
    await browser.storage.local.set({ namedSessions: [rec('design','design research','save',D,1), rec('trip','trip planning','save',2*D,2), rec('closed','closed window','park',3*3600000,0)] });
    const st=await browser.storage.local.get('config'); const cfg=st.config||{};
    cfg.links = ${JSON.stringify(linkDefs)};
    await browser.storage.local.set({config:cfg});
    return true;
  `);
  await reload();
  out.normal = await content(`
    const h=document.getElementById('continue-helper');
    const slots=[...document.querySelectorAll('#continue-body .slot')].map(e=>({key:e.querySelector('.keycap')?.textContent, title:e.querySelector('.slot-title')?.textContent, meta:e.querySelector('.slot-meta')?.textContent, pin:Boolean(e.querySelector('.pin-dot'))}));
    const add=document.getElementById('add-link'); const ar=add.getBoundingClientRect();
    return {
      helperHidden:h.hidden, helper:h.textContent.replace(/\\s+/g,' ').trim(),
      slots,
      quickLabel:document.getElementById('links-label').textContent,
      add:{tag:add.tagName, text:add.textContent, inHeader:Boolean(add.closest('.links .section-head')), x:Math.round(ar.x), y:Math.round(ar.y)},
      dots:document.querySelectorAll('#links .ql-open-dot').length,
      footer:document.querySelector('.footbar').textContent.replace(/\\s+/g,' ').trim(),
      today:document.getElementById('foot-mid').textContent.replace(/\\s+/g,' ').trim(),
      stats:[...document.querySelectorAll('#foot-left [class^=stat-]')].map(e=>({cls:e.className,text:e.textContent,color:getComputedStyle(e).color})),
      bg:getComputedStyle(document.body).backgroundImage.slice(0,180)
    };
  `);
  out.grid7 = await gridInfo();
  // add-link opens the config editor
  await content(`document.getElementById('add-link').click();`);
  await driver.sleep(400);
  out.addLinkDialog = await content(`return { open: Boolean(document.getElementById('config-dialog')?.open), title: document.getElementById('config-title')?.textContent };`);
  await content(`const d=document.getElementById('config-dialog'); if(d && d.open) d.close();`);
  await driver.sleep(200);
  // toast + undo via /park
  out.tabsBeforePark = await contentAsync(`return (await browser.tabs.query({})).length;`);
  await content(`document.getElementById('prompt').focus();`);
  await type('/park Demo');
  await driver.sleep(220);
  await enter();
  await driver.sleep(800);
  out.toast = await content(`
    const t=document.getElementById('toast'); const p=t?.querySelector('.toast-progress'); const u=t?.querySelector('.toast-undo');
    return { visible: t && !t.hidden, text: t ? t.textContent.replace(/\\s+/g,' ').trim() : '', undoKey: u?.querySelector('.keycap')?.textContent || '', undoText: u?.textContent || '', progress: Boolean(p), progressDuration: p ? getComputedStyle(p).animationDuration : '', progressAnim: p ? getComputedStyle(p).animationName : '', border: t ? getComputedStyle(t).borderRadius : '' };
  `);
  await content(`document.querySelector('#toast .toast-undo')?.click();`);
  await driver.sleep(900);
  out.afterUndo = { toast: await toastText(), tabs: await contentAsync(`return (await browser.tabs.query({})).length;`), named: await contentAsync(`return ((await browser.storage.local.get('namedSessions')).namedSessions||[]).map(s=>s.name);`) };
  // restore first Continue slot by clicking row
  out.tabsBeforeSlot = await contentAsync(`return (await browser.tabs.query({})).length;`);
  await content(`document.querySelector('#continue-body .slot')?.click();`);
  await driver.sleep(900);
  out.afterSlot = { tabsBefore: out.tabsBeforeSlot, tabsAfter: await contentAsync(`return (await browser.tabs.query({})).length;`), named: await contentAsync(`return ((await browser.storage.local.get('namedSessions')).namedSessions||[]).map(s=>({name:s.name,pinnedSlot:s.pinnedSlot||0,tabs:s.tabs.length}));`) };
  // Grid counts: 2, 4, 12, restore 7
  for (const n of [2, 4, 12, 7]) {
    let links;
    if (n === 7) links = linkDefs;
    else links = Array.from({ length: n }, (_, i) => ({ id: 'l' + i, name: ['github','mail','youtube','reddit','docs','linkedin','twitter','notion','calendar','figma','news','papers'][i] || ('link' + i), url: 'https://l' + i + '.example', hotkey: 'abcdefghijkmnpqrstuvwxyz'[i], whenOpen: 'jump' }));
    await setConfig({ links });
    await reload();
    const g = await gridInfo();
    out['grid' + n] = { rows: g.rows.length, rowCounts: g.rows.map(y => g.items.filter(i => i.y === y).length), firstX: g.items[0]?.x, gridX: g.grid.x, gridW: g.grid.w, lastRight: g.items.at(-1)?.right, lastRowY: g.items.at(-1)?.y, cols: g.cols };
  }
  // scales
  out.scales = {};
  for (const scale of ['wide', 'compact', 'normal']) {
    await setConfig({ uiScale: scale });
    await reload();
    out.scales[scale] = await content(`
      const c=document.querySelector('.center').getBoundingClientRect(); const p=document.querySelector('.prompt').getBoundingClientRect(); const g=document.getElementById('links'); const q=g.querySelector('.ql');
      return { dataset:document.documentElement.dataset.uiScale, center:Math.round(c.width), promptH:Math.round(p.height*100)/100, font:getComputedStyle(document.body).fontSize, cols:getComputedStyle(g).gridTemplateColumns.split(' ').length, quickOverflow:q?q.scrollWidth>q.clientWidth:null, docOverflow:document.documentElement.scrollWidth>innerWidth };
    `);
  }
  // theme-aware glow
  out.themeGlow = {};
  for (const theme of ['default-dark', 'nord']) {
    await setConfig({ theme });
    await reload();
    out.themeGlow[theme] = await content(`return { accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(), bg: getComputedStyle(document.body).backgroundImage.slice(0,180) };`);
  }
  fs.writeFileSync('tools/firefox-probes/probe61-report.json', JSON.stringify(out, null, 2));
  console.log('summary', JSON.stringify({
    normal: out.normal, dotCount: out.grid7.items.filter(i=>i.dot).map(i=>i.text), addLinkDialog: out.addLinkDialog,
    toast: out.toast, afterUndo: out.afterUndo, afterSlot: out.afterSlot,
    grid2: out.grid2, grid4: out.grid4, grid12: out.grid12, grid7: out.grid7,
    scales: out.scales, themeGlow: out.themeGlow
  }));
} catch (e) { console.error('PROBE ERROR', e); out.error = String(e && e.stack || e); }
finally { fs.writeFileSync('tools/firefox-probes/probe61-report.json', JSON.stringify(out, null, 2)); await driver.quit(); }
