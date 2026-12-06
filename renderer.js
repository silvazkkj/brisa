/* Barra de ferramentas do Brisa — abas, endereço, favoritos e menu. */
'use strict';

const api = window.brisaAPI;

const $ = (id) => document.getElementById(id);
const tabsEl = $('tabs');
const addressEl = $('address');

let state = { tabs: [], activeTabId: null, isPrivate: false, groups: [], profile: null };
let bookmarks = [];
let settings = null;
let addressFocused = false;

const GROUP_COLORS = ['#7c5cff', '#0891b2', '#34a853', '#f59e0b', '#ef4444', '#ec4899', '#64748b'];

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
    if (url.includes('reader.html')) return 'brisa://leitura';
    if (url.includes('qr.html')) return 'brisa://qr';
    if (url.includes('import.html')) return 'brisa://importar';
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

  // Modo de leitura (v1.0.5): o botão 📖 só aparece quando a página ativa
  // foi detectada como artigo/notícia.
  $('btn-reader').classList.toggle('hidden', !(tab && tab.readable));

  // Perfil ativo (v1.0.5): avatar + cor do perfil no botão.
  const profileBtn = $('btn-profile');
  if (state.profile) {
    profileBtn.textContent = state.profile.avatar || '👤';
    profileBtn.style.background = state.profile.color || '';
    profileBtn.title = 'Perfil: ' + state.profile.name + ' — clique para trocar de perfil';
  }
}

// Elementos das abas reutilizados entre renders (chave = id da aba).
const tabEls = new Map(); // tabId -> { el, icon, title }
const groupEls = new Map(); // groupId -> { el, nameEl, countEl }
function tabElFor(tab) {
  let rec = tabEls.get(tab.id);
  if (rec) return rec;
  const el = document.createElement('div');
  el.setAttribute('role', 'tab');
  el.draggable = true;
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
  el.addEventListener('contextmenu', (e) => { e.preventDefault(); showTabMenu(tab, e.clientX, e.clientY); });
  el.addEventListener('dragstart', (e) => {
    e.dataTransfer.setData('text/brisa-tab', String(tab.id));
    e.dataTransfer.effectAllowed = 'move';
    el.classList.add('dragging');
  });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; });
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    const draggedId = Number(e.dataTransfer.getData('text/brisa-tab') || '0');
    if (draggedId && draggedId !== tab.id) api.tabGroupMove(draggedId, el.dataset.groupId || null);
  });
  rec = { el, icon, title };
  tabEls.set(tab.id, rec);
  return rec;
}

function groupChipFor(group) {
  let rec = groupEls.get(group.id);
  if (rec) return rec;
  const el = document.createElement('div');
  el.className = 'group-chip';
  el.title = 'Grupo — clique para recolher/expandir • duplo clique no nome para renomear';
  const dot = document.createElement('span');
  dot.className = 'group-dot';
  dot.title = 'Cor do grupo — clique para trocar';
  const arrow = document.createElement('span');
  arrow.className = 'group-arrow';
  const nameEl = document.createElement('span');
  nameEl.className = 'group-name';
  const countEl = document.createElement('span');
  countEl.className = 'group-count';
  const close = document.createElement('button');
  close.className = 'group-close';
  close.textContent = '×';
  close.title = 'Fechar todas as abas do grupo';
  el.append(dot, arrow, nameEl, countEl, close);
  dot.addEventListener('click', (e) => {
    e.stopPropagation();
    const idx = GROUP_COLORS.indexOf(el.dataset.color || '');
    api.tabGroupColor(group.id, GROUP_COLORS[(idx + 1) % GROUP_COLORS.length]);
  });
  nameEl.addEventListener('dblclick', (e) => {
    e.stopPropagation();
    const name = window.prompt('Nome do grupo:', nameEl.textContent);
    if (name !== null && name.trim()) api.tabGroupRename(group.id, name.trim());
  });
  close.addEventListener('click', (e) => {
    e.stopPropagation();
    api.tabGroupCloseAll(group.id);
  });
  el.addEventListener('click', () => api.tabGroupToggle(group.id));
  el.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('drag-over'); });
  el.addEventListener('dragleave', () => el.classList.remove('drag-over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    el.classList.remove('drag-over');
    const draggedId = Number(e.dataTransfer.getData('text/brisa-tab') || '0');
    if (draggedId) api.tabGroupMove(draggedId, group.id);
  });
  rec = { el, nameEl, countEl, arrow };
  groupEls.set(group.id, rec);
  return rec;
}

