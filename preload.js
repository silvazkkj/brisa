/**
 * Preload do Navegador.
 *
 * A API só é exposta para páginas locais do próprio navegador
 * (barra de ferramentas e páginas internas, protocolo file://).
 * Sites da internet NÃO recebem nenhuma API — por segurança.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

if (typeof location !== 'undefined' && location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('navegadorAPI', {
    // Abas
    tabsList: () => ipcRenderer.invoke('tabs-list'),
    newTab: (url) => ipcRenderer.invoke('tab-new', url),
    closeTab: (id) => ipcRenderer.invoke('tab-close', id),
    activateTab: (id) => ipcRenderer.invoke('tab-activate', id),
    navigate: (tabId, input) => ipcRenderer.invoke('tab-navigate', tabId, input),
    navigateActive: (input) => ipcRenderer.invoke('navigate-active', input),
    goBack: (id) => ipcRenderer.invoke('tab-back', id),
    goForward: (id) => ipcRenderer.invoke('tab-forward', id),
    reload: (id) => ipcRenderer.invoke('tab-reload', id),
    goHome: (id) => ipcRenderer.invoke('tab-home', id),
    openInternal: (page) => ipcRenderer.invoke('open-internal', page),
    openPrivateWindow: () => ipcRenderer.invoke('open-private-window'),

    // Menus nativos (popups que ficam por cima do conteúdo)
    showMainMenu: () => ipcRenderer.invoke('show-main-menu'),
    showShieldMenu: () => ipcRenderer.invoke('show-shield-menu'),

    // Eventos do processo principal
    onTabsUpdate: (cb) => ipcRenderer.on('tabs-updated', (_e, data) => cb(data)),
    onBlocked: (cb) => ipcRenderer.on('tab-blocked', (_e, data) => cb(data)),
    onBookmarksUpdated: (cb) => ipcRenderer.on('bookmarks-updated', (_e, items) => cb(items)),
    onDownloadUpdated: (cb) => ipcRenderer.on('download-updated', (_e, item) => cb(item)),
    onFocusAddress: (cb) => ipcRenderer.on('focus-address', () => cb()),

    // Configurações
    getSettings: () => ipcRenderer.invoke('settings-get'),
    setSettings: (partial) => ipcRenderer.invoke('settings-set', partial),

    // Favoritos
    getBookmarks: () => ipcRenderer.invoke('bookmarks-get'),
    toggleBookmark: (url, title) => ipcRenderer.invoke('bookmark-toggle', url, title),
    removeBookmark: (url) => ipcRenderer.invoke('bookmark-remove', url),

    // Histórico
    getHistory: () => ipcRenderer.invoke('history-get'),
    clearHistory: () => ipcRenderer.invoke('history-clear'),

    // Downloads
    getDownloads: () => ipcRenderer.invoke('downloads-get'),
    openDownload: (savePath) => ipcRenderer.invoke('download-open', savePath),
    clearDownloads: () => ipcRenderer.invoke('download-clear'),

    // Privacidade e bloqueador
    clearBrowsingData: () => ipcRenderer.invoke('clear-browsing-data'),
    toggleAdblockSite: (url) => ipcRenderer.invoke('adblock-toggle-site', url),

    // Diversos
    showMessage: (title, message) => ipcRenderer.invoke('show-message', { title, message }),
  });
}
