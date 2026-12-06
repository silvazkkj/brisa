/**
 * Preload do Brisa.
 *
 * A API só é exposta para páginas locais do próprio navegador
 * (barra de ferramentas e páginas internas, protocolo file://).
 * Sites da internet NÃO recebem nenhuma API — por segurança.
 */
'use strict';

const { contextBridge, ipcRenderer, webFrame } = require('electron');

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

    // Botões da janela (v1.0.3): minimizar/maximizar/restaurar/fechar,
    // desenhados na própria faixa do Brisa.
    windowMinimize: () => ipcRenderer.invoke('window-minimize'),
    windowMaximizeToggle: () => ipcRenderer.invoke('window-maximize-toggle'),
    windowClose: () => ipcRenderer.invoke('window-close'),
    windowGetState: () => ipcRenderer.invoke('window-get-state'),
    onWindowMaximized: (cb) => ipcRenderer.on('window-maximized', (_e, data) => cb(data)),

    // Menus nativos (popups que ficam por cima do conteúdo)
    showMainMenu: () => ipcRenderer.invoke('show-main-menu'),
    showShieldMenu: () => ipcRenderer.invoke('show-shield-menu'),
    showProfileMenu: () => ipcRenderer.invoke('show-profile-menu'),

    // Eventos do processo principal
    onTabsUpdate: (cb) => ipcRenderer.on('tabs-updated', (_e, data) => cb(data)),
    onBlocked: (cb) => ipcRenderer.on('tab-blocked', (_e, data) => cb(data)),
    onBookmarksUpdated: (cb) => ipcRenderer.on('bookmarks-updated', (_e, items) => cb(items)),
    onDownloadUpdated: (cb) => ipcRenderer.on('download-updated', (_e, item) => cb(item)),
    onFocusAddress: (cb) => ipcRenderer.on('focus-address', () => cb()),
    onPasswordOffer: (cb) => ipcRenderer.on('password-offer', (_e, data) => cb(data)),
    onBatterySaver: (cb) => ipcRenderer.on('battery-saver', (_e, data) => cb(data)),

    // Configurações
    getSettings: () => ipcRenderer.invoke('settings-get'),
    setSettings: (partial) => ipcRenderer.invoke('settings-set', partial),
    onSettingsChanged: (cb) => ipcRenderer.on('settings-changed', (_e, data) => cb(data)),
    // Barra limpa (v1.0.6): ações do menu ☰ — o processo principal envia
    // a ação e a faixa reutiliza o handler do botão correspondente.
    onMenuAction: (cb) => ipcRenderer.on('menu-action', (_e, action) => cb(action)),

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
    getUpdateState: () => ipcRenderer.invoke('update-state-get'),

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

    // Modo de leitura (v1.0.5)
    readerOpen: () => ipcRenderer.invoke('reader-open'),
    readerGet: (id) => ipcRenderer.invoke('reader-get', id),
    readerBack: (sourceUrl) => ipcRenderer.invoke('reader-back', sourceUrl),

    // Grupos de abas (v1.0.5)
    tabGroupsList: () => ipcRenderer.invoke('tab-groups-list'),
    tabGroupCreate: (name, color, tabId) => ipcRenderer.invoke('tab-group-create', name, color, tabId),
    tabGroupRename: (id, name) => ipcRenderer.invoke('tab-group-rename', id, name),
    tabGroupColor: (id, color) => ipcRenderer.invoke('tab-group-color', id, color),
    tabGroupToggle: (id) => ipcRenderer.invoke('tab-group-toggle', id),
    tabGroupMove: (tabId, groupId) => ipcRenderer.invoke('tab-group-move', tabId, groupId),
    tabGroupCloseAll: (id) => ipcRenderer.invoke('tab-group-close-all', id),
    tabGroupDelete: (id) => ipcRenderer.invoke('tab-group-delete', id),

    // Importação do Chrome (v1.0.5)
    importDetectChrome: () => ipcRenderer.invoke('import-detect-chrome'),
    importRunChrome: (profileDir) => ipcRenderer.invoke('import-run-chrome', profileDir),

    // Gerenciador de senhas (v1.0.5)
    passwordsList: () => ipcRenderer.invoke('passwords-list'),
    passwordsReveal: (id) => ipcRenderer.invoke('passwords-reveal', id),
    passwordsSave: (login) => ipcRenderer.invoke('passwords-save', login),
    passwordsUpdate: (id, patch) => ipcRenderer.invoke('passwords-update', id, patch),
    passwordsDelete: (id) => ipcRenderer.invoke('passwords-delete', id),
    passwordNever: (origin) => ipcRenderer.invoke('password-never', origin),

    // Perfis (v1.0.5)
    profilesList: () => ipcRenderer.invoke('profiles-list'),
    profilesCreate: (data) => ipcRenderer.invoke('profiles-create', data),
    profilesUpdate: (id, patch) => ipcRenderer.invoke('profiles-update', id, patch),
    profilesDelete: (id) => ipcRenderer.invoke('profiles-delete', id),
    profilesSwitch: (id) => ipcRenderer.invoke('profiles-switch', id),

    // QR code e captura de tela (v1.0.5)
    qrGenerate: (url) => ipcRenderer.invoke('qr-generate', url),
    qrOpenPage: () => ipcRenderer.invoke('qr-open-page'),
    captureVisible: () => ipcRenderer.invoke('capture-visible'),
    captureFull: () => ipcRenderer.invoke('capture-full'),

    // Atalhos da nova aba (v1.0.5, item 8)
    shortcutsGet: () => ipcRenderer.invoke('shortcuts-get'),
    shortcutsAdd: (data) => ipcRenderer.invoke('shortcuts-add', data),
    shortcutsRemove: (url) => ipcRenderer.invoke('shortcuts-remove', url),

    // Otimizações do Windows (v1.0.5, item 9)
    batteryStatus: () => ipcRenderer.invoke('battery-status'),
    batteryReport: (onBattery) => ipcRenderer.invoke('battery-report', onBattery),
    windowsFeaturesStatus: () => ipcRenderer.invoke('windows-features-status'),
    windowsFeaturesSync: () => ipcRenderer.invoke('windows-features-sync'),

    // ---- v1.0.6 --------------------------------------------------------
    // Sincronização PC ↔ celular (lote 1, contrato brisa-sync.json)
    syncStatus: () => ipcRenderer.invoke('sync-status'),
    syncEnable: (enabled) => ipcRenderer.invoke('sync-enable', enabled),
    syncGenerateCode: () => ipcRenderer.invoke('sync-generate-code'),
    syncSetCode: (code) => ipcRenderer.invoke('sync-set-code', code),
    syncNow: () => ipcRenderer.invoke('sync-now'),
    syncSendTab: (tabId) => ipcRenderer.invoke('sync-send-tab', tabId),
    syncReceivedTabs: () => ipcRenderer.invoke('sync-received-tabs'),
    syncOpenSentTab: (url) => ipcRenderer.invoke('sync-open-sent-tab', url),

    // Barra lateral (lote 1)
    sidebarToggle: () => ipcRenderer.invoke('sidebar-toggle'),
    sidebarSetWidth: (w) => ipcRenderer.invoke('sidebar-set-width', w),
    sidebarPanel: (panel) => ipcRenderer.invoke('sidebar-panel', panel),

    // Abas verticais (lote 1)
    vtabsSetWidth: (w) => ipcRenderer.invoke('vtabs-set-width', w),
    vtabsSetCollapsed: (collapsed) => ipcRenderer.invoke('vtabs-set-collapsed', collapsed),

    // Modo escuro forçado (lote 1)
    darkmodeToggle: () => ipcRenderer.invoke('darkmode-toggle'),

    // VPN (lote 1) — honesta: nunca finge estar conectada
    vpnStatus: () => ipcRenderer.invoke('vpn-status'),
    vpnDetect: () => ipcRenderer.invoke('vpn-detect'),
    vpnImport: () => ipcRenderer.invoke('vpn-import'),
    vpnRemove: (id) => ipcRenderer.invoke('vpn-remove', id),
    vpnConnect: (id) => ipcRenderer.invoke('vpn-connect', id),
    vpnDisconnect: () => ipcRenderer.invoke('vpn-disconnect'),
    vpnConnectWarp: () => ipcRenderer.invoke('vpn-connect-warp'),

    // Senhas vazadas — HIBP k-anonymity (lote 1)
    passwordsCheckBreaches: () => ipcRenderer.invoke('passwords-check-breaches'),
    onBreachProgress: (cb) => ipcRenderer.on('passwords-breach-progress', (_e, data) => cb(data)),

    // Downloader de vídeo (lote 2) — só mídia direta
    mediaList: () => ipcRenderer.invoke('media-list'),
    mediaDownload: (url, fileName) => ipcRenderer.invoke('media-download', url, fileName),
    pipToggle: () => ipcRenderer.invoke('pip-toggle'),

    // Ler em voz alta (lote 2)
    ttsSpeak: (rate) => ipcRenderer.invoke('tts-speak', { rate }),
    ttsPause: () => ipcRenderer.invoke('tts-pause'),
    ttsResume: () => ipcRenderer.invoke('tts-resume'),
    ttsStop: () => ipcRenderer.invoke('tts-stop'),

    // Tradução de legendas (lote 5)
    subtitleTranslate: (text, from) => ipcRenderer.invoke('subtitle-translate', text, from),
    subtitleState: () => ipcRenderer.invoke('subtitle-state'),

    // Lista de leitura (lote 3)
    readingListGet: () => ipcRenderer.invoke('reading-list-get'),
    readingListAdd: (url, title) => ipcRenderer.invoke('reading-list-add', url, title),
    readingListRemove: (url) => ipcRenderer.invoke('reading-list-remove', url),
    readingListToggle: (url, title) => ipcRenderer.invoke('reading-list-toggle', url, title),

    // Notas por site (lote 4)
    notesGet: (url) => ipcRenderer.invoke('notes-get', url),
    notesSet: (url, title, text) => ipcRenderer.invoke('notes-set', url, title, text),
    notesDelete: (url) => ipcRenderer.invoke('notes-delete', url),
    notesList: () => ipcRenderer.invoke('notes-list'),
    notesHas: (url) => ipcRenderer.invoke('notes-has', url),

    // Gestos do mouse (lote 3)
    mouseGesture: (sequence) => ipcRenderer.invoke('mouse-gesture', sequence),

    // Workspaces (lote 5)
    workspacesList: () => ipcRenderer.invoke('workspaces-list'),
    workspacesCreate: (name, color) => ipcRenderer.invoke('workspaces-create', name, color),
    workspacesRename: (id, name) => ipcRenderer.invoke('workspaces-rename', id, name),
    workspacesDelete: (id) => ipcRenderer.invoke('workspaces-delete', id),
    workspacesSwitch: (id) => ipcRenderer.invoke('workspaces-switch', id),

    // Sessões (lote 8)
    sessionsList: () => ipcRenderer.invoke('sessions-list'),
    sessionsSaveCurrent: (name) => ipcRenderer.invoke('sessions-save-current', name),
    sessionsRestore: (id) => ipcRenderer.invoke('sessions-restore', id),
    sessionsDelete: (id) => ipcRenderer.invoke('sessions-delete', id),

    // Modo de foco (lote 5)
    focusStatus: () => ipcRenderer.invoke('focus-status'),
    focusStart: () => ipcRenderer.invoke('focus-start'),
    focusPause: () => ipcRenderer.invoke('focus-pause'),
    focusResume: () => ipcRenderer.invoke('focus-resume'),
    focusStop: () => ipcRenderer.invoke('focus-stop'),
    focusBlockedAdd: (host) => ipcRenderer.invoke('focus-blocked-add', host),
    focusBlockedRemove: (host) => ipcRenderer.invoke('focus-blocked-remove', host),

    // Modo infantil (lote 6)
    kidStatus: () => ipcRenderer.invoke('kid-status'),
    kidSetPin: (pin) => ipcRenderer.invoke('kid-set-pin', pin),
    kidSetEnabled: (enabled, pin) => ipcRenderer.invoke('kid-set-enabled', enabled, pin),
    kidCheckPin: (pin) => ipcRenderer.invoke('kid-check-pin', pin),
    kidSetSites: (sites) => ipcRenderer.invoke('kid-set-sites', sites),

    // Atalhos personalizáveis (lote 4)
    keyshortcutsGet: () => ipcRenderer.invoke('keyshortcuts-get'),
    keyshortcutsSet: (actionId, combo) => ipcRenderer.invoke('keyshortcuts-set', actionId, combo),
    keyshortcutsReset: () => ipcRenderer.invoke('keyshortcuts-reset'),
    tabReopen: () => ipcRenderer.invoke('tab-reopen'),

    // Gerador de senha (lote 4)
    passwordGenerate: (options) => ipcRenderer.invoke('password-generate', options),
    passwordsSaveGenerated: (data) => ipcRenderer.invoke('passwords-save-generated', data),

    // Dicionário (lote 6)
    dictionaryLookup: (word) => ipcRenderer.invoke('dictionary-lookup', word),

    // Prévia de segurança do link (lotes 8 e 9)
    linkSafety: (url) => ipcRenderer.invoke('link-safety', url),
    notificationBlockedCount: () => ipcRenderer.invoke('notification-blocked-count'),

    // Calculadora/conversor na barra de endereço (lote 5)
    omniboxSuggest: (text) => ipcRenderer.invoke('omnibox-suggest', text),
    currencyRate: () => ipcRenderer.invoke('currency-rate'),

    // Modo lite (lote 4)
    liteStats: () => ipcRenderer.invoke('lite-stats'),
    liteReset: () => ipcRenderer.invoke('lite-reset'),

    // Mineração de cripto (lote 6)
    minerStatus: () => ipcRenderer.invoke('miner-status'),
    onMinerAlert: (cb) => ipcRenderer.on('miner-alert', (_e, data) => cb(data)),

    // Tela dividida (lote 7)
    splitToggle: (otherTabId) => ipcRenderer.invoke('split-toggle', otherTabId),
    splitClose: () => ipcRenderer.invoke('split-close'),
    splitSetRatio: (ratio) => ipcRenderer.invoke('split-set-ratio', ratio),

    // Botão de pânico (lote 7)
    panicToggle: () => ipcRenderer.invoke('panic-toggle'),
    onPanicState: (cb) => ipcRenderer.on('panic-state', (_e, data) => cb(data)),

    // Impressão limpa / PDF (lotes 7 e 10)
    printClean: () => ipcRenderer.invoke('print-clean'),
    printPdf: () => ipcRenderer.invoke('print-pdf'),

    // Busca na página (lote 10)
    findStart: (text) => ipcRenderer.invoke('find-start', text),
    findNext: (text) => ipcRenderer.invoke('find-next', text),
    findPrev: (text) => ipcRenderer.invoke('find-prev', text),
    findStop: () => ipcRenderer.invoke('find-stop'),
    onFindResult: (cb) => ipcRenderer.on('find-result', (_e, data) => cb(data)),

    // Volume por aba (lote 8)
    tabMute: (tabId, muted) => ipcRenderer.invoke('tab-mute', tabId, muted),
    tabVolume: (tabId, volume) => ipcRenderer.invoke('tab-volume', tabId, volume),

    // Downloads — pausa/retomada (lote 6)
    downloadPause: (id) => ipcRenderer.invoke('download-pause', id),
    downloadResume: (id) => ipcRenderer.invoke('download-resume', id),
    downloadCancel: (id) => ipcRenderer.invoke('download-cancel', id),

    // Cookies por site (lote 10)
    cookiesList: () => ipcRenderer.invoke('cookies-list'),
    cookiesDeleteSite: (domain) => ipcRenderer.invoke('cookies-delete-site', domain),
    cookiesDeleteAll: () => ipcRenderer.invoke('cookies-delete-all'),

    // Endereço (lote 9) — só endereço, nada de cartão
    addressGet: () => ipcRenderer.invoke('address-get'),
    addressSet: (patch) => ipcRenderer.invoke('address-set', patch),
    addressClear: () => ipcRenderer.invoke('address-clear'),

    // Estatísticas (lote 9)
    statsGet: () => ipcRenderer.invoke('stats-get'),
    statsReset: () => ipcRenderer.invoke('stats-reset'),

    // Calendário e lembretes (lotes 8 e 9)
    plannerAppointments: () => ipcRenderer.invoke('planner-appointments'),
    plannerAppointmentsToday: (dateStr) => ipcRenderer.invoke('planner-appointments-today', dateStr),
    plannerAppointmentAdd: (data) => ipcRenderer.invoke('planner-appointment-add', data),
    plannerAppointmentRemove: (id) => ipcRenderer.invoke('planner-appointment-remove', id),
    plannerReminders: () => ipcRenderer.invoke('planner-reminders'),
    plannerReminderAdd: (data) => ipcRenderer.invoke('planner-reminder-add', data),
    plannerReminderComplete: (id) => ipcRenderer.invoke('planner-reminder-complete', id),
    plannerReminderSnooze: (id, minutes) => ipcRenderer.invoke('planner-reminder-snooze', id, minutes),
    plannerReminderRemove: (id) => ipcRenderer.invoke('planner-reminder-remove', id),
    onReminderDue: (cb) => ipcRenderer.on('reminder-due', (_e, data) => cb(data)),
    onFocusTransition: (cb) => ipcRenderer.on('focus-transition', (_e, data) => cb(data)),

    // Feeds RSS (lote 9)
    rssFeedsGet: () => ipcRenderer.invoke('rss-feeds-get'),
    rssFeedsAdd: (url) => ipcRenderer.invoke('rss-feeds-add', url),
    rssFeedsRemove: (url) => ipcRenderer.invoke('rss-feeds-remove', url),
    rssFetch: (url) => ipcRenderer.invoke('rss-fetch', url),

    // Dólar (lote 2)
    dollarGet: () => ipcRenderer.invoke('dollar-get'),

    // Backup automático (lote 8)
    backupAutoStatus: () => ipcRenderer.invoke('backup-auto-status'),
    backupAutoToggle: (enabled) => ipcRenderer.invoke('backup-auto-toggle', enabled),

    // Abas fechadas (lote 10)
    closedTabsGet: () => ipcRenderer.invoke('closed-tabs-get'),
    closedTabsReopen: (url) => ipcRenderer.invoke('closed-tabs-reopen', url),
    closedTabsReopenAll: () => ipcRenderer.invoke('closed-tabs-reopen-all'),

    // Extensões recomendadas / em alta (lotes 8 e 10)
    extensionsRecommended: () => ipcRenderer.invoke('extensions-recommended'),
    extensionsTrending: () => ipcRenderer.invoke('extensions-trending'),

    // PDF com anotações (lote 5)
    pdfGetBytes: (filePath) => ipcRenderer.invoke('pdf-get-bytes', filePath),
    pdfAnnotationsGet: (docId) => ipcRenderer.invoke('pdf-annotations-get', docId),
    pdfAnnotationsSave: (docId, annotations) => ipcRenderer.invoke('pdf-annotations-save', docId, annotations),
    pdfSaveCopy: (source) => ipcRenderer.invoke('pdf-save-copy', source),

    // Captura com recorte e anotação (lote 3)
    captureRegionStart: () => ipcRenderer.invoke('capture-region-start'),
    screenshotGet: (id) => ipcRenderer.invoke('screenshot-get', id),
    screenshotSave: (dataUrl) => ipcRenderer.invoke('screenshot-save', dataUrl),
    screenshotCopy: (dataUrl) => ipcRenderer.invoke('screenshot-copy', dataUrl),

    // Compartilhar (lote 6)
    shareWhatsapp: () => ipcRenderer.invoke('share-whatsapp'),
    shareCopyLink: () => ipcRenderer.invoke('share-copy-link'),

    // Selo de segurança (lote 7)
    siteSecurity: () => ipcRenderer.invoke('site-security'),

    // Histórico — busca por conteúdo (lote 7)
    historySearch: (query) => ipcRenderer.invoke('history-search', query),

    // Limpar tudo (lote 10)
    clearAllData: () => ipcRenderer.invoke('clear-all-data'),
  });
}

