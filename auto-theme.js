/**
 * Brisa — Temas que mudam sozinhos (v1.0.6, lote 3).
 *
 * Claro de dia, escuro de noite, automático pela hora do dia (padrão:
 * claro 07h–19h, escuro 19h–07h, com horários configuráveis em
 * Configurações). O automático SÓ vale quando o usuário ligar o modo
 * automático; a escolha manual continua valendo — e trocar o tema à mão
 * desliga o automático.
 */
'use strict';

function themeForHour(hour, lightStart, darkStart) {
  const light = lightStart == null ? 7 : lightStart;
  const dark = darkStart == null ? 19 : darkStart;
  const h = ((hour % 24) + 24) % 24;
  if (light < dark) return (h >= light && h < dark) ? 'claro' : 'escuro';
  // Janela que cruza a meia-noite (ex.: claro 19h–07h).
  return (h >= light || h < dark) ? 'claro' : 'escuro';
}

function autoThemeNow(settings, now) {
  if (!settings || !settings.autoTheme || !settings.autoTheme.enabled) return null;
  const date = now || new Date();
  const id = themeForHour(date.getHours(), settings.autoTheme.lightStart, settings.autoTheme.darkStart);
  return id;
}

module.exports = { themeForHour, autoThemeNow };
