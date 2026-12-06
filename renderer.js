/* Barra de ferramentas do Brisa — abas, endereço, favoritos e menu. */
'use strict';

const api = window.brisaAPI;

const $ = (id) => document.getElementById(id);
const tabsEl = $('tabs');
const addressEl = $('address');

let state = { tabs: [], activeTabId: null, isPrivate: false };
let bookmarks = [];
let settings = null;
let addressFocused = false;

function activeTab() {
  return state.tabs.find((t) => t.id === state.activeTabId) || null;
}

function displayUrl(url) {
  if (!url) return '';
  if (url.startsWith('file://')) {
    if (url.includes('newtab.html')) return '';
    if (url.includes('settings.html')) return 'brisa://configuracoes';
    if (url.includes('history.html')) return 'brisa://historico';
    if (url.includes('downloads.html')) return 'brisa://downloads';
    if (url.includes('bookmarks.html')) return 'brisa://favoritos';
    if (url.includes('error.html')) return '';
    return url;
  }
  return url;
}

function render() {
  // Abas: reutiliza os elementos existentes e atualiza só o que mudou
  // (fluidez v1.0.2 — antes, cada evento recriava a faixa inteira com
  // innerHTML='', o que travava a interface a cada bloqueio de anúncio).
  renderTabs();

  // Barra de endereço e botões
  const tab = activeTab();
  if (tab && !addressFocused) {
    const shown = displayUrl(tab.url);
    if (addressEl.value !== shown) addressEl.value = shown;
  }
  $('security-icon').textContent = !tab || !tab.url ? '🌐'
    : tab.url.startsWith('https://') ? '🔒'
    : tab.url.startsWith('http://') ? '⚠️' : '🌐';
  $('security-icon').title = !tab || !tab.url ? 'Nova guia'
    : tab.url.startsWith('https://') ? 'Conexão segura (HTTPS)'
    : tab.url.startsWith('http://') ? 'Conexão NÃO segura — o modo somente-HTTPS tenta subir para HTTPS'
    : 'Página interna do Brisa';
  $('loading-spinner').classList.toggle('hidden', !(tab && tab.loading));
  $('btn-back').disabled = !(tab && tab.canGoBack);
  $('btn-forward').disabled = !(tab && tab.canGoForward);

  updateBlockedBadge();

  const isBookmarked = !!(tab && tab.url && /^https?:\/\//.test(tab.url) && bookmarks.some((b) => b.url === tab.url));
  $('btn-bookmark').textContent = isBookmarked ? '★' : '☆';
  $('btn-bookmark').classList.toggle('bookmarked', isBookmarked);
  $('btn-bookmark').disabled = !(tab && tab.url && /^https?:\/\//.test(tab.url));

  $('private-badge').classList.toggle('hidden', !state.isPrivate);
  document.title = tab ? `${tab.title} — Brisa` : 'Brisa';
}

// Elementos das abas reutilizados entre renders (chave = id da aba).
const tabEls = new Map(); // tabId -> { el, icon, title }
function renderTabs() {
  const seen = new Set();
  for (const tab of state.tabs) {
    seen.add(tab.id);
    let rec = tabEls.get(tab.id);
    if (!rec) {
      const el = document.createElement('div');
      el.setAttribute('role', 'tab');
      const icon = document.createElement('span');
      icon.className = 'tab-icon';
      const title = document.createElement('span');
      title.className = 'tab-title';
      const close = document.createElement('button');
      close.className = 'tab-close';
      close.textContent = '×';
      close.title = 'Fechar guia';
      close.addEventListener('click', (e) => { e.stopPropagation(); api.closeTab(tab.id); });
      el.append(icon, title, close);
      el.addEventListener('click', () => api.activateTab(tab.id));
      el.addEventListener('auxclick', (e) => { if (e.button === 1) api.closeTab(tab.id); });
      rec = { el, icon, title };
      tabEls.set(tab.id, rec);
    }
    rec.el.className = 'tab' + (tab.id === state.activeTabId ? ' active' : '');
    rec.el.title = tab.title + (tab.url ? '\n' + displayUrl(tab.url) : '');
    rec.icon.textContent = tab.loading ? '◌' : '🌐';
    rec.icon.classList.toggle('tab-spinner', !!tab.loading);
    const titleText = tab.title || 'Nova guia';
    if (rec.title.textContent !== titleText) rec.title.textContent = titleText;
    tabsEl.appendChild(rec.el); // mantém a ordem; mover um nó já no lugar não recria nada
  }
  for (const [id, rec] of [...tabEls]) {
    if (!seen.has(id)) { rec.el.remove(); tabEls.delete(id); }
  }
}

// Atualiza só o contador do escudo (o evento 'tab-blocked' chega a cada
// anúncio bloqueado — antes, cada um recriava a faixa de abas inteira).
function updateBlockedBadge() {
  const tab = activeTab();
  const badge = $('blocked-count');
  const count = tab ? tab.blockedCount || 0 : 0;
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.classList.toggle('hidden', count === 0);
  badge.classList.toggle('off', !!(tab && tab.adblockDisabledForSite));
  const globalOff = !!(settings && settings.adblock === false);
  const shieldBtn = $('btn-shield');
  shieldBtn.classList.toggle('off', globalOff || !!(tab && tab.adblockDisabledForSite));
  shieldBtn.title = globalOff
    ? 'Bloqueador de anúncios DESATIVADO — clique para ativar'
    : tab && tab.adblockDisabledForSite
      ? 'Bloqueador DESATIVADO neste site — clique para reativar'
      : `Bloqueador de anúncios — ${count} item(ns) bloqueado(s) nesta página`;
}

async function refreshBookmarks() {
  const res = await api.getBookmarks();
  if (res && res.ok) bookmarks = res.items;
  render();
}

async function refreshSettings() {
  const res = await api.getSettings();
  if (res && res.ok) settings = res.settings;
  // O tema (claro/escuro/personalizado) é aplicado pelo theme.js.
  render();
}

function navigateCurrent() {
  const tab = activeTab();
  if (!tab) return;
  const value = addressEl.value.trim();
  if (!value) return;
  api.navigate(tab.id, value);
  addressEl.blur();
}

// --- Eventos ---
$('new-tab-btn').addEventListener('click', () => api.newTab());

// Botões da janela (v1.0.3): minimizar/maximizar/restaurar/fechar. O ícone
// de maximizar vira "restaurar" quando a janela está maximizada.
const maximizeBtn = $('btn-maximize');
function setMaximizedIcon(maximized) {
  maximizeBtn.textContent = maximized ? '❐' : '▢';
  maximizeBtn.title = maximized ? 'Restaurar' : 'Maximizar';
  maximizeBtn.setAttribute('aria-label', maximized ? 'Restaurar' : 'Maximizar');
}
$('btn-minimize').addEventListener('click', () => api.windowMinimize());
$('btn-maximize').addEventListener('click', () => {
  // O ícone troca pelo evento 'window-maximized' (não pelo retorno do IPC:
  // maximizar/restaurar é assíncrono no sistema operacional, então o estado
  // lido logo após a chamada ainda pode ser o antigo).
  api.windowMaximizeToggle();
});
$('btn-close').addEventListener('click', () => api.windowClose());
if (api.onWindowMaximized) {
  api.onWindowMaximized((data) => { if (data) setMaximizedIcon(!!data.maximized); });
}
$('btn-back').addEventListener('click', () => { const t = activeTab(); if (t) api.goBack(t.id); });
$('btn-forward').addEventListener('click', () => { const t = activeTab(); if (t) api.goForward(t.id); });
$('btn-reload').addEventListener('click', () => { const t = activeTab(); if (t) api.reload(t.id); });
$('btn-home').addEventListener('click', () => { const t = activeTab(); if (t) api.goHome(t.id); });
$('btn-downloads').addEventListener('click', () => api.openInternal('downloads'));
$('btn-bookmark').addEventListener('click', async () => {
  const t = activeTab();
  if (!t || !t.url) return;
  await api.toggleBookmark(t.url, t.title);
  refreshBookmarks();
});
$('btn-shield').addEventListener('click', () => api.showShieldMenu());
$('btn-menu').addEventListener('click', () => api.showMainMenu());

addressEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') navigateCurrent();
  if (e.key === 'Escape') { addressEl.blur(); render(); }
});
addressEl.addEventListener('focus', () => { addressFocused = true; addressEl.select(); });
addressEl.addEventListener('blur', () => { addressFocused = false; render(); });