// --- Geolocalização (v1.0.2) -----------------------------------------------
// O provedor nativo do Chromium no Electron não tem chave de API nem GPS
// garantido: sem isto, getCurrentPosition pode nunca responder. A solução
// tem duas partes:
//  1. esta ponte mínima (vale para todas as páginas): só permite pedir a
//     posição ao processo principal — que confere a permissão do site
//     antes de responder. A página nunca fala com o processo principal
//     diretamente, e o endereço do site é lido do próprio webContents
//     (não dá para falsificar);
//  2. o override de navigator.geolocation, injetado no MUNDO PRINCIPAL da
//     página (um <script> comum, antes dos scripts da página). Definir a
//     propriedade no mundo isolado do preload NÃO aparece para a página
//     (comprovado por teste) — por isso a injeção. A lógica: tenta o
//     provedor nativo primeiro (no Windows ele pode usar o GPS do sistema,
//     com a precisão real); se falhar ou demorar, usa o provedor do Brisa
//     (localização aproximada por rede, no processo principal); se o usuário
//     negar a permissão, o erro é repassado sem fallback.
// Limite honesto: páginas com CSP rígido (script-src sem 'unsafe-inline')
// bloqueiam o <script> injetado — por isso a v1.0.4 também injeta via
// webFrame.executeJavaScriptInIsolatedWorld(0, ...) (mundo principal, sem
// depender de CSP). Sem provedor nativo (caso da VM), a chamada nativa
// aguarda até o timeout de 8 s e o fallback do Brisa responde; no Windows,
// com GPS do sistema, o provedor nativo pode responder antes.
contextBridge.exposeInMainWorld('__brisaGeo', {
  getPosition: () => ipcRenderer.invoke('geolocation-get-position'),
});

