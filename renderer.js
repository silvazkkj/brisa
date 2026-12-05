/* Barra de ferramentas do Navegador — abas, endereço, favoritos e menu. */
'use strict';

const api = window.navegadorAPI;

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
    if (url.includes('settings.html')) return 'navegador://configuracoes';
    if (url.includes('history.html')) return 'navegador://historico';
    if (url.includes('downloads.html')) return 'navegador://downloads';
    if (url.includes('bookmarks.html')) return 'navegador://favoritos';
    if (url.includes('error.html')) return '';
    return url;
  }
  return url;
}

function render() {
  // Abas
  tabsEl.innerHTML = '';
  for (const tab of state.tabs) {
    const el = document.createElement('div');
    el.className = 'tab' + (tab.id === state.activeTabId ? ' active' : '');
    el.setAttribute('role', 'tab');
    el.title = tab.title + (tab.url ? '\n' + displayUrl(tab.url) : '');
    const icon = document.createElement('span');
    icon.className = 'tab-icon';
    icon.textContent = tab.loading ? '◌' : '🌐';
    if (tab.loading) icon.classList.add('tab-spinner');
    const title = document.createElement('span');
    title.className = 'tab-title';
    title.textContent = tab.title || 'Nova guia';
    const close = document.createElement('button');
    close.className = 'tab-close';
    close.textContent = '×';
    close.title = 'Fechar guia';
    close.addEventListener('click', (e) => { e.stopPropagation(); api.closeTab(tab.id); });
    el.append(icon, title, close);
    el.addEventListener('click', () => api.activateTab(tab.id));
    el.addEventListener('auxclick', (e) => { if (e.button === 1) api.closeTab(tab.id); });
    tabsEl.appendChild(el);
  }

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
    : 'Página interna do Navegador';
  $('loading-spinner').classList.toggle('hidden', !(tab && tab.loading));
  $('btn-back').disabled = !(tab && tab.canGoBack);
  $('btn-forward').disabled = !(tab && tab.canGoForward);

  const badge = $('blocked-count');
  const count = tab ? tab.blockedCount || 0 : 0;
  badge.textContent = count > 99 ? '99+' : String(count);
  badge.classList.toggle('hidden', count === 0);
  badge.classList.toggle('off', !!(tab && tab.adblockDisabledForSite));
  $('btn-shield').title = tab && tab.adblockDisabledForSite
    ? 'Bloqueador DESATIVADO neste site — clique para reativar'
    : `Bloqueador de anúncios — ${count} item(ns) bloqueado(s) nesta página`;

  const isBookmarked = !!(tab && tab.url && /^https?:\/\//.test(tab.url) && bookmarks.some((b) => b.url === tab.url));
  $('btn-bookmark').textContent = isBookmarked ? '★' : '☆';
  $('btn-bookmark').classList.toggle('bookmarked', isBookmarked);
  $('btn-bookmark').disabled = !(tab && tab.url && /^https?:\/\//.test(tab.url));

  $('private-badge').classList.toggle('hidden', !state.isPrivate);
  document.title = tab ? `${tab.title} — Navegador` : 'Navegador';
}

async function refreshBookmarks() {
  const res = await api.getBookmarks();
  if (res && res.ok) bookmarks = res.items;
  render();
}

async function refreshSettings() {
  const res = await api.getSettings();
  if (res && res.ok) {
    settings = res.settings;
    document.body.classList.toggle('light', settings.theme === 'light');
  }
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
  if (tab) { tab.blockedCount = data.count; render(); }
});
api.onBookmarksUpdated((items) => { bookmarks = items || []; render(); });
api.onFocusAddress(() => addressEl.focus());

// --- Inicialização ---
(async () => {
  await refreshSettings();
  await refreshBookmarks();
  api.tabsList();
})();
