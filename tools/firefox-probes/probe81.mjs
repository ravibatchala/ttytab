import { Builder } from 'selenium-webdriver';
import firefox from 'selenium-webdriver/firefox.js';
import fs from 'node:fs';
import path from 'node:path';
const ZIP = 'web-ext-artifacts/ttytab-3.0.0.zip';
const BASE = 'http://127.0.0.1:8791';
const options = new firefox.Options();
options.setBinary('/Applications/Firefox.app/Contents/MacOS/firefox');
options.setPreference('extensions.autoDisableScopes', 0);
options.setPreference('browser.startup.page', 1);
options.setPreference('layout.css.devPixelsPerPx', '1.0');
const driver = await new Builder().forBrowser('firefox').setFirefoxOptions(options).usingServer('http://127.0.0.1:4445').build();
const content = (body, ...args) => driver.executeScript(body, ...args);
const contentAsync = (body, ...args) => driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{${body}})(...${JSON.stringify(args)}).then(v=>done(v)).catch(e=>done({__error:String(e&&e.stack||e)}));`, ...args);
const wait = (ms) => driver.sleep(ms);
async function selectNewtab() {
  for (const h of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(h);
    const url = await driver.executeScript('return location.href');
    if (url.includes('newtab.html')) return h;
  }
  return null;
}
async function reloadNewtab() {
  await content('location.reload(); return true;').catch(() => {});
  await wait(1600);
  await selectNewtab();
  await wait(500);
}
async function setWidth(width) {
  try {
    await driver.manage().window().setRect({ width, height: 1085 });
  } catch {}
  await wait(350);
}
const inspectFooter = () => content(`
  const box = (el) => {
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, right: Math.round(r.right * 10) / 10, bottom: Math.round(r.bottom * 10) / 10 };
  };
  const status = document.getElementById('foot-status');
  const actions = document.getElementById('foot-actions');
  const foot = document.querySelector('.footbar');
  const pill = document.getElementById('mode-pill');
  const pillStyle = getComputedStyle(pill);
  const statusStyle = getComputedStyle(status);
  const actionStyle = getComputedStyle(actions);
  const buttons = [...document.querySelectorAll('#foot-actions .keybtn')].map((b) => {
    const r = b.getBoundingClientRect();
    const key = b.querySelector('.keycap');
    const label = b.querySelector('.foot-label');
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      label: label?.textContent.replace(/\\s+/g, ' ').trim() || '',
      key: key?.textContent.trim() || '',
      text: b.textContent.replace(/\\s+/g, ' ').trim(),
      aria: b.getAttribute('aria-label') || '',
      title: b.title || '',
      tag: b.tagName,
      type: b.type,
      nestedButtons: b.querySelectorAll('button').length,
      rect: box(b),
      labelFits: Boolean(label && label.scrollWidth <= label.clientWidth + 1),
      keyVisible: Boolean(key && key.getBoundingClientRect().width > 0 && key.getBoundingClientRect().height > 0),
      hitSelf: Boolean(hit && hit.closest('button') === b),
      keyInButton: Boolean(key && b.contains(key))
    };
  });
  const cols = [...document.querySelectorAll('.foot-actions-col')].map((c) => ({ rect: box(c), display: getComputedStyle(c).display, buttons: [...c.querySelectorAll('.keybtn')].map((b) => b.querySelector('.foot-label')?.textContent.replace(/\\s+/g, ' ').trim() || '') }));
  const statEls = [...document.querySelectorAll('#foot-status .foot-stats > span')].map((e) => ({ cls: e.className, text: e.textContent.trim() }));
  const note = document.getElementById('continue-note');
  const emptyAction = document.querySelector('#continue-body .empty-action');
  const label = document.getElementById('continue-label');
  return {
    viewport: { w: window.innerWidth, h: window.innerHeight },
    doc: { scrollWidth: document.documentElement.scrollWidth, scrollHeight: document.documentElement.scrollHeight, bodyScrollWidth: document.body.scrollWidth },
    pill: { text: pill.textContent, cls: document.body.className, color: pillStyle.color, borderColor: pillStyle.borderColor, bg: pillStyle.backgroundColor },
    placeholder: document.getElementById('prompt').placeholder,
    continueLabel: label?.textContent.trim() || '',
    note: { hidden: note.hidden, text: note.textContent.trim() },
    continueText: document.getElementById('continue-body').textContent.replace(/\\s+/g, ' ').trim(),
    emptyAction: emptyAction ? { text: emptyAction.textContent.trim(), tag: emptyAction.tagName, visible: emptyAction.getBoundingClientRect().width > 0 } : null,
    status: {
      text: status.textContent.replace(/\\s+/g, ' ').trim(),
      stats: statEls,
      legend: status.querySelector('.foot-legend')?.textContent.trim() || '',
      hasDot: status.textContent.includes('·'),
      allClear: /all clear/i.test(status.textContent),
      display: statusStyle.display,
      flexWrap: statusStyle.flexWrap,
      rect: box(status),
      statsRect: box(status.querySelector('.foot-stats')),
      legendRect: box(status.querySelector('.foot-legend'))
    },
    actions: {
      text: actions.textContent.replace(/\\s+/g, ' ').trim(),
      display: actionStyle.display,
      flexWrap: actionStyle.flexWrap,
      gap: actionStyle.gap,
      gridCols: actionStyle.gridTemplateColumns,
      hasDot: actions.textContent.includes('·'),
      rect: box(actions),
      cols,
      buttons
    },
    foot: { rect: box(foot), display: getComputedStyle(foot).display, flexWrap: getComputedStyle(foot).flexWrap, overflow: foot.scrollWidth > foot.clientWidth + 1 }
  };