// --- Chrome Web Store: instalação dentro do Brisa (v1.0.4) -----------------
// A loja só mostra o botão "Adicionar ao Chrome"/"Usar no Chrome" quando
// reconhece o navegador como Chrome (ver o override de user agent no
// processo principal). O botão em si chama chrome.webstore.install /
// chrome.webstorePrivate — APIs que só existem no Chrome. O Brisa define
// essas APIs aqui, no MUNDO PRINCIPAL da página da loja, e o clique vira
// uma instalação real dentro do Brisa (download do .crx + loadExtension).
// A ponte __brisaWebStore é exposta para todas as páginas (como a
// __brisaGeo), mas o processo principal só aceita pedidos vindos da
// própria Chrome Web Store — qualquer outro site é recusado.
contextBridge.exposeInMainWorld('__brisaWebStore', {
  installExtension: (id) => ipcRenderer.invoke('webstore-install-extension', id),
});

// Roda NO MUNDO PRINCIPAL da página (via <script> injetado): por isso só usa
// globais da página (window, navigator, Promise, ...) e a ponte __brisaGeo.
// Não referencia nada do preload — a função é serializada com toString().
function brisaGeolocationOverride() {
  try {
    if (window.__brisaGeoInstalled) return;
    var nav = navigator;
    var orig = nav.geolocation;
    if (!orig || typeof orig.getCurrentPosition !== 'function') return;
    var origGet = orig.getCurrentPosition.bind(orig);
    var origWatch = typeof orig.watchPosition === 'function' ? orig.watchPosition.bind(orig) : null;
    var origClear = typeof orig.clearWatch === 'function' ? orig.clearWatch.bind(orig) : null;
    var NATIVE_TIMEOUT_MS = 8000;
    var FALLBACK_POLL_MS = 60000;

    function posError(code, message) {
      var err = new Error(message || '');
      err.code = code;
      err.PERMISSION_DENIED = 1;
      err.POSITION_UNAVAILABLE = 2;
      err.TIMEOUT = 3;
      return err;
    }
    function callNative(options) {
      return new Promise(function (resolve, reject) {
        var settled = false;
        var wanted = options && typeof options.timeout === 'number' && options.timeout > 0 ? options.timeout : NATIVE_TIMEOUT_MS;
        var limit = Math.min(NATIVE_TIMEOUT_MS, wanted);
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          reject(posError(3, 'Tempo esgotado ao obter a localização.'));
        }, limit);
        try {
          origGet(
            function (pos) { if (settled) return; settled = true; clearTimeout(timer); resolve(pos); },
            function (err) { if (settled) return; settled = true; clearTimeout(timer); reject(err); },
            options
          );
        } catch (err) {
          if (!settled) { settled = true; clearTimeout(timer); reject(err); }
        }
      });
    }
    function callFallback() {
      var bridge = window.__brisaGeo;
      if (!bridge || typeof bridge.getPosition !== 'function') {
        return Promise.reject(posError(2, 'Localização indisponível.'));
      }
      return bridge.getPosition().then(function (res) {
        if (res && res.ok && res.position) return res.position;
        throw posError((res && res.code) || 2, (res && res.message) || 'Localização indisponível.');
      });
    }
    function onError(cb, err) { if (typeof cb === 'function') { try { cb(err); } catch (e) { /* ignora */ } } }

    var watchSeq = 0;
    var watchers = new Map(); // id -> { nativeId, timer, stopped, gotPosition }
    function stopWatcher(w) {
      if (!w) return;
      if (w.timer) { clearInterval(w.timer); w.timer = null; }
      if (w.nativeId !== null && w.nativeId !== undefined && origClear) {
        try { origClear(w.nativeId); } catch (e) { /* ignora */ }
      }
      w.nativeId = null;
    }

    var geo = {
      getCurrentPosition: function (success, error, options) {
        var ok = typeof success === 'function' ? success : function () {};
        callNative(options).then(ok).catch(function (nativeErr) {
          if (nativeErr && nativeErr.code === 1) { onError(error, nativeErr); return; }
          callFallback().then(ok).catch(function (err) { onError(error, err); });
        });
      },
      watchPosition: function (success, error, options) {
        var ok = typeof success === 'function' ? success : function () {};
        var id = ++watchSeq;
        var w = { nativeId: null, timer: null, stopped: false, gotPosition: false };
        watchers.set(id, w);
        var startFallback = function () {
          if (w.stopped) return;
          stopWatcher(w); // para o nativo, para não entregar em duplicidade
          var poll = function () {
            if (w.stopped) return;
            callFallback().then(function (pos) { if (!w.stopped) ok(pos); }).catch(function () { /* tenta de novo no próximo ciclo */ });
          };
          poll();
          w.timer = setInterval(poll, FALLBACK_POLL_MS);
        };
        if (origWatch) {
          try {
            w.nativeId = origWatch(
              function (pos) { w.gotPosition = true; if (!w.stopped) ok(pos); },
              function (err) {
                if (w.stopped) return;
                if (err && err.code === 1) { onError(error, err); return; }
                startFallback();
              },
              options
            );
            // Se o nativo não entregar nada, usa o fallback.
            setTimeout(function () { if (!w.stopped && !w.gotPosition) startFallback(); }, NATIVE_TIMEOUT_MS);
          } catch (e) { startFallback(); }
        } else {
          startFallback();
        }
        return id;
      },
      clearWatch: function (id) {
        var w = watchers.get(id);
        if (!w) return;
        w.stopped = true;
        stopWatcher(w);
        watchers.delete(id);
      },
    };
    Object.defineProperty(nav, 'geolocation', { value: geo, configurable: true });
    window.__brisaGeoInstalled = true;
  } catch (e) { /* mantém o provedor nativo */ }
}

