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

// --- Barra limpa (v1.0.6) ---
// Só o essencial aparece na barra por padrão (voltar, avançar, recarregar,
// início, endereço, escudo e menu ☰). Os botões abaixo ficam escondidos
// salvo quando o usuário os liga em Configurações → "Barra de ferramentas"
// (settings.toolbarButtons, persiste em settings.json). Os botões
// contextuais da barra de endereço (modo de leitura, baixar vídeo, PiP)
// NÃO entram aqui: eles só aparecem dentro do endereço quando há artigo
// ou vídeo na página, como no Chrome.
const TOOLBAR_BUTTONS = {
  sidebar: 'btn-sidebar', dark: 'btn-dark', vpn: 'btn-vpn', workspace: 'btn-workspace',
  focus: 'btn-focus', split: 'btn-split', panic: 'btn-panic', mic: 'btn-mic',
  bookmark: 'btn-bookmark', downloads: 'btn-downloads', profile: 'btn-profile',
  tts: 'btn-tts', reading: 'btn-reading', notes: 'btn-notes', share: 'btn-share',
};
function applyToolbarButtons() {
  const shown = (settings && settings.toolbarButtons) || {};
  for (const [key, id] of Object.entries(TOOLBAR_BUTTONS)) {
    const el = $(id);
    if (el) el.classList.toggle('hidden', !shown[key]);
  }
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

// ============================================================================
// v1.0.6 — barra de ferramentas: sidebar, modo escuro, VPN, workspaces,
// foco, tela dividida, pânico, voz, mídia, PiP, TTS, lista de leitura,
// notas, compartilhar, selo de segurança, omnibox, busca na página,
// atalhos personalizáveis e sons de tema.
// ============================================================================

let customShortcuts = {}; // actionId -> combo (efetivo)
let lastNotesUrl = null;
let userInteracted = false;
let audioCtx = null;
let focusPollTimer = null;
let lastTabCount = 0;

function toast(msg) {
  let el = document.getElementById('brisa-toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'brisa-toast';
    el.style.cssText = 'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);background:#111;color:#fff;padding:10px 16px;border-radius:8px;font:13px system-ui,sans-serif;z-index:9999;box-shadow:0 6px 24px rgba(0,0,0,.35);max-width:80vw';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { el.style.display = 'none'; }, 3500);
}
document.addEventListener('pointerdown', () => { userInteracted = true; }, { once: true });
document.addEventListener('keydown', () => { userInteracted = true; }, { once: true });

// Sons de tema (lote 10): tons curtos gerados por WebAudio, sem arquivos
// externos. Só tocam depois de o usuário interagir (política de autoplay)
// e quando a opção está ligada.
function playThemeTone(kind) {
  if (!settings || !settings.themeSounds || !userInteracted) return;
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const freq = kind === 'newtab' ? 660 : kind === 'activate' ? 520 : 440;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.12);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + 0.13);
  } catch (e) { /* sem som */ }
}

function hideAllPanels() {
  for (const id of ['media-panel', 'notes-panel', 'share-menu', 'workspace-menu', 'security-dialog', 'omnibox-suggest']) {
    const el = $(id);
    if (el) el.classList.add('hidden');
  }
}
document.addEventListener('click', (e) => {
  if (!e.target.closest('#media-panel,#notes-panel,#share-menu,#workspace-menu,#security-dialog,#omnibox-suggest,#btn-media,#btn-notes,#btn-share,#btn-workspace,#security-icon,#address-wrap')) hideAllPanels();
});

// --- Barra lateral / modo escuro / VPN ---
$('btn-sidebar').addEventListener('click', async () => {
  const res = await api.sidebarToggle();
  if (res && res.ok) $('btn-sidebar').classList.toggle('active', res.enabled);
});
$('btn-dark').addEventListener('click', async () => {
  const res = await api.darkmodeToggle();
  if (res && res.ok) {
    $('btn-dark').classList.toggle('active', res.enabled);
    toast(res.enabled ? 'Modo escuro forçado ligado para este site.' : 'Modo escuro forçado desligado.');
  }
});
async function refreshVpnButton() {
  try {
    const res = await api.vpnStatus();
    const btn = $('btn-vpn');
    if (!res || !res.ok) return;
    btn.classList.toggle('connected', res.status === 'connected');
    btn.classList.toggle('off', res.status !== 'connected');
    btn.title = res.status === 'connected'
      ? 'VPN conectada — ' + (res.current ? res.current.name : '')
      : 'VPN: ' + (res.message || 'nenhuma VPN configurada');
  } catch (e) { /* sem status de VPN */ }
}
$('btn-vpn').addEventListener('click', () => api.openInternal('settings'));

