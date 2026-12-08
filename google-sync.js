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
// ainda está pendente, em vez de falhar silenciosamente. O passo a passo
// para criar as credenciais está em `docs/guia-login-google-oauth.md`.
//
// Erros: toda falha do fluxo devolve um código curto e estável (`error`) e
// uma mensagem pronta para mostrar ao usuário (`message`), em pt-BR — ver
// `GoogleSync.describeError()`. Os códigos não mudam (a interface e o
// smoke test dependem deles); só o texto é livre. Nenhuma falha deste
// módulo é silenciosa: erro de rede, de auth ou de arquivo aparece com o
// motivo provável e o que tentar.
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

// Guia de configuração das credenciais (para o dono do Brisa criar o
// client ID/secret no Google Cloud Console).
const SETUP_GUIDE = 'docs/guia-login-google-oauth.md';

// Mensagens de erro em pt-BR, prontas para mostrar na interface. A chave é
// o código curto e estável do erro; o valor explica o motivo provável e o
// que tentar. Nunca inventar um motivo: quando a causa não é conhecida, a
// mensagem diz para tentar de novo.
const ERROR_MESSAGES = {
  'config-pending': 'A sincronização com o Google ainda não foi configurada: falta o arquivo google-oauth.json com as credenciais do Google (client ID e client secret). Siga o passo a passo em ' + SETUP_GUIDE + ' para criar as credenciais no Google Cloud Console e colocá-las no Brisa.',
  'config-invalid': 'O arquivo google-oauth.json existe, mas está inválido (JSON quebrado ou sem client_id). Apague o arquivo e baixe de novo seguindo o passo a passo em ' + SETUP_GUIDE + '.',
  'credenciais-recusadas': 'O Google recusou as credenciais do arquivo google-oauth.json (client_id ou client_secret incorretos). Baixe o JSON de novo no Google Cloud Console seguindo o passo a passo em ' + SETUP_GUIDE + '.',
  'cancelado': 'Login cancelado. Você pode tentar entrar com o Google de novo quando quiser.',
  'tempo-esgotado': 'O login demorou demais e expirou (5 minutos sem concluir). Tente entrar com o Google de novo.',
  'erro-local': 'Não foi possível abrir o login do Google neste computador (o endereço local do Brisa não pôde ser usado). Feche o Brisa e abra de novo para tentar outra vez.',
  'not-signed-in': 'Você não está conectado ao Google no Brisa (ou a sessão expirou). Entre com o Google de novo em Configurações → Sincronizar pelo Google Drive.',
  'sem-conexao': 'Sem conexão com o Google. Verifique sua internet e tente de novo.',
  'acesso-negado': 'O Google negou o acesso (conta sem permissão ou acesso revogado). Entre com o Google de novo; se continuar, revogue o acesso do Brisa na sua conta Google e entre novamente.',
  'login-expirado': 'O código de login expirou ou já foi usado. Feche a janela do Google e tente entrar de novo.',
  'muitas-tentativas': 'O Google recusou por excesso de tentativas. Aguarde alguns minutos e tente de novo.',
  'drive-indisponivel': 'O Google Drive não respondeu agora. Tente de novo em alguns minutos.',
  'falha-salvar-tokens': 'O login foi concluído, mas não foi possível guardar a sessão neste computador. Verifique o espaço em disco e tente de novo.',
  'login-falhou': 'Não foi possível concluir o login com o Google. Tente de novo.',
};

// Cria um Error com código estável (`err.code`) e mensagem em pt-BR.
function codedError(code, detail) {
  const err = new Error(ERROR_MESSAGES[code] + (detail ? ' (' + detail + ')' : ''));
  err.code = code;
  return err;
}

// Classifica um erro (código, Error ou texto) numa mensagem em pt-BR para
// mostrar ao usuário. Aceita o código direto ('config-pending'), um Error
// com `.code`, ou um Error comum (usa a mensagem dele quando já é clara).
function describeError(codeOrError) {
  const code = typeof codeOrError === 'string'
    ? codeOrError
    : (codeOrError && codeOrError.code) || '';
  if (code && ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];
  const msg = codeOrError && codeOrError.message ? String(codeOrError.message) : '';
  if (/fetch failed|network|ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|offline/i.test(msg)) {
    return ERROR_MESSAGES['sem-conexao'];
  }
  if (msg) return msg;
  return 'Ocorreu um erro inesperado na sincronização com o Google. Tente de novo.';
}