(function injectBrisaGeolocation() {
  try {
    var src = '(' + brisaGeolocationOverride.toString() + ')();';
    // Método 1 (v1.0.4): mundo principal via webFrame — NÃO depende de
    // CSP, então funciona até em páginas com script-src rígido (ex.:
    // Google Maps). É o que entrega a posição nessas páginas.
    try {
      webFrame.executeJavaScriptInIsolatedWorld(0, [{ code: src }]);
    } catch (e) { /* cai para o método 2 */ }
    // Método 2: <script> injetado (mesmo padrão de antes). Páginas com
    // CSP rígido bloqueiam este método — por isso o método 1 existe.
    var done = false;
    var inject = function () {
      if (done) return;
      var root = document.documentElement || document.head || document.body;
      if (!root) return;
      done = true;
      try {
        var el = document.createElement('script');
        el.textContent = src;
        root.appendChild(el);
        el.remove();
      } catch (e) { /* sem injeção: vale o nativo */ }
    };
    if (document.documentElement) { inject(); return; }
    // Injeta assim que o <html> existir (antes dos scripts da página).
    try {
      var obs = new MutationObserver(function () {
        inject();
        if (done && obs) obs.disconnect();
      });
      obs.observe(document, { childList: true });
    } catch (e) { /* sem observer: vale o fallback abaixo */ }
    document.addEventListener('DOMContentLoaded', inject, { once: true });
  } catch (e) { /* sem injeção: vale o nativo */ }
})();

