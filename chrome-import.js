/**
 * Brisa — Importação do Chrome (v1.0.5).
 *
 * Lê o perfil do Chrome no Windows SEM alterar nada dele:
 *  - Favoritos: arquivo "Bookmarks" (JSON do Chrome).
 *  - Histórico: cópia temporária do arquivo "History" (SQLite) — o
 *    original nunca é aberto (o Chrome trava o arquivo enquanto roda).
 *  - Senhas: arquivo "Login Data" (SQLite) + chave de "Local State".
 *    Senhas v10/v11 são AES-256-GCM com uma chave que o Chrome protege
 *    com DPAPI; o Electron (safeStorage) descriptografa o blob DPAPI no
 *    Windows. Senhas antigas (DPAPI direto) também são tentadas. Cada
 *    senha que não puder ser descriptografada é CONTADA (não inventada):
 *    o relatório final diz quantas vieram e quantas ficaram para trás.
 *
 * O leitor SQLite é puro JavaScript (sem dependência nativa): lê páginas
 * b-tree de tabela, registros e páginas de overflow. Serve para os
 * arquivos pequenos do Chrome (History, Login Data).
 */
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

// ---------------------------------------------------------------------------
// Leitor SQLite mínimo (somente leitura)
// ---------------------------------------------------------------------------
function readVarint(buf, pos) {
  let result = 0n;
  for (let i = 0; i < 9; i++) {
    const b = buf[pos + i];
    if (i === 8) {
      result = (result << 8n) | BigInt(b);
      return { value: Number(result), next: pos + 9 };
    }
    result = (result << 7n) | BigInt(b & 0x7f);
    if ((b & 0x80) === 0) return { value: Number(result), next: pos + i + 1 };
  }
  return { value: Number(result), next: pos + 9 };
}

function serialTypeLength(serial) {
  if (serial === 0) return 0;
  if (serial === 1) return 1;
  if (serial === 2) return 2;
  if (serial === 3) return 3;
  if (serial === 4) return 4;
  if (serial === 5) return 6;
  if (serial === 6 || serial === 7) return 8;
  if (serial === 8) return 0;
  if (serial === 9) return 0;
  if (serial === 12 || serial === 13) return 0;
  if (serial >= 13 && serial % 2 === 1) return (serial - 13) / 2;
  if (serial >= 12 && serial % 2 === 0) return (serial - 12) / 2;
  return 0;
}

function parseRecord(payload, textEncoding) {
  const headerLenInfo = readVarint(payload, 0);
  const headerLen = headerLenInfo.value;
  let pos = headerLenInfo.next;
  const serials = [];
  while (pos < headerLen) {
    const s = readVarint(payload, pos);
    serials.push(s.value);
    pos = s.next;
  }
  let dataPos = headerLen;
  const values = serials.map((serial) => {
    const len = serialTypeLength(serial);
    const slice = payload.subarray(dataPos, dataPos + len);
    dataPos += len;
    if (serial === 0) return null;
    if (serial >= 1 && serial <= 6) {
      let v = 0n;
      for (const b of slice) v = (v << 8n) | BigInt(b);
      if (slice.length > 0 && slice[0] & 0x80) v -= 1n << BigInt(slice.length * 8);
      return Number(v);
    }
    if (serial === 7) return slice.readDoubleBE(0);
    if (serial === 8) return 0;
    if (serial === 9) return 1;
    if (serial >= 13 && serial % 2 === 1) {
      if (textEncoding === 2) return slice.toString('utf16le');
      if (textEncoding === 3) {
        const swapped = Buffer.from(slice);
        if (swapped.length % 2 === 0) swapped.swap16();
        return swapped.toString('utf16le');
      }
      return slice.toString('utf8');
    }
    if (serial >= 12 && serial % 2 === 0) return Buffer.from(slice);
    return null;
  });
  return values;
}

class SqliteReader {
  constructor(filePath) {
    this.buf = fs.readFileSync(filePath);
    if (this.buf.length < 100 || this.buf.toString('ascii', 0, 16) !== 'SQLite format 3\0') {
      throw new Error('O arquivo não é um banco SQLite válido.');
    }
    this.pageSize = this.buf.readUInt16BE(16) || 65536;
    this.textEncoding = this.buf.readUInt32BE(56); // 1 = UTF-8, 2 = UTF-16le, 3 = UTF-16be
    this.usableSize = this.pageSize - this.buf[20];
  }

  page(pageNo) {
    const start = (pageNo - 1) * this.pageSize;
    return this.buf.subarray(start, start + this.pageSize);
  }

