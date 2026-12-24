import { Builder, Key } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import fs from 'node:fs';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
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
    if (url.includes('newtab.html')) return h;
  }
  return null;
}
const normalMode = async () => {
  await content(`const p=document.getElementById('prompt'); if(p){p.blur();} document.body.click();`);
  await driver.sleep(200);
};
const type = (text) => content(`
  const p = document.getElementById('prompt');
  p.focus(); p.value = ${JSON.stringify(text)};
  p.dispatchEvent(new Event('input', { bubbles: true }));
`);
try {
  await driver.installAddon(ZIP, true);
  await driver.sleep(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await driver.sleep(1800);
  await driver.setContext('content');
  await selectNewtab();
  // Match viewport roughly 1600 wide for screenshot parity.
  try { await driver.manage().window().setRect({ width: 1600, height: 1085 }); } catch {}
  await driver.sleep(300);
  // Seed Continue rows and one open quick link without touching real tabs.
  await contentAsync(`
    const now = Date.now(), D = 86400000;
    const rec = (id, name, origin, age, pinnedSlot) => ({
      id, name, origin, createdAt: now - age, savedAt: now - age, lastTouchedAt: now - age,
      ...(pinnedSlot ? { pinnedSlot } : {}),
      tabs: [{ url: 'https://' + id + '.example', title: name + ' tab' }, { url: 'https://' + id + '2.example', title: name + ' tab 2' }]
    });
    await browser.storage.local.set({ namedSessions: [rec('design','design research','save',D,1), rec('trip','trip planning','save',2*D,2), rec('closed','closed window','park',3*3600000,0)] });
    const cfg = (await browser.storage.local.get('config')).config;
    cfg.links = [
      { id:'github', name:'github', url:'https://github.com', hotkey:'g', whenOpen:'jump' },
      { id:'mail', name:'mail', url:'https://mail.google.com', hotkey:'m', whenOpen:'jump' },
      { id:'youtube', name:'youtube', url:'https://youtube.com', hotkey:'y', whenOpen:'jump' },
      { id:'reddit', name:'reddit', url:'https://reddit.com', hotkey:'r', whenOpen:'jump' },
      { id:'docs', name:'docs', url:'https://docs.example', hotkey:'d', whenOpen:'jump' },
      { id:'linkedin', name:'linkedin', url:'https://linkedin.com', hotkey:'i', whenOpen:'jump' },
      { id:'twitter', name:'twitter', url:'https://twitter.com', hotkey:'x', whenOpen:'jump' }
    ];
    await browser.storage.local.set({ config: cfg });
    return true;
  `);
  await driver.navigate().refresh();
  await driver.sleep(1500);
  await normalMode();
  await driver.sleep(300);
  const measure = () => content(`
    const $ = (s) => document.querySelector(s);
    const rect = (s) => { const e = typeof s === 'string' ? $(s) : s; if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x*10)/10, y: Math.round(r.y*10)/10, w: Math.round(r.width*10)/10, h: Math.round(r.height*10)/10 }; };
    const cs = (s, p) => { const e = typeof s === 'string' ? $(s) : s; return e ? getComputedStyle(e)[p] : null; };
    const grid = $('#links');
    const qls = [...document.querySelectorAll('#links .ql')];
    const gridRect = grid ? grid.getBoundingClientRect() : null;
    return {
      bodyClass: document.body.className,
      inner: [innerWidth, innerHeight],
      pill: document.getElementById('mode-pill')?.textContent,
      prompt: rect('.prompt'),
      promptPlaceholder: document.getElementById('prompt')?.placeholder,
      continueLabel: document.getElementById('continue-label')?.textContent,
      continueNote: $('.continue .note')?.textContent,
      continue: rect('.continue'),
      continueOpacity: cs('.continue', 'opacity'),
      slots: [...document.querySelectorAll('#continue-body .slot')].map(e => ({ text: e.textContent.replace(/\\s+/g,' ').trim(), key: e.querySelector('.keycap')?.textContent, title: e.querySelector('.slot-title')?.textContent, meta: e.querySelector('.slot-meta')?.textContent, pin: Boolean(e.querySelector('.pin-dot')), rect: rect(e) })),
      helper: $('.helper')?.textContent.replace(/\\s+/g,' ').trim(),
      links: rect('.links'),
      linksOpacity: cs('.links', 'opacity'),
      linksLabel: document.getElementById('links-label')?.textContent,
      addLink: (() => { const e = $('#add-link'); return e ? { text: e.textContent, rect: rect(e), tag: e.tagName } : null; })(),
      quickLinks: qls.map(e => { const r=e.getBoundingClientRect(); return { text: e.textContent, key: e.querySelector('.ql-key')?.textContent, name: e.querySelector('.ql-name')?.textContent, dot: Boolean(e.querySelector('.ql-open-dot')), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; }),
      gridRect: rect(grid),
      gridCols: grid ? getComputedStyle(grid).gridTemplateColumns : null,
      paletteHidden: document.getElementById('palette')?.hidden,
      palette: rect('#palette'),
      paletteLabel: document.getElementById('palette-label')?.textContent,
      paletteMeta: document.getElementById('palette-meta')?.textContent,
      paletteFoot: document.getElementById('palette-foot')?.textContent,
      paletteBg: cs('#palette', 'backgroundColor'),
      paletteShadow: cs('#palette', 'boxShadow'),
      continueTop: rect('.continue'),
      footer: rect('.footbar'),
      footText: $('.footbar')?.textContent.replace(/\\s+/g,' ').trim(),
      todayText: $('#foot-mid')?.textContent.replace(/\\s+/g,' ').trim(),
      backgroundImage: getComputedStyle(document.body).backgroundImage,
      font: getComputedStyle(document.body).fontSize,
      centerWidth: rect('.center')?.w,
      topbarWidth: rect('.topbar')?.w
    };
  `);
  const normal = await measure();
  const shotNormal = await driver.takeScreenshot();
  fs.writeFileSync('designImages/actual-normal.png', Buffer.from(shotNormal, 'base64'));

  // INSERT / search open state
  await content(`document.getElementById('prompt').focus();`);
  await type('auth');
  await driver.sleep(700);
  const insert = await measure();
  const shotInsert = await driver.takeScreenshot();
  fs.writeFileSync('designImages/actual-insert.png', Buffer.from(shotInsert, 'base64'));
  // Escape back to normal
  await content(`document.getElementById('prompt').dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));`);
  await driver.sleep(250);
  const afterEsc = await measure();
  console.log('normal', JSON.stringify({ bodyClass: normal.bodyClass, inner: normal.inner, pill: normal.pill, prompt: normal.prompt, promptPlaceholder: normal.promptPlaceholder, continueLabel: normal.continueLabel, continueNote: normal.continueNote, continue: normal.continue, slots: normal.slots, helper: normal.helper, links: normal.links, linksLabel: normal.linksLabel, addLink: normal.addLink, quickLinks: normal.quickLinks, gridRect: normal.gridRect, gridCols: normal.gridCols, footer: normal.footer, footText: normal.footText, todayText: normal.todayText, font: normal.font, centerWidth: normal.centerWidth, topbarWidth: normal.topbarWidth, paletteHidden: normal.paletteHidden }));
  console.log('insert', JSON.stringify({ bodyClass: insert.bodyClass, pill: insert.pill, prompt: insert.prompt, continue: insert.continue, continueOpacity: insert.continueOpacity, links: insert.links, linksOpacity: insert.linksOpacity, paletteHidden: insert.paletteHidden, palette: insert.palette, paletteLabel: insert.paletteLabel, paletteMeta: insert.paletteMeta, paletteFoot: insert.paletteFoot, paletteBg: insert.paletteBg, paletteShadow: insert.paletteShadow, rows: await content(`return [...document.querySelectorAll('#palette-rows .prow')].map(r => ({ sel: r.getAttribute('aria-selected'), text: r.textContent.replace(/\\s+/g,' ').trim() }));`) }));
  console.log('afterEsc', JSON.stringify({ bodyClass: afterEsc.bodyClass, continueOpacity: afterEsc.continueOpacity, linksOpacity: afterEsc.linksOpacity, paletteHidden: afterEsc.paletteHidden, continue: afterEsc.continue, prompt: afterEsc.prompt }));
  console.log('backgrounds', JSON.stringify({ default: normal.backgroundImage }));
  fs.writeFileSync('tools/firefox-probes/probe60-report.json', JSON.stringify({ normal, insert, afterEsc }, null, 2));
} catch (e) { console.error('PROBE ERROR', e); }
finally { await driver.quit(); }