// Roda NO MUNDO PRINCIPAL da página da Chrome Web Store: por isso só usa
// globais da página (window, navigator, Promise, ...) e a ponte
// __brisaWebStore. Não referencia nada do preload — a função é serializada
// com toString(). A versão do Chrome é lida do próprio user agent do
// Electron (que já traz "Chrome/<versão>"), então nunca fica desatualizada.
// Define: navigator.userAgent e navigator.userAgentData como Chrome,
// chrome.webstore.install(url, success, failure) e
// chrome.webstorePrivate (beginInstallWithManifest3 / install), que o
// botão "Adicionar ao Chrome"/"Usar no Chrome" usa para extensões E temas
// (temas da loja também são .crx).
function brisaWebStoreShim() {
  try {
    if (window.__brisaWebStoreInstalled) return;
    var m = /Chrome\/([0-9.]+)/.exec(navigator.userAgent || '');
    var chromeVersion = m ? m[1] : '141.0.0.0';
    var major = chromeVersion.split('.')[0] || '141';
    var CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + chromeVersion + ' Safari/537.36';

    // navigator.userAgent como Chrome (a loja também lê o UA em JS).
    try {
      Object.defineProperty(window.navigator, 'userAgent', {
        get: function () { return CHROME_UA; },
        configurable: true,
      });
    } catch (e) { /* mantém o UA original */ }
    // Client Hints (navigator.userAgentData) como Chrome.
    try {
      var brands = [
        { brand: 'Google Chrome', version: major },
        { brand: 'Chromium', version: major },
        { brand: 'Not-A.Brand', version: '24' },
      ];
      var uaData = {
        brands: brands,
        mobile: false,
        platform: 'Windows',
        getHighEntropyValues: function () {
          return Promise.resolve({ brands: brands, mobile: false, platform: 'Windows', platformVersion: '15.0.0', architecture: 'x86', bitness: '64', model: '', uaFullVersion: chromeVersion });
        },
      };
      Object.defineProperty(window.navigator, 'userAgentData', {
        get: function () { return uaData; },
        configurable: true,
      });
    } catch (e) { /* sem Client Hints */ }

    function extractId(url) {
      var mm = String(url || '').match(/\/([a-z]{32})(?:[/?#]|$)/);
      return mm ? mm[1] : null;
    }
    function installById(id, success, failure) {
      var fail = function (msg) { if (typeof failure === 'function') { try { failure(msg); } catch (e) {} } };
      var bridge = window.__brisaWebStore;
      if (!id || !/^[a-z]{32}$/.test(id)) { fail('Não foi possível identificar a extensão.'); return; }
      if (!bridge || typeof bridge.installExtension !== 'function') { fail('A instalação não está disponível neste navegador.'); return; }
      bridge.installExtension(id).then(function (res) {
        if (res && res.ok) { if (typeof success === 'function') { try { success(); } catch (e) {} } }
        else fail((res && res.error) || 'Não foi possível instalar a extensão.');
      }).catch(function (err) { fail(String((err && err.message) || err)); });
    }
    function installByUrl(url, success, failure) {
      installById(extractId(url), success, failure);
    }
    function installPrivate(arg, callback) {
      var id = null;
      if (typeof arg === 'string') id = extractId(arg) || (/^[a-z]{32}$/.test(arg) ? arg : null);
      else if (arg && typeof arg === 'object') id = arg.id || extractId(arg.url || arg.updateUrl || '');
      installById(id, function () { if (typeof callback === 'function') { try { callback(''); } catch (e) {} } },
        function (msg) { if (typeof callback === 'function') { try { callback(msg || 'erro'); } catch (e) {} } });
    }
    try {
      var chromeObj = window.chrome;
      if (!chromeObj || typeof chromeObj !== 'object') chromeObj = {};
      chromeObj.webstore = {
        install: function (url, success, failure) { installByUrl(url, success, failure); },
      };
      chromeObj.webstorePrivate = {
        install: installPrivate,
        beginInstallWithManifest3: installPrivate,
        getBrowserLogin: function (cb) { if (typeof cb === 'function') { try { cb(''); } catch (e) {} } },
        isInIncognitoMode: function (cb) { if (typeof cb === 'function') { try { cb(false); } catch (e) {} } },
      };
      if (window.chrome !== chromeObj) {
        try { Object.defineProperty(window, 'chrome', { value: chromeObj, configurable: true }); }
        catch (e) {
          try { window.chrome.webstore = chromeObj.webstore; window.chrome.webstorePrivate = chromeObj.webstorePrivate; } catch (e2) {}
        }
      }
    } catch (e) { /* sem chrome.webstore: o botão da loja fica inativo */ }
    window.__brisaWebStoreInstalled = true;
  } catch (e) { /* sem shim: a loja pode mostrar o banner */ }
}

// Injeta o shim da Web Store (v1.0.4) só nas páginas da loja.
(function injectBrisaWebStore() {
  try {
    var host = (typeof location !== 'undefined' && location.hostname) || '';
    var isStore = host === 'chromewebstore.google.com' || host.endsWith('.chromewebstore.google.com')
      || host === 'clients2.google.com' || host.endsWith('.clients2.google.com');
    if (!isStore) return;
    var src = '(' + brisaWebStoreShim.toString() + ')();';
    // Método 1: mundo principal via webFrame (não depende de CSP).
    try {
      webFrame.executeJavaScriptInIsolatedWorld(0, [{ code: src }]);
    } catch (e) { /* cai para o método 2 */ }
    // Método 2: <script> injetado (mesmo padrão da geolocalização).
    var done = false;
    var inject = function () {
      if (done) return;
      var root = document.documentElement || document.head || document.body;
      if (!root) return;
      done = true;
      try {
        var el = document.createElement('script');
        el.textContent = src;
        root.appendChild(el);
        el.remove();
      } catch (e) { /* sem injeção */ }
    };
    if (document.documentElement) { inject(); return; }
    try {
      var obs = new MutationObserver(function () {
        inject();
        if (done && obs) obs.disconnect();
      });
      obs.observe(document, { childList: true });
    } catch (e) { /* sem observer: vale o fallback abaixo */ }
    document.addEventListener('DOMContentLoaded', inject, { once: true });
  } catch (e) { /* sem shim: a loja pode mostrar o banner */ }
})();

// --- Gerenciador de senhas (v1.0.5) ------------------------------------------
// Roda em todas as páginas (não só nas internas): detecta o envio de um
// formulário de login e oferece salvar a senha; preenche o login salvo
// quando a página tem campo de senha. Páginas internas (file://) não têm
// login de site — por isso são ignoradas aqui.
(function brisaPasswordManager() {
  try {
    if (typeof location === 'undefined' || location.protocol === 'file:') return;
    var USER_SELECTORS = 'input[type="email"], input[autocomplete*="username" i], input[name*="user" i], input[name*="email" i], input[type="text"]';
    function findLoginFields() {
      var pass = document.querySelector('input[type="password"]');
      if (!pass) return null;
      var scope = pass.closest('form') || document;
      var user = scope.querySelector(USER_SELECTORS);
      return { pass: pass, user: user };
    }
    function tryAutofill() {
      try {
        var fields = findLoginFields();
        if (!fields || fields.pass.value) return;
        ipcRenderer.invoke('passwords-get-for-origin', location.origin).then(function (res) {
          if (!res || !res.ok || !res.login) return;
          var f = findLoginFields();
          if (!f) return;
          if (f.user && !f.user.value) {
            f.user.value = res.login.username;
            f.user.dispatchEvent(new Event('input', { bubbles: true }));
          }
          if (!f.pass.value) {
            f.pass.value = res.login.password;
            f.pass.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }).catch(function () { /* sem preenchimento */ });
      } catch (e) { /* sem preenchimento */ }
    }
    document.addEventListener('submit', function (e) {
      try {
        var form = e.target;
        if (!form || form.tagName !== 'FORM') return;
        var pass = form.querySelector('input[type="password"]');
        if (!pass || !pass.value) return;
        var user = form.querySelector(USER_SELECTORS);
        var username = user ? String(user.value || '').trim() : '';
        if (!username) return;
        ipcRenderer.invoke('password-offer', { origin: location.origin, username: username, password: pass.value }).catch(function () {});
      } catch (err) { /* ignora */ }
    }, true);
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(tryAutofill, 300); });
    else setTimeout(tryAutofill, 300);
    // Páginas que montam o formulário depois (SPA): tenta de novo ao focar o campo de senha.
    document.addEventListener('focusin', function (e) {
      if (e.target && e.target.type === 'password') setTimeout(tryAutofill, 200);
    });
  } catch (e) { /* sem gerenciador de senhas nesta página */ }
})();

// --- v1.0.6: pontes mínimas para as páginas (lotes 3–9) -------------------
// Cada ponte expõe UM canal seguro do processo principal; o site nunca
// fala com o processo principal diretamente.
if (typeof location !== 'undefined' && location.protocol !== 'file:') {
  contextBridge.exposeInMainWorld('__brisaGestures', {
    report: (sequence) => ipcRenderer.invoke('mouse-gesture', sequence),
  });
  contextBridge.exposeInMainWorld('__brisaSubtitles', {
    translateCue: (text) => ipcRenderer.invoke('subtitle-translate', text),
  });
  contextBridge.exposeInMainWorld('__brisaDictionary', {
    lookup: (word) => ipcRenderer.invoke('dictionary-lookup', word),
  });
  contextBridge.exposeInMainWorld('__brisaLinkSafety', {
    check: (url) => ipcRenderer.invoke('link-safety', url),
  });
  contextBridge.exposeInMainWorld('__brisaCurrency', {
    rate: () => ipcRenderer.invoke('currency-rate'),
  });
  contextBridge.exposeInMainWorld('__brisaPasswordGen', {
    generate: (options) => ipcRenderer.invoke('password-generate', options),
    save: (data) => ipcRenderer.invoke('passwords-save-generated', data),
  });
  contextBridge.exposeInMainWorld('__brisaAddress', {
    get: () => ipcRenderer.invoke('address-get'),
  });
}

// Roda NO MUNDO PRINCIPAL da página. Só usa globais da página e as pontes
// __brisa* acima. Cada função é serializada com toString() e injetada via
// webFrame.executeJavaScriptInIsolatedWorld(0, ...) (CSP-proof) — mesmo
// padrão da geolocalização e do shim da Web Store.
function brisaMouseGestures(enabled) {
  try {
    if (!enabled || window.__brisaGesturesInstalled) return;
    window.__brisaGesturesInstalled = true;
    var trail = null;
    var points = [];
    var start = null;
    var fired = false;
    var moved = 0;
    function showTrail() {
      if (trail) return;
      trail = document.createElement('div');
      trail.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483646';
      trail.innerHTML = '<svg width="100%" height="100%"><polyline id="brisa-gesture-line" fill="none" stroke="#7c5cff" stroke-width="3" stroke-linecap="round" points=""/></svg>';
      document.body.appendChild(trail);
    }
    function hideTrail() { if (trail) { trail.remove(); trail = null; } }
    function dir(dx, dy) {
      if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'R' : 'L';
      return dy > 0 ? 'D' : 'U';
    }
    document.addEventListener('mousedown', function (e) {
      if (e.button !== 2) return;
      start = { x: e.clientX, y: e.clientY };
      points = [{ x: e.clientX, y: e.clientY }];
      moved = 0;
      fired = false;
    });
    document.addEventListener('mousemove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y;
      moved = Math.max(moved, Math.abs(dx) + Math.abs(dy));
      if (moved > 12) {
        showTrail();
        points.push({ x: e.clientX, y: e.clientY });
        var line = trail && trail.querySelector('#brisa-gesture-line');
        if (line) line.setAttribute('points', points.map(function (p) { return p.x + ',' + p.y; }).join(' '));
      }
    });
    document.addEventListener('mouseup', function (e) {
      if (!start || e.button !== 2) return;
      hideTrail();
      var seq = '';
      var last = points[0];
      for (var i = 1; i < points.length; i++) {
        var p = points[i];
        var dx = p.x - last.x, dy = p.y - last.y;
        if (Math.abs(dx) + Math.abs(dy) < 24) continue;
        var d = dir(dx, dy);
        if (seq.slice(-1) !== d) seq += d;
        last = p;
      }
      start = null;
      // Clique simples (sem arrastar) continua abrindo o menu de contexto.
      if (moved > 12 && seq) {
        fired = true;
        try {
          var bridge = window.__brisaGestures;
          if (bridge && bridge.report) bridge.report(seq);
        } catch (err) { /* sem gesto */ }
      }
    });
    document.addEventListener('contextmenu', function (e) {
      if (fired) { e.preventDefault(); e.stopPropagation(); fired = false; }
    }, true);
  } catch (e) { /* sem gestos nesta página */ }
}

function brisaCookieBanner(enabled) {
  // Lista duplicada de cookie-banner.js (o preload não importa o módulo
  // do processo principal — manter as duas em sincronia).
  // CORREÇÃO: a versão anterior usava `el.offsetParent !== null` para
  // decidir se o banner estava visível — mas offsetParent é null para
  // elementos com position:fixed, que é como quase todo banner de cookies
  // é feito. O banner nunca era detectado. Agora usa isVisible() com
  // getBoundingClientRect (igual ao cookie-banner.js) e, depois de clicar
  // em "rejeitar", esconde o banner se ele continuar visível (alguns sites
  // só fecham o banner depois de um tempo ou nunca fecham sozinhos).
  try {
    if (!enabled || window.__brisaCookieInstalled) return;
    window.__brisaCookieInstalled = true;
    var SELECTORS = [
      '[id*="cookie" i]', '[class*="cookie" i]', '[id*="consent" i]', '[class*="consent" i]',
      '[id*="gdpr" i]', '[class*="gdpr" i]', '[aria-label*="cookie" i]', '[data-testid*="cookie" i]',
    ];
    var REJECT = ['rejeitar', 'recusar', 'rejeitar todos', 'recusar todos', 'negar', 'apenas necessários', 'só os necessários', 'reject all', 'decline', 'reject', 'deny', 'only necessary', 'essential only'];
    function isVisible(el) {
      if (!el || el.nodeType !== 1) return false;
      var r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return false;
      var cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    }
    function dismiss() {
      var banners = [];
      SELECTORS.forEach(function (sel) {
        document.querySelectorAll(sel).forEach(function (el) {
          if (isVisible(el) && el.innerText && el.innerText.length < 2000) banners.push(el);
        });
      });
      if (!banners.length) return false;
      banners.forEach(function (b) {
        var btns = b.querySelectorAll('button, a, [role="button"]');
        var clicked = false;
        for (var i = 0; i < btns.length; i++) {
          var t = (btns[i].innerText || '').trim().toLowerCase();
          if (REJECT.some(function (r) { return t === r || t.indexOf(r) === 0; })) {
            try { btns[i].click(); clicked = true; } catch (e) {}
            break;
          }
        }
        if (clicked) {
          // O site pode não fechar o banner sozinho: garante que some.
          setTimeout(function () { if (isVisible(b)) { try { b.style.display = 'none'; } catch (e) {} } }, 600);
        } else {
          try { b.style.display = 'none'; } catch (e) {}
        }
      });
      return true;
    }
    var tries = 0;
    var timer = setInterval(function () {
      if (dismiss() || ++tries >= 30) clearInterval(timer);
    }, 1000);
    dismiss();
    // Banners que aparecem depois (SPA): observa mudanças por 30 s.
    try {
      var obs = new MutationObserver(function () { dismiss(); });
      obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
      setTimeout(function () { obs.disconnect(); }, 30000);
    } catch (e) {}
  } catch (e) { /* sem bloqueio de banner nesta página */ }
}

function brisaDictionaryPopup() {
  try {
    if (window.__brisaDictionaryInstalled) return;
    window.__brisaDictionaryInstalled = true;
    var popup = null;
    function hide() { if (popup) { popup.remove(); popup = null; } }
    document.addEventListener('dblclick', function (e) {
      try {
        var sel = window.getSelection();
        var word = sel ? String(sel.toString() || '').trim() : '';
        if (!word || /[\s\d]/.test(word) || word.length > 40) return;
        var bridge = window.__brisaDictionary;
        if (!bridge || !bridge.lookup) return;
        bridge.lookup(word).then(function (res) {
          if (!res || !res.ok) return;
          hide();
          popup = document.createElement('div');
          popup.style.cssText = 'position:fixed;z-index:2147483647;max-width:320px;background:#fff;color:#111;border:1px solid #ddd;border-radius:10px;box-shadow:0 8px 30px rgba(0,0,0,.25);padding:12px 14px;font:14px/1.5 system-ui,sans-serif';
          var x = Math.min(e.clientX, window.innerWidth - 340);
          var y = Math.min(e.clientY + 12, window.innerHeight - 140);
          popup.style.left = Math.max(8, x) + 'px';
          popup.style.top = Math.max(8, y) + 'px';
          var def = res.definition || 'Definição indisponível offline.';
          var src = res.source === 'api' ? 'Dicionário Aberto' : (res.source === 'embedded' ? 'dicionário do Brisa' : '');
          popup.innerHTML = '<strong style="font-size:15px"></strong><div style="margin-top:4px"></div><div style="margin-top:6px;font-size:11px;color:#888">Brisa · ' + src + '</div>';
          popup.querySelector('strong').textContent = res.word;
          popup.querySelector('div').textContent = def;
          var close = document.createElement('button');
          close.textContent = '×';
          close.style.cssText = 'position:absolute;top:4px;right:8px;border:0;background:none;font-size:18px;cursor:pointer;color:#888';
          close.onclick = hide;
          popup.appendChild(close);
          document.body.appendChild(popup);
          setTimeout(function () { document.addEventListener('click', hide, { once: true }); }, 50);
        }).catch(function () {});
      } catch (err) { /* sem popup */ }
    });
  } catch (e) { /* sem dicionário nesta página */ }
}

function brisaLinkPreview() {
  try {
    if (window.__brisaLinkInstalled) return;
    window.__brisaLinkInstalled = true;
    var tip = null;
    var timer = null;
    function hide() { if (tip) { tip.remove(); tip = null; } }
    document.addEventListener('mouseover', function (e) {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a) return;
      var href = a.href;
      if (!href || href.indexOf('http') !== 0) return;
      clearTimeout(timer);
      timer = setTimeout(function () {
        var bridge = window.__brisaLinkSafety;
        if (!bridge || !bridge.check) return;
        bridge.check(href).then(function (res) {
          if (!res || !res.ok) return;
          hide();
          tip = document.createElement('div');
          tip.style.cssText = 'position:fixed;z-index:2147483647;max-width:420px;background:#111;color:#fff;border-radius:8px;padding:8px 10px;font:12px/1.5 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35);word-break:break-all';
          var badge = { seguro: '🟢 destino seguro', atencao: '🟡 atenção', perigoso: '🔴 perigoso', 'sem-info': '⚪ destino não verificado' }[res.security.verdict] || '⚪ destino não verificado';
          var finalLine = res.finalUrl && res.finalUrl !== res.url ? '<div style="color:#9ad1ff">→ ' + res.finalUrl + '</div>' : '';
          tip.innerHTML = '<div>' + href.replace(/</g, '&lt;') + '</div>' + finalLine + '<div style="margin-top:4px;color:#ddd">' + badge + '</div>';
          var r = a.getBoundingClientRect();
          tip.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 440)) + 'px';
          tip.style.top = Math.min(r.bottom + 8, window.innerHeight - 90) + 'px';
          document.body.appendChild(tip);
        }).catch(function () {});
      }, 400);
    });
    document.addEventListener('mouseout', function (e) {
      if (e.target && e.target.closest && e.target.closest('a[href]')) { clearTimeout(timer); hide(); }
    });
    document.addEventListener('click', hide, true);
  } catch (e) { /* sem prévia nesta página */ }
}

