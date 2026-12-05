/**
 * Navegador — um navegador de internet leve, bonito e seguro.
 * Baseado em Electron (Chromium atualizado), com bloqueador de anúncios
 * e rastreadores integrado (@cliqz/adblocker-electron + EasyList/EasyPrivacy).
 *
 * Arquitetura:
 *  - Uma janela = barra de ferramentas (renderer, index.html) + abas.
 *  - Cada aba é um WebContentsView (isolado, sem Node, com contextIsolation).
 *  - O bloqueador roda em um único pipeline webRequest por sessão:
 *    HTTPS-only -> bloqueio de anúncios (por site) -> cookies de terceiros.
 */
'use strict';

const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, dialog, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { ElectronBlocker } = require('@cliqz/adblocker-electron');

// ---------------------------------------------------------------------------
// Armazenamento local (JSON simples, sem dependências extras)
// ---------------------------------------------------------------------------
const userData = app.getPath('userData');
fs.mkdirSync(userData, { recursive: true });

function loadJson(name, fallback) {
  try {
    const raw = fs.readFileSync(path.join(userData, name), 'utf8');
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return { ...fallback };
  }
}
function saveJson(name, data) {
  try {
    fs.writeFileSync(path.join(userData, name), JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[navegador] falha ao salvar', name, err.message);
  }
}

const DEFAULT_SETTINGS = {
  searchEngine: 'duckduckgo', // duckduckgo | google | bing | brave
  adblock: true,
  httpsOnly: true,
  blockThirdPartyCookies: true,
  theme: 'dark', // dark | light
  homepage: 'navegador://newtab',
  adblockDisabledSites: [], // hosts onde o bloqueador está desligado
};

let settings = loadJson('settings.json', DEFAULT_SETTINGS);
if (!Array.isArray(settings.adblockDisabledSites)) settings.adblockDisabledSites = [];
let bookmarks = loadJson('bookmarks.json', { items: [] });
if (!Array.isArray(bookmarks.items)) bookmarks.items = [];
let historyStore = loadJson('history.json', { items: [] });
if (!Array.isArray(historyStore.items)) historyStore.items = [];

const SEARCH_ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
};

const INTERNAL_PAGES = {
  newtab: path.join(__dirname, 'newtab.html'),
  settings: path.join(__dirname, 'settings.html'),
  history: path.join(__dirname, 'history.html'),
  downloads: path.join(__dirname, 'downloads.html'),
  bookmarks: path.join(__dirname, 'bookmarks.html'),
  error: path.join(__dirname, 'error.html'),
};

function internalUrl(page, hash) {
  const url = 'file://' + INTERNAL_PAGES[page];
  return hash ? url + '#' + hash : url;
}
function isInternalUrl(url) {
  return typeof url === 'string' && (url.startsWith('file://') || url.startsWith('navegador://'));
}
function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}
function isThirdParty(requestHost, firstPartyHost) {
  if (!requestHost || !firstPartyHost) return false;
  if (requestHost === firstPartyHost) return false;
  return !requestHost.endsWith('.' + firstPartyHost) && !firstPartyHost.endsWith('.' + requestHost);
}

function resolveInput(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  if (/^navegador:\/\//i.test(text)) {
    const page = text.replace(/^navegador:\/\//i, '').split('/')[0];
    if (INTERNAL_PAGES[page]) return internalUrl(page);
  }
  if (/^https?:\/\//i.test(text)) return text;
  if (/^localhost(:\d+)?(\/\S*)?$/.test(text)) return 'http://' + text;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text) && !text.includes(' ')) {
    return 'https://' + text;
  }
  const engine = SEARCH_ENGINES[settings.searchEngine] || SEARCH_ENGINES.duckduckgo;
  return engine.url.replace('%s', encodeURIComponent(text));
}

// ---------------------------------------------------------------------------
// Bloqueador de anúncios
// ---------------------------------------------------------------------------
let blocker = null;
let blockerStatus = { loaded: false, lists: [], error: null };

