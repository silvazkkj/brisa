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