// --- Workspaces (lote 5) ---
$('btn-workspace').addEventListener('click', async () => {
  const menu = $('workspace-menu');
  if (!menu.classList.contains('hidden')) { menu.classList.add('hidden'); return; }
  hideAllPanels();
  const res = await api.workspacesList();
  menu.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'panel-title';
  title.textContent = '💼 Workspaces';
  menu.appendChild(title);
  if (res && res.ok) {
    for (const w of res.workspaces || []) {
      const b = document.createElement('button');
      b.className = 'panel-item';
      b.textContent = (w.id === res.activeId ? '● ' : '○ ') + w.name + ' (' + (w.tabs ? w.tabs.length : 0) + ' abas)';
      b.addEventListener('click', async () => {
        await api.workspacesSwitch(w.id);
        menu.classList.add('hidden');
        toast('Workspace "' + w.name + '" ativo.');
      });
      menu.appendChild(b);
    }
  }
  const add = document.createElement('button');
  add.className = 'panel-item';
  add.textContent = '＋ Criar workspace...';
  add.addEventListener('click', async () => {
    const name = window.prompt('Nome do workspace:', 'Trabalho');
    if (name && name.trim()) {
      await api.workspacesCreate(name.trim());
      menu.classList.add('hidden');
      $('btn-workspace').click();
    }
  });
  menu.appendChild(add);
  menu.classList.remove('hidden');
});

// --- Modo de foco (lote 5) ---
$('btn-focus').addEventListener('click', async () => {
  const res = await api.focusStatus();
  if (!res || !res.ok) return;
  if (res.status && res.status.active) {
    if (window.confirm('Encerrar o modo de foco? Os sites bloqueados voltam a abrir.')) {
      await api.focusStop();
      $('btn-focus').textContent = '🍅';
      $('btn-focus').classList.remove('active');
      if (focusPollTimer) { clearInterval(focusPollTimer); focusPollTimer = null; }
    }
  } else {
    const r = await api.focusStart();
    if (r && r.ok) {
      $('btn-focus').classList.add('active');
      toast('Modo de foco ligado: ' + (r.status ? r.status.focusMinutes : 25) + ' min — redes sociais e vídeos bloqueados.');
      startFocusPoll();
    } else {
      toast((r && r.error) || 'Não foi possível ligar o modo de foco.');
    }
  }
});
function startFocusPoll() {
  if (focusPollTimer) clearInterval(focusPollTimer);
  focusPollTimer = setInterval(async () => {
    try {
      const res = await api.focusStatus();
      if (!res || !res.ok || !res.status || !res.status.active) {
        $('btn-focus').textContent = '🍅';
        $('btn-focus').classList.remove('active');
        clearInterval(focusPollTimer);
        focusPollTimer = null;
        return;
      }
      const s = res.status;
      const mm = String(Math.floor(s.remainingSeconds / 60)).padStart(2, '0');
      const ss = String(s.remainingSeconds % 60).padStart(2, '0');
      $('btn-focus').textContent = (s.phase === 'break' ? '☕ ' : '🍅 ') + mm + ':' + ss;
    } catch (e) { /* sem foco */ }
  }, 1000);
}
if (api.onFocusTransition) {
  api.onFocusTransition((data) => {
    if (data && data.transition === 'focus-done') toast('Tempo de foco terminado! Hora da pausa. ☕');
    if (data && data.transition === 'break-done') toast('Pausa terminada — de volta ao foco! 🍅');
  });
}