function brisaSelectionCurrency() {
  try {
    if (window.__brisaCurrencyInstalled) return;
    window.__brisaCurrencyInstalled = true;
    var popup = null;
    function hide() { if (popup) { popup.remove(); popup = null; } }
    document.addEventListener('mouseup', function () {
      try {
        var sel = window.getSelection();
        var text = sel ? String(sel.toString() || '').trim() : '';
        var m = /^(?:US\$|U\$|\$|R\$|€)\s*([\d.,]+)$/.exec(text) || /^([\d.,]+)\s*(?:dólares?|dolares?|USD|reais?|BRL|euros?|EUR)$/i.exec(text);
        if (!m) { hide(); return; }
        var num = parseFloat(String(m[1]).replace(/\./g, '').replace(',', '.'));
        if (!isFinite(num) || num <= 0) { hide(); return; }
        var isDollar = /^\s*(?:US\$|U\$|\$)/.test(text) || /dólar|USD/i.test(text);
        var isEuro = /€|euro/i.test(text);
        var bridge = window.__brisaCurrency;
        if (!bridge || !bridge.rate) return;
        bridge.rate().then(function (res) {
          if (!res || !res.ok || !res.rates) return;
          var rate = isEuro ? res.rates.EUR : res.rates.USD;
          if (!rate) return;
          var converted = num * rate;
          hide();
          popup = document.createElement('div');
          popup.style.cssText = 'position:fixed;z-index:2147483647;background:#111;color:#fff;border-radius:8px;padding:8px 12px;font:13px/1.5 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.35)';
          var fmt = converted.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
          popup.textContent = text + ' ≈ ' + fmt + ' (cotação BCB)';
          var r = sel.getRangeAt(0).getBoundingClientRect();
          popup.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 260)) + 'px';
          popup.style.top = Math.min(r.bottom + 8, window.innerHeight - 60) + 'px';
          document.body.appendChild(popup);
          setTimeout(hide, 6000);
        }).catch(function () {});
      } catch (err) { /* sem popup */ }
    });
  } catch (e) { /* sem conversor nesta página */ }
}