  // Lê todas as linhas de uma tabela (rootPage) seguindo a b-tree.
  readTable(rootPage) {
    const rows = [];
    const walk = (pageNo) => {
      const pg = this.page(pageNo);
      const base = pageNo === 1 ? 100 : 0; // página 1 tem o cabeçalho de 100 bytes
      const type = pg[base];
      if (type === 0x0d) {
        // Página folha de tabela.
        const nCells = pg.readUInt16BE(base + 3);
        const cellPtrArray = base + 8;
        for (let i = 0; i < nCells; i++) {
          const cellOff = pg.readUInt16BE(cellPtrArray + i * 2);
          const row = this.readTableLeafCell(pg, cellOff);
          if (row !== null) rows.push(row);
        }
      } else if (type === 0x05) {
        // Página interior de tabela: filhos + ponteiro mais à direita.
        const nCells = pg.readUInt16BE(base + 3);
        const cellPtrArray = base + 12;
        for (let i = 0; i < nCells; i++) {
          const cellOff = pg.readUInt16BE(cellPtrArray + i * 2);
          const child = pg.readUInt32BE(cellOff);
          walk(child);
        }
        walk(pg.readUInt32BE(base + 8));
      }
    };
    walk(rootPage);
    return rows;
  }

  readOverflow(firstPage, totalLen, alreadyRead) {
    const chunks = [];
    let remaining = totalLen - alreadyRead;
    let pageNo = firstPage;
    while (pageNo !== 0 && remaining > 0) {
      const pg = this.page(pageNo);
      const next = pg.readUInt32BE(0);
      const take = Math.min(remaining, this.usableSize - 4);
      chunks.push(Buffer.from(pg.subarray(4, 4 + take)));
      remaining -= take;
      pageNo = next;
    }
    return Buffer.concat(chunks);
  }

  readTableLeafCell(pg, off) {
    let pos = off;
    const payloadLenInfo = readVarint(pg, pos);
    pos = payloadLenInfo.next;
    const payloadLen = payloadLenInfo.value;
    const rowidInfo = readVarint(pg, pos);
    pos = rowidInfo.next;
    const rowid = rowidInfo.value;
    // Carga útil local (algoritmo da especificação do SQLite para
    // páginas-folha de tabela).
    const usable = this.usableSize;
    const minLocal = ((usable - 12) * 32) / 255 - 23;
    const maxLocal = usable - 35;
    let localLen;
    if (payloadLen <= maxLocal) localLen = payloadLen;
    else {
      localLen = minLocal + ((payloadLen - minLocal) % (usable - 4));
      if (localLen > maxLocal) localLen = minLocal;
    }
    let payload = Buffer.from(pg.subarray(pos, pos + localLen));
    if (payloadLen > localLen) {
      const overflowPage = pg.readUInt32BE(pos + localLen);
      payload = Buffer.concat([payload, this.readOverflow(overflowPage, payloadLen, localLen)]);
    }
    const values = parseRecord(payload, this.textEncoding);
    return { rowid, values };
  }

  // Procura a tabela no sqlite_master (página 1) e devolve suas linhas.
  tableRows(tableName) {
    const master = this.readTable(1);
    let rootPage = null;
    let columns = null;
    for (const row of master) {
      // sqlite_master: type, name, tbl_name, rootpage, sql
      const [type, name, , root, sql] = row.values;
      if (type === 'table' && name === tableName) {
        rootPage = root;
        const m = /\(\s*([\s\S]*)\)\s*$/.exec(String(sql || ''));
        if (m) {
          columns = m[1].split(',').map((c) => c.trim().split(/\s+/)[0].replace(/["'`]/g, '')).filter(Boolean);
        }
        break;
      }
    }
    if (rootPage == null) return { columns: [], rows: [] };
    const raw = this.readTable(rootPage);
    return { columns: columns || [], rows: raw.map((r) => r.values) };
  }
}

// ---------------------------------------------------------------------------
// Perfil do Chrome
// ---------------------------------------------------------------------------
// Raiz do "User Data" do Chrome. No Windows real é
// %LOCALAPPDATA%\Google\Chrome\User Data. Na VM não há Chrome: o teste
// aponta BRISA_CHROME_USER_DATA para um perfil simulado.
function chromeUserDataRoot() {
  if (process.env.BRISA_CHROME_USER_DATA) return process.env.BRISA_CHROME_USER_DATA;
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    return path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'User Data');
  }
  return null;
}

function findChromeProfiles() {
  const root = chromeUserDataRoot();
  if (!root || !fs.existsSync(root)) return { root, profiles: [] };
  const profiles = [];
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return { root, profiles }; }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    if (entry.name !== 'Default' && !/^Profile \d+$/.test(entry.name)) continue;
    const dir = path.join(root, entry.name);
    const hasBookmarks = fs.existsSync(path.join(dir, 'Bookmarks'));
    const hasHistory = fs.existsSync(path.join(dir, 'History'));
    const hasLogins = fs.existsSync(path.join(dir, 'Login Data'));
    if (!hasBookmarks && !hasHistory && !hasLogins) continue;
    let displayName = entry.name === 'Default' ? 'Perfil padrão' : entry.name;
    try {
      const prefs = JSON.parse(fs.readFileSync(path.join(dir, 'Preferences'), 'utf8'));
      if (prefs && prefs.profile && prefs.profile.name) displayName = String(prefs.profile.name);
    } catch { /* sem nome no Preferences: usa o nome da pasta */ }
    profiles.push({ id: entry.name, name: displayName, dir, hasBookmarks, hasHistory, hasLogins });
  }
  return { root, profiles };
}