`);
try {
  await driver.installAddon(ZIP, true);
  await wait(1500);
  await driver.setContext('chrome');
  await driver.executeAsyncScript(`const done=arguments[arguments.length-1];(async()=>{const win=Services.wm.getMostRecentWindow('navigator:browser');const m=ChromeUtils.importESModule("resource:///modules/AboutNewTab.sys.mjs");win.openTrustedLinkIn(m.AboutNewTab.newTabURL,'tab');return true;})().then(done).catch(e=>done({error:String(e)}));`);
  await wait(1800);
  await driver.setContext('content');
  await selectNewtab();
  await setWidth(1600);
  await wait(500);
  const log = {};

  log.urlbarState = await content(`
    const p = document.getElementById('mode-pill');
    const s = getComputedStyle(p);
    return { cls: document.body.className, text: p.textContent, color: s.color, borderColor: s.borderColor, bg: s.backgroundColor, placeholder: document.getElementById('prompt').placeholder };
  `);
  await content(`document.getElementById('welcome-got').click(); document.body.click(); return true;`);
  await wait(300);
  log.emptyInitial = await inspectFooter();

  // Duplicate tabs surface a work-only status ("1 duplicate") without all clear.
  await contentAsync(`
    const cur = await browser.tabs.getCurrent();
    await browser.tabs.create({ url: '${BASE}/dup', active: false, windowId: cur.windowId });
    await browser.tabs.create({ url: '${BASE}/dup', active: false, windowId: cur.windowId });
    return true;
  `);
  await reloadNewtab();
  await content(`document.getElementById('welcome-got')?.click(); document.body.click(); return true;`);
  await wait(300);
  log.duplicateState = await inspectFooter();

  // Seed a pinned named session and a due saved page: park button appears,
  // pinned note appears, saved button carries due count without a dot.
  const now = Date.now();
  const D = 86400000;
  const seeded = await contentAsync(`
    const st = await browser.storage.local.get('config');
    const cfg = st.config;
    await browser.storage.local.set({
      namedSessions: [{ id: 'n1', name: 'work', origin: 'park', createdAt: ${now} - 1000, savedAt: ${now} - 1000, lastTouchedAt: ${now} - 1000, pinnedSlot: 1, tabs: [{ url: '${BASE}/work', title: 'Work' }] }],
      savedPages: [
        { id: 'due', url: '${BASE}/due', title: 'Due page', savedAt: ${now} - 20 * ${D}, lastTouchedAt: ${now} - 15 * ${D} },
        { id: 'snoozed', url: '${BASE}/snoozed', title: 'Snoozed page', savedAt: ${now} - 2 * ${D}, lastTouchedAt: ${now} - 1 * ${D}, snoozedUntil: ${now} + 2 * ${D} }
      ],
      swept: [],
      readArchive: [],
      continueDismissed: []
    });
    if (cfg) {
      cfg.links = (cfg.links || []).filter((l) => l.hotkey !== 'x').concat({ id: 'x', name: 'x', url: 'https://x.com', hotkey: 'x', whenOpen: 'jump' });
      await browser.storage.local.set({ config: cfg });
    }
    return { hadConfig: Boolean(cfg) };
  `);
  log.seed = seeded;
  if (!seeded.hadConfig) {
    await contentAsync(`
      const mod = await import(browser.runtime.getURL('src/config.js'));
      const cfg = mod.defaultConfig();
      cfg.links = cfg.links.filter((l) => l.hotkey !== 'x').concat({ id: 'x', name: 'x', url: 'https://x.com', hotkey: 'x', whenOpen: 'jump' });
      await browser.storage.local.set({ config: cfg });
      return true;
    `);
  }
  await reloadNewtab();
  await content(`document.getElementById('welcome-got')?.click(); document.body.click(); return true;`);
  await wait(400);
  log.seededWide = await inspectFooter();
  log.xTile = await content(`
    const tiles = [...document.querySelectorAll('.ql')];
    const t = tiles.find((el) => el.querySelector('.ql-key')?.textContent === 'x');
    return t ? { text: t.textContent, key: t.querySelector('.ql-key')?.textContent, name: t.querySelector('.ql-name')?.textContent, aria: t.getAttribute('aria-label'), title: t.title } : null;
  `);

  // Clickable park footer button opens the picker and closes cleanly.
  await content(`document.querySelector('#foot-actions .park-btn').click(); return true;`);
  await wait(400);
  log.parkOpened = await content(`const d = document.getElementById('park-dialog'); return { open: d.open, title: d.querySelector('.overlay-title')?.textContent || '' };`);
  await content(`const el = document.activeElement || document.querySelector('#park-dialog'); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); return true;`);
  await wait(250);

  log.widths = {};
  for (const width of [1600, 1280, 1000, 900, 760, 720, 680, 620, 520, 420]) {
    await setWidth(width);
    const info = await inspectFooter();
    if (process.env.PROBE_SHOTS && [1600, 760, 680, 520].includes(width)) {
      fs.mkdirSync(process.env.PROBE_SHOTS, { recursive: true });
      fs.writeFileSync(path.join(process.env.PROBE_SHOTS, `footer-${width}.png`), Buffer.from(await driver.takeScreenshot(), 'base64'));
    }
    const buttons = info.actions.buttons;
    const tops = [...new Set(buttons.map((b) => Math.round(b.rect.y)))];
    const noOverflow = info.doc.scrollWidth <= info.viewport.w + 1 && !info.foot.overflow && buttons.every((b) => b.rect.x >= 0 && b.rect.right <= info.viewport.w + 1);
    const noOverlap = buttons.every((a, i) => buttons.every((b, j) => {
      if (i === j) return true;
      return a.rect.right <= b.rect.x + 0.5 || b.rect.right <= a.rect.x + 0.5 || a.rect.bottom <= b.rect.y + 0.5 || b.rect.bottom <= a.rect.y + 0.5;
    }));
    const cols = info.actions.cols;
    const equalCols = cols.length === 2 && Math.abs(cols[0].rect.w - cols[1].rect.w) <= 1;
    const colX = [...new Set(buttons.map((b) => Math.round(b.rect.x)))];
    log.widths[width] = {
      actualWidth: info.viewport.w,
      actualHeight: info.viewport.h,
      doc: info.doc,
      foot: info.foot.rect,
      status: { text: info.status.text, rect: info.status.rect, statsRect: info.status.statsRect, legendRect: info.status.legendRect, hasDot: info.status.hasDot, allClear: info.status.allClear },
      actions: { display: info.actions.display, flexWrap: info.actions.flexWrap, gap: info.actions.gap, gridCols: info.actions.gridCols, rect: info.actions.rect, hasDot: info.actions.hasDot },
      buttons: buttons.map((b) => ({ label: b.label, key: b.key, text: b.text, aria: b.aria, rect: b.rect, hitSelf: b.hitSelf, keyInButton: b.keyInButton, keyVisible: b.keyVisible, labelFits: b.labelFits, nestedButtons: b.nestedButtons, tag: b.tag })),
      summary: { rows: tops.length, rowTops: tops, cols: cols.map((c) => ({ x: c.rect.x, w: c.rect.w, display: c.display, buttons: c.buttons })), colX, equalCols, noOverflow, noOverlap, allHit: buttons.every((b) => b.hitSelf && b.keyInButton && b.keyVisible && b.nestedButtons === 0 && b.tag === 'BUTTON'), allLabelsFit: buttons.every((b) => b.labelFits), buttonsText: buttons.map((b) => b.label + ' ' + b.key) }
    };
  }
  console.log('probe81', JSON.stringify(log));
} catch (e) {
  console.error('PROBE ERROR', e);
} finally {
  await driver.quit();
}
