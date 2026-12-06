/**
 * Preload do Brisa.
 *
 * A API só é exposta para páginas locais do próprio navegador
 * (barra de ferramentas e páginas internas, protocolo file://).
 * Sites da internet NÃO recebem nenhuma API — por segurança.
 */
'use strict';

const { contextBridge, ipcRenderer } = require('electron');

if (typeof location !== 'undefined' && location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('brisaAPI', {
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
    onSettingsChanged: (cb) => ipcRenderer.on('settings-changed', (_e, data) => cb(data)),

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

    // Loja de Extensões
    getExtensionCatalog: () => ipcRenderer.invoke('extensions-catalog'),
    getExtensions: () => ipcRenderer.invoke('extensions-list'),
    installStoreExtension: (id) => ipcRenderer.invoke('extensions-install-store', id),
    installExtensionFile: () => ipcRenderer.invoke('extensions-install-file'),
    installExtensionFolder: () => ipcRenderer.invoke('extensions-install-folder'),
    toggleExtension: (id, enabled) => ipcRenderer.invoke('extensions-toggle', id, enabled),
    removeExtension: (id) => ipcRenderer.invoke('extensions-remove', id),
    openExtensionStorePage: (id) => ipcRenderer.invoke('extensions-open-store-page', id),

    // Loja de Temas
    getTheme: () => ipcRenderer.invoke('theme-get'),
    setTheme: (id) => ipcRenderer.invoke('theme-set', id),
    saveCustomTheme: (theme) => ipcRenderer.invoke('theme-save-custom', theme),
    deleteCustomTheme: (id) => ipcRenderer.invoke('theme-delete-custom', id),
    exportTheme: (id) => ipcRenderer.invoke('theme-export', id),
    importTheme: () => ipcRenderer.invoke('theme-import'),
    onThemeChanged: (cb) => ipcRenderer.on('theme-changed', (_e, data) => cb(data)),

    // Sincronização com o Google (backup via Google Drive)
    googleStatus: () => ipcRenderer.invoke('google-status'),
    googleSignIn: () => ipcRenderer.invoke('google-sign-in'),
    googleSignOut: () => ipcRenderer.invoke('google-sign-out'),
    googleSyncNow: () => ipcRenderer.invoke('google-sync-now'),

    // Tradução de páginas
    translateAction: (action) => ipcRenderer.invoke('translate-action', action),
    onTranslateState: (cb) => ipcRenderer.on('translate-state', (_e, data) => cb(data)),

    // Verificação de atualizações
    checkUpdates: () => ipcRenderer.invoke('check-updates'),
    updateAction: (action) => ipcRenderer.invoke('update-action', action),
    onUpdateState: (cb) => ipcRenderer.on('update-state', (_e, data) => cb(data)),

    // Aba de Desempenho
    performanceGet: () => ipcRenderer.invoke('performance-get'),
    performanceSuspend: (tabId) => ipcRenderer.invoke('performance-suspend', tabId),
    performanceRestore: (tabId) => ipcRenderer.invoke('performance-restore', tabId),
    performanceFocus: (tabId) => ipcRenderer.invoke('performance-focus', tabId),
    performanceSuspendAll: () => ipcRenderer.invoke('performance-suspend-all'),
    performanceSaverSet: (enabled) => ipcRenderer.invoke('performance-saver-set', enabled),
    performanceExceptionAdd: (host) => ipcRenderer.invoke('performance-exception-add', host),
    performanceExceptionRemove: (host) => ipcRenderer.invoke('performance-exception-remove', host),

    // Site perigoso bloqueado
    dangerousGoBack: () => ipcRenderer.invoke('dangerous-back'),
    dangerousProceed: (url) => ipcRenderer.invoke('dangerous-proceed', url),
    securityPermissionRemove: (host) => ipcRenderer.invoke('security-permission-remove', host),

    // Diversos
    showMessage: (title, message) => ipcRenderer.invoke('show-message', { title, message }),
    restartBrowser: () => ipcRenderer.invoke('app-restart'),
  });
}