window.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 't') { e.preventDefault(); api.newTab(); }
  else if (mod && e.key.toLowerCase() === 'w') { e.preventDefault(); const t = activeTab(); if (t) api.closeTab(t.id); }
  else if (mod && e.key.toLowerCase() === 'l') { e.preventDefault(); addressEl.focus(); }
  else if (mod && e.key.toLowerCase() === 'r') { e.preventDefault(); const t = activeTab(); if (t) api.reload(t.id); }
  else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); $('btn-bookmark').click(); }
});

// --- Eventos vindos do processo principal ---
api.onTabsUpdate((data) => {
  state.tabs = data.tabs || [];
  state.activeTabId = data.activeTabId;
  state.isPrivate = !!data.isPrivate;
  render();
});
api.onBlocked((data) => {
  const tab = state.tabs.find((t) => t.id === data.tabId);
  if (!tab) return;
  tab.blockedCount = data.count;
  // Só o selo do escudo muda — não recria a faixa de abas (fluidez v1.0.2).
  if (tab.id === state.activeTabId) updateBlockedBadge();
});
api.onBookmarksUpdated((items) => { bookmarks = items || []; render(); });
api.onSettingsChanged((data) => {
  if (data && data.settings) { settings = data.settings; render(); }
});
api.onFocusAddress(() => addressEl.focus());