function brisaSubtitleWatch() {
  try {
    if (window.__brisaSubtitlesInstalled) return;
    window.__brisaSubtitlesInstalled = true;
    var overlay = null;
    var lastCue = '';
    function show(text) {
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.style.cssText = 'position:fixed;left:50%;bottom:48px;transform:translateX(-50%);z-index:2147483647;max-width:80%;background:rgba(0,0,0,.75);color:#fff;border-radius:6px;padding:6px 12px;font:16px/1.4 system-ui,sans-serif;text-align:center';
        document.body.appendChild(overlay);
      }
      overlay.textContent = text;
      clearTimeout(show._t);
      show._t = setTimeout(function () { if (overlay) { overlay.remove(); overlay = null; } }, 6000);
    }
    function watch(video) {
      if (!video || video.__brisaSubWatched) return;
      video.__brisaSubWatched = true;
      var tracks = video.textTracks;
      if (!tracks) return;
      for (var i = 0; i < tracks.length; i++) {
        (function (track) {
          try { track.mode = 'hidden'; } catch (e) {}
          track.addEventListener('cuechange', function () {
            try {
              var cue = track.activeCues && track.activeCues[0];
              if (!cue || !cue.text) return;
              var text = String(cue.text).replace(/<[^>]+>/g, '').trim();
              if (!text || text === lastCue) return;
              lastCue = text;
              var bridge = window.__brisaSubtitles;
              if (!bridge || !bridge.translateCue) return;
              bridge.translateCue(text).then(function (res) {
                if (res && res.ok && res.translated) show(res.translated);
              }).catch(function () {});
            } catch (err) { /* sem legenda */ }
          });
        })(tracks[i]);
      }
    }
    function scan() { document.querySelectorAll('video').forEach(watch); }
    scan();
    try {
      var obs = new MutationObserver(function () { scan(); });
      obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
    } catch (e) {}
    // Estado para a barra de tradução: a página expõe se há legenda ativa.
    window.__brisaSubtitleState = { available: false };
    setInterval(function () {
      var found = false;
      document.querySelectorAll('video').forEach(function (v) {
        if (!v.textTracks) return;
        for (var i = 0; i < v.textTracks.length; i++) {
          if (v.textTracks[i].activeCues && v.textTracks[i].activeCues.length) found = true;
        }
      });
      window.__brisaSubtitleState.available = found;
    }, 2000);
  } catch (e) { /* sem legendas nesta página */ }
}

function brisaPipButton() {
  try {
    if (window.__brisaPipInstalled) return;
    window.__brisaPipInstalled = true;
    var btn = null;
    function hide() { if (btn) { btn.remove(); btn = null; } }
    document.addEventListener('mouseover', function (e) {
      var v = e.target && e.target.closest ? e.target.closest('video') : null;
      if (!v || v.disablePictureInPicture) return;
      hide();
      btn = document.createElement('button');
      btn.textContent = '⧉ PiP';
      btn.title = 'Assistir em janela flutuante';
      btn.style.cssText = 'position:fixed;z-index:2147483647;background:rgba(0,0,0,.75);color:#fff;border:0;border-radius:6px;padding:5px 9px;font:12px system-ui,sans-serif;cursor:pointer';
      var r = v.getBoundingClientRect();
      btn.style.left = Math.max(8, r.right - 70) + 'px';
      btn.style.top = Math.max(8, r.top + 8) + 'px';
      btn.onclick = function (ev) {
        ev.preventDefault(); ev.stopPropagation();
        try {
          if (document.pictureInPictureElement) document.exitPictureInPicture();
          else v.requestPictureInPicture();
        } catch (err) { /* PiP indisponível */ }
        hide();
      };
      document.body.appendChild(btn);
      setTimeout(hide, 4000);
    });
    document.addEventListener('scroll', hide, true);
  } catch (e) { /* sem botão PiP nesta página */ }
}