// --- Tela dividida e botão de pânico (lote 7) ---
$('btn-split').addEventListener('click', async () => {
  const res = await api.splitToggle();
  if (res && res.ok) {
    $('btn-split').classList.toggle('active', res.split);
    toast(res.split ? 'Tela dividida: duas abas lado a lado.' : 'Divisão encerrada.');
  }
});
$('btn-panic').addEventListener('click', async () => {
  const res = await api.panicToggle();
  if (res && res.ok) {
    document.body.classList.toggle('panic', res.active);
    if (res.active) toast('Abas escondidas. Toque de novo no 🚨 (ou Ctrl+Shift+P) para restaurar.');
  }
});
if (api.onPanicState) {
  api.onPanicState((data) => document.body.classList.toggle('panic', !!(data && data.active)));
}

// --- Comandos de voz (lote 6) — Web Speech API, nada é gravado nem enviado ---
$('btn-mic').addEventListener('click', () => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { toast('Reconhecimento de voz indisponível neste sistema.'); return; }
  try {
    const rec = new SR();
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    $('btn-mic').textContent = '🔴';
    $('btn-mic').title = 'Ouvindo... diga “Brisa, abre o YouTube”';
    rec.onresult = async (ev) => {
      const heard = String((ev.results[0] && ev.results[0][0] && ev.results[0][0].transcript) || '').trim();
      $('btn-mic').textContent = '🎤';
      $('btn-mic').title = 'Comandos de voz — diga “Brisa, abre o YouTube”';
      if (!heard) return;
      let cmd = heard.toLowerCase().replace(/^brisa[,\s]*/i, '').trim();
      if (!cmd) { toast('Ouvi: "' + heard + '" — tente “Brisa, abre o YouTube”.'); return; }
      if (/^nova aba/.test(cmd)) { api.newTab(); return; }
      if (/^(fecha|fechar) (a )?aba/.test(cmd)) { const t = activeTab(); if (t) api.closeTab(t.id); return; }
      if (/^(pesquisa|pesquisar|busca|buscar)\s+/.test(cmd)) {
        const q = cmd.replace(/^(pesquisa|pesquisar|busca|buscar)\s+/, '');
        const t = activeTab();
        if (t) api.navigate(t.id, 'https://www.google.com/search?q=' + encodeURIComponent(q));
        return;
      }
      if (/^(abre|abrir|vai para|ir para)\s+/.test(cmd)) {
        const site = cmd.replace(/^(abre|abrir|vai para|ir para)\s+/, '').trim();
        const t = activeTab();
        if (t) api.navigate(t.id, site);
        return;
      }
      toast('Comando não entendido: "' + heard + '". Tente “Brisa, abre o YouTube”, “Brisa, nova aba” ou “Brisa, pesquisa gatos”.');
    };
    rec.onerror = () => {
      $('btn-mic').textContent = '🎤';
      toast('Não consegui ouvir — verifique a permissão do microfone.');
    };
    rec.onend = () => { $('btn-mic').textContent = '🎤'; };
    rec.start();
  } catch (e) {
    $('btn-mic').textContent = '🎤';
    toast('Reconhecimento de voz indisponível neste sistema.');
  }
});

