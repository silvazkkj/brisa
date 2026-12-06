/**
 * Brisa — Modo de foco / Pomodoro (v1.0.6, lote 5).
 *
 * Temporizador configurável (padrão: 25 min de foco / 5 min de pausa) que
 * bloqueia sites de distração enquanto estuda ou trabalha. A lista de
 * sites bloqueados é editável (padrão: redes sociais e vídeo). Durante o
 * foco, tentar abrir um site bloqueado mostra uma página amigável
 * (focus.html) com o tempo restante. Pausa/encerramento do timer em
 * Configurações ou na barra de ferramentas. Configurações em settings.json
 * (focusMode); o estado do timer vive só na sessão (não persiste o
 * bloqueio entre reinícios — ao fechar o navegador, o foco termina).
 */
'use strict';

const DEFAULT_BLOCKED = [
  'youtube.com', 'instagram.com', 'tiktok.com', 'twitter.com', 'x.com',
  'facebook.com', 'twitch.tv', 'reddit.com', 'kwai.com', 'threads.net',
];

function hostMatches(host, pattern) {
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  const p = String(pattern || '').toLowerCase().replace(/^www\./, '');
  return h === p || h.endsWith('.' + p);
}
function isFocusBlocked(url, blockedList) {
  if (!url) return false;
  let host = '';
  try { host = new URL(url).hostname; } catch { return false; }
  return (blockedList || []).some((p) => hostMatches(host, p));
}

class FocusTimer {
  constructor() {
    this.state = 'idle'; // idle | focus | break
    this.endsAt = null;
    this.startedAt = null;
    this.cycle = 0;
  }
  start(focusMinutes, breakMinutes) {
    this.focusMinutes = focusMinutes || 25;
    this.breakMinutes = breakMinutes || 5;
    this.state = 'focus';
    this.startedAt = Date.now();
    this.endsAt = Date.now() + this.focusMinutes * 60 * 1000;
    this.cycle = 0;
    return this.status();
  }
  pause() {
    if (this.state === 'idle') return this.status();
    this._remainingMs = Math.max(0, this.endsAt - Date.now());
    this.state = 'paused';
    this.endsAt = null;
    return this.status();
  }
  resume() {
    if (this.state !== 'paused') return this.status();
    this.endsAt = Date.now() + (this._remainingMs || 0);
    this.state = this._pausedKind || 'focus';
    return this.status();
  }
  stop() {
    this.state = 'idle';
    this.endsAt = null;
    this.startedAt = null;
    return this.status();
  }
  // Chamado pelo tick do processo principal: vira foco -> pausa.
  tick() {
    if (this.state !== 'focus' && this.state !== 'break') return null;
    if (!this.endsAt) return null;
    if (Date.now() < this.endsAt) return null;
    if (this.state === 'focus') {
      this.state = 'break';
      this.startedAt = Date.now();
      this.endsAt = Date.now() + this.breakMinutes * 60 * 1000;
      this.cycle++;
      return { transition: 'focus-done', state: this.status() };
    }
    this.state = 'idle';
    this.endsAt = null;
    return { transition: 'break-done', state: this.status() };
  }
  status() {
    return {
      state: this.state,
      endsAt: this.endsAt,
      remainingMs: this.endsAt ? Math.max(0, this.endsAt - Date.now()) : (this._remainingMs || 0),
      focusMinutes: this.focusMinutes || 25,
      breakMinutes: this.breakMinutes || 5,
      cycle: this.cycle,
    };
  }
}

module.exports = { DEFAULT_BLOCKED, isFocusBlocked, hostMatches, FocusTimer };
