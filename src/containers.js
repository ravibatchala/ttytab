// Optional Firefox containers: resolve names and colours, show a container
// dot on palette tab rows, and let quick links and restored swept sessions
// target a container when the separate "open in container" toggle is on.

import { getState, setState, subscribe, showToast } from './state.js';
import {
  registerConfigSection,
  rereadConfigDialog,
  updateConfig,
  setContainerChoices
} from './config.js';
import { setRowDecorator, refresh as refreshPalette } from './palette.js';
import { setLinkContainerResolver } from './links.js';
import { setSweptContainerResolver } from './sessions.js';
import { setRecreateContainerResolver } from './tabdebt.js';

export const DEFAULT_CONTAINER = 'firefox-default';
const KNOWN_COLORS = ['blue', 'turquoise', 'green', 'yellow', 'orange', 'red', 'pink', 'purple'];

const identities = new Map();
let lastEnabled = null;

// --- pure helpers ---------------------------------------------------------

export function isDefaultContainer(cookieStoreId) {
  return !cookieStoreId || cookieStoreId === DEFAULT_CONTAINER;
}

// toolbar/grey (and anything unknown) falls back to dim so dots stay readable
// in both themes.
export function containerCssColor(color) {
  const key = String(color ?? '').toLowerCase();
  return KNOWN_COLORS.includes(key) ? `var(--c-${key})` : 'var(--dim)';
}

export function containerBorderClass(color) {
  const key = String(color ?? '').toLowerCase();
  return KNOWN_COLORS.includes(key) ? `c-${key}` : 'c-toolbar';
}

export function safeIdentities(list) {
  const out = new Map();
  for (const raw of list || []) {
    if (!raw || typeof raw.cookieStoreId !== 'string') continue;
    if (!raw.cookieStoreId.startsWith('firefox-')) continue;
    if (isDefaultContainer(raw.cookieStoreId) || raw.cookieStoreId === 'firefox-private') continue;
    out.set(raw.cookieStoreId, {
      cookieStoreId: raw.cookieStoreId,
      name: String(raw.name || 'container').slice(0, 40),
      color: String(raw.color || 'blue').toLowerCase(),
      icon: String(raw.icon || 'fingerprint')
    });
  }
  return out;
}

// --- lookups used by ui.js / config.js ------------------------------------

export function identityFor(cookieStoreId) {
  return identities.get(cookieStoreId) || null;
}

export function containerClassFor(cookieStoreId) {
  const identity = identities.get(cookieStoreId);
  return containerBorderClass(identity ? identity.color : 'blue');
}