// --- Download de vídeo (lote 2) — só mídia direta ---
$('btn-media').addEventListener('click', async () => {
  const panel = $('media-panel');
  if (!panel.classList.contains('hidden')) { panel.classList.add('hidden'); return; }
  hideAllPanels();
  panel.innerHTML = '<div class="panel-title">⬇️ Vídeos e áudios desta página</div><div class="panel-note">Carregando...</div>';
  panel.classList.remove('hidden');
  const res = await api.mediaList();
  panel.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'panel-title';
  title.textContent = '⬇️ Vídeos e áudios desta página';
  panel.appendChild(title);
  if (!res || !res.ok) {
    const note = document.createElement('div');
    note.className = 'panel-note';
    note.textContent = (res && res.error) || 'Nenhuma mídia encontrada.';
    panel.appendChild(note);
    return;
  }
  if (!res.items || res.items.length === 0) {
    const note = document.createElement('div');
    note.className = 'panel-note';
    note.textContent = 'Nenhum vídeo ou áudio direto nesta página. Streams protegidos/segmentados (ex.: YouTube) não podem ser baixados como arquivo.';
    panel.appendChild(note);
    return;
  }
  for (const item of res.items) {
    const row = document.createElement('div');
    row.className = 'panel-row';
    const label = document.createElement('span');
    label.textContent = (item.kind === 'audio' ? '🎵 ' : '🎬 ') + (item.label || item.src).slice(0, 60);
    label.title = item.src;
    row.appendChild(label);
    if (item.downloadable) {
      const b = document.createElement('button');
      b.className = 'bar-btn primary';
      b.textContent = 'Baixar';
      b.addEventListener('click', async () => {
        const r = await api.mediaDownload(item.src, item.fileName);
        toast(r && r.ok ? 'Download iniciado.' : (r && r.error) || 'Não foi possível baixar.');
        panel.classList.add('hidden');
      });
      row.appendChild(b);
    } else {
      const note = document.createElement('span');
      note.className = 'panel-note';
      note.textContent = item.reason || 'Não dá para baixar este vídeo (stream protegido).';
      row.appendChild(note);
    }
    panel.appendChild(row);
  }
});

// --- Vídeo flutuante / PiP (lote 2) ---
$('btn-pip').addEventListener('click', async () => {
  const res = await api.pipToggle();
  if (res && res.ok) toast(res.active ? 'Vídeo flutuante ativo — assista enquanto navega em outra aba.' : 'Vídeo flutuante fechado.');
  else toast((res && res.error) || 'Nenhum vídeo tocando nesta página.');
});

// --- Ler em voz alta (lote 2) ---
$('btn-tts').addEventListener('click', () => {
  $('tts-bar').classList.toggle('hidden');
});
$('tts-play').addEventListener('click', async () => {
  const rate = parseFloat($('tts-rate').value || '1');
  const res = await api.ttsSpeak(rate);
  if (res && res.ok) toast('Lendo a página em voz alta (' + (res.chars || 0) + ' caracteres).');
  else toast((res && res.error) || 'Não foi possível ler esta página.');
});
$('tts-pause').addEventListener('click', () => api.ttsPause());
$('tts-stop').addEventListener('click', () => api.ttsStop());
$('tts-rate').addEventListener('change', async () => {
  await api.ttsStop();
  $('tts-play').click();
});

