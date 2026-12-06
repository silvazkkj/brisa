/**
 * Brisa — VPN embutida (v1.0.6, lote 1) — SEJA HONESTO.
 *
 * NÃO existe servidor VPN do Brisa. Não há "VPN grátis do Brisa", e o
 * botão nunca mostra um estado "conectado" falso. O que existe:
 *
 *  (a) Interface de VPN no Brisa (liga/desliga, escolha de configuração,
 *      status) — este módulo.
 *  (b) Importar configuração WireGuard (.conf) ou OpenVPN (.ovpn) do
 *      usuário e conectar por ela, usando o cliente do sistema quando
 *      disponível (`wg-quick` / `openvpn`). Se o cliente não estiver
 *      instalado, o Brisa informa claramente e não finge conectar.
 *      Conectar por wg-quick/openvpn normalmente exige privilégio de
 *      administrador — o Brisa tenta e relata o erro do sistema quando
 *      não consegue (em vez de inventar sucesso).
 *  (c) Cloudflare WARP quando instalado no sistema (detecta `warp-cli`
 *      ou o executável do WARP no Windows e oferece "Conectar via WARP").
 *
 * Quando não há nenhuma configuração nem WARP, o botão mostra:
 * "Nenhuma VPN configurada — importe uma configuração WireGuard/OpenVPN
 * ou instale o Cloudflare WARP".
 *
 * "Região": sem servidor próprio, não há lista de países. A "região" de
 * uma configuração importada é o nome que o usuário deu a ela (ex.:
 * "Alemanha — meu servidor"). O WARP escolhe o servidor sozinho
 * (Cloudflare) e a UI diz isso.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, execFile } = require('node:child_process');

function which(cmd) {
  return new Promise((resolve) => {
    const probe = process.platform === 'win32' ? 'where' : 'which';
    execFile(probe, [cmd], { timeout: 5000 }, (err, stdout) => {
      if (err) return resolve(null);
      const first = String(stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
      resolve(first || null);
    });
  });
}

class VpnManager {
  constructor(userDataDir) {
    this.dir = path.join(userDataDir, 'vpn');
    this.statePath = path.join(this.dir, 'vpn-state.json');
    this._child = null; // processo do cliente (openvpn) quando conectado por ele
    this._active = null; // { id, name, type } da conexão ativa
    this._lastError = null;
    fs.mkdirSync(this.dir, { recursive: true });
  }

  _loadState() {
    try { return JSON.parse(fs.readFileSync(this.statePath, 'utf8')); } catch { return { configs: [] }; }
  }
  _saveState(state) {
    try { fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2), 'utf8'); } catch { /* ignora */ }
  }

  async detect() {
    const wg = await which('wg-quick');
    const ovpn = await which('openvpn');
    let warp = await which('warp-cli');
    if (!warp && process.platform === 'win32') {
      const candidates = [
        'C:\\Program Files\\Cloudflare\\Cloudflare WARP\\warp-cli.exe',
        'C:\\Program Files (x86)\\Cloudflare\\Cloudflare WARP\\warp-cli.exe',
      ];
      for (const c of candidates) if (fs.existsSync(c)) { warp = c; break; }
    }
    let warpConnected = false;
    if (warp) {
      try {
        const out = await new Promise((resolve) => {
          execFile(warp, ['status'], { timeout: 8000 }, (err, stdout) => resolve(err ? '' : String(stdout || '')));
        });
        warpConnected = /connected/i.test(out) && !/disconnected/i.test(out);
      } catch { /* sem status */ }
    }
    return {
      wireguard: !!wg, wireguardPath: wg,
      openvpn: !!ovpn, openvpnPath: ovpn,
      warp: !!warp, warpPath: warp, warpConnected,
    };
  }

  listConfigs() {
    return this._loadState().configs || [];
  }

  // Importa um .conf (WireGuard) ou .ovpn (OpenVPN). O arquivo é copiado
  // para o diretório de dados do Brisa (não fica dependendo do original).
  importConfig(filePath) {
    if (!filePath || !fs.existsSync(filePath)) return { ok: false, error: 'Arquivo não encontrado.' };
    const ext = path.extname(filePath).toLowerCase();
    const raw = fs.readFileSync(filePath, 'utf8');
    let type = null;
    if (ext === '.conf' || /^\s*\[Interface\]/m.test(raw)) type = 'wireguard';
    else if (ext === '.ovpn' || /^\s*(client|remote\s+\S+)/m.test(raw)) type = 'openvpn';
    if (!type) return { ok: false, error: 'Formato não reconhecido. Importe um arquivo .conf (WireGuard) ou .ovpn (OpenVPN).' };
    const id = 'vpn-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const destName = id + (type === 'wireguard' ? '.conf' : '.ovpn');
    const dest = path.join(this.dir, destName);
    fs.copyFileSync(filePath, dest);
    const name = path.basename(filePath).replace(/\.(conf|ovpn)$/i, '');
    const state = this._loadState();
    state.configs = state.configs || [];
    state.configs.push({ id, name, type, file: destName, importedAt: new Date().toISOString() });
    this._saveState(state);
    return { ok: true, config: state.configs[state.configs.length - 1] };
  }

  removeConfig(id) {
    const state = this._loadState();
    const cfg = (state.configs || []).find((c) => c.id === id);
    if (!cfg) return { ok: false, error: 'Configuração não encontrada.' };
    if (this._active && this._active.id === id) this.disconnect();
    try { fs.rmSync(path.join(this.dir, cfg.file), { force: true }); } catch { /* ignora */ }
    state.configs = (state.configs || []).filter((c) => c.id !== id);
    this._saveState(state);
    return { ok: true };
  }

  getStatus() {
    return {
      connected: !!this._active,
      active: this._active,
      configs: this.listConfigs(),
      lastError: this._lastError,
      // O botão da UI usa isto para decidir a mensagem honesta.
      hasAnyOption: this.listConfigs().length > 0,
    };
  }

  async connect(id) {
    const state = this._loadState();
    const cfg = (state.configs || []).find((c) => c.id === id);
    if (!cfg) return { ok: false, error: 'Configuração não encontrada.' };
    if (this._active) return { ok: false, error: 'Já há uma VPN conectada. Desconecte antes de trocar.' };
    const det = await this.detect();
    const file = path.join(this.dir, cfg.file);
    this._lastError = null;
    if (cfg.type === 'wireguard') {
      if (!det.wireguard) {
        return { ok: false, error: 'WireGuard não instalado — instale o WireGuard (wg-quick) para usar esta configuração.' };
      }
      return new Promise((resolve) => {
        const child = spawn(det.wireguardPath, ['up', file], { windowsHide: true });
        let out = '';
        child.stdout.on('data', (d) => { out += d; });
        child.stderr.on('data', (d) => { out += d; });
        child.on('error', (err) => {
          this._lastError = String(err.message || err);
          resolve({ ok: false, error: 'Não foi possível iniciar o WireGuard: ' + this._lastError });
        });
        child.on('close', (code) => {
          if (code === 0) {
            this._active = { id: cfg.id, name: cfg.name, type: 'wireguard', since: new Date().toISOString() };
            resolve({ ok: true, active: this._active });
          } else {
            this._lastError = (out.trim().split('\n').pop() || ('código ' + code));
            resolve({ ok: false, error: 'O WireGuard recusou a conexão (' + this._lastError + '). Verifique se o Brisa foi aberto como administrador e se a configuração é válida.' });
          }
        });
      });
    }
    // OpenVPN: processo longo — fica rodando enquanto conectado.
    if (!det.openvpn) {
      return { ok: false, error: 'OpenVPN não instalado — instale o OpenVPN para usar esta configuração.' };
    }
    return new Promise((resolve) => {
      let settled = false;
      const child = spawn(det.openvpnPath, ['--config', file], { windowsHide: true });
      this._child = child;
      let out = '';
      const onData = (d) => {
        out += d;
        if (!settled && /Initialization Sequence Completed/i.test(out)) {
          settled = true;
          this._active = { id: cfg.id, name: cfg.name, type: 'openvpn', since: new Date().toISOString() };
          resolve({ ok: true, active: this._active });
        }
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('error', (err) => {
        if (settled) return;
        settled = true;
        this._lastError = String(err.message || err);
        this._child = null;
        resolve({ ok: false, error: 'Não foi possível iniciar o OpenVPN: ' + this._lastError });
      });
      child.on('close', (code) => {
        this._child = null;
        if (this._active && this._active.id === cfg.id) this._active = null;
        if (!settled) {
          settled = true;
          this._lastError = (out.trim().split('\n').pop() || ('código ' + code));
          resolve({ ok: false, error: 'O OpenVPN encerrou antes de conectar (' + this._lastError + '). Verifique usuário/senha e a configuração.' });
        }
      });
      setTimeout(() => {
        if (!settled) {
          settled = true;
          this._lastError = 'Tempo esgotado aguardando o OpenVPN.';
          resolve({ ok: false, error: 'Tempo esgotado aguardando o OpenVPN. A configuração pode pedir usuário e senha — nesse caso, use o cliente OpenVPN oficial.' });
        }
      }, 20000);
    });
  }

  async connectWarp() {
    const det = await this.detect();
    if (!det.warp) return { ok: false, error: 'Cloudflare WARP não instalado — instale o WARP para usar esta opção.' };
    return new Promise((resolve) => {
      execFile(det.warpPath, ['connect'], { timeout: 15000 }, (err, stdout, stderr) => {
        if (err) {
          this._lastError = String((stderr || err.message || err));
          return resolve({ ok: false, error: 'Não foi possível conectar o WARP: ' + this._lastError });
        }
        this._active = { id: 'warp', name: 'Cloudflare WARP', type: 'warp', since: new Date().toISOString() };
        resolve({ ok: true, active: this._active, note: 'O WARP escolhe o servidor sozinho (Cloudflare).' });
      });
    });
  }

  disconnect() {
    if (this._active && this._active.type === 'wireguard') {
      const cfg = this.listConfigs().find((c) => c.id === this._active.id);
      if (cfg) {
        which('wg-quick').then((wg) => {
          if (wg) spawn(wg, ['down', path.join(this.dir, cfg.file)], { windowsHide: true });
        });
      }
    }
    if (this._active && this._active.type === 'warp') {
      which('warp-cli').then((warp) => {
        if (warp) execFile(warp, ['disconnect'], { timeout: 10000 }, () => {});
      });
    }
    if (this._child) {
      try { this._child.kill(); } catch { /* ignora */ }
      this._child = null;
    }
    this._active = null;
    return { ok: true };
  }
}

module.exports = { VpnManager };
