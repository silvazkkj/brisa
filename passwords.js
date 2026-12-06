/**
 * Brisa — Gerenciador de senhas (v1.0.5).
 *
 * As senhas NUNCA ficam em texto puro no disco. O arquivo logins.json
 * guarda um único blob criptografado:
 *  - método "safeStorage": o Electron criptografa com o cofre do sistema
 *    (DPAPI no Windows, Keychain no macOS, chaveiro no Linux quando há).
 *  - método "local-key": quando o safeStorage não está disponível (ex.:
 *    Linux sem chaveiro), usa AES-256-GCM com uma chave aleatória guardada
 *    em logins.key no mesmo diretório de dados do usuário. Não é tão
 *    forte quanto o DPAPI (quem tiver acesso aos arquivos do usuário e à
 *    chave lê as senhas), mas as senhas seguem sem ficar em texto puro —
 *    e a interface avisa que as senhas ficam só neste PC.
 *
 * Formato do arquivo: { version: 1, method, data } onde data é base64 do
 * texto cifrado (safeStorage) ou do pacote iv+tag+ciphertext (local-key).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

class PasswordStore {
  constructor(dir, safeStorage) {
    this.dir = dir;
    this.file = path.join(dir, 'logins.json');
    this.keyFile = path.join(dir, 'logins.key');
    this.safeStorage = safeStorage || null;
    this._cache = null;
  }

  get method() {
    try {
      if (this.safeStorage && typeof this.safeStorage.isEncryptionAvailable === 'function'
        && this.safeStorage.isEncryptionAvailable()) return 'safeStorage';
    } catch { /* cai para local-key */ }
    return 'local-key';
  }

  _localKey() {
    try {
      if (fs.existsSync(this.keyFile)) return fs.readFileSync(this.keyFile);
    } catch { /* recria abaixo */ }
    const key = crypto.randomBytes(32);
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      fs.writeFileSync(this.keyFile, key, { mode: 0o600 });
    } catch { /* segue: a chave fica só em memória nesta sessão */ }
    return key;
  }

  _encrypt(plainText) {
    const method = this.method;
    if (method === 'safeStorage') {
      const buf = this.safeStorage.encryptString(plainText);
      return { method, data: buf.toString('base64') };
    }
    const key = this._localKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const ciphertext = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return { method, data: Buffer.concat([iv, tag, ciphertext]).toString('base64') };
  }

  _decrypt(stored) {
    if (!stored || typeof stored.data !== 'string') return null;
    if (stored.method === 'safeStorage') {
      if (!this.safeStorage || typeof this.safeStorage.decryptString !== 'function') return null;
      try { return this.safeStorage.decryptString(Buffer.from(stored.data, 'base64')); }
      catch { return null; }
    }
    if (stored.method === 'local-key') {
      try {
        const key = this._localKey();
        const raw = Buffer.from(stored.data, 'base64');
        const iv = raw.subarray(0, 12);
        const tag = raw.subarray(12, 28);
        const ciphertext = raw.subarray(28);
        const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
        decipher.setAuthTag(tag);
        return decipher.update(ciphertext, undefined, 'utf8') + decipher.final('utf8');
      } catch { return null; }
    }
    return null;
  }

  load() {
    if (this._cache) return this._cache;
    let items = [];
    try {
      const stored = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      const plain = this._decrypt(stored);
      if (plain) {
        const parsed = JSON.parse(plain);
        if (Array.isArray(parsed)) items = parsed;
      }
    } catch { /* sem arquivo ou corrompido: começa vazio */ }
    this._cache = items;
    return items;
  }

  save(items) {
    this._cache = items;
    try {
      fs.mkdirSync(this.dir, { recursive: true });
      const stored = this._encrypt(JSON.stringify(items));
      stored.version = 1;
      fs.writeFileSync(this.file, JSON.stringify(stored, null, 2), { mode: 0o600, encoding: 'utf8' });
      return { ok: true, method: stored.method };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  }

  list() {
    return this.load().map((l) => ({ ...l }));
  }

  // Lista pública (sem a senha) para a tela de Configurações.
  listPublic() {
    return this.load().map((l) => ({
      id: l.id, origin: l.origin, username: l.username,
      createdAt: l.createdAt, updatedAt: l.updatedAt, source: l.source || 'brisa',
    }));
  }

  findForOrigin(origin) {
    if (!origin) return null;
    let host = origin;
    try { host = new URL(origin).origin; } catch { /* usa como está */ }
    return this.load().find((l) => {
      try { return new URL(l.origin).origin === host; } catch { return l.origin === host; }
    }) || null;
  }

  upsert({ origin, username, password, source }) {
    if (!origin || !username || !password) return { ok: false, error: 'Dados incompletos.' };
    const items = this.load();
    let host = origin;
    try { host = new URL(origin).origin; } catch { /* usa como está */ }
    const existing = items.find((l) => {
      try { return new URL(l.origin).origin === host && l.username === username; }
      catch { return l.origin === host && l.username === username; }
    });
    const now = new Date().toISOString();
    if (existing) {
      existing.password = password;
      existing.updatedAt = now;
      if (source) existing.source = source;
    } else {
      items.push({
        id: 'login-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
        origin: host, username, password, createdAt: now, updatedAt: now, source: source || 'brisa',
      });
    }
    const saved = this.save(items);
    return saved.ok ? { ok: true, method: saved.method } : saved;
  }

  update(id, { username, password }) {
    const items = this.load();
    const item = items.find((l) => l.id === id);
    if (!item) return { ok: false, error: 'Login não encontrado.' };
    if (typeof username === 'string' && username.trim()) item.username = username.trim();
    if (typeof password === 'string' && password) item.password = password;
    item.updatedAt = new Date().toISOString();
    return this.save(items);
  }

  remove(id) {
    const items = this.load().filter((l) => l.id !== id);
    return this.save(items);
  }
}

module.exports = { PasswordStore };