// --- Lista de leitura (lote 3) ---
$('btn-reading').addEventListener('click', async () => {
  const tab = activeTab();
  if (!tab || !/^https?:\/\//.test(tab.url || '')) { api.openInternal('readingList'); return; }
  const res = await api.readingListToggle(tab.url, tab.title);
  if (res && res.ok) {
    $('btn-reading').classList.toggle('active', res.saved);
    toast(res.saved ? 'Página salva na lista de leitura. 📖' : 'Página removida da lista de leitura.');
  }
});

// --- Notas por site (lote 4) ---
$('btn-notes').addEventListener('click', async () => {
  const panel = $('notes-panel');
  const tab = activeTab();
  if (!tab || !/^https?:\/\//.test(tab.url || '')) { api.openInternal('notes'); return; }
  if (!panel.classList.contains('hidden')) { panel.classList.add('hidden'); return; }
  hideAllPanels();
  const res = await api.notesGet(tab.url);
  $('notes-text').value = (res && res.ok && res.note) ? res.note.text : '';
  panel.classList.remove('hidden');
  $('notes-text').focus();
});
$('notes-save').addEventListener('click', async () => {
  const tab = activeTab();
  if (!tab) return;
  const text = $('notes-text').value.trim();
  if (!text) { toast('Escreva algo antes de salvar.'); return; }
  await api.notesSet(tab.url, tab.title, text);
  $('notes-panel').classList.add('hidden');
  updateNotesDot();
  toast('Nota salva neste site. 📝');
});
$('notes-delete').addEventListener('click', async () => {
  const tab = activeTab();
  if (!tab) return;
  await api.notesDelete(tab.url);
  $('notes-text').value = '';
  $('notes-panel').classList.add('hidden');
  updateNotesDot();
  toast('Nota excluída.');
});
$('notes-all').addEventListener('click', () => { $('notes-panel').classList.add('hidden'); api.openInternal('notes'); });
async function updateNotesDot() {
  const tab = activeTab();
  const dot = $('notes-dot');
  if (!tab || !/^https?:\/\//.test(tab.url || '')) { dot.classList.add('hidden'); return; }
  if (lastNotesUrl === tab.url) return;
  lastNotesUrl = tab.url;
  try {
    const res = await api.notesHas(tab.url);
    dot.classList.toggle('hidden', !(res && res.ok && res.has));
  } catch (e) { /* sem indicador */ }
}

// --- Compartilhar (lote 6) ---
$('btn-share').addEventListener('click', () => {
  const menu = $('share-menu');
  if (!menu.classList.contains('hidden')) { menu.classList.add('hidden'); return; }
  hideAllPanels();
  menu.classList.remove('hidden');
});
$('share-wa').addEventListener('click', async () => {
  $('share-menu').classList.add('hidden');
  await api.shareWhatsapp();
});
$('share-ig').addEventListener('click', async () => {
  $('share-menu').classList.add('hidden');
  await api.shareCopyLink();
  toast('O Instagram não aceita compartilhar por link direto — o link foi copiado. Cole no app do Instagram.');
});
$('share-copy').addEventListener('click', async () => {
  $('share-menu').classList.add('hidden');
  const res = await api.shareCopyLink();
  toast(res && res.ok ? 'Link copiado.' : 'Não foi possível copiar.');
});

// --- Selo de segurança (lote 7) ---
$('security-icon').addEventListener('click', async () => {
  const dialog = $('security-dialog');
  if (!dialog.classList.contains('hidden')) { dialog.classList.add('hidden'); return; }
  hideAllPanels();
  dialog.innerHTML = '<div class="panel-title">🔒 Segurança do site</div><div class="panel-note">Verificando...</div>';
  dialog.classList.remove('hidden');
  const res = await api.siteSecurity();
  dialog.innerHTML = '';
  const title = document.createElement('div');
  title.className = 'panel-title';
  title.textContent = '🔒 Segurança do site';
  dialog.appendChild(title);
  if (!res || !res.ok) {
    const note = document.createElement('div');
    note.className = 'panel-note';
    note.textContent = 'Sem informações sobre esta página.';
    dialog.appendChild(note);
    return;
  }
  const badge = document.createElement('div');
  badge.className = 'panel-row';
  badge.textContent = res.security.verdict === 'seguro' ? '🟢 Seguro'
    : res.security.verdict === 'perigoso' ? '🔴 Perigoso'
    : res.security.verdict === 'atencao' ? '🟡 Atenção' : '⚪ Sem informações';
  dialog.appendChild(badge);
  const note = document.createElement('div');
  note.className = 'panel-note';
  note.textContent = res.security.label + '\n' + res.url;
  dialog.appendChild(note);
});

// --- Alerta de mineração (lote 6) ---
if (api.onMinerAlert) {
  api.onMinerAlert((data) => {
    if (!data) return;
    $('miner-text').textContent = '⚠️ A aba "' + (data.title || data.url) + '" está usando muita CPU (' + (data.cpu || 0) + '%) — pode ser mineração de cripto. O Brisa já bloqueia scripts de mineração conhecidos.';
    $('miner-bar').classList.remove('hidden');
  });
}
$('miner-close').addEventListener('click', () => $('miner-bar').classList.add('hidden'));

// --- Omnibox: calculadora e conversor (lote 5) ---
let omniboxTimer = null;
let omniboxResult = null;
addressEl.addEventListener('input', () => {
  clearTimeout(omniboxTimer);
  const value = addressEl.value.trim();
  const box = $('omnibox-suggest');
  if (!value || value.length < 2) { box.classList.add('hidden'); omniboxResult = null; return; }
  omniboxTimer = setTimeout(async () => {
    try {
      const res = await api.omniboxSuggest(value);
      if (!res || !res.ok || res.kind === 'none') { box.classList.add('hidden'); omniboxResult = null; return; }
      box.innerHTML = '';
      const item = document.createElement('div');
      item.className = 'suggest-item';
      if (res.kind === 'math' || res.kind === 'unit' || res.kind === 'currency') {
        item.textContent = '🧮 ' + res.input + ' = ' + res.result;
        omniboxResult = res.result;
      } else {
        item.textContent = res.error || 'Sem resultado.';
        omniboxResult = null;
      }
      item.addEventListener('click', () => {
        if (omniboxResult) { addressEl.value = omniboxResult; box.classList.add('hidden'); }
      });
      box.appendChild(item);
      box.classList.remove('hidden');
    } catch (e) { /* sem sugestão */ }
  }, 200);
});
addressEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && omniboxResult) {
    e.preventDefault();
    e.stopPropagation();
    addressEl.value = omniboxResult;
    $('omnibox-suggest').classList.add('hidden');
    omniboxResult = null;
  }
});