async function initBlocker() {
  try {
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    blockerStatus = { loaded: true, lists: ['EasyList', 'EasyPrivacy', 'uBlock filters (pré-compiladas)'], error: null };
    console.log('[navegador] bloqueador carregado (listas pré-compiladas)');
  } catch (err) {
    console.warn('[navegador] listas pré-compiladas falharam, tentando EasyList/EasyPrivacy:', err.message);
    try {
      blocker = await ElectronBlocker.fromLists(fetch, [
        'https://easylist.to/easylist/easylist.txt',
        'https://easylist.to/easylist/easyprivacy.txt',
      ]);
      blockerStatus = { loaded: true, lists: ['EasyList', 'EasyPrivacy'], error: null };
      console.log('[navegador] bloqueador carregado (EasyList + EasyPrivacy)');
    } catch (err2) {
      blockerStatus = { loaded: false, lists: [], error: String(err2.message || err2) };
      console.error('[navegador] bloqueador indisponível (sem internet?):', blockerStatus.error);
    }
  }
}

function siteAdblockDisabled(url) {
  const host = hostOf(url);
  return settings.adblockDisabledSites.includes(host);
}

// Contagem de bloqueios por aba (com throttle de envio ao renderer)
const blockedCounts = new Map(); // tabId -> number
const blockedFlushTimers = new Map();
function bumpBlocked(tabId, winCtx) {
  blockedCounts.set(tabId, (blockedCounts.get(tabId) || 0) + 1);
  if (blockedFlushTimers.has(tabId)) return;
  const timer = setTimeout(() => {
    blockedFlushTimers.delete(tabId);
    if (winCtx && !winCtx.win.isDestroyed()) {
      winCtx.win.webContents.send('tab-blocked', { tabId, count: blockedCounts.get(tabId) || 0 });
    }
  }, 400);
  blockedFlushTimers.set(tabId, timer);
}

// webContentsId -> { tabId, winCtx } para saber de qual site veio cada requisição
const wcToTab = new Map();