// Tempo do Chrome (microssegundos desde 1601-01-01) -> ISO.
function chromeTimeToIso(microseconds) {
  try {
    const ms = Math.floor(Number(microseconds) / 1000) - 11644473600000;
    if (!Number.isFinite(ms) || ms < 0) return new Date().toISOString();
    return new Date(ms).toISOString();
  } catch {
    return new Date().toISOString();
  }
}

function parseChromeBookmarks(filePath) {
  const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const items = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'url' && node.url && /^https?:\/\//.test(node.url)) {
      items.push({
        title: String(node.name || node.url),
        url: String(node.url),
        addedAt: node.date_added ? chromeTimeToIso(node.date_added) : new Date().toISOString(),
      });
      return;
    }
    if (Array.isArray(node.children)) node.children.forEach(walk);
  };
  if (data && data.roots) {
    for (const key of Object.keys(data.roots)) walk(data.roots[key]);
  }
  return items;
}

function readChromeHistory(filePath) {
  // Copia temporária: o Chrome trava o arquivo original enquanto roda.
  const tmp = path.join(os.tmpdir(), 'brisa-chrome-history-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
  fs.copyFileSync(filePath, tmp);
  try {
    const db = new SqliteReader(tmp);
    const { columns, rows } = db.tableRows('urls');
    const urlIdx = columns.indexOf('url');
    const titleIdx = columns.indexOf('title');
    const visitIdx = columns.indexOf('last_visit_time');
    if (urlIdx < 0) return [];
    return rows
      .map((r) => ({
        url: String(r[urlIdx] || ''),
        title: String((titleIdx >= 0 && r[titleIdx]) || r[urlIdx] || ''),
        visitedAt: visitIdx >= 0 ? chromeTimeToIso(r[visitIdx]) : new Date().toISOString(),
      }))
      .filter((h) => /^https?:\/\//.test(h.url));
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignora */ }
  }
}

// ---------------------------------------------------------------------------
// Senhas do Chrome (DPAPI + AES-256-GCM)
// ---------------------------------------------------------------------------
// safeStorage é injetado pelo chamador (o processo principal do Electron):
// no Windows ele descriptografa blobs DPAPI. Fora do Windows (ou sem
// chaveiro) ele pode não estar disponível — nesse caso nenhuma senha vem
// e o relatório diz isso com honestidade.
function getChromeEncryptionKey(profileDir, safeStorage) {
  const localStatePath = path.join(path.dirname(profileDir), 'Local State');
  if (!fs.existsSync(localStatePath)) return { key: null, reason: 'sem Local State' };
  let localState;
  try { localState = JSON.parse(fs.readFileSync(localStatePath, 'utf8')); } catch { return { key: null, reason: 'Local State inválido' }; }
  const encKeyB64 = localState && localState.os_crypt && localState.os_crypt.encrypted_key;
  if (!encKeyB64) return { key: null, reason: 'sem chave no Local State' };
  const encKey = Buffer.from(String(encKeyB64), 'base64');
  if (encKey.subarray(0, 5).toString('ascii') !== 'DPAPI') return { key: null, reason: 'chave sem prefixo DPAPI' };
  if (!safeStorage || typeof safeStorage.decryptString !== 'function') {
    return { key: null, reason: 'safeStorage indisponível neste sistema' };
  }
  try {
    const key = safeStorage.decryptString(encKey.subarray(5));
    if (!key) return { key: null, reason: 'DPAPI não devolveu a chave' };
    return { key: Buffer.from(key, 'utf8'), reason: null };
  } catch (err) {
    return { key: null, reason: 'DPAPI falhou: ' + (err.message || err) };
  }
}

function decryptChromePassword(blob, aesKey, safeStorage) {
  if (!Buffer.isBuffer(blob) || blob.length === 0) return null;
  // Senhas antigas: o valor inteiro é um blob DPAPI.
  if (blob[0] === 0x01 && blob[1] === 0x00 && safeStorage && typeof safeStorage.decryptString === 'function') {
    try {
      const plain = safeStorage.decryptString(blob);
      if (plain) return plain;
    } catch { /* tenta o formato v10 abaixo */ }
  }
  // v10/v11: prefixo "v10"/"v11" + nonce (12) + ciphertext + tag (16).
  const prefix = blob.toString('ascii', 0, 3);
  if ((prefix === 'v10' || prefix === 'v11') && aesKey) {
    try {
      const nonce = blob.subarray(3, 15);
      const tag = blob.subarray(blob.length - 16);
      const ciphertext = blob.subarray(15, blob.length - 16);
      const decipher = crypto.createDecipheriv('aes-256-gcm', aesKey, nonce);
      decipher.setAuthTag(tag);
      return decipher.update(ciphertext, undefined, 'utf8') + decipher.final('utf8');
    } catch {
      return null;
    }
  }
  return null;
}

function readChromeLogins(profileDir, safeStorage) {
  const loginDataPath = path.join(profileDir, 'Login Data');
  const result = { logins: [], imported: 0, failed: 0, reason: null };
  if (!fs.existsSync(loginDataPath)) {
    result.reason = 'sem arquivo Login Data';
    return result;
  }
  const { key, reason } = getChromeEncryptionKey(profileDir, safeStorage);
  if (!key) {
    // Sem a chave não dá nem para tentar: conta quantas senhas existem
    // para o relatório ser honesto.
    try {
      const tmp = path.join(os.tmpdir(), 'brisa-chrome-logins-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
      fs.copyFileSync(loginDataPath, tmp);
      try {
        const db = new SqliteReader(tmp);
        const { rows } = db.tableRows('logins');
        result.failed = rows.length;
      } finally {
        try { fs.rmSync(tmp, { force: true }); } catch { /* ignora */ }
      }
    } catch { /* ignora */ }
    result.reason = reason || 'não foi possível obter a chave de descriptografia';
    return result;
  }
  const tmp = path.join(os.tmpdir(), 'brisa-chrome-logins-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8));
  fs.copyFileSync(loginDataPath, tmp);
  try {
    const db = new SqliteReader(tmp);
    const { columns, rows } = db.tableRows('logins');
    const originIdx = columns.indexOf('origin_url');
    const userIdx = columns.indexOf('username_value');
    const passIdx = columns.indexOf('password_value');
    const dateIdx = columns.indexOf('date_created');
    for (const r of rows) {
      const origin = originIdx >= 0 ? String(r[originIdx] || '') : '';
      const username = userIdx >= 0 ? String(r[userIdx] || '') : '';
      const blob = passIdx >= 0 ? r[passIdx] : null;
      if (!origin || !username || !blob) { result.failed++; continue; }
      const password = decryptChromePassword(Buffer.isBuffer(blob) ? blob : Buffer.from(blob), key, safeStorage);
      if (password === null || password === '') { result.failed++; continue; }
      result.logins.push({
        origin,
        username,
        password,
        createdAt: dateIdx >= 0 ? chromeTimeToIso(r[dateIdx]) : new Date().toISOString(),
        source: 'chrome',
      });
      result.imported++;
    }
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignora */ }
  }
  return result;
}

// ---------------------------------------------------------------------------
// Importação completa de um perfil
// ---------------------------------------------------------------------------
function importChromeProfile(profileDir, { safeStorage = null } = {}) {
  const result = {
    bookmarks: [],
    history: [],
    logins: [],
    passwordsImported: 0,
    passwordsFailed: 0,
    passwordReason: null,
    errors: [],
  };
  const bookmarksPath = path.join(profileDir, 'Bookmarks');
  if (fs.existsSync(bookmarksPath)) {
    try { result.bookmarks = parseChromeBookmarks(bookmarksPath); }
    catch (err) { result.errors.push('Favoritos: ' + (err.message || err)); }
  }
  const historyPath = path.join(profileDir, 'History');
  if (fs.existsSync(historyPath)) {
    try { result.history = readChromeHistory(historyPath); }
    catch (err) { result.errors.push('Histórico: ' + (err.message || err)); }
  }
  const loginRes = readChromeLogins(profileDir, safeStorage);
  result.logins = loginRes.logins;
  result.passwordsImported = loginRes.imported;
  result.passwordsFailed = loginRes.failed;
  result.passwordReason = loginRes.reason;
  return result;
}

module.exports = {
  SqliteReader,
  chromeUserDataRoot,
  findChromeProfiles,
  parseChromeBookmarks,
  readChromeHistory,
  readChromeLogins,
  importChromeProfile,
  chromeTimeToIso,
};
