/**
 * Brisa — Modo infantil (v1.0.6, lote 6).
 *
 * Modo seguro para criança: só os sites liberados pelos pais abrem. Todo
 * o resto é bloqueado com uma página amigável (kid-blocked.html). Sem
 * histórico de busca exposto (o histórico não registra navegação no modo
 * infantil) e saída do modo só com o PIN dos pais. Persistência em
 * kid-mode.json no diretório de dados (o PIN fica como hash SHA-256 —
 * nunca em texto puro).
 *
 * Padrão de sites liberados: conteúdos educativos e infantis conhecidos.
 * Os pais editam a lista em Configurações (com o PIN).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DEFAULT_ALLOWED = [
  'youtube.com', // YouTube Kids fica por conta do app; o domínio base abre o YouTube normal — os pais podem trocar por youtubekids.com
  'youtubekids.com',
  'pt.wikipedia.org',
  'escola.khanacademy.org',
  'www.khanacademy.org',
  'code.org',
  'scratch.mit.edu',
  'www.google.com',
  'www.youtube.com',
];

function pinHash(pin) {
  return crypto.createHash('sha256').update('brisa-kid|' + String(pin || '')).digest('hex');
}
function hostMatches(host, pattern) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  const p = String(pattern || '').toLowerCase().replace(/^www\./, '');
  return h === p || h.endsWith('.' + p);
}

class KidMode {
  constructor(userDataDir) {
    this.file = path.join(userDataDir, 'kid-mode.json');
    this._cache = null;
  }
  _load() {
    if (this._cache) return this._cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._cache = {
        enabled: !!raw.enabled,
        pinHash: raw.pinHash || null,
        allowedSites: Array.isArray(raw.allowedSites) ? raw.allowedSites : [...DEFAULT_ALLOWED],
      };
    } catch {
      this._cache = { enabled: false, pinHash: null, allowedSites: [...DEFAULT_ALLOWED] };
    }
    return this._cache;
  }
  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this._cache, null, 2), { mode: 0o600, encoding: 'utf8' }); } catch { /* ignora */ }
  }
  status() {
    const s = this._load();
    return { enabled: s.enabled, hasPin: !!s.pinHash, allowedSites: [...s.allowedSites] };
  }
  setPin(pin) {
    if (!pin || String(pin).length < 4) return { ok: false, error: 'O PIN precisa ter pelo menos 4 dígitos.' };
    const s = this._load();
    s.pinHash = pinHash(pin);
    this._save();
    return { ok: true };
  }
  checkPin(pin) {
    const s = this._load();
    if (!s.pinHash) return { ok: true }; // sem PIN definido, qualquer um sai (os pais devem definir um PIN)
    return { ok: pinHash(pin) === s.pinHash };
  }
  setEnabled(enabled, pin) {
    const s = this._load();
    if (enabled && !s.pinHash && (!pin || String(pin).length < 4)) {
      return { ok: false, error: 'Defina um PIN de 4 dígitos antes de ligar o modo infantil.' };
    }
    if (enabled && pin) s.pinHash = pinHash(pin);
    s.enabled = !!enabled;
    this._save();
    return { ok: true, enabled: s.enabled };
  }
  setAllowedSites(sites) {
    const s = this._load();
    s.allowedSites = (sites || []).map((x) => String(x).trim().toLowerCase()).filter(Boolean);
    this._save();
    return { ok: true, allowedSites: [...s.allowedSites] };
  }
  isAllowed(url) {
    const s = this._load();
    if (!s.enabled) return true;
    if (!url) return false;
    // Páginas internas do Brisa sempre liberadas (nova aba, configurações).
    if (url.startsWith('file://') || url.startsWith('brisa://')) return true;
    let host = '';
    try { host = new URL(url).hostname; } catch { return false; }
    return s.allowedSites.some((p) => hostMatches(host, p));
  }
}

module.exports = { KidMode, DEFAULT_ALLOWED, pinHash, hostMatches };