function setupSessionBlocking(ses) {
  // --- Filtros cosméticos (esconde espaços de anúncios na página) ---
  let cosmeticPreload = null;
  try {
    cosmeticPreload = require.resolve('@cliqz/adblocker-electron-preload');
    if (typeof ses.registerPreloadScript === 'function') {
      ses.registerPreloadScript({ id: 'navegador-adblocker', filePath: cosmeticPreload, type: 'frame' });
    } else {
      ses.setPreloads([...ses.getPreloads(), cosmeticPreload]);
    }
  } catch {
    console.warn('[navegador] preload de filtros cosméticos não encontrado');
  }
  ipcMain.on('get-cosmetic-filters-first', (event, url) => {
    if (!blocker || !settings.adblock || siteAdblockDisabled(url)) {
      event.returnValue = { active: false, styles: '', scripts: '', extended: '' };
      return;
    }
    blocker.onGetCosmeticFiltersFirst(event, url);
  });
  ipcMain.on('get-cosmetic-filters', (event, url, msg) => {
    if (!blocker || !settings.adblock || siteAdblockDisabled(url)) {
      event.returnValue = { active: false, styles: '', scripts: '', extended: '' };
      return;
    }
    blocker.onGetCosmeticFiltersUpdated(event, url, msg);
  });
  ipcMain.on('is-mutation-observer-enabled', (event) => blocker && blocker.onIsMutationObserverEnabled(event));

  // --- Pipeline principal: HTTPS-only + bloqueio de rede ---
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    // 1) HTTPS-only: sobe navegação http:// para https://
    if (settings.httpsOnly && details.resourceType === 'main_frame' && details.url.startsWith('http://')) {
      return callback({ redirectURL: 'https://' + details.url.slice('http://'.length) });
    }
    // 2) Bloqueio de anúncios/rastreadores
    if (!blocker || !settings.adblock) return callback({});
    const tabInfo = wcToTab.get(details.webContentsId);
    const siteUrl = tabInfo ? tabInfo.tab.url : (details.referrer || details.url);
    if (siteAdblockDisabled(siteUrl)) return callback({});
    blocker.onBeforeRequest(details, (response) => {
      if (response && response.cancel && tabInfo) {
        bumpBlocked(tabInfo.tabId, tabInfo.winCtx);
      }
      callback(response || {});
    });
  });

  // --- Cabeçalhos de resposta (scriptlets / CSP do bloqueador) ---
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    if (!blocker || !settings.adblock) return callback({});
    blocker.onHeadersReceived(details, callback);
  });

  // --- Cookies de terceiros: remove o cabeçalho Cookie de requisições cross-site ---
  ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, callback) => {
    if (!settings.blockThirdPartyCookies) return callback({});
    const headers = details.requestHeaders || {};
    if (!headers.Cookie && !headers.cookie) return callback({});
    const tabInfo = wcToTab.get(details.webContentsId);
    const firstParty = tabInfo ? hostOf(tabInfo.tab.url) : hostOf(details.referrer || '');
    if (isThirdParty(hostOf(details.url), firstParty)) {
      delete headers.Cookie;
      delete headers.cookie;
      return callback({ requestHeaders: headers });
    }
    return callback({});
  });

  // --- Downloads ---
  ses.on('will-download', (event, item, webContents) => {
    const fileName = item.getFilename();
    const savePath = path.join(app.getPath('downloads'), fileName);
    item.setSavePath(savePath);
    const record = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName,
      savePath,
      url: item.getURL(),
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      startedAt: new Date().toISOString(),
    };
    downloads.set(record.id, record);
    item.on('updated', (_e, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes();
      record.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      broadcast('download-updated', record);
    });
    item.once('done', (_e, state) => {
      record.state = state === 'completed' ? 'completed' : (state === 'cancelled' ? 'cancelled' : 'interrupted');
      record.receivedBytes = item.getReceivedBytes();
      broadcast('download-updated', record);
    });
  });
}

const downloads = new Map();

// ---------------------------------------------------------------------------
// Janelas e abas
// ---------------------------------------------------------------------------
const TOOLBAR_HEIGHT = 96;
let tabSeq = 0;
const windows = new Map(); // toolbar webContents id -> winCtx

function createWindowContext(win, ses, isPrivate) {
  const ctx = {
    win,
    session: ses,
    isPrivate: !!isPrivate,
    tabs: [],
    activeTabId: null,
  };
  windows.set(win.webContents.id, ctx);
  win.on('closed', () => {
    for (const tab of ctx.tabs) wcToTab.delete(tab.view.webContents.id);
    windows.delete(win.webContents.id);
    if (windows.size === 0 && !app.isQuiting) app.quit();
  });
  return ctx;
}

function getCtxFromSender(sender) {
  if (windows.has(sender.id)) return windows.get(sender.id);
  // Páginas internas (nova guia, configurações, histórico, downloads) rodam
  // dentro de uma aba: o sender é o webContents da aba.
  const info = wcToTab.get(sender.id);
  return info ? info.winCtx : null;
}

// Histórico de navegação da aba (API nova do Electron 45, com fallback)
function navHistory(wc) {
  return wc.navigationHistory || wc;
}

function tabPublicInfo(tab) {
  return {
    id: tab.id,
    title: tab.title || 'Nova guia',
    url: tab.url || '',
    loading: !!tab.loading,
    blockedCount: blockedCounts.get(tab.id) || 0,
    active: false,
    canGoBack: false,
    canGoForward: false,
    adblockDisabledForSite: siteAdblockDisabled(tab.url || ''),
  };
}

