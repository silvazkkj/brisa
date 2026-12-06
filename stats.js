/**
 * Brisa — Estatísticas da nova aba (v1.0.6, lote 9), estilo Brave.
 *
 * Contadores persistidos localmente (stats.json): anúncios/rastreadores
 * bloqueados pelo bloqueador existente, dados economizados estimados pelo
 * tamanho dos recursos bloqueados, tempo de navegação acumulado do
 * dia/semana. Opção de zerar. NUNCA inventa números — os contadores
 * começam em zero e só sobem com uso real; se o bloqueador estiver
 * desligado, fica zero honestamente.
 *
 * "Dados economizados" é uma ESTIMATIVA por tipo de recurso bloqueado
 * (o tamanho exato do recurso bloqueado não é conhecido antes do
 * download) — a interface rotula como estimativa.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Estimativa média por recurso bloqueado (ordem de grandeza da web).
const ESTIMATED_BYTES = { script: 60 * 1024, image: 120 * 1024, xmlhttprequest: 15 * 1024, other: 30 * 1024 };

function todayStr(d) {
  const date = d || new Date();
  return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0') + '-' + String(date.getDate()).padStart(2, '0');
}
function weekStartStr(d) {
  const date = d ? new Date(d) : new Date();
  const day = date.getDay(); // 0 = domingo
  date.setDate(date.getDate() - day);
  return todayStr(date);
}

class StatsStore {
  constructor(dir) {
    this.file = path.join(dir, 'stats.json');
    this._cache = null;
  }
  _load() {
    if (this._cache) return this._cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._cache = {
        blockedTotal: raw.blockedTotal || 0,
        blockedBytesEstimate: raw.blockedBytesEstimate || 0,
        browsingSeconds: raw.browsingSeconds || {},
        liteSavedBytesEstimate: raw.liteSavedBytesEstimate || 0,
      };
    } catch {
      this._cache = { blockedTotal: 0, blockedBytesEstimate: 0, browsingSeconds: {}, liteSavedBytesEstimate: 0 };
    }
    return this._cache;
  }
  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this._cache, null, 2), 'utf8'); } catch { /* ignora */ }
  }
  recordBlocked(resourceType) {
    const s = this._load();
    s.blockedTotal++;
    s.blockedBytesEstimate += ESTIMATED_BYTES[resourceType] || ESTIMATED_BYTES.other;
    this._save();
  }
  recordLiteSaved(bytes) {
    const s = this._load();
    s.liteSavedBytesEstimate += bytes || 0;
    this._save();
  }
  // Segundos de navegação no dia (chamado 1x por minuto pelo timer).
  recordBrowsing(seconds) {
    const s = this._load();
    const today = todayStr();
    s.browsingSeconds[today] = (s.browsingSeconds[today] || 0) + seconds;
    // Mantém só os últimos 30 dias.
    const keys = Object.keys(s.browsingSeconds).sort();
    if (keys.length > 30) {
      for (const k of keys.slice(0, keys.length - 30)) delete s.browsingSeconds[k];
    }
    this._save();
  }
  summary() {
    const s = this._load();
    const today = todayStr();
    const weekStart = weekStartStr();
    let weekSeconds = 0;
    for (const [day, secs] of Object.entries(s.browsingSeconds)) {
      if (day >= weekStart) weekSeconds += secs;
    }
    return {
      blockedTotal: s.blockedTotal,
      blockedBytesEstimate: s.blockedBytesEstimate,
      liteSavedBytesEstimate: s.liteSavedBytesEstimate,
      browsingTodaySeconds: s.browsingSeconds[today] || 0,
      browsingWeekSeconds: weekSeconds,
      note: 'Os bytes economizados são uma estimativa por tipo de recurso bloqueado.',
    };
  }
  reset() {
    this._cache = { blockedTotal: 0, blockedBytesEstimate: 0, browsingSeconds: {}, liteSavedBytesEstimate: 0 };
    this._save();
    return { ok: true };
  }
}

module.exports = { StatsStore, ESTIMATED_BYTES, todayStr, weekStartStr };