function renderTabs() {
  const seenTabs = new Set();
  const seenGroups = new Set();
  const groupById = new Map((state.groups || []).map((g) => [g.id, g]));
  const tabsByGroup = new Map();
  const ungrouped = [];
  for (const tab of state.tabs) {
    seenTabs.add(tab.id);
    if (tab.groupId && groupById.has(tab.groupId)) {
      if (!tabsByGroup.has(tab.groupId)) tabsByGroup.set(tab.groupId, []);
      tabsByGroup.get(tab.groupId).push(tab);
    } else {
      ungrouped.push(tab);
    }
  }
  // Ordem na faixa: grupos (na ordem salva), cada um com suas abas, e por
  // fim as abas sem grupo. Abas de grupo recolhido ficam ocultas.
  const ordered = [];
  for (const group of state.groups || []) {
    seenGroups.add(group.id);
    ordered.push({ kind: 'group', group });
    for (const tab of tabsByGroup.get(group.id) || []) ordered.push({ kind: 'tab', tab, group });
  }
  for (const tab of ungrouped) ordered.push({ kind: 'tab', tab, group: null });

  for (const item of ordered) {
    if (item.kind === 'group') {
      const g = item.group;
      const rec = groupChipFor(g);
      rec.el.style.background = g.color;
      rec.el.dataset.color = g.color;
      rec.arrow.textContent = g.collapsed ? '▸' : '▾';
      if (rec.nameEl.textContent !== g.name) rec.nameEl.textContent = g.name;
      const count = (tabsByGroup.get(g.id) || []).length;
      rec.countEl.textContent = count > 0 ? `(${count})` : '';
      tabsEl.appendChild(rec.el);
    } else {
      const tab = item.tab;
      const rec = tabElFor(tab);
      rec.el.className = 'tab' + (tab.id === state.activeTabId ? ' active' : '') + (item.group ? ' in-group' : '');
      rec.el.dataset.groupId = tab.groupId || '';
      rec.el.style.borderLeftColor = item.group ? item.group.color : '';
      rec.el.style.display = item.group && item.group.collapsed ? 'none' : '';
      rec.el.title = tab.title + (tab.url ? '\n' + displayUrl(tab.url) : '') + (item.group ? '\nGrupo: ' + item.group.name + ' (botão direito para opções)' : '');
      rec.icon.textContent = tab.loading ? '◌' : '🌐';
      rec.icon.classList.toggle('tab-spinner', !!tab.loading);
      const titleText = tab.title || 'Nova guia';
      if (rec.title.textContent !== titleText) rec.title.textContent = titleText;
      tabsEl.appendChild(rec.el); // mantém a ordem; mover um nó já no lugar não recria nada
    }
  }
  for (const [id, rec] of [...tabEls]) {
    if (!seenTabs.has(id)) { rec.el.remove(); tabEls.delete(id); }
  }
  for (const [id, rec] of [...groupEls]) {
    if (!seenGroups.has(id)) { rec.el.remove(); groupEls.delete(id); }
  }
}