// --- Busca na página (lote 10) ---
function showFindBar() {
  $('find-bar').classList.remove('hidden');
  $('find-input').focus();
  $('find-input').select();
}
function hideFindBar() {
  $('find-bar').classList.add('hidden');
  api.findStop();
  $('find-count').textContent = '';
}
$('find-input').addEventListener('input', () => {
  const text = $('find-input').value;
  if (text) api.findStart(text);
  else api.findStop();
});
$('find-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); api.findNext($('find-input').value); }
  if (e.key === 'Escape') { hideFindBar(); addressEl.focus(); }
});
$('find-next').addEventListener('click', () => api.findNext($('find-input').value));
$('find-prev').addEventListener('click', () => api.findPrev($('find-input').value));
$('find-close').addEventListener('click', hideFindBar);
if (api.onFindResult) {
  api.onFindResult((data) => {
    if (!data) return;
    $('find-count').textContent = data.matches > 0 ? data.activeMatchOrdinal + ' de ' + data.matches : 'nenhum resultado';
  });
}

// --- Atalhos personalizáveis (lote 4) ---
async function refreshCustomShortcuts() {
  try {
    const res = await api.keyshortcutsGet();
    if (res && res.ok) customShortcuts = res.effective || {};
  } catch (e) { /* atalhos padrão */ }
}
function comboFromEvent(e) {
  const parts = [];
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  parts.push(key);
  return parts.join('+');
}
function runShortcutAction(actionId) {
  const tab = activeTab();
  switch (actionId) {
    case 'newTab': api.newTab(); return true;
    case 'closeTab': if (tab) api.closeTab(tab.id); return true;
    case 'reopenTab': api.tabReopen(); return true;
    case 'privateWindow':
    case 'newPrivateWindow': api.openPrivateWindow(); return true;
    case 'nextTab': {
      const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
      const next = state.tabs[(idx + 1) % state.tabs.length];
      if (next) api.activateTab(next.id);
      return true;
    }
    case 'prevTab': {
      const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
      const prev = state.tabs[(idx - 1 + state.tabs.length) % state.tabs.length];
      if (prev) api.activateTab(prev.id);
      return true;
    }
    case 'readerMode': api.readerOpen(); return true;
    case 'splitScreen': $('btn-split').click(); return true;
    case 'panicButton': $('btn-panic').click(); return true;
    case 'voiceCommand': $('btn-mic').click(); return true;
    case 'sidebarToggle': $('btn-sidebar').click(); return true;
    case 'darkModeToggle': $('btn-dark').click(); return true;
    case 'findInPage': showFindBar(); return true;
    case 'focusAddress': addressEl.focus(); return true;
    case 'reload': if (tab) api.reload(tab.id); return true;
    case 'bookmark': $('btn-bookmark').click(); return true;
    case 'newWindow': api.openPrivateWindow(); return true;
    case 'goBack': if (tab) api.goBack(tab.id); return true;
    case 'goForward': if (tab) api.goForward(tab.id); return true;
    default: return false;
  }
}
window.addEventListener('keydown', (e) => {
  // Atalhos personalizados têm prioridade sobre os fixos abaixo.
  const combo = comboFromEvent(e);
  for (const [actionId, c] of Object.entries(customShortcuts)) {
    if (c && c.toLowerCase() === combo.toLowerCase()) {
      if (runShortcutAction(actionId)) { e.preventDefault(); e.stopPropagation(); return; }
    }
  }
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); showFindBar(); }
  else if (mod && e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); $('btn-split').click(); }
  else if (mod && e.shiftKey && e.key.toLowerCase() === 'p') { e.preventDefault(); $('btn-panic').click(); }
  else if (mod && e.key.toLowerCase() === 'b') { e.preventDefault(); $('btn-sidebar').click(); }
  else if (mod && e.shiftKey && e.key.toLowerCase() === 't') { e.preventDefault(); api.tabReopen(); }
}, true);

