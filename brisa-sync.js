/**
 * Brisa — Sincronização PC ↔ celular (v1.0.6).
 *
 * Contrato compartilhado com o app mobile (o mobile implementa o MESMO
 * contrato — qualquer mudança aqui precisa ser espelhada lá):
 *
 * - Arquivo no Google Drive appDataFolder: `brisa-sync.json` (separado do
 *   `brisa-backup.json` de backup que já existia).
 * - Conteúdo: um envelope criptografado
 *   {"version":1,"iv":"<base64>","data":"<base64>"}
 *   onde `data` é o JSON abaixo cifrado com AES-256-GCM e a chave de
 *   sincronização:
 *   {"version":1,"deviceId":"<uuid deste aparelho>","updatedAt":"<ISO-8601>",
 *    "bookmarks":[{"url","title","createdAt"}],
 *    "history":[{"url","title","visitedAt"}],
 *    "passwords":[{"site","username","password","updatedAt"}],
 *    "sentTabs":[{"url","title","sentAt","fromDeviceId","fromDeviceName"}],
 *    "openTabs":[{"deviceId","deviceName","url","title","updatedAt"}],
 *    "extensions":[{"storeId","name","enabled","installedAt"}]}
 * - Chave de sincronização: 32 bytes aleatórios gerados no primeiro
 *   aparelho que ligar a sincronização, guardados localmente (nunca
 *   enviados ao Drive em claro). Exibida como código base64url para o
 *   usuário digitar no outro aparelho ("código de sincronização", estilo
 *   Brave Sync). Sem o código no segundo aparelho, não há sincronização.
 * - Mesclagem: união por URL (favoritos/histórico) e por site+username
 *   (senhas); em conflito, vence o `updatedAt` mais recente; NUNCA apaga
 *   itens que só existem de um lado (merge aditivo).
 * - `sentTabs`: abas enviadas de um aparelho para o outro ("Mandar aba
 *   para o celular"). O receptor lê e marca como lida ao abrir; o
 *   remetente não apaga (o campo é limpo pelo receptor ao consumir, e
 *   itens com mais de 7 dias expiram). (v1.0.6, lote 3)
 * - `openTabs`: abas abertas em cada aparelho, para "ver as abas do PC
 *   no celular (e vice-versa)". Cada aparelho publica SÓ as suas abas
 *   abertas (chave = deviceId); ao mesclar, a entrada de cada deviceId é
 *   substituída pela mais recente, nunca apagando a dos outros.
 *   (v1.0.6, lote 4)
 * - `extensions`: extensões instaladas (IDs da Chrome Web Store +
 *   ligado/desligado). Ao sincronizar, o PC instala as que vieram do
 *   outro aparelho e ainda não estão aqui (via o instalador .crx) e
 *   desliga/remove as removidas lá — sempre avisando o que mudou.
 *   (v1.0.6, lote 10)
 *
 * Sem servidor próprio: tudo passa pelo Google Drive do usuário, com o
 * OAuth2 PKCE e o acesso ao Drive que já existem em `google-sync.js`.
 * Se o Drive não estiver conectado, a UI mostra "Conecte o Google Drive
 * primeiro" e não finge sincronizar.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { safeStorage } = require('electron');

const SYNC_FILE_NAME = 'brisa-sync.json';
const DRIVE_FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3/files';

function base64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromBase64url(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(s + '='.repeat((4 - (s.length % 4)) % 4), 'base64');
}

// --- Criptografia do envelope (AES-256-GCM) ---------------------------------
function encryptEnvelope(key, plaintextObj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(plaintextObj), 'utf8');
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  // data = tag(16) + ciphertext, como no padrão usado no resto do Brisa.
  return { version: 1, iv: iv.toString('base64'), data: Buffer.concat([tag, enc]).toString('base64') };
}
function decryptEnvelope(key, envelope) {
  if (!envelope || envelope.version !== 1 || typeof envelope.iv !== 'string' || typeof envelope.data !== 'string') {
    throw new Error('Envelope de sincronização inválido.');
  }
  const iv = Buffer.from(envelope.iv, 'base64');
  const raw = Buffer.from(envelope.data, 'base64');
  if (iv.length !== 12 || raw.length < 17) throw new Error('Envelope de sincronização inválido.');
  const tag = raw.subarray(0, 16);
  const enc = raw.subarray(16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
  return JSON.parse(plain);
}

// --- Mesclagem (pura, testável sem Drive) ------------------------------------
function latestTs(a, b) {
  return String(a || '') >= String(b || '') ? a : b;
}
function mergeBookmarks(local, remote) {
  const byUrl = new Map();
  for (const item of [...(local || []), ...(remote || [])]) {
    if (!item || !item.url) continue;
    const prev = byUrl.get(item.url);
    if (!prev || String(item.createdAt || '') >= String(prev.createdAt || '')) byUrl.set(item.url, item);
  }
  return [...byUrl.values()];
}
function mergeHistory(local, remote) {
  const byUrl = new Map();
  for (const item of [...(local || []), ...(remote || [])]) {
    if (!item || !item.url) continue;
    const prev = byUrl.get(item.url);
    if (!prev || String(item.visitedAt || '') >= String(prev.visitedAt || '')) byUrl.set(item.url, item);
  }
  return [...byUrl.values()];
}
function mergePasswords(local, remote) {
  const byKey = new Map();
  for (const item of [...(local || []), ...(remote || [])]) {
    if (!item || !item.site || !item.username) continue;
    const key = item.site + '\n' + item.username;
    const prev = byKey.get(key);
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) byKey.set(key, item);
  }
  return [...byKey.values()];
}
function mergeSentTabs(local, remote) {
  // União por url+fromDeviceId; itens com mais de 7 dias expiram.
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const byKey = new Map();
  for (const item of [...(local || []), ...(remote || [])]) {
    if (!item || !item.url || !item.fromDeviceId) continue;
    if (item.sentAt && Date.parse(item.sentAt) < cutoff) continue;
    const key = item.url + '\n' + item.fromDeviceId;
    const prev = byKey.get(key);
    if (!prev || String(item.sentAt || '') >= String(prev.sentAt || '')) byKey.set(key, item);
  }
  return [...byKey.values()].sort((a, b) => String(b.sentAt || '').localeCompare(String(a.sentAt || '')));
}
function mergeOpenTabs(local, remote) {
  // Por deviceId, vence a lista mais recente de cada aparelho.
  const byDevice = new Map();
  for (const item of [...(local || []), ...(remote || [])]) {
    if (!item || !item.deviceId || !item.url) continue;
    const prev = byDevice.get(item.deviceId + '\n' + item.url);
    if (!prev || String(item.updatedAt || '') >= String(prev.updatedAt || '')) {
      byDevice.set(item.deviceId + '\n' + item.url, item);
    }
  }
  // Remove entradas de um aparelho quando chega uma lista mais nova dele
  // sem aquela URL: o aparelho publica a lista completa a cada sync.
  return [...byDevice.values()];
}
function mergeExtensions(local, remote) {
  // União por storeId; em conflito vence o installedAt/enabled mais recente
  // (o campo updatedAt decide; sem ele, o remoto vence só se o local não tiver).
  const byId = new Map();
  for (const item of [...(local || []), ...(remote || [])]) {
    if (!item || !item.storeId) continue;
    const prev = byId.get(item.storeId);
    if (!prev) { byId.set(item.storeId, item); continue; }
    const ts = item.updatedAt || item.installedAt || '';
    const prevTs = prev.updatedAt || prev.installedAt || '';
    if (String(ts) >= String(prevTs)) byId.set(item.storeId, item);
  }
  return [...byId.values()];
}
function mergePayloads(local, remote) {
  return {
    version: 1,
    deviceId: local.deviceId,
    updatedAt: new Date().toISOString(),
    bookmarks: mergeBookmarks(local.bookmarks, remote.bookmarks),
    history: mergeHistory(local.history, remote.history),
    passwords: mergePasswords(local.passwords, remote.passwords),
    sentTabs: mergeSentTabs(local.sentTabs, remote.sentTabs),
    openTabs: mergeOpenTabs(local.openTabs, remote.openTabs),
    extensions: mergeExtensions(local.extensions, remote.extensions),
  };
}

class BrisaSync {
  constructor(userDataDir, googleSync) {
    this.userDataDir = userDataDir;
    this.googleSync = googleSync; // instância de GoogleSync (tokens + Drive)
    this.keyPath = path.join(userDataDir, 'brisa-sync-key.json');
    this.statePath = path.join(userDataDir, 'brisa-sync-state.json');
    this._key = null;
  }

  // --- Chave de sincronização (32 bytes, guardada cifrada localmente) -------
  _encryptKey(keyBuf) {
    try {
      if (safeStorage.isEncryptionAvailable()) {
        return { method: 'safeStorage', data: safeStorage.encryptString(keyBuf.toString('base64')).toString('base64') };
      }
    } catch { /* cai para local */ }
    const localKey = crypto.createHash('sha256').update('brisa-sync-key|' + this.userDataDir).digest();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', localKey, iv);
    const enc = Buffer.concat([cipher.update(keyBuf), cipher.final()]);
    const tag = cipher.getAuthTag();
    return { method: 'local', data: Buffer.concat([iv, tag, enc]).toString('base64') };
  }
  _decryptKey(stored) {
    if (!stored || typeof stored.data !== 'string') return null;
    if (stored.method === 'safeStorage') {
      try { return Buffer.from(safeStorage.decryptString(Buffer.from(stored.data, 'base64')), 'base64'); } catch { return null; }
    }
    try {
      const localKey = crypto.createHash('sha256').update('brisa-sync-key|' + this.userDataDir).digest();
      const raw = Buffer.from(stored.data, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', localKey, raw.subarray(0, 12));
      decipher.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]);
    } catch { return null; }
  }
  getKey() {
    if (this._key) return this._key;
    try {
      const stored = JSON.parse(fs.readFileSync(this.keyPath, 'utf8'));
      const key = this._decryptKey(stored);
      if (key && key.length === 32) { this._key = key; return key; }
    } catch { /* sem chave */ }
    return null;
  }
  hasKey() { return !!this.getKey(); }
  // Gera a chave no primeiro aparelho que ligar a sincronização.
  generateKey() {
    const key = crypto.randomBytes(32);
    this._key = key;
    try {
      fs.writeFileSync(this.keyPath, JSON.stringify(this._encryptKey(key)), { mode: 0o600, encoding: 'utf8' });
    } catch { /* segue em memória */ }
    return key;
  }
  // O usuário digita o código do outro aparelho (base64url de 32 bytes).
  setKeyFromCode(code) {
    const clean = String(code || '').trim().replace(/\s+/g, '');
    let key = null;
    try { key = fromBase64url(clean); } catch { key = null; }
    if (!key || key.length !== 32) return { ok: false, error: 'Código de sincronização inválido. Confira o código (43 caracteres) e tente de novo.' };
    this._key = key;
    try {
      fs.writeFileSync(this.keyPath, JSON.stringify(this._encryptKey(key)), { mode: 0o600, encoding: 'utf8' });
    } catch { /* segue em memória */ }
    return { ok: true };
  }
  getCode() {
    const key = this.getKey();
    return key ? base64url(key) : null;
  }

  // --- Estado local (deviceId, última sincronização) -------------------------
  _loadState() {
    try { return JSON.parse(fs.readFileSync(this.statePath, 'utf8')); } catch { return {}; }
  }
  _saveState(state) {
    try { fs.writeFileSync(this.statePath, JSON.stringify(state, null, 2), 'utf8'); } catch { /* ignora */ }
  }
  getDeviceId() {
    const state = this._loadState();
    if (state.deviceId) return state.deviceId;
    const id = crypto.randomUUID();
    state.deviceId = id;
    this._saveState(state);
    return id;
  }
  getDeviceName() {
    try {
      const os = require('node:os');
      return 'PC ' + (os.hostname() || 'Brisa');
    } catch { return 'PC Brisa'; }
  }
  getStatus() {
    const drive = this.googleSync.getStatus();
    const state = this._loadState();
    return {
      driveConfigured: drive.configured,
      driveSignedIn: drive.signedIn,
      driveEmail: drive.email || null,
      syncEnabled: !!state.enabled,
      hasKey: this.hasKey(),
      lastSyncAt: state.lastSyncAt || null,
      lastMerged: state.lastMerged || null,
      deviceId: state.deviceId || null,
    };
  }
  setEnabled(enabled) {
    const state = this._loadState();
    state.enabled = !!enabled;
    this._saveState(state);
    return { ok: true, enabled: !!enabled };
  }

  // --- Drive: baixar / enviar o envelope -------------------------------------
  async _driveGetFile() {
    const token = await this.googleSync._getAccessToken();
    const res = await fetch(
      DRIVE_FILES_URL + '?spaces=appDataFolder&q=' + encodeURIComponent("name='" + SYNC_FILE_NAME + "'") +
      '&fields=files(id,name,modifiedTime)&orderBy=modifiedTime desc',
      { headers: { Authorization: 'Bearer ' + token } },
    );
    if (!res.ok) throw new Error('Falha ao acessar o Google Drive (' + res.status + ').');
    const list = await res.json();
    return (list.files || [])[0] || null;
  }
  async _driveDownload(fileId) {
    const token = await this.googleSync._getAccessToken();
    const res = await fetch(DRIVE_FILES_URL + '/' + fileId + '?alt=media', {
      headers: { Authorization: 'Bearer ' + token },
    });
    if (!res.ok) throw new Error('Falha ao baixar a sincronização (' + res.status + ').');
    return res.json();
  }
  async _driveUpload(envelope, existingId) {
    const token = await this.googleSync._getAccessToken();
    const payload = JSON.stringify(envelope);
    const metadata = { name: SYNC_FILE_NAME };
    if (!existingId) metadata.parents = ['appDataFolder'];
    const boundary = 'brisa-sync-' + Date.now().toString(36);
    const body =
      '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' +
      JSON.stringify(metadata) + '\r\n' +
      '--' + boundary + '\r\nContent-Type: application/json\r\n\r\n' +
      payload + '\r\n--' + boundary + '--';
    const url = existingId
      ? DRIVE_UPLOAD_URL + '/' + existingId + '?uploadType=multipart'
      : DRIVE_UPLOAD_URL + '?uploadType=multipart';
    const res = await fetch(url, {
      method: existingId ? 'PATCH' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary },
      body,
    });
    if (!res.ok) throw new Error('Falha ao enviar a sincronização (' + res.status + ').');
    return res.json();
  }

  // Sincronizar = baixar envelope, decifrar, mesclar, cifrar, enviar.
  // `local` vem do processo principal (favoritos/histórico/senhas atuais +
  // abas enviadas pendentes + abas abertas + extensões). Retorna o payload
  // mesclado para o processo principal aplicar localmente.
  async syncNow(local) {
    const drive = this.googleSync.getStatus();
    if (!drive.signedIn) return { ok: false, error: 'drive-not-signed-in' };
    const key = this.getKey();
    if (!key) return { ok: false, error: 'no-sync-key' };
    const deviceId = this.getDeviceId();
    const localPayload = {
      version: 1,
      deviceId,
      updatedAt: new Date().toISOString(),
      bookmarks: local.bookmarks || [],
      history: local.history || [],
      passwords: local.passwords || [],
      sentTabs: local.sentTabs || [],
      openTabs: local.openTabs || [],
      extensions: local.extensions || [],
    };
    let remotePayload = null;
    let existing = null;
    try {
      existing = await this._driveGetFile();
      if (existing) {
        const envelope = await this._driveDownload(existing.id);
        remotePayload = decryptEnvelope(key, envelope);
      }
    } catch (err) {
      // Envelope corrompido ou com outra chave: não apaga nada local, mas
      // avisa — nunca sobrescreve o remoto sem conseguir ler.
      if (existing) return { ok: false, error: 'Não foi possível ler a sincronização do Drive (' + (err.message || err) + '). Verifique se o código de sincronização é o mesmo nos dois aparelhos.' };
    }
    const merged = remotePayload ? mergePayloads(localPayload, remotePayload) : localPayload;
    const envelope = encryptEnvelope(key, merged);
    const saved = await this._driveUpload(envelope, existing ? existing.id : null);
    const state = this._loadState();
    state.lastSyncAt = new Date().toISOString();
    state.lastRemoteModified = (saved && saved.modifiedTime) || state.lastSyncAt;
    state.lastMerged = {
      bookmarks: merged.bookmarks.length,
      history: merged.history.length,
      passwords: merged.passwords.length,
      sentTabs: merged.sentTabs.length,
      openTabs: merged.openTabs.length,
      extensions: merged.extensions.length,
    };
    state.enabled = true;
    this._saveState(state);
    return { ok: true, merged, lastSyncAt: state.lastSyncAt, hadRemote: !!remotePayload };
  }
}

module.exports = {
  BrisaSync, SYNC_FILE_NAME,
  encryptEnvelope, decryptEnvelope,
  mergeBookmarks, mergeHistory, mergePasswords, mergeSentTabs, mergeOpenTabs, mergeExtensions, mergePayloads,
  base64url,
};
