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
    const isWin = process.platform === 'win32';
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const fileExists = (p) => { try { return !!p && fs.existsSync(p); } catch { return false; } };
    const firstExisting = (list) => list.find((p) => fileExists(p)) || null;

    // WireGuard: no Windows NÃO existe `wg-quick` (é um script Unix) — o
    // cliente oficial traz `wireguard.exe` (serviço de túnel) e `wg.exe`.
    // A detecção antiga só procurava `wg-quick`, então no Windows sempre
    // dizia "não instalado" mesmo com o WireGuard instalado.
    let wg = await which('wg-quick');
    let wgMode = wg ? 'wg-quick' : null;
    if (isWin) {
      const wgExe = await which('wireguard.exe')
        || firstExisting([path.join(pf, 'WireGuard', 'wireguard.exe'), path.join(pf86, 'WireGuard', 'wireguard.exe')]);
      const wgCli = await which('wg.exe')
        || firstExisting([path.join(pf, 'WireGuard', 'wg.exe'), path.join(pf86, 'WireGuard', 'wg.exe')]);
      if (wgExe) { wg = wgExe; wgMode = 'tunnel-service'; }
      else if (wgCli) { wg = wgCli; wgMode = 'wg-cli-only'; }
    }
    // OpenVPN: além do PATH, procura o caminho padrão de instalação.
    let ovpn = await which('openvpn');
    if (!ovpn && isWin) {
      ovpn = firstExisting([
        path.join(pf, 'OpenVPN', 'bin', 'openvpn.exe'),
        path.join(pf86, 'OpenVPN', 'bin', 'openvpn.exe'),
      ]);
    }
    // Cloudflare WARP: além do PATH, procura a pasta padrão, o diretório
    // registrado na instalação e o serviço do Windows (que indica o WARP
    // instalado mesmo sem o warp-cli no PATH).
    let warp = await which('warp-cli');
    if (!warp && isWin) {
      warp = firstExisting([
        path.join(pf, 'Cloudflare', 'Cloudflare WARP', 'warp-cli.exe'),
        path.join(pf86, 'Cloudflare', 'Cloudflare WARP', 'warp-cli.exe'),
      ]);
      if (!warp) {
        try {
          const regOut = await new Promise((resolve) => {
            execFile('reg', ['query', 'HKLM\\SOFTWARE\\Cloudflare\\Cloudflare WARP', '/v', 'InstallDir'], { timeout: 5000 }, (err, stdout) => resolve(err ? '' : String(stdout || '')));
          });
          const m = regOut.match(/InstallDir\s+REG_SZ\s+(.+)/);
          if (m) { const p = path.join(m[1].trim(), 'warp-cli.exe'); if (fileExists(p)) warp = p; }
        } catch { /* sem registro */ }
      }
    }
    let warpInstalled = !!warp;
    if (!warpInstalled && isWin) {
      for (const svc of ['CloudflareWARP', 'Cloudflare WARP']) {
        try {
          const scOut = await new Promise((resolve) => {
            execFile('sc', ['query', svc], { timeout: 5000 }, (err, stdout) => resolve(err ? '' : String(stdout || '')));
          });
          if (/STATE\s*:/.test(scOut)) { warpInstalled = true; break; }
        } catch { /* ignora */ }
      }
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
      wireguard: !!wg, wireguardPath: wg, wireguardMode: wgMode,
      openvpn: !!ovpn, openvpnPath: ovpn,
      warp: !!warp, warpPath: warp, warpInstalled, warpConnected,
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
    let raw = '';
    try { raw = fs.readFileSync(filePath, 'utf8'); }
    catch { return { ok: false, error: 'Não foi possível ler o arquivo. Verifique se ele não está aberto em outro programa e tente novamente.' }; }
    let type = null;
    if (ext === '.conf' || /^\s*\[Interface\]/m.test(raw)) type = 'wireguard';
    else if (ext === '.ovpn' || /^\s*(client|remote\s+\S+)/m.test(raw)) type = 'openvpn';
    if (!type) return { ok: false, error: 'Formato não reconhecido. Importe um arquivo .conf (WireGuard) ou .ovpn (OpenVPN) — o arquivo deve ser a configuração exportada pelo seu provedor de VPN.' };
    // Valida o conteúdo já na importação, para falhar com explicação clara
    // aqui em vez de falhar sem motivo na hora de conectar.
    if (type === 'wireguard') {
      if (!/^\s*PrivateKey\s*=/m.test(raw)) return { ok: false, error: 'Este arquivo parece ser WireGuard, mas não tem a chave privada ([Interface] sem PrivateKey). Exporte novamente a configuração completa no app ou no site do seu provedor de VPN.' };
      if (!/^\s*\[Peer\]/m.test(raw)) return { ok: false, error: 'Este arquivo WireGuard não tem nenhum servidor ([Peer]). Exporte novamente a configuração completa no app ou no site do seu provedor de VPN.' };
    }
    if (type === 'openvpn') {
      if (!/^\s*remote\s+\S+/m.test(raw)) return { ok: false, error: 'Este arquivo OpenVPN não informa o endereço do servidor (linha "remote"). Exporte novamente a configuração completa no app ou no site do seu provedor de VPN.' };
    }
    // OpenVPN que pede usuário e senha sem indicar arquivo de credenciais:
    // o Brisa não coleta senhas de VPN — registra para avisar na conexão.
    const needsAuth = type === 'openvpn' && /^\s*auth-user-pass\s*$/m.test(raw);
    const id = 'vpn-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
    const destName = id + (type === 'wireguard' ? '.conf' : '.ovpn');
    const dest = path.join(this.dir, destName);
    fs.copyFileSync(filePath, dest);
    const name = path.basename(filePath).replace(/\.(conf|ovpn)$/i, '');
    const state = this._loadState();
    state.configs = state.configs || [];
    state.configs.push({ id, name, type, file: destName, importedAt: new Date().toISOString(), needsAuth: !!needsAuth });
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
        return { ok: false, error: 'WireGuard não instalado — instale o WireGuard para usar esta configuração. Depois de instalar, feche e abra o Brisa novamente.' };
      }
      if (det.wireguardMode === 'wg-cli-only') {
        return { ok: false, error: 'O WireGuard está instalado, mas sem o serviço de túnel (wireguard.exe). Abra o app WireGuard e importe esta configuração por lá, ou reinstale o WireGuard completo.' };
      }
      if (process.platform === 'win32' && det.wireguardMode === 'tunnel-service') {
        // Windows: sobe o túnel como serviço do Windows (exige administrador).
        const tunnelName = path.basename(file, '.conf');
        return new Promise((resolve) => {
          execFile(det.wireguardPath, ['/installtunnelservice', file], { windowsHide: true, timeout: 30000 }, (err, stdout, stderr) => {
            if (err) {
              const detail = String(stderr || stdout || err.message || '').trim().split('\n').pop();
              this._lastError = detail;
              return resolve({ ok: false, error: 'O WireGuard recusou a conexão (' + detail + '). Verifique se o Brisa foi aberto como administrador e se a configuração é válida.' });
            }
            this._active = { id: cfg.id, name: cfg.name, type: 'wireguard', since: new Date().toISOString(), tunnelName, clientPath: det.wireguardPath };
            resolve({ ok: true, active: this._active });
          });
        });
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
            this._active = { id: cfg.id, name: cfg.name, type: 'wireguard', since: new Date().toISOString(), clientPath: det.wireguardPath };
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
      return { ok: false, error: 'OpenVPN não instalado — instale o OpenVPN para usar esta configuração. Depois de instalar, feche e abra o Brisa novamente.' };
    }
    if (cfg.needsAuth) {
      return { ok: false, error: 'Esta configuração pede usuário e senha. O Brisa não pede senhas de VPN — use o cliente OpenVPN oficial com esta configuração, ou edite o arquivo .ovpn para indicar o arquivo de credenciais (auth-user-pass caminho-do-arquivo).' };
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
          this._active = { id: cfg.id, name: cfg.name, type: 'openvpn', since: new Date().toISOString(), clientPath: det.openvpnPath };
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
        this._active = { id: 'warp', name: 'Cloudflare WARP', type: 'warp', since: new Date().toISOString(), clientPath: det.warpPath };
        resolve({ ok: true, active: this._active, note: 'O WARP escolhe o servidor sozinho (Cloudflare).' });
      });
    });
  }

  disconnect() {
    if (this._active && this._active.type === 'wireguard') {
      if (this._active.tunnelName && this._active.clientPath) {
        // Windows: remove o serviço de túnel criado na conexão.
        execFile(this._active.clientPath, ['/uninstalltunnelservice', this._active.tunnelName], { windowsHide: true, timeout: 15000 }, () => {});
      } else {
        const cfg = this.listConfigs().find((c) => c.id === this._active.id);
        if (cfg) {
          const wg = this._active.clientPath;
          if (wg) spawn(wg, ['down', path.join(this.dir, cfg.file)], { windowsHide: true });
        }
      }
    }
    if (this._active && this._active.type === 'warp') {
      // Usa o caminho do warp-cli guardado na conexão: no Windows ele pode
      // ter sido achado pela pasta padrão, fora do PATH.
      const warp = this._active.clientPath;
      if (warp) execFile(warp, ['disconnect'], { timeout: 10000 }, () => {});
      else which('warp-cli').then((w) => { if (w) execFile(w, ['disconnect'], { timeout: 10000 }, () => {}); });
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