// Menu de contexto da aba (grupos de abas, v1.0.5).
const tabMenuEl = $('tab-menu');
function hideTabMenu() { tabMenuEl.classList.add('hidden'); }
function showTabMenu(tab, x, y) {
  tabMenuEl.innerHTML = '';
  const addBtn = (label, fn) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', () => { hideTabMenu(); fn(); });
    tabMenuEl.appendChild(b);
  };
  const addTitle = (label) => {
    const t = document.createElement('div');
    t.className = 'menu-title';
    t.textContent = label;
    tabMenuEl.appendChild(t);
  };
  const addSep = () => {
    const s = document.createElement('div');
    s.className = 'menu-sep';
    tabMenuEl.appendChild(s);
  };
  addTitle('Guia');
  addBtn('＋ Novo grupo com esta aba', () => {
    const name = window.prompt('Nome do novo grupo:', 'Novo grupo');
    if (name !== null) api.tabGroupCreate(name.trim() || 'Novo grupo', undefined, tab.id);
  });
  const groups = state.groups || [];
  if (groups.length > 0) {
    addSep();
    addTitle('Mover para o grupo');
    for (const g of groups) {
      if (g.id === tab.groupId) continue;
      addBtn('● ' + g.name, () => api.tabGroupMove(tab.id, g.id));
    }
  }
  if (tab.groupId) {
    const g = groups.find((x) => x.id === tab.groupId);
    addSep();
    addBtn('Remover do grupo' + (g ? ' "' + g.name + '"' : ''), () => api.tabGroupMove(tab.id, null));
    addBtn('Fechar todas as abas do grupo', () => api.tabGroupCloseAll(tab.groupId));
  }
  tabMenuEl.classList.remove('hidden');
  const menuW = 240;
  const menuH = tabMenuEl.offsetHeight || 200;
  tabMenuEl.style.left = Math.min(x, window.innerWidth - menuW - 8) + 'px';
  tabMenuEl.style.top = Math.min(y, window.innerHeight - menuH - 8) + 'px';
}
document.addEventListener('click', (e) => {
  if (!tabMenuEl.classList.contains('hidden') && !tabMenuEl.contains(e.target)) hideTabMenu();
});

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

// Modo de leitura (v1.0.5): abre a versão só-texto da página ativa.
$('btn-reader').addEventListener('click', () => api.readerOpen());
// Perfis (v1.0.5): menu com os perfis, criar e gerenciar.
$('btn-profile').addEventListener('click', () => api.showProfileMenu());
// Soltar uma aba no espaço vazio da faixa tira ela do grupo.
tabsEl.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; });
tabsEl.addEventListener('drop', (e) => {
  if (e.target.closest('.tab, .group-chip')) return;
  e.preventDefault();
  const draggedId = Number(e.dataTransfer.getData('text/brisa-tab') || '0');
  if (draggedId) api.tabGroupMove(draggedId, null);
});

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
  state.groups = data.groups || [];
  if (data.profile) state.profile = data.profile;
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

// --- Barra de senha (v1.0.5) ---
const passwordBar = $('password-bar');
const passwordText = $('password-text');
let pendingOffer = null;
if (api.onPasswordOffer) {
  api.onPasswordOffer((data) => {
    if (!data || !data.origin) return;
    pendingOffer = data;
    passwordText.textContent = (data.update ? 'Atualizar a senha salva de ' : 'Salvar a senha de ')
      + data.username + ' em ' + data.origin + '? As senhas ficam só neste PC, criptografadas.';
    passwordBar.classList.remove('hidden');
  });
}
$('password-save').addEventListener('click', async () => {
  if (!pendingOffer) return;
  await api.passwordsSave({ origin: pendingOffer.origin, username: pendingOffer.username, password: pendingOffer.password });
  pendingOffer = null;
  passwordBar.classList.add('hidden');
});
$('password-never').addEventListener('click', async () => {
  if (pendingOffer) await api.passwordNever(pendingOffer.origin);
  pendingOffer = null;
  passwordBar.classList.add('hidden');
});
$('password-no').addEventListener('click', () => {
  pendingOffer = null;
  passwordBar.classList.add('hidden');
});

// --- Economia de bateria (v1.0.5, item 9b) ---
// A barra de ferramentas lê o estado da bateria e avisa o processo
// principal; o processo principal decide o modo econômico e devolve o
// estado para a interface (reduzir animações).
if (api.onBatterySaver) {
  api.onBatterySaver((data) => {
    document.body.classList.toggle('battery-saver', !!(data && data.active));
  });
}
if (navigator.getBattery) {
  navigator.getBattery().then((battery) => {
    const report = () => { if (api.batteryReport) api.batteryReport(!battery.charging); };
    report();
    battery.addEventListener('chargingchange', report);
  }).catch(() => { /* sem API de bateria */ });
}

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