// --- Integração com o render() existente: classes do body e indicadores ---
const _render106 = render;
render = function () {
  _render106();
  const tab = activeTab();
  // Abas verticais (lote 1): esconde a faixa de abas de cima.
  document.body.classList.toggle('vertical-tabs', !!(settings && settings.verticalTabs));
  // Economia extrema de bateria (lote 10): desliga animações.
  document.body.classList.toggle('extreme-battery', !!(settings && settings.extremeBatterySaver));
  // Barra limpa: aplica os botões escolhidos em Configurações.
  applyToolbarButtons();
  // Botões de mídia/PiP aparecem em páginas web (não em páginas internas).
  const isWeb = !!(tab && tab.url && /^https?:\/\//.test(tab.url));
  $('btn-media').classList.toggle('hidden', !isWeb);
  $('btn-pip').classList.toggle('hidden', !isWeb);
  // Indicador de nota no site (lote 4).
  updateNotesDot();
  // Sons de tema: nova aba criada ou aba ativada.
  if (state.tabs.length > lastTabCount) playThemeTone('newtab');
  lastTabCount = state.tabs.length;
};

// --- Ações do menu ☰ (barra limpa, v1.0.6) ---
// O menu envia a ação e a faixa reutiliza o handler do botão
// correspondente (funciona mesmo com o botão escondido). Os "toggle-*"
// ligam/desligam a opção via settings-set (que já dispara os efeitos
// colaterais certos: layout, modo escuro, etc.).
if (api.onMenuAction) api.onMenuAction(async (action) => {
  const clickBtn = (id) => { const el = $(id); if (el) el.click(); };
  switch (action) {
    case 'sidebar': case 'dark': case 'vpn': case 'workspace': case 'focus':
    case 'split': case 'panic': case 'mic': case 'media': case 'pip':
    case 'tts': case 'reading': case 'notes': case 'share':
    case 'bookmark': case 'downloads': case 'profile':
      clickBtn('btn-' + action);
      break;
    case 'security': clickBtn('security-icon'); break;
    case 'toggle-miner': if (settings) await api.setSettings({ minerBlocker: settings.minerBlocker === false }); break;
    case 'toggle-lite': if (settings) await api.setSettings({ liteMode: !settings.liteMode }); break;
    case 'toggle-extreme-battery': if (settings) await api.setSettings({ extremeBatterySaver: !settings.extremeBatterySaver }); break;
    case 'toggle-vertical-tabs': if (settings) await api.setSettings({ verticalTabs: !settings.verticalTabs }); break;
    case 'toggle-dark': if (settings) await api.setSettings({ forceDarkMode: !settings.forceDarkMode }); break;
    case 'dictionary': toast('Duplo clique numa palavra da página para ver o significado.'); break;
    case 'subtitles': {
      try {
        const st = await api.subtitleState();
        toast(st && st.ok && st.hasTrack ? 'Legenda ativa — o Brisa traduz a legenda para português.' : 'Sem legendas neste vídeo — o Brisa traduz as legendas quando o site as oferece.');
      } catch { toast('Sem legendas neste vídeo.'); }
      break;
    }
  }
});

// --- Inicialização 1.0.6 ---
(async () => {
  await refreshCustomShortcuts();
  await refreshVpnButton();
  try {
    const fs = await api.focusStatus();
    if (fs && fs.ok && fs.status && fs.status.active) {
      $('btn-focus').classList.add('active');
      startFocusPoll();
    }
  } catch (e) { /* sem foco ativo */ }
})();