function broadcastTo(ctx, channel, data) {
  if (ctx && !ctx.win.isDestroyed()) ctx.win.webContents.send(channel, data);
}
function broadcast(channel, data) {
  for (const ctx of windows.values()) broadcastTo(ctx, channel, data);
}

function sendTabsUpdate(ctx) {
  if (!ctx || ctx.win.isDestroyed()) return;
  const tabs = ctx.tabs.map((t) => {
    const info = tabPublicInfo(t);
    info.active = t.id === ctx.activeTabId;
    try {
      info.canGoBack = navHistory(t.view.webContents).canGoBack();
      info.canGoForward = navHistory(t.view.webContents).canGoForward();
    } catch { /* ignore */ }
    return info;
  });
  broadcastTo(ctx, 'tabs-updated', { tabs, activeTabId: ctx.activeTabId, isPrivate: ctx.isPrivate });
}

function layoutViews(ctx) {
  if (ctx.win.isDestroyed()) return;
  const [width, height] = ctx.win.getContentSize();
  for (const tab of ctx.tabs) {
    const visible = tab.id === ctx.activeTabId;
    tab.view.setBounds({ x: 0, y: TOOLBAR_HEIGHT, width, height: Math.max(0, height - TOOLBAR_HEIGHT) });
    tab.view.setVisible(visible);
  }
}

function attachViewEvents(ctx, tab) {
  const wc = tab.view.webContents;
  wc.on('did-navigate', (_e, url) => {
    tab.url = url;
    blockedCounts.set(tab.id, 0);
    if (!isInternalUrl(url)) addToHistory(tab.title, url);
    sendTabsUpdate(ctx);
  });
  wc.on('did-navigate-in-page', (_e, url) => {
    tab.url = url;
    sendTabsUpdate(ctx);
  });
  wc.on('page-title-updated', (_e, title) => {
    tab.title = title;
    if (!isInternalUrl(tab.url)) addToHistory(title, tab.url);
    sendTabsUpdate(ctx);
  });
  wc.on('did-start-loading', () => { tab.loading = true; sendTabsUpdate(ctx); });
  wc.on('did-stop-loading', () => { tab.loading = false; sendTabsUpdate(ctx); });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    tab.loading = false;
    if (isMainFrame && code !== -3 /* ERR_ABORTED */) {
      const hash = new URLSearchParams({ url, code: String(code), desc }).toString();
      wc.loadURL(internalUrl('error', hash)).catch(() => {});
    }
    sendTabsUpdate(ctx);
  });
  wc.setWindowOpenHandler(({ url }) => {
    createTab(ctx, url);
    return { action: 'deny' };
  });
  // Atalhos de teclado mesmo quando o conteúdo da página tem o foco
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;
    const active = getActiveTab(ctx);
    const key = (input.key || '').toLowerCase();
    if (mod && key === 't') { event.preventDefault(); createTab(ctx, internalUrl('newtab')); }
    else if (mod && key === 'w') { event.preventDefault(); if (active) closeTab(ctx, active.id); }
    else if (mod && key === 'l') { event.preventDefault(); broadcastTo(ctx, 'focus-address'); }
    else if ((mod && key === 'r') || input.key === 'F5') { event.preventDefault(); if (active) active.view.webContents.reload(); }
    else if (mod && key === 'd') { event.preventDefault(); if (active) toggleBookmark(active.url, active.title); }
    else if (mod && input.key === 'Tab') {
      event.preventDefault();
      if (ctx.tabs.length > 1) {
        const idx = ctx.tabs.findIndex((t) => t.id === ctx.activeTabId);
        const next = ctx.tabs[(idx + (input.shift ? -1 : 1) + ctx.tabs.length) % ctx.tabs.length];
        activateTab(ctx, next.id);
      }
    } else if (input.alt && input.key === 'ArrowLeft') {
      event.preventDefault();
      if (active && navHistory(active.view.webContents).canGoBack()) navHistory(active.view.webContents).goBack();
    } else if (input.alt && input.key === 'ArrowRight') {
      event.preventDefault();
      if (active && navHistory(active.view.webContents).canGoForward()) navHistory(active.view.webContents).goForward();
    }
  });
  wc.on('will-navigate', (event, url) => {
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('file://')) return;
    event.preventDefault();
    shell.openExternal(url).catch(() => {});
  });
}

