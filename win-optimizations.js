/**
 * Brisa — Otimizações do Windows (v1.0.5).
 *
 * (a) Inicialização rápida (startup boost): registra o Brisa na chave
 *     Run do usuário (HKCU\...\Run) com a flag --startup-boost, para o
 *     Windows abrir o app em segundo plano no login. DESLIGADO por
 *     padrão; só mexe no registro quando o usuário liga em Configurações.
 * (b) Economia de bateria: o estado vem do powerMonitor (on-battery /
 *     on-ac) e do navigator.getBattery() na barra de ferramentas.
 * (c) Instalador menor: ver scripts/trim-package.js (locales + arquivos
 *     mortos fora do pacote).
 * (d) Serviço de atualização: tarefa agendada do Windows "BrisaUpdate"
 *     (por usuário, sem precisar de administrador) que roda
 *     "Brisa.exe --check-update" todo dia. Respeita o interruptor
 *     "Atualizar o Brisa automaticamente".
 * (e) Mica: backgroundMaterial 'mica' na janela (Windows 11); o
 *     Electron ignora sozinho quando não há suporte (fallback = tema).
 *
 * Tudo aqui é no-op fora do Windows, com retorno honesto — a VM Linux
 * não tem registro, schtasks nem Mica, então esses caminhos só podem
 * ser confirmados no PC do usuário.
 */
'use strict';

const { execFile } = require('node:child_process');

const isWindows = process.platform === 'win32';
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const TASK_NAME = 'BrisaUpdate';

function runCmd(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err ? String(err.message || err) : null });
    });
  });
}

// --- (a) Inicialização rápida ------------------------------------------------
async function setStartupBoost(enabled, exePath) {
  if (!isWindows) return { ok: false, reason: 'not-windows' };
  if (enabled) {
    const res = await runCmd('reg', ['add', RUN_KEY, '/v', 'Brisa', '/t', 'REG_SZ', '/d', '"' + exePath + '" --startup-boost', '/f']);
    return res.ok ? { ok: true } : { ok: false, reason: res.stderr || res.error || 'falha ao gravar no registro' };
  }
  const res = await runCmd('reg', ['delete', RUN_KEY, '/v', 'Brisa', '/f']);
  return { ok: true, removed: res.ok };
}

async function getStartupBoost() {
  if (!isWindows) return { ok: false, reason: 'not-windows', enabled: false };
  const res = await runCmd('reg', ['query', RUN_KEY, '/v', 'Brisa']);
  return { ok: true, enabled: res.ok && /Brisa/i.test(res.stdout) };
}

// --- (d) Tarefa agendada de atualização ---------------------------------------
async function setUpdateTask(enabled, exePath) {
  if (!isWindows) return { ok: false, reason: 'not-windows' };
  if (enabled) {
    const res = await runCmd('schtasks', [
      '/create', '/tn', TASK_NAME,
      '/tr', '"' + exePath + '" --check-update',
      '/sc', 'daily', '/st', '09:00', '/f',
    ]);
    return res.ok ? { ok: true } : { ok: false, reason: (res.stderr || res.error || 'falha ao criar a tarefa').trim() };
  }
  const res = await runCmd('schtasks', ['/delete', '/tn', TASK_NAME, '/f']);
  return { ok: true, removed: res.ok };
}

async function getUpdateTask() {
  if (!isWindows) return { ok: false, reason: 'not-windows', exists: false };
  const res = await runCmd('schtasks', ['/query', '/tn', TASK_NAME]);
  return { ok: true, exists: res.ok };
}

// --- (b) Economia de bateria --------------------------------------------------
// O estado "na bateria" vem dos eventos do powerMonitor (main) e do
// navigator.getBattery() (renderer). Este módulo só guarda a decisão:
// ativo = opção ligada (padrão) E notebook na bateria.
function batterySaverActive(settings, onBattery) {
  return settings.batterySaver !== false && onBattery === true;
}

module.exports = {
  isWindows,
  RUN_KEY,
  TASK_NAME,
  setStartupBoost,
  getStartupBoost,
  setUpdateTask,
  getUpdateTask,
  batterySaverActive,
};
