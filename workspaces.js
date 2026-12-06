/**
 * Brisa — Workspaces (v1.0.6, lote 5).
 *
 * Separa as abas por área (trabalho, estudo, lazer): cada workspace tem
 * suas abas e seus favoritos (os favoritos continuam globais do perfil;
 * as abas são do workspace). Trocar de workspace guarda as abas atuais
 * (URLs + títulos + grupo) e abre as do workspace escolhido. Persistência
 * em workspaces.json no diretório de dados do perfil. Integra com os
 * grupos de abas: o grupo é guardado pelo nome/cor e recriado no destino.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

class WorkspaceStore {
  constructor(dir) {
    this.file = path.join(dir, 'workspaces.json');
    this._cache = null;
  }
  _load() {
    if (this._cache) return this._cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._cache = {
        activeId: raw.activeId || 'default',
        workspaces: Array.isArray(raw.workspaces) ? raw.workspaces : [],
      };
    } catch {
      this._cache = { activeId: 'default', workspaces: [] };
    }
    if (!this._cache.workspaces.some((w) => w.id === 'default')) {
      this._cache.workspaces.unshift({ id: 'default', name: 'Padrão', color: '#7c5cff', tabs: [] });
    }
    return this._cache;
  }
  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this._cache, null, 2), 'utf8'); } catch { /* ignora */ }
  }
  list() {
    const data = this._load();
    return { activeId: data.activeId, workspaces: data.workspaces.map((w) => ({ ...w, tabs: [...(w.tabs || [])] })) };
  }
  active() {
    const data = this._load();
    return data.workspaces.find((w) => w.id === data.activeId) || data.workspaces[0];
  }
  create(name, color) {
    const data = this._load();
    const id = 'ws-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    data.workspaces.push({ id, name: (name || 'Workspace').trim(), color: color || '#0891b2', tabs: [] });
    this._save();
    return { ok: true, id };
  }
  rename(id, name) {
    const data = this._load();
    const w = data.workspaces.find((x) => x.id === id);
    if (!w) return { ok: false, error: 'Workspace não encontrado.' };
    w.name = (name || w.name).trim();
    this._save();
    return { ok: true };
  }
  remove(id) {
    if (id === 'default') return { ok: false, error: 'O workspace padrão não pode ser excluído.' };
    const data = this._load();
    data.workspaces = data.workspaces.filter((w) => w.id !== id);
    if (data.activeId === id) data.activeId = 'default';
    this._save();
    return { ok: true };
  }
  saveTabs(id, tabs) {
    const data = this._load();
    const w = data.workspaces.find((x) => x.id === id);
    if (!w) return { ok: false };
    w.tabs = (tabs || []).map((t) => ({ url: t.url, title: t.title, groupName: t.groupName || null, groupColor: t.groupColor || null }));
    this._save();
    return { ok: true };
  }
  setActive(id) {
    const data = this._load();
    if (!data.workspaces.some((w) => w.id === id)) return { ok: false, error: 'Workspace não encontrado.' };
    data.activeId = id;
    this._save();
    return { ok: true };
  }
}

module.exports = { WorkspaceStore };