function createTab(ctx, urlToLoad, makeActive = true) {
  const id = ++tabSeq;
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: false,
      partition: ctx.isPrivate ? ctx.sessionPartition : undefined,
    },
  });
  const tab = { id, view, url: '', title: 'Nova guia', loading: false };
  ctx.tabs.push(tab);
  wcToTab.set(view.webContents.id, { tabId: id, tab, winCtx: ctx });
  ctx.win.contentView.addChildView(view);
  attachViewEvents(ctx, tab);
  if (makeActive) ctx.activeTabId = id;
  const target = urlToLoad || internalUrl('newtab');
  view.webContents.loadURL(target).catch(() => {});
  layoutViews(ctx);
  sendTabsUpdate(ctx);
  return tab;
}

function closeTab(ctx, tabId) {
  const idx = ctx.tabs.findIndex((t) => t.id === tabId);
  if (idx === -1) return;
  const [tab] = ctx.tabs.splice(idx, 1);
  wcToTab.delete(tab.view.webContents.id);
  blockedCounts.delete(tabId);
  try { ctx.win.contentView.removeChildView(tab.view); } catch { /* ignore */ }
  try { tab.view.webContents.close(); } catch { /* ignore */ }
  if (ctx.activeTabId === tabId) {
    ctx.activeTabId = ctx.tabs.length ? ctx.tabs[Math.min(idx, ctx.tabs.length - 1)].id : null;
  }
  if (ctx.tabs.length === 0) {
    if (ctx.isPrivate) { ctx.win.close(); return; }
    createTab(ctx, internalUrl('newtab'));
  }
  layoutViews(ctx);
  sendTabsUpdate(ctx);
}

function activateTab(ctx, tabId) {
  if (!ctx.tabs.some((t) => t.id === tabId)) return;
  ctx.activeTabId = tabId;
  layoutViews(ctx);
  sendTabsUpdate(ctx);
}

function getActiveTab(ctx) {
  return ctx.tabs.find((t) => t.id === ctx.activeTabId) || null;
}

