'use strict';
// ---------------------------------------------------------------------------
// Sincronização com o Google (via Google Drive) — Brisa
//
// O que é: backup do histórico e dos favoritos na pasta do app do usuário no
// Google Drive (appDataFolder) e restauração em outro computador. O usuário
// entra com a conta do Google (OAuth2 com PKCE, redirect loopback local) e
// os tokens ficam guardados de forma cifrada em userData.
//
// O que NÃO é: isto NÃO é o Chrome Sync do Google — o Chrome Sync só existe
// no Chrome oficial e não está disponível para navegadores de terceiros.
// Por isso a interface sempre diz "Sincronizar pelo Google Drive", nunca
// promete sincronizar senhas, abas abertas ou o "sync do Chrome".
//
// Credenciais: o OAuth do Google exige um client ID (e client secret, no
// caso de app desktop) criado no Google Cloud Console com a Drive API
// ativada. As credenciais ficam em `google-oauth.json` na raiz do projeto
// (nunca commitar — está no .gitignore). Sem esse arquivo, o botão
// "Entrar com Google" mostra uma mensagem explicando que a configuração
// ainda está pendente, em vez de falhar silenciosamente.
// ---------------------------------------------------------------------------
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const { shell, safeStorage } = require('electron');

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';
const SCOPES = 'openid email https://www.googleapis.com/auth/drive.appdata';
const BACKUP_FILE_NAME = 'brisa-backup.json';

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

class GoogleSync {
  constructor(userDataDir, credentialsPath) {
    this.userDataDir = userDataDir;
    this.credentialsPath = credentialsPath;
    this.tokensPath = path.join(userDataDir, 'google-tokens.json');
    this.statePath = path.join(userDataDir, 'google-sync-state.json');
    this._tokens = null; // cache em memória
    this._lastRedirectUri = null;
  }

  // --- Credenciais do desenvolvedor (Google Cloud Console) -----------------
  // Aceita tanto { "client_id", "client_secret" } quanto o formato do JSON
  // baixado do console ("installed": { client_id, client_secret }).
  loadCredentials() {
    try {
      const raw = JSON.parse(fs.readFileSync(this.credentialsPath, 'utf8'));
      const inner = raw.installed || raw.web || raw;
      const clientId = inner.client_id || raw.client_id;
      const clientSecret = inner.client_secret || raw.client_secret || '';
      if (!clientId) return null;
      return { clientId, clientSecret };
    } catch {
      return null;
    }
  }
  isConfigured() { return !!this.loadCredentials(); }

  getStatus() {
    const tokens = this._loadTokens();
    return {
      configured: this.isConfigured(),
      signedIn: !!(tokens && tokens.refresh_token),
      email: (tokens && tokens.email) || null,
    };
  }

  // --- PKCE (RFC 7636) ------------------------------------------------------
  static createVerifier() { return base64url(crypto.randomBytes(32)); }
  static createChallenge(verifier) {
    return base64url(crypto.createHash('sha256').update(verifier).digest());
  }

  // --- Tokens (cifrados em userData) ----------------------------------------
  // No Windows/macOS o safeStorage do Electron usa o cofre do sistema
  // (DPAPI/Keychain). No Linux sem chaveiro, o safeStorage pode não estar
  // disponível — nesse caso os tokens são cifrados (AES-256-GCM) com uma
  // chave derivada do caminho do userData. Isso ofusca os tokens no disco,
  // mas NÃO é tão seguro quanto o cofre do sistema: quem tiver acesso aos
  // arquivos do perfil consegue decifrar. O README deixa isso claro.
  _localKey() {
    return crypto.createHash('sha256').update('brisa-google-sync|' + this.userDataDir).digest();
  }
  _encrypt(plain) {
    if (safeStorage.isEncryptionAvailable()) {
      return { method: 'safeStorage', data: safeStorage.encryptString(plain).toString('base64') };
    }
    const key = this._localKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return { method: 'local', data: Buffer.concat([iv, tag, enc]).toString('base64') };
  }
  _decrypt(stored) {
    if (!stored || typeof stored.data !== 'string') return '';
    if (stored.method === 'safeStorage') {
      try { return safeStorage.decryptString(Buffer.from(stored.data, 'base64')); } catch { return ''; }
    }
    try {
      const key = this._localKey();
      const buf = Buffer.from(stored.data, 'base64');
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const enc = buf.subarray(28);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    } catch { return ''; }
  }
  _saveTokens(tokens) {
    this._tokens = tokens;
    try {
      fs.writeFileSync(this.tokensPath, JSON.stringify(this._encrypt(JSON.stringify(tokens))), 'utf8');
      try { fs.chmodSync(this.tokensPath, 0o600); } catch { /* Windows não tem chmod */ }
    } catch (err) {
      console.error('[brisa] falha ao salvar tokens do Google:', err.message);
    }
  }
  _loadTokens() {
    if (this._tokens) return this._tokens;
    try {
      const stored = JSON.parse(fs.readFileSync(this.tokensPath, 'utf8'));
      const plain = this._decrypt(stored);
      if (!plain) return null;
      this._tokens = JSON.parse(plain);
      return this._tokens;
    } catch { return null; }
  }

