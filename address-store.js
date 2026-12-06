/**
 * Brisa — Preenchimento automático de endereço (v1.0.6, lote 9).
 *
 * O usuário cadastra seus dados de endereço em Configurações (guardados
 * LOCALMENTE em address.json, nunca enviados). O preenchimento sugere /
 * completa campos de nome/endereço/CEP em formulários (detecção por
 * atributo name/autocomplete). SÓ endereço — NADA de cartão de crédito,
 * e a UI deixa isso explícito.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const FIELDS = ['name', 'street', 'number', 'complement', 'neighborhood', 'city', 'state', 'zip', 'country', 'phone'];

class AddressStore {
  constructor(dir) {
    this.file = path.join(dir, 'address.json');
    this._cache = null;
  }
  _load() {
    if (this._cache) return this._cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._cache = raw && typeof raw === 'object' ? raw : {};
    } catch { this._cache = {}; }
    return this._cache;
  }
  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this._cache, null, 2), { mode: 0o600, encoding: 'utf8' }); } catch { /* ignora */ }
  }
  get() {
    const data = this._load();
    const out = {};
    for (const f of FIELDS) out[f] = data[f] || '';
    return out;
  }
  hasAny() {
    const data = this._load();
    return FIELDS.some((f) => (data[f] || '').trim());
  }
  set(patch) {
    const data = this._load();
    for (const f of FIELDS) {
      if (typeof patch[f] === 'string') data[f] = patch[f].trim();
    }
    this._cache = data;
    this._save();
    return { ok: true };
  }
  clear() {
    this._cache = {};
    try { fs.rmSync(this.file, { force: true }); } catch { /* ignora */ }
    return { ok: true };
  }
}

// Mapeia atributos de campo (name/autocomplete) para o campo do endereço.
function fieldForInput(attrs) {
  const hay = ((attrs.name || '') + ' ' + (attrs.id || '') + ' ' + (attrs.autocomplete || '') + ' ' + (attrs.placeholder || '')).toLowerCase();
  if (/(^|[\s_-])cep([\s_-]|$)|postal-code|zip/.test(hay)) return 'zip';
  if (/address-line1|street|endereco|endereço|rua|avenida|logradouro/.test(hay)) return 'street';
  if (/address-line2|complemento|complement/.test(hay)) return 'complement';
  if (/numero|number/.test(hay) && /endereco|endereço|rua|address/.test(hay)) return 'number';
  if (/bairro|neighborhood|address-level3/.test(hay)) return 'neighborhood';
  if (/cidade|city|address-level2/.test(hay)) return 'city';
  if (/estado|state|address-level1|uf/.test(hay)) return 'state';
  if (/pais|country/.test(hay)) return 'country';
  if (/telefone|phone|tel/.test(hay)) return 'phone';
  if (/nome|name|full-name/.test(hay)) return 'name';
  return null;
}

module.exports = { AddressStore, FIELDS, fieldForInput };
