/**
 * Brisa — Sessões salvas (v1.0.6, lote 8).
 *
 * Salva o conjunto de abas em uso e restaura tudo depois. Persistência
 * em sessions.json no diretório de dados do perfil (URLs + títulos +
 * ordem + grupo/workspace quando houver). Tela: sessions.html.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

class SessionStore {
  constructor(dir) {
    this.file = path.join(dir, 'sessions.json');
    this._cache = null;
  }
  _load() {
    if (this._cache) return this._cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._cache = Array.isArray(raw.items) ? raw.items : [];
    } catch { this._cache = []; }
    return this._cache;
  }
  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify({ items: this._cache }, null, 2), 'utf8'); } catch { /* ignora */ }
  }
  list() {
    return this._load().map((s) => ({ ...s, tabs: [...(s.tabs || [])] }))
      .sort((a, b) => String(b.savedAt || '').localeCompare(String(a.savedAt || '')));
  }
  save(name, tabs, workspaceName) {
    const items = this._load();
    const id = 'sess-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const session = {
      id,
      name: (name || '').trim() || ('Sessão ' + new Date().toLocaleString('pt-BR')),
      workspaceName: workspaceName || null,
      savedAt: new Date().toISOString(),
      tabs: (tabs || []).filter((t) => t.url && !String(t.url).startsWith('file://')).map((t) => ({
        url: t.url, title: t.title || t.url, groupName: t.groupName || null, groupColor: t.groupColor || null,
      })),
    };
    if (!session.tabs.length) return { ok: false, error: 'Nenhuma aba para salvar.' };
    items.unshift(session);
    this._save();
    return { ok: true, session };
  }
  get(id) { return this._load().find((s) => s.id === id) || null; }
  remove(id) {
    this._cache = this._load().filter((s) => s.id !== id);
    this._save();
    return { ok: true };
  }
}

module.exports = { SessionStore };