function addToHistory(title, url) {
  if (!url || !/^https?:\/\//.test(url)) return;
  historyStore.items = historyStore.items.filter((h) => h.url !== url);
  historyStore.items.unshift({ title: title || url, url, visitedAt: new Date().toISOString() });
  if (historyStore.items.length > 500) historyStore.items.length = 500;
  saveJson('history.json', historyStore);
}

function toggleBookmark(url, title) {
  const clean = String(url || '').trim();
  if (!clean || isInternalUrl(clean)) return { ok: false };
  const idx = bookmarks.items.findIndex((b) => b.url === clean);
  if (idx >= 0) bookmarks.items.splice(idx, 1);
  else bookmarks.items.unshift({ title: title || clean, url: clean, addedAt: new Date().toISOString() });
  saveJson('bookmarks.json', bookmarks);
  broadcast('bookmarks-updated', bookmarks.items);
  return { ok: true, bookmarked: idx < 0 };
}

function toggleAdblockSite(ctx, url) {
  const host = hostOf(url);
  if (!host) return { ok: false };
  const list = settings.adblockDisabledSites;
  const idx = list.indexOf(host);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(host);
  saveJson('settings.json', settings);
  const tab = getActiveTab(ctx);
  if (tab) tab.view.webContents.reload();
  sendTabsUpdate(ctx);
  return { ok: true, disabled: idx < 0 };
}

// ---------------------------------------------------------------------------
// Criação das janelas
// ---------------------------------------------------------------------------
function createMainWindow() {
  const ses = session.defaultSession;
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#12141a',
    title: 'Navegador',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const ctx = createWindowContext(win, ses, false);
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('resize', () => layoutViews(ctx));
  createTab(ctx, internalUrl('newtab'));
  return win;
}

function createPrivateWindow() {
  const partition = 'privado-' + Date.now();
  const ses = session.fromPartition(partition, { cache: false });
  setupSessionBlocking(ses);
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#1a1218',
    title: 'Navegador — Janela privada',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const ctx = createWindowContext(win, ses, true);
  ctx.sessionPartition = partition;
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('resize', () => layoutViews(ctx));
  createTab(ctx, internalUrl('newtab'));
  return win;
}

// ---------------------------------------------------------------------------
// IPC — a ponte entre a barra de ferramentas / páginas internas e o processo principal
// ---------------------------------------------------------------------------
function registerIpc() {
  const withCtx = (handler) => async (event, ...args) => {
    const ctx = getCtxFromSender(event.sender);
    if (!ctx) return { ok: false, error: 'janela não encontrada' };
    return handler(ctx, ...args);
  };

  ipcMain.handle('tabs-list', withCtx(async (ctx) => {
    sendTabsUpdate(ctx);
    return { ok: true };
  }));
  ipcMain.handle('tab-new', withCtx(async (ctx, url) => {
    const tab = createTab(ctx, url ? resolveInput(url) : internalUrl('newtab'));
    return { ok: true, tabId: tab.id };
  }));
  ipcMain.handle('tab-close', withCtx(async (ctx, tabId) => { closeTab(ctx, tabId); return { ok: true }; }));
  ipcMain.handle('tab-activate', withCtx(async (ctx, tabId) => { activateTab(ctx, tabId); return { ok: true }; }));
  ipcMain.handle('tab-navigate', withCtx(async (ctx, tabId, input) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (!tab) return { ok: false };
    const url = resolveInput(input);
    if (url) await tab.view.webContents.loadURL(url).catch(() => {});
    return { ok: true };
  }));
  ipcMain.handle('tab-back', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab && navHistory(tab.view.webContents).canGoBack()) navHistory(tab.view.webContents).goBack();
    return { ok: true };
  }));
  ipcMain.handle('tab-forward', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab && navHistory(tab.view.webContents).canGoForward()) navHistory(tab.view.webContents).goForward();
    return { ok: true };
  }));
  ipcMain.handle('tab-reload', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab) tab.view.webContents.reload();
    return { ok: true };
  }));
  ipcMain.handle('tab-home', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab) await tab.view.webContents.loadURL(internalUrl('newtab')).catch(() => {});
    return { ok: true };
  }));
  // Navega na aba ativa da janela de quem chamou (usado pelas páginas internas)
  ipcMain.handle('navigate-active', withCtx(async (ctx, input) => {
    const tab = getActiveTab(ctx);
    if (!tab) return { ok: false };
    const url = resolveInput(input);
    if (url) await tab.view.webContents.loadURL(url).catch(() => {});
    return { ok: true };
  }));
  ipcMain.handle('open-internal', withCtx(async (ctx, page) => {
    if (!INTERNAL_PAGES[page]) return { ok: false };
    createTab(ctx, internalUrl(page));
    return { ok: true };
  }));
  ipcMain.handle('open-private-window', async () => { createPrivateWindow(); return { ok: true }; });

  ipcMain.handle('settings-get', async () => ({
    ok: true,
    settings,
    engines: SEARCH_ENGINES,
    blocker: blockerStatus,
    version: app.getVersion(),
  }));
  ipcMain.handle('settings-set', async (_e, partial) => {
    settings = { ...settings, ...partial };
    if (!Array.isArray(settings.adblockDisabledSites)) settings.adblockDisabledSites = [];
    saveJson('settings.json', settings);
    for (const ctx of windows.values()) sendTabsUpdate(ctx);
    return { ok: true, settings };
  });

  ipcMain.handle('bookmarks-get', async () => ({ ok: true, items: bookmarks.items }));
  ipcMain.handle('bookmark-toggle', withCtx(async (ctx, url, title) => toggleBookmark(url, title)));
  ipcMain.handle('bookmark-remove', async (_e, url) => {
    bookmarks.items = bookmarks.items.filter((b) => b.url !== url);
    saveJson('bookmarks.json', bookmarks);
    broadcast('bookmarks-updated', bookmarks.items);
    return { ok: true };
  });

  ipcMain.handle('history-get', async () => ({ ok: true, items: historyStore.items }));
  ipcMain.handle('history-clear', async () => {
    historyStore.items = [];
    saveJson('history.json', historyStore);
    return { ok: true };
  });

  ipcMain.handle('downloads-get', async () => ({ ok: true, items: [...downloads.values()].reverse() }));
  ipcMain.handle('download-open', async (_e, savePath) => {
    if (savePath && fs.existsSync(savePath)) shell.showItemInFolder(savePath);
    return { ok: true };
  });
  ipcMain.handle('download-clear', async () => {
    for (const [id, d] of downloads) if (d.state !== 'progressing') downloads.delete(id);
    return { ok: true };
  });

  ipcMain.handle('clear-browsing-data', withCtx(async (ctx) => {
    try {
      await ctx.session.clearStorageData({ storages: ['cookies', 'localstorage', 'cachestorage', 'indexdb', 'serviceworkers'] });
      await ctx.session.clearCache();
      await ctx.session.clearAuthCache();
      historyStore.items = [];
      saveJson('history.json', historyStore);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  }));

  ipcMain.handle('adblock-toggle-site', withCtx(async (ctx, url) => toggleAdblockSite(ctx, url)));

  ipcMain.handle('show-message', async (event, { title, message }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    dialog.showMessageBox(win, { type: 'info', title: title || 'Navegador', message: message || '' });
    return { ok: true };
  });

  // --- Menus nativos (ficam por cima do conteúdo da página) ---
  ipcMain.handle('show-main-menu', withCtx(async (ctx) => {
    const template = [
      { label: 'Nova guia', accelerator: 'CmdOrCtrl+T', click: () => createTab(ctx, internalUrl('newtab')) },
      { label: 'Nova janela privada', click: () => createPrivateWindow() },
      { type: 'separator' },
      { label: 'Favoritos', click: () => createTab(ctx, internalUrl('bookmarks')) },
      { label: 'Histórico', click: () => createTab(ctx, internalUrl('history')) },
      { label: 'Downloads', click: () => createTab(ctx, internalUrl('downloads')) },
      { type: 'separator' },
      { label: 'Configurações', click: () => createTab(ctx, internalUrl('settings')) },
      {
        label: 'Limpar dados de navegação...',
        click: async () => {
          await ctx.session.clearStorageData({ storages: ['cookies', 'localstorage', 'cachestorage', 'indexdb', 'serviceworkers'] });
          await ctx.session.clearCache();
          historyStore.items = [];
          saveJson('history.json', historyStore);
          dialog.showMessageBox(ctx.win, { type: 'info', title: 'Navegador', message: 'Dados de navegação apagados (cookies, cache e histórico).' });
        },
      },
      { type: 'separator' },
      {
        label: 'Sobre o Navegador',
        click: () => {
          dialog.showMessageBox(ctx.win, {
            type: 'info',
            title: 'Sobre o Navegador',
            message: `Navegador ${app.getVersion()}\n\nMotor: Chromium ${process.versions.chrome} (via Electron ${process.versions.electron})\nBloqueador: EasyList + EasyPrivacy\n\nUm navegador leve, bonito e seguro, feito por silvazkkj.`,
          });
        },
      },
    ];
    Menu.buildFromTemplate(template).popup({ window: ctx.win });
    return { ok: true };
  }));

  ipcMain.handle('show-shield-menu', withCtx(async (ctx) => {
    const tab = getActiveTab(ctx);
    const host = tab ? hostOf(tab.url || '') : '';
    const count = tab ? (blockedCounts.get(tab.id) || 0) : 0;
    const disabled = tab ? siteAdblockDisabled(tab.url || '') : false;
    const template = [
      { label: `🛡️ Bloqueador de anúncios — ${settings.adblock ? 'ativado' : 'desativado'}`, enabled: false },
      { label: `${count} item(ns) bloqueado(s) nesta página`, enabled: false },
      { type: 'separator' },
      {
        label: disabled ? `Reativar neste site (${host || 'site atual'})` : `Desativar neste site (${host || 'site atual'})`,
        enabled: !!host && !isInternalUrl(tab ? tab.url : ''),
        click: () => { if (tab) toggleAdblockSite(ctx, tab.url); },
      },
      { type: 'separator' },
      { label: 'Abrir configurações', click: () => createTab(ctx, internalUrl('settings')) },
    ];
    Menu.buildFromTemplate(template).popup({ window: ctx.win });
    return { ok: true };
  }));
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------
app.whenReady().then(async () => {
  await initBlocker();
  setupSessionBlocking(session.defaultSession);
  registerIpc();
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });

  if (process.argv.includes('--smoke-test')) {
    setTimeout(async () => {
      // Capturas de tela para verificação visual (modo de teste)
      try {
        const ctx0 = [...windows.values()][0];
        const tab0 = ctx0 && getActiveTab(ctx0);
        if (ctx0) {
          const shotToolbar = await ctx0.win.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-toolbar.png'), shotToolbar.toPNG());
        }
        if (tab0) {
          const shotNewtab = await tab0.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-newtab.png'), shotNewtab.toPNG());
        }
        console.log('SMOKE screenshots saved');
      } catch (err) {
        console.log('SMOKE screenshot error: ' + err.message);
      }
      // Teste 1: o motor de bloqueio reconhece uma URL de anúncio conhecida
      let adblockMatch = false;
      try {
        const { Request } = require('@cliqz/adblocker-electron');
        const req = Request.fromRawDetails({
          url: 'https://googleads.g.doubleclick.net/pagead/id',
          type: 'script',
          sourceUrl: 'https://example.com/',
        });
        adblockMatch = !!(blocker && blocker.match(req).match);
        console.log('SMOKE adblock match doubleclick=' + adblockMatch);
      } catch (err) {
        console.log('SMOKE adblock test error: ' + err.message);
      }
      // Teste 2: navegação real em um site e carregamento da página
      let navOk = false;
      try {
        const ctx = [...windows.values()][0];
        const tab = ctx && getActiveTab(ctx);
        if (tab) {
          await tab.view.webContents.loadURL('https://example.com');
          await new Promise((r) => setTimeout(r, 3000));
          const title = tab.view.webContents.getTitle();
          navOk = title.length > 0;
          console.log('SMOKE nav title=' + JSON.stringify(title) + ' url=' + tab.view.webContents.getURL());
        }
      } catch (err) {
        console.log('SMOKE nav error: ' + err.message);
      }
      const ok = BrowserWindow.getAllWindows().length > 0 && !!blocker && adblockMatch && navOk;
      console.log(ok ? 'SMOKE_TEST_OK' : 'SMOKE_TEST_FAIL blocker=' + JSON.stringify(blockerStatus));
      console.log('SMOKE windows=' + BrowserWindow.getAllWindows().length + ' blockerLoaded=' + blockerStatus.loaded + ' adblockMatch=' + adblockMatch + ' navOk=' + navOk);
      // Saída imediata (app.exit é mais direto que app.quit no modo de teste)
      setTimeout(() => app.exit(ok ? 0 : 1), 300);
    }, 4000);
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