export function containerChoices() {
  if (!getState().config?.containers?.enabled) return [];
  return [...identities.values()]
    .map((identity) => ({ id: identity.cookieStoreId, name: identity.name }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// --- wiring ---------------------------------------------------------------

function rowDecorator(row) {
  if (!row || row.kind !== 'tab' || !row.payload) return row;
  if (!getState().config?.containers?.enabled) return row;
  const id = row.payload.cookieStoreId;
  if (isDefaultContainer(id)) return row;
  const identity = identities.get(id);
  if (!identity) return row;
  return { ...row, dot: { color: containerCssColor(identity.color) } };
}

function linkTarget(link) {
  const containers = getState().config?.containers;
  if (!containers?.enabled || !containers.openInContainer) return null;
  const id = link?.container;
  return isDefaultContainer(id) ? null : id;
}

function restoreTarget(cookieStoreId) {
  const containers = getState().config?.containers;
  if (!containers?.enabled || !containers.openInContainer) return null;
  return isDefaultContainer(cookieStoreId) ? null : cookieStoreId;
}

async function loadIdentities() {
  if (!getState().config?.containers?.enabled) {
    identities.clear();
    return;
  }
  let list = [];
  try {
    list = (await browser.contextualIdentities.query({})) || [];
  } catch {
    list = [];
  }
  if (!getState().config?.containers?.enabled) return;
  const next = safeIdentities(list);
  identities.clear();
  const map = {};
  for (const [id, identity] of next) {
    identities.set(id, identity);
    map[id] = { name: identity.name, color: identity.color };
  }
  setState({ containers: map });
}

function refreshAfterIdentityChange() {
  return loadIdentities().then(() => {
    refreshPalette();
    rereadConfigDialog();
  });
}

// --- config section -------------------------------------------------------

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function sectionNode(title, children) {
  const sec = make('section', 'cfg-section');
  sec.append(make('h3', 'cfg-section-title', title));
  for (const child of children) if (child) sec.append(child);
  return sec;
}

function buildContainersSection(cfg) {
  const containers = cfg.containers || { enabled: false, openInContainer: false };
  const children = [];

  children.push(
    make(
      'p',
      'cfg-hint',
      containers.enabled
        ? 'on \u2014 tab rows in the palette show a dot in their container colour, and quick links can pick a container'
        : 'off \u2014 enabling shows container names and colours in the palette. Firefox does not let extensions request contextual identities at runtime, so that permission is granted at install.'
    )
  );

  const errBox = make('p', 'cfg-inline-error');
  errBox.setAttribute('role', 'alert');

  const stateRow = make('div', 'cfg-row');
  stateRow.append(make('span', 'cfg-label', containers.enabled ? 'containers: on' : 'containers: off'));
  const stateField = make('div', 'cfg-field');
  const mainBtn = make('button', 'cfg-btn', containers.enabled ? 'disable containers' : 'enable containers');
  mainBtn.type = 'button';
  mainBtn.addEventListener('click', async () => {
    errBox.textContent = '';
    if (containers.enabled) {
      updateConfig((c) => {
        c.containers.enabled = false;
        c.containers.openInContainer = false;
      });
      try {
        await browser.permissions.remove({ permissions: ['cookies'] });
      } catch {
        // Permission removal is best effort.
      }
      rereadConfigDialog();
      return;
    }
    // contextualIdentities cannot be requested at runtime: Firefox's
    // permissions schema rejects it for permissions.request and optional
    // permissions, so the manifest declares it as required and enabling the
    // feature is a plain config change. Only "cookies" below is requestable.
    updateConfig((c) => { c.containers.enabled = true; });
    rereadConfigDialog();
  });
  stateField.append(mainBtn);
  stateRow.append(stateField);
  children.push(stateRow);

  if (containers.enabled) {
    const openRow = make('div', 'cfg-row');
    openRow.append(make('span', 'cfg-label', containers.openInContainer ? 'open in container: on' : 'open in container: off'));
    const openField = make('div', 'cfg-field');
    const cookiesBtn = make('button', 'cfg-btn', containers.openInContainer ? 'disable open in container' : 'enable open in container');
    cookiesBtn.type = 'button';
    cookiesBtn.addEventListener('click', async () => {
      errBox.textContent = '';
      if (containers.openInContainer) {
        updateConfig((c) => { c.containers.openInContainer = false; });
        try {
          await browser.permissions.remove({ permissions: ['cookies'] });
        } catch {
          // best effort
        }
        rereadConfigDialog();
        return;
      }
      let granted = false;
      try {
        granted = await browser.permissions.request({ permissions: ['cookies'] });
      } catch {
        granted = false;
      }
      if (!granted) {
        errBox.textContent = 'cookie permission denied \u2014 restored tabs and links will use the default container';
        return;
      }
      updateConfig((c) => { c.containers.openInContainer = true; });
      rereadConfigDialog();
      showToast('open in container enabled');
    });
    openField.append(cookiesBtn);
    openRow.append(openField);
    children.push(openRow);
    children.push(
      make('p', 'cfg-hint', 'open in container lets quick links and swept-session restores return to their container; without the cookies permission everything opens in the default container')
    );

    const choices = containerChoices();
    if (choices.length) {
      const list = make('div', 'cfg-container-list');
      for (const item of choices) {
        const identity = identities.get(item.id);
        const line = make('div', 'cfg-container-item');
        const dot = make('span', 'pdot');
        dot.style.setProperty('--dot-color', containerCssColor(identity?.color));
        dot.setAttribute('aria-hidden', 'true');
        line.append(
          dot,
          make('span', 'cfg-label', identity?.name || item.id),
          make('span', 'cfg-hint', identity?.color || '')
        );
        list.append(line);
      }
      children.push(list);
    } else {
      children.push(make('p', 'cfg-hint', 'no containers defined in Firefox yet \u2014 create one from the toolbar container button'));
    }
  }

  children.push(errBox);
  return sectionNode('Containers', children);
}

// --- init -----------------------------------------------------------------

export async function initContainers() {
  setContainerChoices(containerChoices);
  setRowDecorator(rowDecorator);
  setLinkContainerResolver(linkTarget);
  setSweptContainerResolver(restoreTarget);
  setRecreateContainerResolver(restoreTarget);
  registerConfigSection(buildContainersSection);

  subscribe((state) => {
    const enabled = Boolean(state.config?.containers?.enabled);
    if (enabled === lastEnabled) return;
    const was = lastEnabled;
    lastEnabled = enabled;
    if (enabled) {
      refreshAfterIdentityChange();
    } else {
      identities.clear();
      if (was) {
        setState({ containers: {} });
        refreshPalette();
        rereadConfigDialog();
      }
    }
  });

  try {
    for (const evt of ['onCreated', 'onUpdated', 'onRemoved']) {
      const handler = browser.contextualIdentities?.[evt];
      if (handler?.addListener) handler.addListener(() => refreshAfterIdentityChange());
    }
  } catch {
    // Container events are best effort.
  }
}
