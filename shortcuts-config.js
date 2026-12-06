/**
 * Brisa — Atalhos de teclado personalizáveis (v1.0.6, lote 4).
 *
 * O usuário escolhe as teclas para cada ação em Configurações. As
 * combinações ficam em settings.json (customShortcuts: { actionId: combo }).
 * Há detecção de conflitos (duas ações com a mesma combinação) e botão
 * "Restaurar padrões". Combos no formato "Ctrl+Shift+T" (ou "Cmd" no Mac).
 *
 * Ações: newTab, closeTab, reopenTab, newPrivateWindow, readerMode,
 * focusAddress, reload, bookmark, findInPage, splitScreen, panicButton,
 * voiceCommand, sidebarToggle, darkModeToggle, nextTab, prevTab.
 */
'use strict';

const DEFAULT_SHORTCUTS = [
  { id: 'newTab', label: 'Nova aba', combo: 'Ctrl+T' },
  { id: 'closeTab', label: 'Fechar aba', combo: 'Ctrl+W' },
  { id: 'reopenTab', label: 'Reabrir aba fechada', combo: 'Ctrl+Shift+T' },
  { id: 'newPrivateWindow', label: 'Nova janela privada', combo: 'Ctrl+Shift+N' },
  { id: 'readerMode', label: 'Modo de leitura', combo: 'Ctrl+Shift+R' },
  { id: 'focusAddress', label: 'Focar a barra de endereço', combo: 'Ctrl+L' },
  { id: 'reload', label: 'Recarregar página', combo: 'Ctrl+R' },
  { id: 'bookmark', label: 'Adicionar aos favoritos', combo: 'Ctrl+D' },
  { id: 'findInPage', label: 'Buscar na página', combo: 'Ctrl+F' },
  { id: 'splitScreen', label: 'Dividir tela', combo: 'Ctrl+Shift+S' },
  { id: 'panicButton', label: 'Botão de pânico (esconder abas)', combo: 'Ctrl+Shift+P' },
  { id: 'voiceCommand', label: 'Comando de voz', combo: 'Ctrl+Shift+V' },
  { id: 'sidebarToggle', label: 'Mostrar/esconder barra lateral', combo: 'Ctrl+B' },
  { id: 'darkModeToggle', label: 'Modo escuro forçado', combo: 'Ctrl+Shift+D' },
  { id: 'nextTab', label: 'Próxima aba', combo: 'Ctrl+Tab' },
  { id: 'prevTab', label: 'Aba anterior', combo: 'Ctrl+Shift+Tab' },
];

const MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Cmd', 'Meta'];

// Normaliza "ctrl+shift+t" -> "Ctrl+Shift+T" (ordem fixa dos modificadores).
function normalizeCombo(raw) {
  if (!raw) return '';
  const parts = String(raw).split('+').map((p) => p.trim()).filter(Boolean);
  const mods = [];
  let key = '';
  for (const p of parts) {
    const low = p.toLowerCase();
    if (low === 'ctrl' || low === 'control') mods.push('Ctrl');
    else if (low === 'alt') mods.push('Alt');
    else if (low === 'shift') mods.push('Shift');
    else if (low === 'cmd' || low === 'meta' || low === 'command') mods.push('Cmd');
    else key = p.length === 1 ? p.toUpperCase() : p;
  }
  if (!key) return '';
  const order = ['Ctrl', 'Alt', 'Shift', 'Cmd', 'Meta'];
  mods.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return [...new Set(mods), key].join('+');
}

function effectiveShortcuts(custom) {
  const map = {};
  for (const d of DEFAULT_SHORTCUTS) map[d.id] = d.combo;
  for (const [id, combo] of Object.entries(custom || {})) {
    const norm = normalizeCombo(combo);
    if (norm) map[id] = norm;
  }
  return map;
}

function findConflicts(custom) {
  const map = effectiveShortcuts(custom);
  const byCombo = {};
  for (const [id, combo] of Object.entries(map)) {
    if (!byCombo[combo]) byCombo[combo] = [];
    byCombo[combo].push(id);
  }
  const conflicts = [];
  for (const [combo, ids] of Object.entries(byCombo)) {
    if (ids.length > 1) conflicts.push({ combo, actions: ids });
  }
  return conflicts;
}

// Converte um KeyboardEvent (renderer) para o formato "Ctrl+Shift+T".
function comboFromEvent(e) {
  const parts = [];
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  if (e.metaKey) parts.push('Cmd');
  const key = String(e.key || '');
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(key)) return '';
  parts.push(key.length === 1 ? key.toUpperCase() : key);
  return parts.join('+');
}

module.exports = { DEFAULT_SHORTCUTS, normalizeCombo, effectiveShortcuts, findConflicts, comboFromEvent };