// --- Barra de tradução ---
const translateBar = $('translate-bar');
const translateText = $('translate-text');
const translateDo = $('translate-do');
const translateAlways = $('translate-always');
const translateNo = $('translate-no');
const translateOriginal = $('translate-original');
let translateLangName = '';
api.onTranslateState((data) => {
  if (!data || !data.visible) { translateBar.classList.add('hidden'); return; }
  translateBar.classList.remove('hidden');
  translateLangName = data.langName || data.lang || '';
  if (data.state === 'translating') {
    translateText.textContent = 'Traduzindo de ' + translateLangName + ' para ' + (data.targetName || 'português') + '...';
    translateDo.classList.add('hidden');
    translateAlways.classList.add('hidden');
    translateNo.classList.add('hidden');
    translateOriginal.classList.add('hidden');
    translateDo.disabled = true;
  } else if (data.state === 'translated') {
    translateText.textContent = 'Página traduzida de ' + translateLangName + ' para ' + (data.targetName || 'português') + '.';
    translateDo.classList.add('hidden');
    translateAlways.classList.add('hidden');
    translateNo.classList.add('hidden');
    translateOriginal.classList.remove('hidden');
    translateDo.disabled = false;
  } else if (data.state === 'error') {
    translateText.textContent = data.error || 'Não foi possível traduzir esta página.';
    translateDo.classList.remove('hidden');
    translateAlways.classList.add('hidden');
    translateNo.classList.remove('hidden');
    translateOriginal.classList.add('hidden');
    translateDo.disabled = false;
  } else {
    translateText.textContent = 'Traduzir esta página de ' + translateLangName + ' para ' + (data.targetName || 'português') + '?';
    translateDo.classList.remove('hidden');
    translateAlways.classList.remove('hidden');
    translateAlways.textContent = 'Sempre traduzir ' + translateLangName;
    translateNo.classList.remove('hidden');
    translateOriginal.classList.add('hidden');
    translateDo.disabled = false;
  }
});
translateDo.addEventListener('click', () => api.translateAction('translate'));
translateAlways.addEventListener('click', () => api.translateAction('always'));
translateNo.addEventListener('click', () => api.translateAction('dismiss'));
translateOriginal.addEventListener('click', () => api.translateAction('original'));

// --- Aviso de atualização ---
const updateBar = $('update-bar');
const updateText = $('update-text');
const updateDownload = $('update-download');
const updateInstall = $('update-install');
const updateLater = $('update-later');
function handleUpdateState(data) {
  if (!data || !data.visible) { updateBar.classList.add('hidden'); return; }
  updateBar.classList.remove('hidden');
  // Selo de atualização no botão de menu (v1.0.4, como o Chrome): quando a
  // atualização está baixada e pronta, o selo fica até o reinício — mesmo
  // que o usuário dispense o aviso (o menu continua com "Reiniciar para
  // atualizar"). O selo só some ao reiniciar (atualização instalada) ou
  // quando não há atualização pendente.
  if (data.state === 'downloaded') {
    $('btn-menu').classList.add('update-ready');
    $('btn-menu').title = 'Atualização ' + data.version + ' pronta — reinicie para atualizar';
  }
  if (data.state === 'downloaded') {
    updateText.textContent = 'Atualização ' + data.version + ' baixada — reinicie o navegador para instalar.';
    updateDownload.classList.add('hidden');
    updateInstall.classList.remove('hidden');
  } else if (data.state === 'downloading') {
    updateText.textContent = 'Nova versão ' + data.version + ' disponível — baixando em segundo plano...';
    updateDownload.classList.add('hidden');
    updateInstall.classList.add('hidden');
  } else {
    updateText.textContent = 'Nova versão ' + data.version + ' disponível' + (data.name ? ' — ' + data.name : '') + '.';
    updateDownload.classList.remove('hidden');
    updateInstall.classList.add('hidden');
  }
}
api.onUpdateState(handleUpdateState);
updateDownload.addEventListener('click', () => api.updateAction('download'));
updateInstall.addEventListener('click', () => api.updateAction('install'));
updateLater.addEventListener('click', () => api.updateAction('dismiss'));

// --- Inicialização ---
(async () => {
  await refreshSettings();
  await refreshBookmarks();
  api.tabsList();
  // Estado atual da atualização (v1.0.4): se uma atualização já foi
  // baixada antes desta janela abrir, mostra o aviso e o selo do menu.
  try {
    const us = await api.getUpdateState();
    if (us && us.update) handleUpdateState(us.update);
  } catch { /* sem estado de atualização */ }
  // Estado inicial do botão maximizar/restaurar.
  try {
    const st = await api.windowGetState();
    if (st && typeof st.maximized === 'boolean') setMaximizedIcon(st.maximized);
  } catch { /* mantém o ícone padrão (maximizar) */ }
})();
