/**
 * Brisa — Grupos de abas (v1.0.5).
 *
 * Um grupo tem nome, cor e abas (por URL, para persistir entre sessões).
 * O arquivo tab-groups.json fica no diretório de dados do perfil ativo.
 * As abas em si não persistem no Brisa (só os grupos com suas URLs):
 * ao abrir o navegador, as abas de cada grupo são recriadas.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const GROUP_COLORS = ['#7c5cff', '#0891b2', '#34a853', '#f59e0b', '#ef4444', '#ec4899', '#64748b'];

function newGroupId() {
  return 'grupo-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

class TabGroupStore {
  constructor(dir) {
    this.file = path.join(dir, 'tab-groups.json');
    this.groups = [];
    this.load();
  }

  load() {
    try {
      const data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.groups = Array.isArray(data.groups) ? data.groups : [];
    } catch {
      this.groups = [];
    }
    // Higieniza: todo grupo tem id, nome, cor e lista de abas.
    this.groups = this.groups.map((g) => ({
      id: String(g.id || newGroupId()),
      name: String(g.name || 'Grupo').slice(0, 40),
      color: GROUP_COLORS.includes(g.color) ? g.color : GROUP_COLORS[0],
      collapsed: !!g.collapsed,
      tabIds: Array.isArray(g.tabIds) ? g.tabIds.filter((t) => typeof t === 'number') : [],
      urls: Array.isArray(g.urls) ? g.urls.filter((u) => typeof u === 'string') : [],
    }));
    return this.groups;
  }

  save() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify({ groups: this.groups }, null, 2), 'utf8');
      return true;
    } catch {
      return false;
    }
  }

  list() {
    return this.groups.map((g) => ({ ...g, tabIds: [...g.tabIds], urls: [...g.urls] }));
  }

  get(id) {
    return this.groups.find((g) => g.id === id) || null;
  }

  create(name, color) {
    const group = {
      id: newGroupId(),
      name: String(name || 'Novo grupo').trim().slice(0, 40) || 'Novo grupo',
      color: GROUP_COLORS.includes(color) ? color : GROUP_COLORS[this.groups.length % GROUP_COLORS.length],
      collapsed: false,
      tabIds: [],
      urls: [],
    };
    this.groups.push(group);
    this.save();
    return { ...group };
  }

  rename(id, name) {
    const g = this.get(id);
    if (!g) return null;
    g.name = String(name || '').trim().slice(0, 40) || g.name;
    this.save();
    return { ...g };
  }

  setColor(id, color) {
    const g = this.get(id);
    if (!g) return null;
    if (GROUP_COLORS.includes(color)) g.color = color;
    this.save();
    return { ...g };
  }

  toggleCollapse(id) {
    const g = this.get(id);
    if (!g) return null;
    g.collapsed = !g.collapsed;
    this.save();
    return { ...g };
  }

  remove(id) {
    this.groups = this.groups.filter((g) => g.id !== id);
    this.save();
  }

  // Sincroniza as abas de um grupo com a lista atual de abas da janela.
  // tabs: [{id, url}] — só abas http(s) entram na persistência.
  syncFromTabs(tabs) {
    const byId = new Map(tabs.map((t) => [t.id, t]));
    for (const g of this.groups) {
      g.tabIds = g.tabIds.filter((id) => byId.has(id));
      g.urls = g.tabIds
        .map((id) => byId.get(id).url)
        .filter((u) => typeof u === 'string' && /^https?:\/\//.test(u));
    }
    this.save();
  }

  // Move a aba para o grupo (groupId null = fora de qualquer grupo).
  moveTab(tabId, groupId) {
    for (const g of this.groups) g.tabIds = g.tabIds.filter((id) => id !== tabId);
    if (groupId) {
      const g = this.get(groupId);
      if (!g) return false;
      if (!g.tabIds.includes(tabId)) g.tabIds.push(tabId);
    }
    this.save();
    return true;
  }

  groupOfTab(tabId) {
    const g = this.groups.find((x) => x.tabIds.includes(tabId));
    return g ? g.id : null;
  }
}

module.exports = { TabGroupStore, GROUP_COLORS, newGroupId };
