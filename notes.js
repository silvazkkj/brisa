/**
 * Brisa — Notas rápidas por site (v1.0.6, lote 4).
 *
 * Anotar uma ideia grudada numa página: a nota reaparece quando o usuário
 * voltar àquele site (indicador na barra de endereço). Persistência local
 * (notes.json no diretório de dados do perfil). Uma nota por URL (origem +
 * caminho); lista de todas as notas em notes.html.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

class NotesStore {
  constructor(dir) {
    this.file = path.join(dir, 'notes.json');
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
  list() { return this._load().map((i) => ({ ...i })).sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))); }
  get(url) { return this._load().find((i) => i.url === url) || null; }
  has(url) { return !!this.get(url); }
  set(url, title, text) {
    const items = this._load();
    const now = new Date().toISOString();
    const existing = items.find((i) => i.url === url);
    if (existing) {
      existing.text = text;
      existing.title = title || existing.title;
      existing.updatedAt = now;
    } else {
      items.push({ id: 'note-' + Date.now().toString(36), url, title: title || url, text, createdAt: now, updatedAt: now });
    }
    this._save();
    return { ok: true };
  }
  remove(url) {
    this._cache = this._load().filter((i) => i.url !== url);
    this._save();
    return { ok: true };
  }
}

module.exports = { NotesStore };
