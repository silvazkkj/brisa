/**
 * Brisa — Lista de leitura (v1.0.6, lote 3).
 *
 * Guardar qualquer página para ler depois. Persistência local
 * (reading-list.json no diretório de dados do perfil, como favoritos e
 * histórico). Tela própria: reading-list.html.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

class ReadingList {
  constructor(dir) {
    this.file = path.join(dir, 'reading-list.json');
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
  list() { return this._load().map((i) => ({ ...i })); }
  has(url) { return this._load().some((i) => i.url === url); }
  add(url, title) {
    if (!url || !/^https?:\/\//.test(url)) return { ok: false, error: 'Só dá para guardar páginas da internet.' };
    const items = this._load();
    if (items.some((i) => i.url === url)) return { ok: false, error: 'Já está na lista de leitura.' };
    items.unshift({ url, title: title || url, addedAt: new Date().toISOString() });
    this._save();
    return { ok: true };
  }
  toggle(url, title) {
    if (this.has(url)) return this.remove(url);
    return this.add(url, title);
  }
  remove(url) {
    this._cache = this._load().filter((i) => i.url !== url);
    this._save();
    return { ok: true };
  }
}

module.exports = { ReadingList };