function brisaPasswordGenerator() {
  try {
    if (window.__brisaPassGenInstalled) return;
    window.__brisaPassGenInstalled = true;
    var btn = null;
    function isSignupForm() {
      var passes = document.querySelectorAll('input[type="password"]');
      if (passes.length >= 2) return true;
      var p = passes[0];
      if (!p) return false;
      var ac = (p.getAttribute('autocomplete') || '').toLowerCase();
      return ac === 'new-password' || /cadastro|criar|signup|register/i.test(document.title || '') || !!document.querySelector('input[autocomplete="new-password"]');
    }
    document.addEventListener('focusin', function (e) {
      try {
        if (!e.target || e.target.type !== 'password') return;
        if (!isSignupForm()) return;
        var bridge = window.__brisaPasswordGen;
        if (!bridge || !bridge.generate) return;
        if (btn) btn.remove();
        btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = '🔐 Gerar senha forte';
        btn.style.cssText = 'position:fixed;z-index:2147483647;background:#7c5cff;color:#fff;border:0;border-radius:8px;padding:8px 12px;font:13px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.3)';
        var r = e.target.getBoundingClientRect();
        btn.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 200)) + 'px';
        btn.style.top = Math.min(r.bottom + 6, window.innerHeight - 50) + 'px';
        btn.onclick = function () {
          bridge.generate({ length: 16 }).then(function (res) {
            if (!res || !res.ok || !res.password) return;
            var passes = document.querySelectorAll('input[type="password"]');
            passes.forEach(function (p) {
              p.value = res.password;
              p.dispatchEvent(new Event('input', { bubbles: true }));
            });
            var user = document.querySelector('input[type="email"], input[autocomplete*="username" i], input[name*="user" i], input[name*="email" i]');
            var username = user ? String(user.value || '').trim() : '';
            if (username) {
              bridge.save({ origin: location.origin, username: username, password: res.password }).catch(function () {});
            }
            btn.textContent = '✓ Senha gerada e preenchida';
            setTimeout(function () { if (btn) { btn.remove(); btn = null; } }, 2500);
          }).catch(function () {});
        };
        document.body.appendChild(btn);
        setTimeout(function () { if (btn) { btn.remove(); btn = null; } }, 12000);
      } catch (err) { /* sem sugestão */ }
    });
  } catch (e) { /* sem gerador nesta página */ }
}

function brisaAddressAutofill() {
  // Mapeamento name/autocomplete → campo do endereço (duplicado de
  // address-store.js — o preload não importa o módulo do processo).
  try {
    if (window.__brisaAddressInstalled) return;
    window.__brisaAddressInstalled = true;
    var FIELD_MAP = {
      'name': 'name', 'given-name': 'name', 'family-name': 'name', 'full-name': 'name', 'nome': 'name',
      'address-line1': 'street', 'street-address': 'street', 'endereco': 'street', 'rua': 'street',
      'address-line2': 'complement', 'complemento': 'complement',
      'address-level2': 'city', 'city': 'city', 'cidade': 'city',
      'address-level1': 'state', 'state': 'state', 'estado': 'state',
      'postal-code': 'zip', 'zip': 'zip', 'cep': 'zip',
      'country': 'country', 'pais': 'country', 'país': 'country',
      'tel': 'phone', 'telefone': 'phone',
    };
    function fieldKey(input) {
      var ac = (input.getAttribute('autocomplete') || '').toLowerCase().trim();
      if (FIELD_MAP[ac]) return FIELD_MAP[ac];
      var name = (input.name || '').toLowerCase();
      var id = (input.id || '').toLowerCase();
      for (var k in FIELD_MAP) { if (name === k || id === k || name.indexOf(k) !== -1) return FIELD_MAP[k]; }
      return null;
    }
    document.addEventListener('focusin', function (e) {
      try {
        var input = e.target;
        if (!input || input.tagName !== 'INPUT') return;
        if (!fieldKey(input)) return;
        var bridge = window.__brisaAddress;
        if (!bridge || !bridge.get) return;
        bridge.get().then(function (res) {
          if (!res || !res.ok || !res.hasAny) return;
          var addr = res.address || {};
          var btn = document.createElement('button');
          btn.type = 'button';
          btn.textContent = '🏠 Preencher endereço';
          btn.style.cssText = 'position:fixed;z-index:2147483647;background:#7c5cff;color:#fff;border:0;border-radius:8px;padding:8px 12px;font:13px system-ui,sans-serif;cursor:pointer;box-shadow:0 4px 16px rgba(0,0,0,.3)';
          var r = input.getBoundingClientRect();
          btn.style.left = Math.max(8, Math.min(r.left, window.innerWidth - 200)) + 'px';
          btn.style.top = Math.min(r.bottom + 6, window.innerHeight - 50) + 'px';
          btn.onclick = function () {
            document.querySelectorAll('input, select, textarea').forEach(function (el) {
              var k = fieldKey(el);
              if (k && addr[k]) {
                el.value = addr[k];
                el.dispatchEvent(new Event('input', { bubbles: true }));
              }
            });
            btn.textContent = '✓ Endereço preenchido';
            setTimeout(function () { btn.remove(); }, 2000);
          };
          document.body.appendChild(btn);
          setTimeout(function () { if (btn.parentNode) btn.remove(); }, 8000);
        }).catch(function () {});
      } catch (err) { /* sem preenchimento */ }
    });
  } catch (e) { /* sem autofill nesta página */ }
}

// Injeta as funções acima no mundo principal de cada página (exceto as
// internas file://, que já têm a API do Brisa). As flags de ativação vêm
// das configurações, lidas uma vez aqui no preload.
(function injectBrisa106() {
  try {
    if (typeof location !== 'undefined' && location.protocol === 'file:') return;
    var inject = function (fn, arg) {
      try {
        var src = '(' + fn.toString() + ')(' + JSON.stringify(arg === undefined ? null : arg) + ');';
        try { webFrame.executeJavaScriptInIsolatedWorld(0, [{ code: src }]); } catch (e) { /* cai para o script */ }
        var root = document.documentElement || document.head || document.body;
        if (root) {
          try {
            var el = document.createElement('script');
            el.textContent = src;
            root.appendChild(el);
            el.remove();
          } catch (e) { /* sem script */ }
        }
      } catch (e) { /* sem injeção */ }
    };
    var run = function () {
      ipcRenderer.invoke('settings-get').then(function (res) {
        var s = (res && res.ok && res.settings) || {};
        inject(brisaMouseGestures, s.mouseGestures !== false);
        inject(brisaCookieBanner, s.cookieBannerBlocker !== false);
        inject(brisaDictionaryPopup);
        inject(brisaLinkPreview);
        inject(brisaSelectionCurrency);
        inject(brisaSubtitleWatch);
        inject(brisaPipButton);
        inject(brisaPasswordGenerator);
        inject(brisaAddressAutofill);
      }).catch(function () {
        inject(brisaMouseGestures, true);
        inject(brisaCookieBanner, true);
        inject(brisaDictionaryPopup);
        inject(brisaLinkPreview);
        inject(brisaSelectionCurrency);
        inject(brisaSubtitleWatch);
        inject(brisaPipButton);
        inject(brisaPasswordGenerator);
        inject(brisaAddressAutofill);
      });
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
    else run();
  } catch (e) { /* sem injeções 1.0.6 nesta página */ }
})();