  _loadState() {
    try { return JSON.parse(fs.readFileSync(this.statePath, 'utf8')); } catch { return {}; }
  }
  _saveState(state) {
    try { fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2), 'utf8'); } catch { /* ignora */ }
  }

  // --- Login OAuth2 com PKCE (redirect loopback local) -----------------------
  async signIn() {
    const creds = this.loadCredentials();
    if (!creds) return { ok: false, error: 'config-pending' };
    const verifier = GoogleSync.createVerifier();
    const challenge = GoogleSync.createChallenge(verifier);
    const code = await this._waitForAuthCode(creds, challenge);
    if (!code) return { ok: false, error: 'cancelado' };
    let tokens;
    try {
      tokens = await this._exchangeCode(creds, code, verifier);
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
    // Mantém o refresh_token antigo se o Google não devolver um novo.
    const old = this._loadTokens();
    if (!tokens.refresh_token && old && old.refresh_token) tokens.refresh_token = old.refresh_token;
    try {
      const res = await fetch(GOOGLE_USERINFO_URL, {
        headers: { Authorization: 'Bearer ' + tokens.access_token },
      });
      if (res.ok) {
        const u = await res.json();
        tokens.email = u.email || null;
      }
    } catch { /* e-mail é só exibição; segue sem ele */ }
    this._saveTokens(tokens);
    return { ok: true, email: tokens.email || null };
  }

  signOut() {
    this._tokens = null;
    try { fs.rmSync(this.tokensPath, { force: true }); } catch { /* ignora */ }
    this._saveState({});
    return { ok: true };
  }

  _waitForAuthCode(creds, challenge) {
    return new Promise((resolve) => {
      const server = http.createServer((req, res) => {
        try {
          const url = new URL(req.url, 'http://127.0.0.1');
          if (url.pathname === '/callback') {
            const code = url.searchParams.get('code');
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<html><body style="font-family:sans-serif;text-align:center;padding-top:60px">' +
              '<h1>Login concluído ✓</h1><p>Pode fechar esta janela e voltar ao Brisa.</p></body></html>');
            clearTimeout(timer);
            server.close(() => resolve(code));
          } else {
            res.writeHead(404); res.end();
          }
        } catch {
          res.writeHead(500); res.end();
        }
      });
      const timer = setTimeout(() => {
        try { server.close(); } catch { /* ignora */ }
        resolve(null);
      }, 5 * 60 * 1000);
      server.on('error', () => { clearTimeout(timer); resolve(null); });
      server.listen(0, '127.0.0.1', () => {
        const port = server.address().port;
        const redirectUri = 'http://127.0.0.1:' + port + '/callback';
        this._lastRedirectUri = redirectUri;
        const params = new URLSearchParams({
          client_id: creds.clientId,
          redirect_uri: redirectUri,
          response_type: 'code',
          scope: SCOPES,
          code_challenge: challenge,
          code_challenge_method: 'S256',
          access_type: 'offline',
          prompt: 'consent',
        });
        shell.openExternal(GOOGLE_AUTH_URL + '?' + params.toString());
      });
    });
  }

  async _exchangeCode(creds, code, verifier) {
    const body = new URLSearchParams({
      client_id: creds.clientId,
      code,
      code_verifier: verifier,
      grant_type: 'authorization_code',
      redirect_uri: this._lastRedirectUri,
    });
    if (creds.clientSecret) body.set('client_secret', creds.clientSecret);
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) throw new Error('Falha ao concluir o login com o Google (' + res.status + ').');
    const data = await res.json();
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token || null,
      expiry_date: Date.now() + (data.expires_in || 3600) * 1000,
      email: null,
    };
  }

  async _getAccessToken() {
    const tokens = this._loadTokens();
    if (!tokens) throw new Error('not-signed-in');
    if (tokens.access_token && tokens.expiry_date && Date.now() < tokens.expiry_date - 60000) {
      return tokens.access_token;
    }
    if (!tokens.refresh_token) throw new Error('not-signed-in');
    const creds = this.loadCredentials();
    if (!creds) throw new Error('config-pending');
    const body = new URLSearchParams({
      client_id: creds.clientId,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    });
    if (creds.clientSecret) body.set('client_secret', creds.clientSecret);
    const res = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      // Refresh inválido (ex.: acesso revogado no Google) -> desloga.
      this.signOut();
      throw new Error('not-signed-in');
    }
    const data = await res.json();
    const updated = {
      ...tokens,
      access_token: data.access_token,
      expiry_date: Date.now() + (data.expires_in || 3600) * 1000,
    };
    this._saveTokens(updated);
    return updated.access_token;
  }

  // --- Backup / restauração (Google Drive appDataFolder) ---------------------
  buildBackupPayload(historyItems, bookmarkItems) {
    return {
      version: 1,
      app: 'brisa',
      updatedAt: new Date().toISOString(),
      history: Array.isArray(historyItems) ? historyItems : [],
      bookmarks: Array.isArray(bookmarkItems) ? bookmarkItems : [],
    };
  }

  async uploadBackup(historyItems, bookmarkItems) {
    const accessToken = await this._getAccessToken();
    const payload = JSON.stringify(this.buildBackupPayload(historyItems, bookmarkItems));
    const listRes = await fetch(
      DRIVE_FILES_URL + '?spaces=appDataFolder&q=' + encodeURIComponent("name='" + BACKUP_FILE_NAME + "'") +
      '&fields=files(id,name,modifiedTime)',
      { headers: { Authorization: 'Bearer ' + accessToken } },
    );
    if (!listRes.ok) throw new Error('Falha ao acessar o Google Drive (' + listRes.status + ').');
    const list = await listRes.json();
    const existing = (list.files || [])[0] || null;
    const metadata = { name: BACKUP_FILE_NAME };
    if (!existing) metadata.parents = ['appDataFolder'];
    const boundary = 'brisa-' + Date.now().toString(36);
    const body =
      '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) + '\r\n' +
      '--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' +
      payload + '\r\n--' + boundary + '--';
    const url = existing
      ? DRIVE_UPLOAD_URL + '/' + existing.id + '?uploadType=multipart'
      : DRIVE_UPLOAD_URL + '?uploadType=multipart';
    const upRes = await fetch(url, {
      method: existing ? 'PATCH' : 'POST',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        'Content-Type': 'multipart/related; boundary=' + boundary,
      },
      body,
    });
    if (!upRes.ok) throw new Error('Falha ao enviar o backup para o Google Drive (' + upRes.status + ').');
    const saved = await upRes.json();
    const state = this._loadState();
    state.lastRemoteModified = saved.modifiedTime || new Date().toISOString();
    state.lastSyncAt = new Date().toISOString();
    this._saveState(state);
    return { ok: true, modifiedTime: state.lastRemoteModified };
  }

  // Baixa o backup do Drive só se houver uma versão mais nova do que a que
  // já temos (ou do que os dados locais). Nunca sobrescreve dados locais
  // mais recentes: a mesclagem (união por URL) é feita por quem chama.
  async downloadBackupIfNewer(localHistoryItems, localBookmarkItems) {
    const accessToken = await this._getAccessToken();
    const listRes = await fetch(
      DRIVE_FILES_URL + '?spaces=appDataFolder&q=' + encodeURIComponent("name='" + BACKUP_FILE_NAME + "'") +
      '&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc',
      { headers: { Authorization: 'Bearer ' + accessToken } },
    );
    if (!listRes.ok) throw new Error('Falha ao acessar o Google Drive (' + listRes.status + ').');
    const list = await listRes.json();
    const file = (list.files || [])[0];
    if (!file) return { ok: true, newer: false };
    const state = this._loadState();
    if (state.lastRemoteModified && file.modifiedTime <= state.lastRemoteModified) {
      return { ok: true, newer: false };
    }
    const localLatest = latestTimestamp([...(localHistoryItems || []), ...(localBookmarkItems || [])]);
    if (localLatest && file.modifiedTime <= localLatest) {
      return { ok: true, newer: false };
    }
    const dlRes = await fetch(DRIVE_FILES_URL + '/' + file.id + '?alt=media', {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    if (!dlRes.ok) throw new Error('Falha ao baixar o backup do Google Drive (' + dlRes.status + ').');
    const data = await dlRes.json();
    const state2 = this._loadState();
    state2.lastRemoteModified = file.modifiedTime;
    state2.lastSyncAt = new Date().toISOString();
    this._saveState(state2);
    return {
      ok: true,
      newer: true,
      updatedAt: file.modifiedTime,
      history: Array.isArray(data.history) ? data.history : [],
      bookmarks: Array.isArray(data.bookmarks) ? data.bookmarks : [],
    };
  }

  // União por URL: o item com o timestamp mais recente vence.
  static mergeItems(localItems, remoteItems) {
    const byUrl = new Map();
    for (const item of [...(localItems || []), ...(remoteItems || [])]) {
      if (!item || !item.url) continue;
      const ts = item.visitedAt || item.addedAt || '';
      const prev = byUrl.get(item.url);
      if (!prev) { byUrl.set(item.url, item); continue; }
      const prevTs = prev.visitedAt || prev.addedAt || '';
      if (ts >= prevTs) byUrl.set(item.url, item);
    }
    return [...byUrl.values()];
  }
}

function latestTimestamp(items) {
  let latest = '';
  for (const item of items || []) {
    const ts = item && (item.visitedAt || item.addedAt);
    if (ts && ts > latest) latest = ts;
  }
  return latest || null;
}

module.exports = { GoogleSync, BACKUP_FILE_NAME };