// fetch que transforma falha de rede (sem internet, DNS, Google fora do ar)
// num erro com código 'sem-conexao' e mensagem clara, em vez do
// "fetch failed" cru do Node.
async function googleFetch(url, options) {
  try {
    return await fetch(url, options);
  } catch (err) {
    const e = codedError('sem-conexao');
    e.cause = err;
    throw e;
  }
}

// Transforma um HTTP de erro do Google num erro com código e mensagem em
// pt-BR. 401/403 = acesso negado (conta sem permissão ou revogada);
// 429 = excesso de tentativas; 5xx = Google fora do ar no momento.
function httpError(status, context) {
  if (status === 401 || status === 403) return codedError('acesso-negado', 'HTTP ' + status);
  if (status === 429) return codedError('muitas-tentativas', 'HTTP ' + status);
  if (status >= 500) return codedError('drive-indisponivel', 'HTTP ' + status);
  const err = new Error((context || 'O Google respondeu com um erro') + ' (HTTP ' + status + '). Tente de novo.');
  err.code = 'drive-indisponivel';
  return err;
}

// Lê o corpo JSON de uma resposta do Google; se vier quebrado, vira erro
// de Drive indisponível em vez de estourar um SyntaxError cru.
async function readGoogleJson(res, context) {
  try {
    return await res.json();
  } catch {
    throw codedError('drive-indisponivel', context || 'resposta inválida do Google');
  }
}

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
    // Último problema encontrado ao ler google-oauth.json:
    // null | 'missing' (arquivo não existe) | 'invalid-json' (JSON quebrado)
    // | 'no-client-id' (JSON válido, sem client_id).
    this._credentialsProblem = null;
    // Último motivo de falha da espera pelo código de login
    // ('tempo-esgotado' | 'erro-local'); null quando não houve falha.
    this._lastAuthError = null;
  }

  // --- Credenciais do desenvolvedor (Google Cloud Console) -----------------
  // Aceita tanto { "client_id", "client_secret" } quanto o formato do JSON
  // baixado do console ("installed": { client_id, client_secret }).
  // Devolve null quando não há credenciais — e guarda o motivo em
  // `this._credentialsProblem` (ver `getCredentialsProblem()`), em vez de
  // falhar silenciosamente: arquivo ausente e arquivo inválido são
  // problemas diferentes e pedem mensagens diferentes.
  loadCredentials() {
    this._credentialsProblem = null;
    let raw;
    try {
      raw = JSON.parse(fs.readFileSync(this.credentialsPath, 'utf8'));
    } catch (err) {
      this._credentialsProblem = err && err.code === 'ENOENT' ? 'missing' : 'invalid-json';
      if (this._credentialsProblem === 'invalid-json') {
        console.error('[brisa] google-oauth.json inválido (JSON quebrado):', err.message);
      }
      return null;
    }
    const inner = raw.installed || raw.web || raw;
    const clientId = inner.client_id || raw.client_id;
    const clientSecret = inner.client_secret || raw.client_secret || '';
    if (!clientId) {
      this._credentialsProblem = 'no-client-id';
      console.error('[brisa] google-oauth.json sem client_id — baixe o JSON de novo seguindo ' + SETUP_GUIDE);
      return null;
    }
    return { clientId, clientSecret };
  }
  isConfigured() { return !!this.loadCredentials(); }

  // Motivo da falta de credenciais: null (configurado) | 'missing' |
  // 'invalid-json' | 'no-client-id'. A interface usa isso para mostrar a
  // mensagem certa em vez de um "não configurado" genérico.
  getCredentialsProblem() {
    this.loadCredentials();
    return this._credentialsProblem;
  }

  // Mensagem em pt-BR explicando o que falta para configurar o login,
  // com o caminho do guia. Devolve null quando já está configurado.
  static describeError(codeOrError) { return describeError(codeOrError); }

  getStatus() {
    const tokens = this._loadTokens();
    const configured = this.isConfigured();
    return {
      configured,
      // Código do problema das credenciais (null quando configurado), para
      // a interface mostrar a mensagem certa sem adivinhar o motivo.
      credentialsProblem: configured ? null : (this._credentialsProblem || 'missing'),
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
      return true;
    } catch (err) {
      // Antes isto falhava silenciosamente e o usuário só descobria na
      // próxima abertura (tinha que entrar de novo sem saber por quê).
      console.error('[brisa] falha ao salvar tokens do Google:', err.message);
      return false;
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
    } catch (err) {
      // Arquivo de tokens corrompido ou ilegível: o usuário aparece como
      // desconectado. Não apaga o arquivo sozinho (pode ser um problema
      // temporário de disco), mas avisa no log em vez de sumir em silêncio.
      if (err && err.code !== 'ENOENT') {
        console.warn('[brisa] arquivo de tokens do Google ilegível, será preciso entrar de novo:', err.message);
      }
      return null;
    }
  }

  _loadState() {
    try { return JSON.parse(fs.readFileSync(this.statePath, 'utf8')); } catch { return {}; }
  }
  _saveState(state) {
    try { fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2), 'utf8'); } catch { /* ignora */ }
  }

  // --- Login OAuth2 com PKCE (redirect loopback local) -----------------------
  // Devolve sempre { ok, error?, message?, email? }: `error` é o código
  // curto e estável, `message` é o texto em pt-BR pronto para a interface.
  async signIn() {
    const creds = this.loadCredentials();
    if (!creds) {
      // 'config-pending' = arquivo ausente; 'config-invalid' = arquivo
      // presente mas inválido. O código 'config-pending' é o que o smoke
      // test e a interface esperam para o caso sem credenciais.
      const code = this._credentialsProblem === 'missing' ? 'config-pending' : 'config-invalid';
      return { ok: false, error: code, message: describeError(code) };
    }
    const verifier = GoogleSync.createVerifier();
    const challenge = GoogleSync.createChallenge(verifier);
    const code = await this._waitForAuthCode(creds, challenge);
    if (!code) {
      const errCode = this._lastAuthError || 'cancelado';
      return { ok: false, error: errCode, message: describeError(errCode) };
    }
    let tokens;
    try {
      tokens = await this._exchangeCode(creds, code, verifier);
    } catch (err) {
      return { ok: false, error: (err && err.code) || 'login-falhou', message: describeError(err) };
    }
    // Mantém o refresh_token antigo se o Google não devolver um novo.
    const old = this._loadTokens();
    if (!tokens.refresh_token && old && old.refresh_token) tokens.refresh_token = old.refresh_token;
    try {
      const res = await googleFetch(GOOGLE_USERINFO_URL, {
        headers: { Authorization: 'Bearer ' + tokens.access_token },
      });
      if (res.ok) {
        const u = await readGoogleJson(res, 'perfil do Google');
        tokens.email = u.email || null;
      } else {
        // O e-mail é só exibição; o login segue sem ele. Mas avisa no log,
        // em vez de ignorar a falha como antes.
        console.warn('[brisa] não foi possível ler o e-mail da conta Google (HTTP ' + res.status + '); login segue sem ele.');
      }
    } catch (err) {
      console.warn('[brisa] não foi possível ler o e-mail da conta Google:', err.message, '; login segue sem ele.');
    }
    if (!this._saveTokens(tokens)) {
      return { ok: false, error: 'falha-salvar-tokens', message: describeError('falha-salvar-tokens') };
    }
    return { ok: true, email: tokens.email || null };
  }

  signOut() {
    this._tokens = null;
    try { fs.rmSync(this.tokensPath, { force: true }); } catch (err) {
      console.error('[brisa] falha ao apagar os tokens do Google ao sair:', err.message);
    }
    this._saveState({});
    return { ok: true };
  }

  _waitForAuthCode(creds, challenge) {
    this._lastAuthError = null;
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
        // Antes, timeout e cancelamento pelo usuário davam o mesmo erro
        // genérico; agora o timeout tem código e mensagem próprios.
        this._lastAuthError = 'tempo-esgotado';
        resolve(null);
      }, 5 * 60 * 1000);
      server.on('error', (err) => {
        clearTimeout(timer);
        console.error('[brisa] não foi possível abrir o endereço local do login Google:', err.message);
        this._lastAuthError = 'erro-local';
        resolve(null);
      });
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
    const res = await googleFetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      // Lê o motivo que o Google devolveu (ex.: invalid_client,
      // invalid_grant) para dizer o que realmente aconteceu, em vez de
      // só mostrar o número do HTTP.
      let googleError = '';
      try { const data = await res.json(); googleError = data.error || data.error_description || ''; } catch { /* ignora */ }
      if (googleError === 'invalid_client') {
        throw codedError('credenciais-recusadas', 'o Google recusou o client_id/client_secret do google-oauth.json');
      }
      if (googleError === 'invalid_grant') {
        throw codedError('login-expirado', 'o Google recusou o código de login');
      }
      throw httpError(res.status, 'Falha ao concluir o login com o Google');
    }
    const data = await readGoogleJson(res, 'resposta do login do Google');
    if (!data.access_token) throw codedError('login-falhou', 'o Google respondeu sem o token de acesso');
    return {
      access_token: data.access_token,
      refresh_token: data.refresh_token || null,
      expiry_date: Date.now() + (data.expires_in || 3600) * 1000,
      email: null,
    };
  }

  async _getAccessToken() {
    const tokens = this._loadTokens();
    if (!tokens) throw codedError('not-signed-in');
    if (tokens.access_token && tokens.expiry_date && Date.now() < tokens.expiry_date - 60000) {
      return tokens.access_token;
    }
    if (!tokens.refresh_token) throw codedError('not-signed-in');
    const creds = this.loadCredentials();
    if (!creds) throw codedError('config-pending');
    const body = new URLSearchParams({
      client_id: creds.clientId,
      refresh_token: tokens.refresh_token,
      grant_type: 'refresh_token',
    });
    if (creds.clientSecret) body.set('client_secret', creds.clientSecret);
    const res = await googleFetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      // Só desloga quando o Google diz que o refresh_token não vale mais
      // (acesso revogado ou credenciais trocadas). Erro temporário (Google
      // fora do ar, excesso de tentativas) NÃO desloga: antes, qualquer
      // HTTP de erro apagava a sessão do usuário sem motivo.
      if (res.status === 400 || res.status === 401 || res.status === 403) {
        console.warn('[brisa] sessão do Google inválida (HTTP ' + res.status + ' ao renovar o token); saindo da conta.');
        this.signOut();
        throw codedError('not-signed-in');
      }
      throw httpError(res.status, 'Falha ao renovar a sessão do Google');
    }
    const data = await readGoogleJson(res, 'resposta da renovação do token');
    if (!data.access_token) throw codedError('drive-indisponivel', 'o Google respondeu sem o token de acesso');
    const updated = {
      ...tokens,
      access_token: data.access_token,
      expiry_date: Date.now() + (data.expires_in || 3600) * 1000,
    };
    if (!this._saveTokens(updated)) {
      console.warn('[brisa] token renovado, mas não foi possível guardá-lo; a sessão pode expirar antes da hora.');
    }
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
    const listRes = await googleFetch(
      DRIVE_FILES_URL + '?spaces=appDataFolder&q=' + encodeURIComponent("name='" + BACKUP_FILE_NAME + "'") +
      '&fields=files(id,name,modifiedTime)',
      { headers: { Authorization: 'Bearer ' + accessToken } },
    );
    if (!listRes.ok) throw httpError(listRes.status, 'Falha ao acessar o Google Drive');
    const list = await readGoogleJson(listRes, 'lista de arquivos do Google Drive');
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
    const upRes = await googleFetch(url, {
      method: existing ? 'PATCH' : 'POST',
      headers: {
        Authorization: 'Bearer ' + accessToken,
        'Content-Type': 'multipart/related; boundary=' + boundary,
      },
      body,
    });
    if (!upRes.ok) throw httpError(upRes.status, 'Falha ao enviar o backup para o Google Drive');
    const saved = await readGoogleJson(upRes, 'resposta do envio do backup');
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
    const listRes = await googleFetch(
      DRIVE_FILES_URL + '?spaces=appDataFolder&q=' + encodeURIComponent("name='" + BACKUP_FILE_NAME + "'") +
      '&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc',
      { headers: { Authorization: 'Bearer ' + accessToken } },
    );
    if (!listRes.ok) throw httpError(listRes.status, 'Falha ao acessar o Google Drive');
    const list = await readGoogleJson(listRes, 'lista de arquivos do Google Drive');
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
    const dlRes = await googleFetch(DRIVE_FILES_URL + '/' + file.id + '?alt=media', {
      headers: { Authorization: 'Bearer ' + accessToken },
    });
    if (!dlRes.ok) throw httpError(dlRes.status, 'Falha ao baixar o backup do Google Drive');
    const data = await readGoogleJson(dlRes, 'backup baixado do Google Drive');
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
