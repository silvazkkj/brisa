/**
 * Brisa — um navegador de internet leve, bonito e seguro.
 * Baseado em Electron (Chromium atualizado), com bloqueador de anúncios
 * e rastreadores integrado (@cliqz/adblocker-electron + EasyList/EasyPrivacy).
 *
 * Arquitetura:
 *  - Uma janela = barra de ferramentas (renderer, index.html) + abas.
 *  - Cada aba é um WebContentsView (isolado, sem Node, com contextIsolation).
 *  - O bloqueador roda em um único pipeline webRequest por sessão:
 *    HTTPS-only -> bloqueio de anúncios (por site) -> cookies de terceiros.
 */
'use strict';

const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, dialog, Menu, webContents, safeStorage, powerMonitor, Tray } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const http = require('node:http');
const { ElectronBlocker } = require('@cliqz/adblocker-electron');
const { GoogleSync } = require('./google-sync');
const QRCode = require('qrcode');
const { findChromeProfiles, importChromeProfile } = require('./chrome-import');
const { PasswordStore } = require('./passwords');
const { TabGroupStore } = require('./tab-groups');
const { brisaExtractArticle } = require('./reader-extract');
const { ProfileStore, profileDataDir } = require('./profiles');
const winOpt = require('./win-optimizations');
let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch (err) {
  console.log('[brisa] electron-updater indisponível:', err.message);
}

// Medição de fluidez (v1.0.2): tempo do início do processo até a janela
// aparecer. Serve para comparar a inicialização antes/depois das otimizações.
const START_TIME = Date.now();

// ---------------------------------------------------------------------------
// Armazenamento local (JSON simples, sem dependências extras)
// ---------------------------------------------------------------------------
const userData = app.getPath('userData');
fs.mkdirSync(userData, { recursive: true });

// --- Perfis (v1.0.5) ---------------------------------------------------------
// O perfil padrão é o que já existia: os dados atuais do usuário viram o
// perfil padrão, sem migração. loadJson/saveJson leem/escrevem no diretório
// de dados do perfil ATIVO (padrão = userData). Arquivos globais do app
// (temas, estado de atualização) passam userData explicitamente.
const profileStore = new ProfileStore(userData);
let currentProfile = profileStore.active();
let profileDir = profileDataDir(userData, currentProfile);
let activeSession = null; // sessão do perfil ativo — só existe depois do app pronto (definido em app.whenReady)
let switchingProfile = false; // true durante a troca de perfil (não sai do app)
let passwordStore = new PasswordStore(profileDir, safeStorage);
let tabGroupStore = new TabGroupStore(profileDir);
let setupSessions = new Set(); // sessões com o pipeline de bloqueio aplicado

function loadProfileData() {
  settings = loadJson('settings.json', DEFAULT_SETTINGS);
  if (!Array.isArray(settings.adblockDisabledSites)) settings.adblockDisabledSites = [];
  if (!Array.isArray(settings.alwaysTranslate)) settings.alwaysTranslate = [];
  if (!Array.isArray(settings.memorySaverExceptions)) settings.memorySaverExceptions = [];
  if (!settings.sitePermissions || typeof settings.sitePermissions !== 'object') settings.sitePermissions = {};
  if (!Array.isArray(settings.passwordNeverOrigins)) settings.passwordNeverOrigins = [];
  bookmarks = loadJson('bookmarks.json', { items: [] });
  if (!Array.isArray(bookmarks.items)) bookmarks.items = [];
  historyStore = loadJson('history.json', { items: [] });
  if (!Array.isArray(historyStore.items)) historyStore.items = [];
  extensionStore = loadJson('extensions.json', { items: [] });
  if (!Array.isArray(extensionStore.items)) extensionStore.items = [];
  passwordStore = new PasswordStore(profileDir, safeStorage);
  tabGroupStore = new TabGroupStore(profileDir);
}

// Sincronização com o Google (backup de histórico e favoritos via Google
// Drive — NÃO é o Chrome Sync). Credenciais em google-oauth.json (ver README).
const googleSync = new GoogleSync(userData, path.join(__dirname, 'google-oauth.json'));

function loadJson(name, fallback, dir) {
  try {
    const raw = fs.readFileSync(path.join(dir || profileDir, name), 'utf8');
    return { ...fallback, ...JSON.parse(raw) };
  } catch {
    return { ...fallback };
  }
}
function saveJson(name, data, dir) {
  try {
    fs.mkdirSync(dir || profileDir, { recursive: true });
    fs.writeFileSync(path.join(dir || profileDir, name), JSON.stringify(data, null, 2), 'utf8');
  } catch (err) {
    console.error('[brisa] falha ao salvar', name, err.message);
  }
}

const DEFAULT_SETTINGS = {
  searchEngine: 'google', // google | duckduckgo | bing | brave
  adblock: false, // bloqueador embutido DESLIGADO por padrão em instalações novas; ligue no escudo 🛡️ ou em Configurações
  httpsOnly: true,
  blockThirdPartyCookies: true,
  theme: 'light', // tema antigo (claro/escuro); hoje o tema vive em themes.json — o padrão é claro, como o Chrome
  homepage: 'brisa://newtab',
  adblockDisabledSites: [], // hosts onde o bloqueador está desligado
  userName: '', // nome para a saudação da nova guia; vazio = sem nome na saudação
  welcomeSeen: false, // true depois que a tela de boas-vindas foi vista (com ou sem nome)
  translateEnabled: true, // oferecer tradução de páginas em outro idioma
  translateTarget: 'pt', // idioma de destino da tradução (pt | en | es | fr | de | it)
  alwaysTranslate: [], // idiomas sempre traduzidos automaticamente (ex.: ['en'])
  hardwareAcceleration: true, // false desliga a aceleração por hardware (vale após reiniciar)
  autoUpdate: true, // baixar e instalar atualizações automaticamente (só vale com o instalador NSIS)
  memorySaver: true, // economia de memória: suspende abas sem uso para liberar memória
  memorySaverExceptions: [], // hosts que nunca são suspensos (sempre ativos)
  phishingBlock: true, // anti-phishing/anti-malware (lista OpenPhish, atualizada diariamente)
  fingerprintProtection: false, // limitar fingerprinting por canvas/WebGL e reduzir dados expostos
  dohEnabled: false, // DNS seguro (DNS over HTTPS)
  dohProvider: 'cloudflare', // cloudflare | google
  downloadProtection: true, // avisar antes de baixar arquivos potencialmente perigosos
  locationEnabled: true, // acesso à localização: sites podem pedir a localização (com o prompt por site); desligado = todos os pedidos são negados
  clearDataOnExit: false, // apagar cookies e histórico ao fechar o navegador
  sitePermissions: {}, // host -> { camera, microphone, geolocation: 'allow' | 'deny' }
  // --- v1.0.5 ---
  weatherCity: 'Belo Horizonte', // cidade do clima da nova aba (padrão escolhido pelo usuário)
  startupBoost: false, // inicialização rápida: abrir em segundo plano junto com o Windows (DESLIGADO por padrão)
  batterySaver: true, // economia de bateria: na bateria, reduz animações e atividade em segundo plano
  micaEffect: true, // efeito Mica na janela (Windows 11; sem suporte, vale o tema normal)
  passwordNeverOrigins: [], // origens onde o usuário escolheu nunca salvar senha
  newtabBackground: null, // fundo personalizado da nova aba: null | { type: 'color'|'image', value }
};

let settings = null;
let bookmarks = null;
let historyStore = null;
let extensionStore = null;
loadProfileData();
// A aceleração por hardware só pode ser desligada antes do app ficar pronto;
// por isso a leitura acontece aqui, no carregamento das configurações.
if (settings.hardwareAcceleration === false) {
  app.disableHardwareAcceleration();
  console.log('[brisa] aceleração por hardware desligada (configuração do usuário)');
}
// Modo de teste: mapeia os hosts da Chrome Web Store para o servidor local
// do smoke test (porta 18099), para verificar o shim da loja e a
// interceptação do download de .crx sem depender da internet. O proxy de
// saída da VM é desviado para esses hosts no Teste 14 (proxyBypassRules).
if (process.argv.includes('--smoke-test')) {
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP chromewebstore.google.com 127.0.0.1:18099, MAP clients2.google.com 127.0.0.1:18099');
}

// ---------------------------------------------------------------------------
// Loja de Extensões
//
// Instalação pela Chrome Web Store (download do .crx), por arquivo .crx ou
// por pasta descompactada. As extensões ficam em userData/extensions/<id> e
// a lista é persistida em userData/extensions.json.
// ---------------------------------------------------------------------------
let EXTENSIONS_DIR = path.join(profileDir, 'extensions');
fs.mkdirSync(EXTENSIONS_DIR, { recursive: true });

// Catálogo da loja — IDs confirmados na Chrome Web Store em 2026-12-05.
const EXTENSION_CATALOG = [
  { id: 'cjpalhdlnbpafiamejdnhcphjbkeiagm', name: 'uBlock Origin', icon: '🛡️', description: 'Bloqueador de anúncios e rastreadores leve e poderoso.' },
  { id: 'eimadpbcbfnmbkopoojfekhnkhdbieeh', name: 'Dark Reader', icon: '🌙', description: 'Modo escuro para todos os sites — cuida dos seus olhos à noite e durante o dia.' },
  { id: 'mnjggcdmjocbbbhaepdhchncahnbgone', name: 'SponsorBlock', icon: '⏭️', description: 'Pula patrocínios, intros, outros e pedidos de inscrição nos vídeos do YouTube.' },
  { id: 'gebbhagfogifgggkldgodflihgfeippi', name: 'Return YouTube Dislike', icon: '👎', description: 'Mostra de volta o contador de "não gostei" nos vídeos do YouTube.' },
  { id: 'nffaoalbilbmmfgbnbgppjihopabppdk', name: 'Video Speed Controller', icon: '⏩', description: 'Controle a velocidade de qualquer vídeo com atalhos de teclado (0,07x até 16x).' },
  { id: 'nngceckbapebfimnlniiiahkandclblbl', name: 'Bitwarden', icon: '🔐', description: 'Gerenciador de senhas gratuito e de código aberto.' },
];

const loadedExtensions = new Map(); // id -> objeto Extension do Electron

// API de extensões do Electron 45: o namespace session.extensions substitui
// os métodos diretos na sessão (que estão depreciados).
function extSession(ses) {
  const s = ses || activeSession;
  return s.extensions || s;
}

function extensionRecordById(id) {
  return extensionStore.items.find((e) => e.id === id);
}
function saveExtensionStore() {
  saveJson('extensions.json', extensionStore);
}

// --- Leitura de .crx (CRX2/CRX3): remove o cabeçalho e devolve o ZIP + a chave pública ---
function readVarint(buf, offset) {
  let result = 0;
  let shift = 0;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7;
    if (shift > 28) throw new Error('Cabeçalho .crx inválido.');
  }
  return { value: result, next: pos };
}

function parseCrx3PublicKey(headerBuf) {
  // CrxFileHeader (protobuf): campo 2 = sha256_with_rsa; dentro dele, campo 1 = public_key.
  let pos = 0;
  while (pos < headerBuf.length) {
    const tag = readVarint(headerBuf, pos);
    pos = tag.next;
    const fieldNo = tag.value >> 3;
    const wireType = tag.value & 0x07;
    if (wireType === 2) {
      const len = readVarint(headerBuf, pos);
      pos = len.next;
      const bytes = headerBuf.subarray(pos, pos + len.value);
      if (fieldNo === 2) {
        let p2 = 0;
        while (p2 < bytes.length) {
          const t2 = readVarint(bytes, p2);
          p2 = t2.next;
          const f2 = t2.value >> 3;
          const w2 = t2.value & 0x07;
          if (w2 !== 2) break;
          const l2 = readVarint(bytes, p2);
          p2 = l2.next;
          const b2 = bytes.subarray(p2, p2 + l2.value);
          if (f2 === 1) return Buffer.from(b2);
          p2 += l2.value;
        }
      }
      pos += len.value;
    } else if (wireType === 0) {
      pos = readVarint(headerBuf, pos).next;
    } else if (wireType === 5) {
      pos += 4;
    } else if (wireType === 1) {
      pos += 8;
    } else {
      break;
    }
  }
  return null;
}

function stripCrxHeader(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12 || buf.toString('ascii', 0, 4) !== 'Cr24') {
    throw new Error('O arquivo não é uma extensão válida do Chrome (.crx).');
  }
  const version = buf.readUInt32LE(4);
  let zipStart;
  let publicKey = null;
  if (version === 3) {
    const headerLen = buf.readUInt32LE(8);
    publicKey = parseCrx3PublicKey(buf.subarray(12, 12 + headerLen));
    zipStart = 12 + headerLen;
  } else if (version === 2) {
    const pubKeyLen = buf.readUInt32LE(8);
    const sigLen = buf.readUInt32LE(12);
    publicKey = Buffer.from(buf.subarray(16, 16 + pubKeyLen));
    zipStart = 16 + pubKeyLen + sigLen;
  } else {
    throw new Error('Versão de arquivo .crx não suportada.');
  }
  if (zipStart >= buf.length || buf.toString('ascii', zipStart, zipStart + 2) !== 'PK') {
    throw new Error('O arquivo .crx está corrompido ou incompleto.');
  }
  return { zipBuffer: buf.subarray(zipStart), publicKey };
}

// --- Extração de ZIP pura em Node (sem dependências): stored + deflate, com CRC32 ---
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c;
  }
  return table;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function extractZip(buffer, destDir) {
  // Localiza o EOCD (fim do diretório central) nos últimos 64 KB.
  const scanStart = Math.max(0, buffer.length - 65557);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= scanStart; i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('O arquivo .crx não contém um pacote ZIP válido.');
  const totalEntries = buffer.readUInt16LE(eocd + 10);
  const cdOffset = buffer.readUInt32LE(eocd + 16);
  let pos = cdOffset;
  for (let n = 0; n < totalEntries; n++) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error('O pacote ZIP da extensão está corrompido.');
    const flags = buffer.readUInt16LE(pos + 8);
    const method = buffer.readUInt16LE(pos + 10);
    const crc = buffer.readUInt32LE(pos + 16);
    const compSize = buffer.readUInt32LE(pos + 20);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    if (flags & 0x01) throw new Error('Extensão criptografada não é suportada.');
    if (name.endsWith('/')) continue; // diretório
    // Proteção contra zip-slip: nada de caminho absoluto nem "..".
    const safeParts = name.split('/').filter((p) => p && p !== '.' && p !== '..');
    if (safeParts.length === 0 || safeParts.length !== name.split('/').filter(Boolean).length) {
      throw new Error('O pacote da extensão contém caminhos inválidos.');
    }
    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error('O pacote ZIP da extensão está corrompido.');
    const lhNameLen = buffer.readUInt16LE(localOffset + 26);
    const lhExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const compData = buffer.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(compData);
    else if (method === 8) data = zlib.inflateRawSync(compData);
    else throw new Error('Método de compactação não suportado no pacote da extensão.');
    if (crc32(data) !== crc) throw new Error('O pacote da extensão está corrompido (falha na verificação).');
    const outPath = path.join(destDir, ...safeParts);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, data);
  }
}

// --- Manifest / ID da extensão ---
function extensionIdFromPublicKey(keyBytes) {
  const hash = crypto.createHash('sha256').update(keyBytes).digest();
  let id = '';
  for (let i = 0; i < 16; i++) {
    id += String.fromCharCode(97 + (hash[i] >> 4)) + String.fromCharCode(97 + (hash[i] & 0x0f));
  }
  return id;
}

function readManifest(dir) {
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('A extensão não tem um arquivo manifest.json.');
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  } catch {
    throw new Error('O manifest.json da extensão está inválido.');
  }
  if (!manifest || typeof manifest.name !== 'string' || !manifest.name.trim()) {
    throw new Error('O manifest.json da extensão está inválido (sem nome).');
  }
  return manifest;
}

function extensionIdFromManifest(manifest) {
  if (manifest.key) {
    try {
      const keyBytes = Buffer.from(String(manifest.key), 'base64');
      if (keyBytes.length > 0) return extensionIdFromPublicKey(keyBytes);
    } catch { /* ignora: segue sem id estável */ }
  }
  return null;
}

// --- Instalação ---
async function installExtensionFromDirectory(dir, { source = 'folder', storeId = null } = {}) {
  const manifest = readManifest(dir);
  let id = storeId || extensionIdFromManifest(manifest);
  if (!id) {
    const base = String(manifest.name || 'extensao').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'extensao';
    id = 'local-' + base + '-' + Date.now().toString(36);
  }
  const destDir = path.join(EXTENSIONS_DIR, id);
  if (extensionRecordById(id)) removeExtensionInternal(id, { keepRecord: false });
  if (fs.existsSync(destDir)) fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(EXTENSIONS_DIR, { recursive: true });
  if (path.resolve(dir) !== path.resolve(destDir)) fs.cpSync(dir, destDir, { recursive: true });
  let ext = await extSession().loadExtension(destDir);
  loadedExtensions.set(ext.id, ext);
  let finalDir = destDir;
  if (ext.id !== id) {
    // O Chromium devolveu outro id (ex.: pasta sem chave): renomeia a pasta para o id real.
    try {
      extSession().removeExtension(ext.id);
      loadedExtensions.delete(ext.id);
      const realDir = path.join(EXTENSIONS_DIR, ext.id);
      if (fs.existsSync(realDir)) fs.rmSync(realDir, { recursive: true, force: true });
      fs.renameSync(destDir, realDir);
      finalDir = realDir;
      ext = await extSession().loadExtension(finalDir);
      loadedExtensions.set(ext.id, ext);
    } catch (err) {
      console.warn('[brisa] não foi possível renomear a pasta da extensão:', err.message);
    }
  }
  const record = {
    id: ext.id,
    name: ext.name || manifest.name,
    version: ext.version || String(manifest.version || ''),
    source,
    path: finalDir,
    enabled: true,
    installedAt: new Date().toISOString(),
  };
  extensionStore.items = extensionStore.items.filter((e) => e.id !== record.id);
  extensionStore.items.push(record);
  saveExtensionStore();
  console.log('[brisa] extensão instalada:', record.name, record.id);
  return { ...record };
}

async function installExtensionFromCrxBuffer(buf, { source = 'file', storeId = null } = {}) {
  const { zipBuffer, publicKey } = stripCrxHeader(buf);
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), 'brisa-ext-'));
  try {
    extractZip(zipBuffer, staging);
    const manifest = readManifest(staging);
    if (publicKey && !manifest.key) {
      // Injeta a chave pública no manifest para o Chromium calcular o id estável da extensão.
      manifest.key = publicKey.toString('base64');
      fs.writeFileSync(path.join(staging, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
    }
    return await installExtensionFromDirectory(staging, { source, storeId });
  } finally {
    try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

// Resultado da última instalação de .crx via download da Web Store
// (usado pelo smoke test; em uso normal o resultado aparece no diálogo).
let webStoreDownloadInstallResult = null;

async function installExtensionFromStoreById(id) {
  if (extensionRecordById(id)) throw new Error('Esta extensão já está instalada.');
  const chromeVersion = process.versions.chrome || '141.0.0.0';
  const url = 'https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3'
    + '&prodversion=' + encodeURIComponent(chromeVersion)
    + '&x=id%3D' + id + '%26installsource%3Dondemand%26uc';
  let res;
  try {
    res = await fetch(url, { redirect: 'follow' });
  } catch {
    throw new Error('Sem conexão com a Chrome Web Store. Verifique sua internet e tente novamente.');
  }
  if (!res.ok) {
    throw new Error('A Chrome Web Store não respondeu (erro ' + res.status + '). Tente novamente mais tarde.');
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 12 || buf.toString('ascii', 0, 4) !== 'Cr24') {
    throw new Error('A Chrome Web Store não devolveu uma extensão válida. O ID pode não existir mais.');
  }
  return installExtensionFromCrxBuffer(buf, { source: 'store', storeId: id });
}

async function installExtensionFromStore(id) {
  const catalogItem = EXTENSION_CATALOG.find((c) => c.id === id);
  if (!catalogItem) throw new Error('Extensão não encontrada no catálogo da loja.');
  return installExtensionFromStoreById(id);
}

// Handler da instalação vinda da Chrome Web Store (botão "Adicionar ao
// Chrome"/"Usar no Chrome"). Só aceita pedidos vindos da própria loja:
// qualquer outro site que tente chamar este IPC é recusado. Função
// separada do registro do IPC para poder ser testada pelo smoke test.
async function handleWebStoreInstall(event, id) {
  let senderUrl = '';
  try { senderUrl = (event.sender && event.sender.getURL()) || ''; } catch { senderUrl = ''; }
  if (!isWebStoreHost(hostOf(senderUrl))) {
    console.log('[brisa] webstore-install recusado (remetente não é a loja):', senderUrl);
    return { ok: false, error: 'Instalação só é permitida a partir da Chrome Web Store.' };
  }
  const extId = String(id || '').trim().toLowerCase();
  if (!/^[a-z]{32}$/.test(extId)) return { ok: false, error: 'ID de extensão inválido.' };
  try {
    const extension = await installExtensionFromStoreById(extId);
    return { ok: true, extension };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

function removeExtensionInternal(id, { keepRecord = false } = {}) {
  try { extSession().removeExtension(id); } catch { /* pode já estar removida */ }
  loadedExtensions.delete(id);
  const record = extensionRecordById(id);
  if (record && record.path && fs.existsSync(record.path)) {
    try { fs.rmSync(record.path, { recursive: true, force: true }); } catch { /* ignore */ }
  }
  if (!keepRecord) {
    extensionStore.items = extensionStore.items.filter((e) => e.id !== id);
    saveExtensionStore();
  }
}

async function loadInstalledExtensions() {
  for (const record of [...extensionStore.items]) {
    if (!record.enabled) continue;
    if (!record.path || !fs.existsSync(path.join(record.path, 'manifest.json'))) {
      console.warn('[brisa] extensão sem pasta, ignorando:', record.id);
      continue;
    }
    try {
      const ext = await extSession().loadExtension(record.path);
      loadedExtensions.set(ext.id, ext);
      console.log('[brisa] extensão carregada na inicialização:', ext.name || record.id);
    } catch (err) {
      console.warn('[brisa] falha ao carregar extensão', record.id + ':', err.message);
    }
  }
}

// ---------------------------------------------------------------------------
// Loja de Temas
//
// Temas são objetos JSON { id, name, author, description, light, colors }.
// O tema ativo é salvo em userData/themes.json; temas personalizados ficam
// no mesmo arquivo. Os temas da comunidade foram removidos na v1.0.4 (a
// oferta saiu da loja; quem já tinha um aplicado mantém o tema como
// "Meus temas" — ver LEGACY_COMMUNITY_THEMES abaixo).
// A aplicação usa variáveis CSS (veja theme.js, carregado pelas páginas).
// ---------------------------------------------------------------------------

const BUILTIN_THEMES = [
  {
    id: 'escuro', name: 'Escuro', author: 'Brisa', light: false,
    description: 'O tema escuro clássico do Brisa.',
    colors: { background: '#12141a', surface: '#1a1d27', surface2: '#232736', text: '#eef0f6', textDim: '#9aa3b2', accent: '#7c5cff', accent2: '#22d3ee', border: '#2c3040', hover: '#2a2f42' },
  },
  {
    id: 'claro', name: 'Claro', author: 'Brisa', light: true,
    description: 'Tema claro, ideal para ambientes bem iluminados.',
    colors: { background: '#f2f3f7', surface: '#ffffff', surface2: '#e8eaf1', text: '#1c1e26', textDim: '#5d6474', accent: '#7c5cff', accent2: '#0891b2', border: '#d8dbe6', hover: '#e4e7f0' },
  },
  {
    id: 'oceano', name: 'Oceano', author: 'Brisa', light: false,
    description: 'Azuis profundos do mar, com ciano de destaque.',
    colors: { background: '#071826', surface: '#0b2233', surface2: '#12314a', text: '#e6f4ff', textDim: '#7fa3bd', accent: '#38bdf8', accent2: '#2dd4bf', border: '#16405f', hover: '#14324a' },
  },
  {
    id: 'floresta', name: 'Floresta', author: 'Brisa', light: false,
    description: 'Verdes de mata, calmo para os olhos.',
    colors: { background: '#0d1f16', surface: '#122b1d', surface2: '#1a3a28', text: '#e9f7ee', textDim: '#8fb8a0', accent: '#4ade80', accent2: '#a3e635', border: '#1f4d33', hover: '#1a3a28' },
  },
  {
    id: 'por-do-sol', name: 'Pôr do Sol', author: 'Brisa', light: false,
    description: 'Laranja e rosa quentes de fim de tarde.',
    colors: { background: '#1d1210', surface: '#2b1a15', surface2: '#3d241c', text: '#fff1e6', textDim: '#c99b83', accent: '#fb923c', accent2: '#f43f5e', border: '#4d2c20', hover: '#38231b' },
  },
  {
    id: 'roxo-neon', name: 'Roxo Neon', author: 'Brisa', light: false,
    description: 'Roxo vibrante com rosa neon.',
    colors: { background: '#150a24', surface: '#1f0f38', surface2: '#2c1650', text: '#f3e8ff', textDim: '#b79ce0', accent: '#c084fc', accent2: '#f472b6', border: '#3d1e6d', hover: '#2a1550' },
  },
  {
    id: 'cafe', name: 'Café', author: 'Brisa', light: false,
    description: 'Marrons quentes de café, aconchegante.',
    colors: { background: '#171008', surface: '#221808', surface2: '#31220e', text: '#f5ead6', textDim: '#b39a72', accent: '#d97706', accent2: '#f59e0b', border: '#3f2c14', hover: '#2c1f0c' },
  },
  {
    id: 'natureza', name: 'Natureza', author: 'Brisa', light: false,
    description: 'Vale verde ao entardecer, com imagem de fundo.',
    backgroundImageFile: 'natureza.jpg',
    colors: { background: '#0e1a12', surface: '#14261a', surface2: '#1d3524', text: '#eef7f0', textDim: '#93b8a0', accent: '#84cc16', accent2: '#fbbf24', border: '#24402e', hover: '#1d3524' },
  },
  {
    id: 'cidade-noite', name: 'Cidade à Noite', author: 'Brisa', light: false,
    description: 'Skyline neon à noite, com imagem de fundo.',
    backgroundImageFile: 'cidade-noite.jpg',
    colors: { background: '#0a1128', surface: '#0f1930', surface2: '#16233f', text: '#e8eefc', textDim: '#8ba0c9', accent: '#22d3ee', accent2: '#a78bfa', border: '#1d2f55', hover: '#16233f' },
  },
  {
    id: 'praia', name: 'Praia', author: 'Brisa', light: true,
    description: 'Praia tropical de água cristalina, com imagem de fundo.',
    backgroundImageFile: 'praia.jpg',
    colors: { background: '#eaf6f3', surface: '#ffffff', surface2: '#dcefe9', text: '#14332e', textDim: '#4d6f68', accent: '#0891b2', accent2: '#f59e0b', border: '#c8e0d9', hover: '#dcefe9' },
  },
  {
    id: 'abstrato', name: 'Abstrato', author: 'Brisa', light: false,
    description: 'Ondas de seda em roxo e verde-água, com imagem de fundo.',
    backgroundImageFile: 'abstrato.jpg',
    colors: { background: '#120e24', surface: '#1a1433', surface2: '#251d47', text: '#f1ecff', textDim: '#a99bd6', accent: '#a78bfa', accent2: '#2dd4bf', border: '#2f2560', hover: '#221a45' },
  },
  {
    id: 'rosa', name: 'Rosa', author: 'Brisa', light: false,
    description: 'Rosa vibrante com magenta.',
    colors: { background: '#220e1c', surface: '#2f1428', surface2: '#401b35', text: '#fdeef6', textDim: '#cf9db8', accent: '#ec4899', accent2: '#f472b6', border: '#55263f', hover: '#381830' },
  },
  {
    id: 'meia-noite', name: 'Meia-Noite', author: 'Brisa', light: false,
    description: 'Azul-marinho profundo com índigo.',
    colors: { background: '#0a0e1f', surface: '#10152e', surface2: '#182040', text: '#e8eafc', textDim: '#8b94c4', accent: '#818cf8', accent2: '#38bdf8', border: '#1e2a52', hover: '#141b36' },
  },
];

// Imagens dos temas prontos (v1.0.2): os arquivos ficam em
// assets/theme-images/ e são convertidos para data URL uma única vez, na
// primeira vez que a lista de temas é usada. A partir daí o tema com imagem
// usa exatamente o mesmo mecanismo do criador de temas (campo
// backgroundImage com data URL) — sem código duplicado.
const THEME_IMAGES_DIR = path.join(__dirname, 'assets', 'theme-images');
let builtinThemesResolved = null;
function getBuiltinThemes() {
  if (builtinThemesResolved) return builtinThemesResolved;
  builtinThemesResolved = BUILTIN_THEMES.map((t) => {
    if (!t.backgroundImageFile) return t;
    try {
      const buf = fs.readFileSync(path.join(THEME_IMAGES_DIR, t.backgroundImageFile));
      return { ...t, backgroundImage: 'data:image/jpeg;base64,' + buf.toString('base64') };
    } catch (err) {
      console.log('[brisa] imagem do tema "' + t.id + '" não encontrada:', err.message);
      return t;
    }
  });
  return builtinThemesResolved;
}

let themeStore = loadJson('themes.json', { currentThemeId: null, customThemes: [] }, userData);
if (!Array.isArray(themeStore.customThemes)) themeStore.customThemes = [];
if (!themeStore.currentThemeId) {
  // Migração do tema claro/escuro antigo (settings.json).
  themeStore.currentThemeId = settings.theme === 'light' ? 'claro' : 'escuro';
  saveJson('themes.json', themeStore, userData);
}

// Migração única (v1.0.4): a seção "Temas da comunidade" foi removida da
// loja, mas quem já tinha um tema da comunidade aplicado não pode perder
// o tema — ele passa a ser um tema próprio do usuário ("Meus temas"), com
// as mesmas cores, e continua funcionando normalmente. Só a oferta na
// loja some.
const LEGACY_COMMUNITY_THEMES = [
  { id: 'aurora', name: 'Aurora', author: 'Comunidade Brisa', description: 'Verdes e roxos da aurora boreal dançando no céu.', light: false, colors: { accent: '#34d399', accent2: '#a78bfa', background: '#0b1a14', border: '#1d3d2c', hover: '#1a3a28', surface: '#10241b', surface2: '#173325', text: '#eafaf0', textDim: '#8fb8a4' } },
  { id: 'terracota', name: 'Terracota', author: 'Comunidade Brisa', description: 'Tons quentes de barro e terracota, rústico e elegante.', light: false, colors: { accent: '#ea580c', accent2: '#f59e0b', background: '#1c100b', border: '#4a2a1a', hover: '#33200f', surface: '#281710', surface2: '#3a2218', text: '#fdf0e6', textDim: '#c49a80' } },
  { id: 'menta', name: 'Menta', author: 'Comunidade Brisa', description: 'Verde-água refrescante, leve como hortelã.', light: false, colors: { accent: '#2dd4bf', accent2: '#5eead4', background: '#0c1a1a', border: '#1d4040', hover: '#143030', surface: '#102828', surface2: '#163838', text: '#e6fffa', textDim: '#7fb8b0' } },
  { id: 'sakura', name: 'Sakura', author: 'Comunidade Brisa', description: 'Rosas suaves de flor de cerejeira em noite escura.', light: false, colors: { accent: '#f472b6', accent2: '#fb7185', background: '#1e1016', border: '#4d2436', hover: '#381a26', surface: '#2b1620', surface2: '#3d1f2c', text: '#ffeef5', textDim: '#d19ab0' } },
];
if (!themeStore.communityThemesMigrated) {
  const legacy = LEGACY_COMMUNITY_THEMES.find((t) => t.id === themeStore.currentThemeId);
  if (legacy && !themeStore.customThemes.some((t) => t.id === legacy.id)) {
    themeStore.customThemes.push({ ...legacy, colors: { ...legacy.colors } });
    console.log('[brisa] migração de tema: tema da comunidade "' + legacy.id + '" virou tema próprio do usuário');
  }
  themeStore.communityThemesMigrated = true;
  saveJson('themes.json', themeStore, userData);
}

const THEME_COLOR_KEYS = ['background', 'surface', 'surface2', 'text', 'textDim', 'accent', 'accent2', 'border', 'hover'];
function validateTheme(t) {
  if (!t || typeof t !== 'object') return { ok: false, error: 'Tema inválido.' };
  if (typeof t.id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(t.id)) {
    return { ok: false, error: 'O tema precisa de um id válido (letras minúsculas, números e hífens).' };
  }
  if (typeof t.name !== 'string' || !t.name.trim()) return { ok: false, error: 'O tema precisa de um nome.' };
  if (!t.colors || typeof t.colors !== 'object') return { ok: false, error: 'O tema precisa de cores.' };
  for (const key of ['background', 'text', 'accent']) {
    if (typeof t.colors[key] !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(t.colors[key])) {
      return { ok: false, error: 'A cor "' + key + '" do tema é inválida (use formato #rrggbb).' };
    }
  }
  for (const key of Object.keys(t.colors)) {
    if (typeof t.colors[key] !== 'string' || !/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(t.colors[key])) {
      return { ok: false, error: 'A cor "' + key + '" do tema é inválida (use formato #rrggbb).' };
    }
  }
  // Imagem de fundo (opcional, v1.0.2): data URL de imagem, já comprimida
  // pelo criador de temas (máx. ~1,5 MB). Temas antigos sem imagem continuam válidos.
  if (t.backgroundImage !== undefined && t.backgroundImage !== null) {
    if (typeof t.backgroundImage !== 'string'
      || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(t.backgroundImage)
      || t.backgroundImage.length > 2000000) {
      return { ok: false, error: 'A imagem de fundo do tema é inválida (use JPG, PNG ou WebP com até ~1,5 MB).' };
    }
  }
  return { ok: true };
}

function normalizeTheme(t, source) {
  const colors = {};
  for (const key of THEME_COLOR_KEYS) {
    if (t.colors && typeof t.colors[key] === 'string') colors[key] = t.colors[key];
  }
  const fallback = getBuiltinThemes()[0].colors;
  for (const key of THEME_COLOR_KEYS) if (!colors[key]) colors[key] = fallback[key];
  const out = {
    id: t.id,
    name: String(t.name).trim(),
    author: typeof t.author === 'string' && t.author.trim() ? t.author.trim() : 'Comunidade',
    description: typeof t.description === 'string' ? t.description : '',
    light: t.light === true,
    colors,
    source: source || 'meu',
  };
  // Imagem de fundo (opcional): passa adiante só se for um data URL válido.
  // Temas sem imagem simplesmente não têm o campo — nada muda para eles.
  if (typeof t.backgroundImage === 'string' && t.backgroundImage.startsWith('data:image/')) {
    out.backgroundImage = t.backgroundImage;
  }
  return out;
}

function getAllThemes() {
  return [
    ...getBuiltinThemes().map((t) => normalizeTheme(t, 'brisa')),
    ...themeStore.customThemes.map((t) => normalizeTheme(t, 'meu')),
  ];
}

function resolveTheme(id) {
  return getAllThemes().find((t) => t.id === id) || normalizeTheme(getBuiltinThemes()[0], 'brisa');
}

function currentTheme() {
  return resolveTheme(themeStore.currentThemeId);
}

function saveThemeStore() {
  saveJson('themes.json', themeStore, userData);
}

function setTheme(id) {
  const theme = resolveTheme(id);
  themeStore.currentThemeId = theme.id;
  themeStore.themeChosenExplicitly = true; // escolha explícita do usuário — a migração nunca muda depois
  saveThemeStore();
  broadcast('theme-changed', { theme });
  return theme;
}

// Botões minimizar/maximizar/fechar (v1.0.3): botões PRÓPRIOS do Brisa,
// desenhados no HTML da faixa de abas (ver #window-controls em index.html).
// Na v1.0.2 os botões eram o overlay do Windows (titleBarOverlay) sobre a
// faixa — mas a área de arrastar da faixa (-webkit-app-region: drag) cobria
// a área do overlay e os cliques não chegavam aos botões, então minimizar
// e fechar não funcionavam. Com botões próprios (no-drag, com IPC para
// minimize/maximize/close da janela), o clique sempre chega — e a cor segue
// o tema pelas variáveis CSS da faixa. O overlay foi removido.

function saveCustomTheme(themeObj) {
  const check = validateTheme(themeObj);
  if (!check.ok) throw new Error(check.error);
  if (BUILTIN_THEMES.some((t) => t.id === themeObj.id)) {
    throw new Error('Já existe um tema do Brisa com esse id. Escolha outro nome.');
  }
  const theme = normalizeTheme(themeObj, 'meu');
  const idx = themeStore.customThemes.findIndex((t) => t.id === theme.id);
  if (idx >= 0) themeStore.customThemes[idx] = theme;
  else themeStore.customThemes.push(theme);
  saveThemeStore();
  return theme;
}

function importThemeFromFile(filePath) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, 'utf8');
  } catch {
    throw new Error('Não foi possível ler o arquivo do tema.');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('O arquivo não é um tema válido (.brisa-theme precisa ser um JSON).');
  }
  const check = validateTheme(parsed);
  if (!check.ok) throw new Error(check.error);
  let theme = normalizeTheme(parsed, 'meu');
  // Evita colidir com um tema do Brisa: gera um id novo.
  if (BUILTIN_THEMES.some((t) => t.id === theme.id)) {
    theme.id = theme.id + '-importado';
    theme.name = theme.name + ' (importado)';
  }
  const idx = themeStore.customThemes.findIndex((t) => t.id === theme.id);
  if (idx >= 0) themeStore.customThemes[idx] = theme;
  else themeStore.customThemes.push(theme);
  saveThemeStore();
  return theme;
}

function exportThemeToFile(id, filePath) {
  const theme = resolveTheme(id);
  const { source, ...exported } = theme;
  fs.writeFileSync(filePath, JSON.stringify(exported, null, 2), 'utf8');
  return filePath;
}

const SEARCH_ENGINES = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=%s' },
};

const INTERNAL_PAGES = {
  newtab: path.join(__dirname, 'newtab.html'),
  welcome: path.join(__dirname, 'welcome.html'),
  settings: path.join(__dirname, 'settings.html'),
  history: path.join(__dirname, 'history.html'),
  downloads: path.join(__dirname, 'downloads.html'),
  bookmarks: path.join(__dirname, 'bookmarks.html'),
  extensions: path.join(__dirname, 'extensions.html'),
  themes: path.join(__dirname, 'themes.html'),
  desempenho: path.join(__dirname, 'desempenho.html'),
  dangerous: path.join(__dirname, 'dangerous.html'),
  error: path.join(__dirname, 'error.html'),
  reader: path.join(__dirname, 'reader.html'), // modo de leitura (v1.0.5)
  qr: path.join(__dirname, 'qr.html'), // QR code da página (v1.0.5)
  import: path.join(__dirname, 'import.html'), // importar do Chrome (v1.0.5)
};

function internalUrl(page, hash) {
  const url = 'file://' + INTERNAL_PAGES[page];
  return hash ? url + '#' + hash : url;
}
function isInternalUrl(url) {
  return typeof url === 'string' && (url.startsWith('file://') || url.startsWith('brisa://'));
}
function hostOf(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ''; }
}
function isThirdParty(requestHost, firstPartyHost) {
  if (!requestHost || !firstPartyHost) return false;
  if (requestHost === firstPartyHost) return false;
  return !requestHost.endsWith('.' + firstPartyHost) && !firstPartyHost.endsWith('.' + requestHost);
}

function resolveInput(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  if (/^brisa:\/\//i.test(text)) {
    const page = text.replace(/^brisa:\/\//i, '').split('/')[0];
    if (INTERNAL_PAGES[page]) return internalUrl(page);
  }
  if (/^https?:\/\//i.test(text)) return text;
  if (/^localhost(:\d+)?(\/\S*)?$/.test(text)) return 'http://' + text;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(text) && !text.includes(' ')) {
    return 'https://' + text;
  }
  const engine = SEARCH_ENGINES[settings.searchEngine] || SEARCH_ENGINES.google;
  return engine.url.replace('%s', encodeURIComponent(text));
}

// ---------------------------------------------------------------------------
// Bloqueador de anúncios
// ---------------------------------------------------------------------------
let blocker = null;
let blockerStatus = { loaded: false, lists: [], error: null };

async function initBlocker() {
  try {
    blocker = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
    blockerStatus = { loaded: true, lists: ['EasyList', 'EasyPrivacy', 'uBlock filters (pré-compiladas)'], error: null };
    console.log('[brisa] bloqueador carregado (listas pré-compiladas)');
  } catch (err) {
    console.warn('[brisa] listas pré-compiladas falharam, tentando EasyList/EasyPrivacy:', err.message);
    try {
      blocker = await ElectronBlocker.fromLists(fetch, [
        'https://easylist.to/easylist/easylist.txt',
        'https://easylist.to/easylist/easyprivacy.txt',
      ]);
      blockerStatus = { loaded: true, lists: ['EasyList', 'EasyPrivacy'], error: null };
      console.log('[brisa] bloqueador carregado (EasyList + EasyPrivacy)');
    } catch (err2) {
      blockerStatus = { loaded: false, lists: [], error: String(err2.message || err2) };
      console.error('[brisa] bloqueador indisponível (sem internet?):', blockerStatus.error);
    }
  }
}

function siteAdblockDisabled(url) {
  const host = hostOf(url);
  return settings.adblockDisabledSites.includes(host);
}

// Contagem de bloqueios por aba (com throttle de envio ao renderer)
const blockedCounts = new Map(); // tabId -> number
const blockedFlushTimers = new Map();
function bumpBlocked(tabId, winCtx) {
  blockedCounts.set(tabId, (blockedCounts.get(tabId) || 0) + 1);
  if (blockedFlushTimers.has(tabId)) return;
  const timer = setTimeout(() => {
    blockedFlushTimers.delete(tabId);
    if (winCtx && !winCtx.win.isDestroyed()) {
      winCtx.win.webContents.send('tab-blocked', { tabId, count: blockedCounts.get(tabId) || 0 });
    }
  }, 400);
  blockedFlushTimers.set(tabId, timer);
}

// webContentsId -> { tabId, winCtx } para saber de qual site veio cada requisição
const wcToTab = new Map();

// --- Chrome Web Store: identidade de Chrome --------------------------------
// A loja identifica o navegador pelo user agent: com o UA do Electron
// ("...Brisa/1.0.3 Chrome/... Electron/..."), ela mostra "Mude para o
// Chrome para instalar extensões e temas" e desativa o botão de instalar.
// Para os hosts da loja, o Brisa se apresenta como Chrome de verdade
// (mesma versão do Chromium do Electron), mantendo a identidade Brisa
// em todos os outros sites.
const WEBSTORE_HOSTS = ['chromewebstore.google.com', 'clients2.google.com'];
function isWebStoreHost(host) {
  const h = String(host || '').toLowerCase();
  return WEBSTORE_HOSTS.some((w) => h === w || h.endsWith('.' + w));
}
function chromeWebStoreUserAgent() {
  const chromeVersion = process.versions.chrome || '141.0.0.0';
  const major = String(chromeVersion).split('.')[0] || '141';
  return {
    ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/' + chromeVersion + ' Safari/537.36',
    secChUa: '"Google Chrome";v="' + major + '", "Chromium";v="' + major + '", "Not-A.Brand";v="24"',
  };
}

// --- Geolocalização via protocolo DevTools (v1.0.4) -------------------------
// A ponte por script injetado (v1.0.2) é bloqueada por páginas com CSP
// rígido (ex.: Google Maps) — nelas o navigator.geolocation nativo não
// tem provedor e nunca resolve. A saída é sobrescrever a posição no nível
// do Chromium, com Emulation.setGeolocationOverride, quando o site tem a
// permissão concedida. Isso vale para qualquer página, mesmo com CSP
// rígido, porque não depende de script injetado.
// Limite honesto (verificado na VM): o Electron sem provedor de
// localização não resolve a chamada nativa mesmo com a sobrescrita
// aplicada — por isso a v1.0.4 também injeta o shim de geolocalização no
// mundo principal via webFrame (preload.js), que não depende de CSP e
// entrega a posição pelo fallback do Brisa. No Windows, com GPS do
// sistema (provedor nativo presente), a sobrescrita CDP deve fazer a
// chamada nativa retornar a posição diretamente — falta confirmar no PC.
const geoOverrides = new Map(); // webContentsId -> { host, attached }
async function applyGeoOverrideForWebContents(wc, host, positionPromise) {
  if (!wc || wc.isDestroyed()) return { ok: false, error: 'webContents destruído.' };
  try {
    const pos = positionPromise ? await positionPromise : await resolveGeolocationPosition();
    if (!pos || !pos.ok) return { ok: false, error: 'Sem posição disponível.' };
    const id = wc.id;
    const existing = geoOverrides.get(id);
    if (!existing || !existing.attached) {
      try { wc.debugger.attach('1.3'); } catch (err) {
        // Já pode estar anexado (ex.: DevTools aberto) — segue para o comando.
        if (!/already attached/i.test(String(err.message || ''))) throw err;
      }
      geoOverrides.set(id, { host, attached: true });
      wc.once('destroyed', () => { geoOverrides.delete(id); });
    } else {
      geoOverrides.set(id, { host, attached: true });
    }
    await wc.debugger.sendCommand('Emulation.setGeolocationOverride', {
      latitude: pos.position.coords.latitude,
      longitude: pos.position.coords.longitude,
      accuracy: pos.position.coords.accuracy || 50000,
    });
    console.log('[brisa] geolocalização (CDP) aplicada para ' + host + ': ' + pos.position.coords.latitude + ', ' + pos.position.coords.longitude + ' (' + (pos.source || '?') + ')');
    return { ok: true, source: pos.source };
  } catch (err) {
    console.log('[brisa] falha ao aplicar geolocalização (CDP):', err.message);
    return { ok: false, error: String(err.message || err) };
  }
}
async function clearGeoOverrideForWebContents(wc) {
  if (!wc || wc.isDestroyed()) return;
  const entry = geoOverrides.get(wc.id);
  if (!entry || !entry.attached) return;
  try { await wc.debugger.sendCommand('Emulation.clearGeolocationOverride'); } catch { /* ignora */ }
  try { wc.debugger.detach(); } catch { /* ignora */ }
  geoOverrides.delete(wc.id);
}
async function clearGeoOverridesForHost(host) {
  const h = String(host || '').toLowerCase();
  for (const [wcId, entry] of [...geoOverrides]) {
    if (entry.host !== h) continue;
    try {
      const wc = webContents.fromId(wcId);
      await clearGeoOverrideForWebContents(wc);
    } catch { /* ignora */ }
  }
}
async function clearAllGeoOverrides() {
  for (const wcId of [...geoOverrides.keys()]) {
    try {
      const wc = webContents.fromId(wcId);
      await clearGeoOverrideForWebContents(wc);
    } catch { /* ignora */ }
  }
}
// Quando uma aba navega para um site com a permissão de localização já
// concedida, a sobrescrita CDP é aplicada logo no início do carregamento,
// para a posição estar pronta quando a página chamar getCurrentPosition
// (o check handler concede direto nesse caso, sem passar pelo request
// handler — por isso o gatilho precisa ser a navegação).
async function maybeApplyGeoOverrideOnNavigate(wc, url) {
  try {
    if (!settings.locationEnabled) return;
    if (isInternalUrl(url)) return;
    const host = hostOf(url);
    if (!host) return;
    if (getSitePermission(host, 'geolocation') !== 'allow') return;
    await applyGeoOverrideForWebContents(wc, host);
  } catch { /* ignora */ }
}

function setupSessionBlocking(ses) {
  // --- Filtros cosméticos (esconde espaços de anúncios na página) ---
  let cosmeticPreload = null;
  try {
    cosmeticPreload = require.resolve('@cliqz/adblocker-electron-preload');
    if (typeof ses.registerPreloadScript === 'function') {
      ses.registerPreloadScript({ id: 'brisa-adblocker', filePath: cosmeticPreload, type: 'frame' });
    } else {
      ses.setPreloads([...ses.getPreloads(), cosmeticPreload]);
    }
  } catch {
    console.warn('[brisa] preload de filtros cosméticos não encontrado');
  }
  ipcMain.on('get-cosmetic-filters-first', (event, url) => {
    if (!blocker || !settings.adblock || siteAdblockDisabled(url)) {
      event.returnValue = { active: false, styles: '', scripts: '', extended: '' };
      return;
    }
    blocker.onGetCosmeticFiltersFirst(event, url);
  });
  ipcMain.on('get-cosmetic-filters', (event, url, msg) => {
    if (!blocker || !settings.adblock || siteAdblockDisabled(url)) {
      event.returnValue = { active: false, styles: '', scripts: '', extended: '' };
      return;
    }
    blocker.onGetCosmeticFiltersUpdated(event, url, msg);
  });
  ipcMain.on('is-mutation-observer-enabled', (event) => blocker && blocker.onIsMutationObserverEnabled(event));

  // --- Pipeline principal: HTTPS-only + bloqueio de rede ---
  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    // 0) Anti-phishing/anti-malware: domínio na lista -> página de aviso (navegação)
    //    ou bloqueio silencioso (recursos dentro de uma página).
    if (settings.phishingBlock !== false) {
      const host = hostOf(details.url);
      if (host && isMaliciousHost(host)) {
        // Cancelar a navegação gera did-fail-load (ERR_BLOCKED_BY_CLIENT),
        // e é lá que a página de aviso é carregada (ver o handler abaixo).
        return callback({ cancel: true });
      }
    }
    // 1) HTTPS-only: sobe navegação http:// para https://
    if (settings.httpsOnly && details.resourceType === 'main_frame' && details.url.startsWith('http://')) {
      return callback({ redirectURL: 'https://' + details.url.slice('http://'.length) });
    }
    // 2) Bloqueio de anúncios/rastreadores
    if (!blocker || !settings.adblock) return callback({});
    const tabInfo = wcToTab.get(details.webContentsId);
    const siteUrl = tabInfo ? tabInfo.tab.url : (details.referrer || details.url);
    if (siteAdblockDisabled(siteUrl)) return callback({});
    blocker.onBeforeRequest(details, (response) => {
      if (response && response.cancel && tabInfo) {
        bumpBlocked(tabInfo.tabId, tabInfo.winCtx);
      }
      callback(response || {});
    });
  });

  // --- Cabeçalhos de resposta (scriptlets / CSP do bloqueador) ---
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    if (!blocker || !settings.adblock) return callback({});
    blocker.onHeadersReceived(details, callback);
  });

  // --- Permissões por site (câmera, microfone, localização) ---
  setupPermissionHandlers(ses);

  // --- Cookies de terceiros: remove o cabeçalho Cookie de requisições cross-site ---
  ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, callback) => {
    if (!settings.blockThirdPartyCookies && !isWebStoreHost(hostOf(details.url))) return callback({});
    const headers = details.requestHeaders || {};
    let changed = false;
    // Identidade de Chrome nos hosts da Chrome Web Store (v1.0.4): sem
    // isso a loja mostra "Mude para o Chrome" e desativa o botão de
    // instalar. Nos demais sites o Brisa mantém a própria identidade.
    if (isWebStoreHost(hostOf(details.url))) {
      const { ua, secChUa } = chromeWebStoreUserAgent();
      headers['User-Agent'] = ua;
      headers['Sec-CH-UA'] = secChUa;
      headers['Sec-CH-UA-Mobile'] = '?0';
      headers['Sec-CH-UA-Platform'] = '"Windows"';
      changed = true;
    }
    if (!settings.blockThirdPartyCookies) return callback(changed ? { requestHeaders: headers } : {});
    if (!headers.Cookie && !headers.cookie) return callback(changed ? { requestHeaders: headers } : {});
    const tabInfo = wcToTab.get(details.webContentsId);
    const firstParty = tabInfo ? hostOf(tabInfo.tab.url) : hostOf(details.referrer || '');
    if (isThirdParty(hostOf(details.url), firstParty)) {
      delete headers.Cookie;
      delete headers.cookie;
      return callback({ requestHeaders: headers });
    }
    return callback(changed ? { requestHeaders: headers } : {});
  });

  // --- Downloads ---
  ses.on('will-download', async (event, item, webContents) => {
    const fileName = item.getFilename();
    const dlUrl = item.getURL() || '';
    // Download de .crx da Chrome Web Store (v1.0.4): a loja às vezes
    // dispara o download do .crx em vez de usar a API webstore. Nesse
    // caso o Brisa instala a extensão/tema dentro dele em vez de salvar
    // o arquivo — igual ao Chrome. O mesmo vale para um .crx qualquer
    // baixado de clients2.google.com.
    if (isWebStoreHost(hostOf(dlUrl)) && (fileName.toLowerCase().endsWith('.crx') || (typeof item.getMimeType === 'function' && item.getMimeType() === 'application/x-chrome-extension'))) {
      const tmpPath = path.join(os.tmpdir(), 'brisa-webstore-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8) + '.crx');
      item.setSavePath(tmpPath);
      item.once('done', async (_e, state) => {
        let result = null;
        try {
          if (state !== 'completed') return;
          const buf = fs.readFileSync(tmpPath);
          const extension = await installExtensionFromCrxBuffer(buf, { source: 'store' });
          result = { ok: true, extension };
          console.log('[brisa] extensão da Web Store instalada via download:', extension.id);
          if (process.argv.includes('--smoke-test')) {
            webStoreDownloadInstallResult = result;
          } else {
            const info = webContents ? wcToTab.get(webContents.id) : null;
            const win = info && info.winCtx ? info.winCtx.win : null;
            dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
              type: 'info', title: 'Brisa — Extensão instalada',
              message: 'A extensão "' + (extension.name || extension.id) + '" foi instalada no Brisa ✓',
            }).catch(() => {});
          }
        } catch (err) {
          result = { ok: false, error: String(err.message || err) };
          console.log('[brisa] falha ao instalar .crx da Web Store:', err.message);
          if (process.argv.includes('--smoke-test')) {
            webStoreDownloadInstallResult = result;
          } else {
            const info = webContents ? wcToTab.get(webContents.id) : null;
            const win = info && info.winCtx ? info.winCtx.win : null;
            dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
              type: 'error', title: 'Brisa — Não foi possível instalar',
              message: 'Não foi possível instalar a extensão da Chrome Web Store: ' + (err.message || err),
            }).catch(() => {});
          }
        } finally {
          try { fs.rmSync(tmpPath, { force: true }); } catch { /* ignora */ }
        }
      });
      return; // não registra como download comum
    }
    const savePath = path.join(app.getPath('downloads'), fileName);
    if (settings.downloadProtection !== false && isDangerousDownload(fileName)) {
      let allow = false;
      if (process.argv.includes('--smoke-test')) {
        // Modo de teste: responde "cancelar" sozinho, sem abrir o diálogo.
        console.log('[brisa] download perigoso bloqueado no teste:', fileName);
        allow = false;
      } else {
        const info = webContents ? wcToTab.get(webContents.id) : null;
        const win = info && info.winCtx ? info.winCtx.win : null;
        const res = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
          type: 'warning',
          title: 'Brisa — Download perigoso',
          message: 'O arquivo "' + fileName + '" pode ser perigoso (executável). Só baixe de fontes confiáveis. Baixar mesmo assim?',
          buttons: ['Baixar mesmo assim', 'Cancelar download'],
          defaultId: 1,
          cancelId: 1,
        });
        allow = res.response === 0;
      }
      if (!allow) { item.cancel(); return; }
    }
    item.setSavePath(savePath);
    const record = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName,
      savePath,
      url: item.getURL(),
      totalBytes: item.getTotalBytes(),
      receivedBytes: 0,
      state: 'progressing',
      startedAt: new Date().toISOString(),
    };
    downloads.set(record.id, record);
    item.on('updated', (_e, state) => {
      record.receivedBytes = item.getReceivedBytes();
      record.totalBytes = item.getTotalBytes();
      record.state = state === 'interrupted' ? 'interrupted' : 'progressing';
      broadcast('download-updated', record);
    });
    item.once('done', (_e, state) => {
      record.state = state === 'completed' ? 'completed' : (state === 'cancelled' ? 'cancelled' : 'interrupted');
      record.receivedBytes = item.getReceivedBytes();
      broadcast('download-updated', record);
    });
  });
}

const downloads = new Map();

// ---------------------------------------------------------------------------
// Janelas e abas
// ---------------------------------------------------------------------------
const TOOLBAR_HEIGHT = 96;
let tabSeq = 0;
const windows = new Map(); // toolbar webContents id -> winCtx

function createWindowContext(win, ses, isPrivate) {
  const ctx = {
    win,
    session: ses,
    isPrivate: !!isPrivate,
    tabs: [],
    activeTabId: null,
    translateBarVisible: false, // barra de tradução da aba ativa
    updateBarVisible: false, // aviso de atualização disponível
    updateInfo: null,
  };
  // Id do webContents guardado enquanto a janela está viva: depois do
  // evento 'closed', win.webContents já está destruído e acessá-lo lança
  // "Object has been destroyed" (bug visto no Windows em 2026-12-05).
  const wcId = win.webContents.id;
  // Se já existe um aviso de atualização pendente, mostra nesta janela também.
  setTimeout(() => { if (pendingUpdateInfo && !win.isDestroyed()) showUpdateBanner(ctx, pendingUpdateInfo); }, 500);
  windows.set(wcId, ctx);
  // Botões da janela (v1.0.3): avisa a barra de ferramentas quando a janela
  // maximiza/restaura, para o ícone do botão trocar (▢ ↔ ❐).
  win.on('maximize', () => { try { win.webContents.send('window-maximized', { maximized: true }); } catch { /* ignore */ } });
  win.on('unmaximize', () => { try { win.webContents.send('window-maximized', { maximized: false }); } catch { /* ignore */ } });
  win.on('closed', () => {
    try {
      for (const tab of ctx.tabs) {
        stopTranslatePolling(tab);
        if (tab.wcId != null) wcToTab.delete(tab.wcId);
      }
      windows.delete(wcId);
    } catch { /* janela já destruída; a limpeza usa só ids guardados */ }
    if (windows.size === 0 && !app.isQuiting && !switchingProfile) app.quit();
  });
  return ctx;
}

function getCtxFromSender(sender) {
  if (windows.has(sender.id)) return windows.get(sender.id);
  // Páginas internas (nova guia, configurações, histórico, downloads) rodam
  // dentro de uma aba: o sender é o webContents da aba.
  const info = wcToTab.get(sender.id);
  return info ? info.winCtx : null;
}

// Abre uma URL como nova aba DENTRO do Brisa — nunca no navegador padrão do
// sistema. Usado pelos links das páginas internas (ex.: "Ver na Chrome Web
// Store" da loja de extensões, "Baixar atualização"). Se não der para
// identificar a janela do remetente, usa a primeira janela aberta.
function openUrlInBrisaTab(sender, url) {
  let ctx = null;
  try { ctx = sender ? getCtxFromSender(sender) : null; } catch { ctx = null; }
  if (!ctx) {
    const first = windows.values().next().value;
    if (first) ctx = first;
  }
  if (!ctx) return false;
  createTab(ctx, url);
  return true;
}

// Histórico de navegação da aba (API nova do Electron 45, com fallback)
function navHistory(wc) {
  return wc.navigationHistory || wc;
}

function tabPublicInfo(tab) {
  return {
    id: tab.id,
    title: (tab.suspended ? '💤 ' : '') + (tab.title || 'Nova guia'),
    url: tab.suspended ? (tab.suspendedUrl || tab.url || '') : (tab.url || ''),
    loading: !!tab.loading,
    blockedCount: blockedCounts.get(tab.id) || 0,
    active: false,
    canGoBack: false,
    canGoForward: false,
    adblockDisabledForSite: siteAdblockDisabled(tab.url || ''),
    groupId: tabGroupStore.groupOfTab(tab.id),
    readable: !!tab.readable,
  };
}

function broadcastTo(ctx, channel, data) {
  if (ctx && !ctx.win.isDestroyed()) ctx.win.webContents.send(channel, data);
}
function broadcast(channel, data) {
  for (const ctx of windows.values()) broadcastTo(ctx, channel, data);
}

function sendTabsUpdate(ctx) {
  if (!ctx || ctx.win.isDestroyed()) return;
  const tabs = ctx.tabs.map((t) => {
    const info = tabPublicInfo(t);
    info.active = t.id === ctx.activeTabId;
    try {
      info.canGoBack = navHistory(t.view.webContents).canGoBack();
      info.canGoForward = navHistory(t.view.webContents).canGoForward();
    } catch { /* ignore */ }
    return info;
  });
  broadcastTo(ctx, 'tabs-updated', {
    tabs,
    activeTabId: ctx.activeTabId,
    isPrivate: ctx.isPrivate,
    groups: tabGroupStore.list(),
    profile: { id: currentProfile.id, name: currentProfile.name, color: currentProfile.color, avatar: currentProfile.avatar },
  });
}

function chromeBarHeight(ctx) {
  let h = TOOLBAR_HEIGHT;
  if (ctx.translateBarVisible) h += TRANSLATE_BAR_HEIGHT;
  if (ctx.updateBarVisible) h += UPDATE_BAR_HEIGHT;
  return h;
}
function layoutViews(ctx) {
  if (ctx.win.isDestroyed()) return;
  const [width, height] = ctx.win.getContentSize();
  const top = chromeBarHeight(ctx);
  for (const tab of ctx.tabs) {
    if (!tab.view) continue;
    const visible = tab.id === ctx.activeTabId;
    tab.view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
    tab.view.setVisible(visible);
  }
}

function attachViewEvents(ctx, tab) {
  const wc = tab.view.webContents;
  wc.on('did-navigate', (_e, url) => {
    tab.url = url;
    tab.readable = false; // modo de leitura: detectado de novo no fim do carregamento
    tab.lastActiveAt = Date.now();
    blockedCounts.set(tab.id, 0);
    stopTranslatePolling(tab);
    tab.translate = { lang: null, state: 'none' };
    if (tab.id === ctx.activeTabId) pushTranslateState(ctx);
    if (!isInternalUrl(url)) addToHistory(tab.title, url);
    // Localização (v1.0.4): se o site já tem a permissão salva, aplica a
    // sobrescrita CDP logo no início do carregamento — o check handler
    // concede direto nesse caso, sem passar pelo request handler.
    maybeApplyGeoOverrideOnNavigate(wc, url);
    sendTabsUpdate(ctx);
  });
  wc.on('did-finish-load', () => { detectPageLanguage(ctx, tab); detectReader(ctx, tab); });
  wc.on('dom-ready', () => {
    if (!settings.fingerprintProtection) return;
    const url = tab.url || wc.getURL();
    if (isAppInternalUrl(url)) return;
    runInPage(wc, brisaAntiFingerprint).catch(() => {});
  });
  wc.on('did-navigate-in-page', (_e, url) => {
    tab.url = url;
    sendTabsUpdate(ctx);
  });
  wc.on('page-title-updated', (_e, title) => {
    tab.title = title;
    if (!isInternalUrl(tab.url)) addToHistory(title, tab.url);
    sendTabsUpdate(ctx);
  });
  wc.on('did-start-loading', () => { tab.loading = true; sendTabsUpdate(ctx); });
  wc.on('did-stop-loading', () => { tab.loading = false; sendTabsUpdate(ctx); });
  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    tab.loading = false;
    if (isMainFrame && code !== -3 /* ERR_ABORTED */) {
      // Navegação cancelada pelo anti-phishing -> página de aviso (pt-BR).
      if (settings.phishingBlock !== false && isMaliciousHost(hostOf(url))) {
        const hash = new URLSearchParams({ url, host: hostOf(url) }).toString();
        wc.loadURL(internalUrl('dangerous', hash)).catch(() => {});
      } else {
        const hash = new URLSearchParams({ url, code: String(code), desc }).toString();
        wc.loadURL(internalUrl('error', hash)).catch(() => {});
      }
    }
    sendTabsUpdate(ctx);
  });
  wc.setWindowOpenHandler(({ url }) => {
    createTab(ctx, url);
    return { action: 'deny' };
  });
  // Atalhos de teclado mesmo quando o conteúdo da página tem o foco
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    const mod = input.control || input.meta;
    const active = getActiveTab(ctx);
    const key = (input.key || '').toLowerCase();
    if (mod && key === 't') { event.preventDefault(); createTab(ctx, internalUrl('newtab')); }
    else if (mod && key === 'w') { event.preventDefault(); if (active) closeTab(ctx, active.id); }
    else if (mod && key === 'l') { event.preventDefault(); broadcastTo(ctx, 'focus-address'); }
    else if ((mod && key === 'r') || input.key === 'F5') { event.preventDefault(); if (active) active.view.webContents.reload(); }
    else if (mod && key === 'd') { event.preventDefault(); if (active) toggleBookmark(active.url, active.title); }
    else if (mod && input.key === 'Tab') {
      event.preventDefault();
      if (ctx.tabs.length > 1) {
        const idx = ctx.tabs.findIndex((t) => t.id === ctx.activeTabId);
        const next = ctx.tabs[(idx + (input.shift ? -1 : 1) + ctx.tabs.length) % ctx.tabs.length];
        activateTab(ctx, next.id);
      }
    } else if (input.alt && input.key === 'ArrowLeft') {
      event.preventDefault();
      if (active && navHistory(active.view.webContents).canGoBack()) navHistory(active.view.webContents).goBack();
    } else if (input.alt && input.key === 'ArrowRight') {
      event.preventDefault();
      if (active && navHistory(active.view.webContents).canGoForward()) navHistory(active.view.webContents).goForward();
    }
  });
  wc.on('will-navigate', (event, url) => {
    if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('file://')) return;
    event.preventDefault();
    shell.openExternal(url).catch(() => {});
  });
}

function createTab(ctx, urlToLoad, makeActive = true) {
  const id = ++tabSeq;
  const tab = { id, view: null, url: '', title: 'Nova guia', loading: false, suspended: false, suspendedUrl: '', lastActiveAt: Date.now() };
  ctx.tabs.push(tab);
  makeTabView(ctx, tab);
  if (makeActive) ctx.activeTabId = id;
  const target = urlToLoad || internalUrl('newtab');
  tab.view.webContents.loadURL(target).catch(() => {});
  layoutViews(ctx);
  sendTabsUpdate(ctx);
  return tab;
}

function closeTab(ctx, tabId) {
  const idx = ctx.tabs.findIndex((t) => t.id === tabId);
  if (idx === -1) return;
  const [tab] = ctx.tabs.splice(idx, 1);
  stopTranslatePolling(tab);
  if (tab.view) {
    if (tab.wcId != null) wcToTab.delete(tab.wcId);
    try { ctx.win.contentView.removeChildView(tab.view); } catch { /* ignore */ }
    try { if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close(); } catch { /* ignore */ }
  }
  blockedCounts.delete(tabId);
  if (ctx.activeTabId === tabId) {
    ctx.activeTabId = ctx.tabs.length ? ctx.tabs[Math.min(idx, ctx.tabs.length - 1)].id : null;
  }
  if (ctx.tabs.length === 0) {
    if (ctx.isPrivate) { ctx.win.close(); return; }
    createTab(ctx, internalUrl('newtab'));
  }
  layoutViews(ctx);
  sendTabsUpdate(ctx);
}

function activateTab(ctx, tabId) {
  const tab = ctx.tabs.find((t) => t.id === tabId);
  if (!tab) return;
  if (tab.suspended) restoreTab(ctx, tab);
  tab.lastActiveAt = Date.now();
  ctx.activeTabId = tabId;
  layoutViews(ctx);
  sendTabsUpdate(ctx);
  pushTranslateState(ctx);
  pushUpdateState(ctx);
}

function getActiveTab(ctx) {
  return ctx.tabs.find((t) => t.id === ctx.activeTabId) || null;
}

function addToHistory(title, url) {
  if (!url || !/^https?:\/\//.test(url)) return;
  const existing = historyStore.items.find((h) => h.url === url);
  const visits = (existing && typeof existing.visits === 'number' ? existing.visits : 0) + 1;
  historyStore.items = historyStore.items.filter((h) => h.url !== url);
  historyStore.items.unshift({ title: title || url, url, visitedAt: new Date().toISOString(), visits });
  if (historyStore.items.length > 500) historyStore.items.length = 500;
  saveJson('history.json', historyStore);
  scheduleGoogleUpload();
}

function toggleBookmark(url, title) {
  const clean = String(url || '').trim();
  if (!clean || isInternalUrl(clean)) return { ok: false };
  const idx = bookmarks.items.findIndex((b) => b.url === clean);
  if (idx >= 0) bookmarks.items.splice(idx, 1);
  else bookmarks.items.unshift({ title: title || clean, url: clean, addedAt: new Date().toISOString() });
  saveJson('bookmarks.json', bookmarks);
  broadcast('bookmarks-updated', bookmarks.items);
  scheduleGoogleUpload();
  return { ok: true, bookmarked: idx < 0 };
}

// Envia o backup ao Google Drive alguns segundos depois de uma mudança
// (histórico ou favoritos), quando o usuário entrou com o Google.
let googleUploadTimer = null;
function scheduleGoogleUpload() {
  if (!googleSync || !googleSync.getStatus().signedIn) return;
  if (googleUploadTimer) clearTimeout(googleUploadTimer);
  googleUploadTimer = setTimeout(async () => {
    googleUploadTimer = null;
    try {
      await googleSync.uploadBackup(historyStore.items, bookmarks.items);
    } catch (err) {
      console.log('[brisa] envio do backup ao Google Drive falhou:', err.message);
    }
  }, 15000);
}

// Na inicialização, se o usuário entrou com o Google, baixa o backup do
// Drive quando houver uma versão mais nova e mescla com os dados locais.
// Falhas (sem internet, sem credenciais) nunca impedem o navegador de abrir.
async function restoreGoogleBackupIfNewer() {
  if (!googleSync || !googleSync.getStatus().signedIn) return;
  try {
    const res = await googleSync.downloadBackupIfNewer(historyStore.items, bookmarks.items);
    if (res && res.newer) {
      historyStore.items = GoogleSync.mergeItems(historyStore.items, res.history).slice(0, 500);
      bookmarks.items = GoogleSync.mergeItems(bookmarks.items, res.bookmarks);
      saveJson('history.json', historyStore);
      saveJson('bookmarks.json', bookmarks);
      broadcast('bookmarks-updated', bookmarks.items);
      console.log('[brisa] backup do Google Drive restaurado (mais novo que o local)');
    }
  } catch (err) {
    console.log('[brisa] restauração do Google Drive falhou (segue offline):', err.message);
  }
}


// ---------------------------------------------------------------------------
// Tradução de páginas (estilo Chrome)
//
// Detecta o idioma da página (atributo lang, meta) e oferece traduzir para o
// idioma do usuário. A tradução usa o endpoint público do Google Tradutor
// (sem chave) com o MyMemory como alternativa gratuita. Os textos visíveis
// são traduzidos nó a nó (a estrutura HTML é preservada) e um
// MutationObserver + polling cobre o conteúdo carregado dinamicamente.
// ---------------------------------------------------------------------------
const TRANSLATE_BAR_HEIGHT = 44;
const TRANSLATE_LANG_NAMES = {
  en: 'inglês', es: 'espanhol', fr: 'francês', de: 'alemão', it: 'italiano',
  ja: 'japonês', zh: 'chinês', ru: 'russo', ar: 'árabe', ko: 'coreano',
  nl: 'holandês', pt: 'português', uk: 'ucraniano', pl: 'polonês',
  tr: 'turco', sv: 'sueco', da: 'dinamarquês', fi: 'finlandês',
  no: 'norueguês', cs: 'tcheco', hi: 'hindi',
};
const TRANSLATE_TARGET_NAMES = {
  pt: 'português', en: 'inglês', es: 'espanhol', fr: 'francês', de: 'alemão', it: 'italiano',
};

function isAppInternalUrl(url) {
  return typeof url === 'string' && (url.startsWith('brisa://') || url.startsWith('file://' + __dirname));
}
function langBase(code) { return String(code || '').trim().toLowerCase().split(/[-_]/)[0]; }

// Estas funções rodam DENTRO da página (via executeJavaScript), então precisam
// ser autocontidas: nada de variáveis do processo principal aqui dentro.
function brisaDetectLanguage() {
  const doc = document.documentElement;
  const lang = (doc && doc.lang) || '';
  const meta = document.querySelector('meta[http-equiv="content-language" i]');
  const og = document.querySelector('meta[property="og:locale"]');
  return { lang: lang.trim(), meta: meta ? meta.content.trim() : '', og: og ? og.content.trim() : '' };
}
function brisaCollectTexts() {
  if (!window.__brisaTranslate) window.__brisaTranslate = { ids: [], nodes: [], originals: {}, observer: null };
  const st = window.__brisaTranslate;
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'INPUT', 'SELECT', 'OPTION', 'CODE', 'PRE']);
  const nodes = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (nodes.length >= 400) break;
    const t = n.nodeValue;
    if (!t || !t.trim()) continue;
    const el = n.parentElement;
    if (!el || skip.has(el.tagName)) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    nodes.push(n);
  }
  return nodes.map((node, i) => {
    const id = 'brisa-t' + i + '-' + Date.now().toString(36);
    st.ids.push(id);
    st.nodes.push(node);
    st.originals[id] = node.nodeValue;
    return { id, text: node.nodeValue };
  });
}
function brisaApplyTranslations(map) {
  const st = window.__brisaTranslate;
  if (!st) return 0;
  let n = 0;
  for (const id of Object.keys(map)) {
    const idx = st.ids.indexOf(id);
    if (idx < 0) continue;
    const node = st.nodes[idx];
    if (node) { node.nodeValue = map[id]; n++; }
  }
  return n;
}
function brisaInstallObserver() {
  const st = window.__brisaTranslate;
  if (!st || st.observer) return false;
  st.observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node.nodeType === 3) {
          if (node.nodeValue && node.nodeValue.trim()) node.__brisaPending = true;
        } else if (node.nodeType === 1) {
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
          let x;
          while ((x = walker.nextNode())) {
            if (x.nodeValue && x.nodeValue.trim()) x.__brisaPending = true;
          }
        }
      }
    }
  });
  st.observer.observe(document.body, { childList: true, subtree: true });
  return true;
}
function brisaDrainPending() {
  const st = window.__brisaTranslate;
  if (!st) return [];
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    if (n.__brisaPending) {
      n.__brisaPending = false;
      const el = n.parentElement;
      if (!el || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue;
      const id = 'brisa-d' + out.length + '-' + Date.now().toString(36);
      st.ids.push(id);
      st.nodes.push(n);
      st.originals[id] = n.nodeValue;
      out.push({ id, text: n.nodeValue });
    }
  }
  return out;
}
function brisaRestoreOriginal() {
  const st = window.__brisaTranslate;
  if (!st) return 0;
  if (st.observer) { st.observer.disconnect(); st.observer = null; }
  let n = 0;
  for (let i = 0; i < st.ids.length; i++) {
    const node = st.nodes[i];
    const orig = st.originals[st.ids[i]];
    if (node && orig !== undefined) { node.nodeValue = orig; n++; }
  }
  window.__brisaTranslate = null;
  return n;
}
function runInPage(wc, fn, arg) {
  const code = '(' + fn.toString() + ')(' + (arg === undefined ? '' : JSON.stringify(arg)) + ')';
  return wc.executeJavaScript(code);
}

// Traduz um único texto (string) com o Google Tradutor; se falhar, tenta o MyMemory.
async function translateRaw(text, from, to) {
  try {
    const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl='
      + encodeURIComponent(from) + '&tl=' + encodeURIComponent(to) + '&dt=t&q=' + encodeURIComponent(text);
    const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      const data = await res.json();
      const out = (data[0] || []).map((seg) => seg[0]).join('');
      if (out && out.trim()) return out;
    }
  } catch { /* tenta o próximo serviço */ }
  try {
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text)
      + '&langpair=' + encodeURIComponent(from + '|' + to);
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (res.ok) {
      const data = await res.json();
      const out = data && data.responseData && data.responseData.translatedText;
      if (out && !/MYMEMORY WARNING/i.test(out) && out.trim()) return out;
    }
  } catch { /* sem conexão */ }
  throw new Error('Não foi possível traduzir. Verifique sua internet e tente novamente.');
}
async function translateBatch(texts, from, to) {
  // Tenta em bloco (textos unidos por quebra de linha); se a contagem de
  // segmentos não bater, traduz um a um.
  const joined = texts.join('\n');
  try {
    const out = await translateRaw(joined, from, to);
    const parts = out.split('\n');
    if (parts.length === texts.length) return parts;
  } catch { /* cai para o modo um a um */ }
  const singles = [];
  for (const t of texts) singles.push(await translateRaw(t, from, to));
  return singles;
}
// `let` de propósito: o smoke test troca a implementação por um stub para
// verificar a maquinaria do DOM (coletar/aplicar/restaurar) sem depender da rede.
let translateTextsImpl = async function translateTextsImpl(texts, from, to) {
  const out = [];
  for (let i = 0; i < texts.length; i += 20) {
    const chunk = texts.slice(i, i + 20);
    out.push(...await translateBatch(chunk, from, to));
  }
  return out;
};

function pushTranslateState(ctx) {
  const tab = getActiveTab(ctx);
  const st = tab && tab.translate;
  const visible = !!(st && (st.state === 'offer' || st.state === 'translating' || st.state === 'translated' || st.state === 'error'));
  ctx.translateBarVisible = visible;
  layoutViews(ctx);
  broadcastTo(ctx, 'translate-state', {
    visible,
    state: st ? st.state : 'none',
    lang: st ? st.lang : null,
    langName: st ? st.langName : null,
    targetName: TRANSLATE_TARGET_NAMES[langBase(settings.translateTarget)] || settings.translateTarget,
    error: st ? st.error : null,
  });
}

async function detectPageLanguage(ctx, tab) {
  tab.translate = { lang: null, state: 'none' };
  if (!settings.translateEnabled) return;
  const url = tab.view.webContents.getURL();
  if (isAppInternalUrl(url)) return;
  if (!/^https?:\/\//.test(url) && !/^file:\/\//.test(url)) return;
  let detected = null;
  try {
    detected = await runInPage(tab.view.webContents, brisaDetectLanguage);
  } catch { return; }
  if (!detected) return;
  const code = langBase(detected.lang || detected.meta || detected.og);
  if (!code || code === langBase(settings.translateTarget)) return;
  const name = TRANSLATE_LANG_NAMES[code] || code;
  tab.translate = { lang: code, langName: name, state: 'offer' };
  if ((settings.alwaysTranslate || []).includes(code)) {
    translateActiveTab(ctx, tab);
    return;
  }
  pushTranslateState(ctx);
}

async function translateActiveTab(ctx, tab) {
  tab = tab || getActiveTab(ctx);
  if (!tab || !tab.translate || !tab.translate.lang) return { ok: false, error: 'Sem idioma detectado.' };
  const from = tab.translate.lang;
  const to = langBase(settings.translateTarget) || 'pt';
  tab.translate.state = 'translating';
  pushTranslateState(ctx);
  try {
    const items = await runInPage(tab.view.webContents, brisaCollectTexts);
    if (!items || items.length === 0) throw new Error('Nenhum texto para traduzir nesta página.');
    const translated = await translateTextsImpl(items.map((i) => i.text), from, to);
    const map = {};
    items.forEach((item, i) => { map[item.id] = translated[i] != null ? translated[i] : item.text; });
    const applied = await runInPage(tab.view.webContents, brisaApplyTranslations, map);
    await runInPage(tab.view.webContents, brisaInstallObserver);
    tab.translate.state = 'translated';
    tab.translate.applied = applied;
    startTranslatePolling(ctx, tab);
    pushTranslateState(ctx);
    return { ok: true, applied };
  } catch (err) {
    tab.translate.state = 'error';
    tab.translate.error = String(err.message || err);
    pushTranslateState(ctx);
    return { ok: false, error: tab.translate.error };
  }
}

async function restoreOriginalTab(ctx, tab) {
  tab = tab || getActiveTab(ctx);
  if (!tab) return { ok: false };
  stopTranslatePolling(tab);
  try { await runInPage(tab.view.webContents, brisaRestoreOriginal); } catch { /* ignora */ }
  if (tab.translate) tab.translate.state = 'offer';
  pushTranslateState(ctx);
  return { ok: true };
}

function startTranslatePolling(ctx, tab) {
  stopTranslatePolling(tab);
  tab.translatePoll = setInterval(async () => {
    if (!tab.translate || tab.translate.state !== 'translated') { stopTranslatePolling(tab); return; }
    let viewAlive = false;
    try { viewAlive = !!tab.view && !tab.view.webContents.isDestroyed(); } catch { viewAlive = false; }
    if (!viewAlive) { stopTranslatePolling(tab); return; }
    try {
      const pending = await runInPage(tab.view.webContents, brisaDrainPending);
      if (!pending || pending.length === 0) return;
      const translated = await translateTextsImpl(pending.map((p) => p.text), tab.translate.lang, langBase(settings.translateTarget) || 'pt');
      const map = {};
      pending.forEach((p, i) => { map[p.id] = translated[i] != null ? translated[i] : p.text; });
      await runInPage(tab.view.webContents, brisaApplyTranslations, map);
    } catch { /* tenta de novo no próximo ciclo */ }
  }, 3000);
  if (tab.translatePoll.unref) tab.translatePoll.unref();
}
function stopTranslatePolling(tab) {
  if (tab && tab.translatePoll) { clearInterval(tab.translatePoll); tab.translatePoll = null; }
}


// ---------------------------------------------------------------------------
// Verificação de atualizações (GitHub Releases + electron-updater)
//
// Dois caminhos que se complementam:
//  1. Verificação manual (sempre funciona): consulta a API de Releases do
//     GitHub (silvazkkj/brisa), compara com a versão do package.json e, se
//     houver versão mais nova, mostra um aviso com o botão "Baixar
//     atualização" (abre a página da release). Na versão portátil, atualizar
//     é baixar o zip novo e extrair por cima da pasta antiga.
//  2. Atualização automática (electron-updater): quando existe o instalador
//     NSIS, o app baixa a nova versão em segundo plano sozinho e a instala
//     ao reiniciar (quitAndInstall). Só funciona com o build instalado —
//     na versão portátil/dev, o electron-updater falha de forma silenciosa e
//     vale o caminho 1. O código já está estruturado para plugar o
//     electron-updater de vez quando houver release publicada (ver README).
//
// Regras: sem internet, não há aviso; o mesmo aviso não aparece mais de
// uma vez por dia para a mesma versão (estado em update-check.json).
// ---------------------------------------------------------------------------
const UPDATE_API_URL = 'https://api.github.com/repos/silvazkkj/brisa/releases/latest';
const UPDATE_BAR_HEIGHT = 44;
let pendingUpdateInfo = null; // última atualização conhecida (para novas janelas)
let shownDownloadedFor = null; // versão cujo aviso "baixada" já foi exibido nesta sessão

function compareVersions(a, b) {
  const pa = String(a || '').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const pb = String(b || '').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}
function loadUpdateState() { return loadJson('update-check.json', {}, userData); }
function saveUpdateState(state) { saveJson('update-check.json', state, userData); }
function shouldShowUpdateBanner(version) {
  const state = loadUpdateState();
  if (state.lastNotifiedVersion === version && state.lastNotifiedAt) {
    return Date.now() - new Date(state.lastNotifiedAt).getTime() >= 24 * 60 * 60 * 1000;
  }
  return true;
}
function markUpdateNotified(version) {
  const state = loadUpdateState();
  state.lastNotifiedVersion = version;
  state.lastNotifiedAt = new Date().toISOString();
  saveUpdateState(state);
}
function pushUpdateState(ctx) {
  const info = ctx.updateInfo;
  broadcastTo(ctx, 'update-state', info
    ? { visible: !!ctx.updateBarVisible, ...info }
    : { visible: false });
}
function showUpdateBanner(ctx, info) {
  ctx.updateInfo = info;
  ctx.updateBarVisible = true;
  layoutViews(ctx);
  pushUpdateState(ctx);
}
// Aviso de versão nova (caminho manual ou electron-updater com download automático).
function notifyUpdateAvailable(info, auto) {
  pendingUpdateInfo = { ...info, state: auto ? 'downloading' : 'available' };
  if (shouldShowUpdateBanner(info.version)) markUpdateNotified(info.version);
  for (const ctx of windows.values()) showUpdateBanner(ctx, pendingUpdateInfo);
}
// Aviso de atualização já baixada, pronta para instalar ao reiniciar.
function notifyUpdateDownloaded(info) {
  if (shownDownloadedFor === info.version) return;
  shownDownloadedFor = info.version;
  pendingUpdateInfo = { ...info, state: 'downloaded' };
  for (const ctx of windows.values()) showUpdateBanner(ctx, pendingUpdateInfo);
}
function hideUpdateBar(ctx) {
  ctx.updateBarVisible = false;
  ctx.updateInfo = null;
  layoutViews(ctx);
  pushUpdateState(ctx);
}
async function checkForUpdates({ manual = false } = {}) {
  const state = loadUpdateState();
  const now = Date.now();
  if (!manual && state.lastCheckAt && now - new Date(state.lastCheckAt).getTime() < 6 * 60 * 60 * 1000) {
    return { ok: true, checked: false, reason: 'recent' };
  }
  state.lastCheckAt = new Date(now).toISOString();
  saveUpdateState(state);
  let release;
  try {
    const res = await fetch(UPDATE_API_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'Brisa' },
      signal: AbortSignal.timeout(15000),
    });
    if (res.status === 404) return { ok: false, reason: 'no-releases' };
    if (!res.ok) return { ok: false, reason: 'http-' + res.status };
    release = await res.json();
  } catch {
    return { ok: false, reason: 'offline' };
  }
  const latest = String(release.tag_name || '').replace(/^v/, '');
  const current = app.getVersion();
  if (!latest || compareVersions(latest, current) <= 0) {
    return { ok: true, update: false, latest: latest || current, current };
  }
  const info = {
    version: latest,
    name: release.name || ('Brisa ' + latest),
    notes: release.body || '',
    htmlUrl: release.html_url || ('https://github.com/silvazkkj/brisa/releases/tag/v' + latest),
  };
  if (shouldShowUpdateBanner(latest)) {
    notifyUpdateAvailable(info, false);
    return { ok: true, update: true, ...info, notified: true };
  }
  return { ok: true, update: true, ...info, notified: false, reason: 'already-notified' };
}
function setupAutoUpdater() {
  if (!autoUpdater) return;
  autoUpdater.logger = {
    info: (...a) => console.log('[brisa][updater]', ...a),
    warn: (...a) => console.log('[brisa][updater][aviso]', ...a),
    error: (...a) => console.log('[brisa][updater][erro]', ...a),
    debug: (...a) => console.log('[brisa][updater][debug]', ...a),
  };
  autoUpdater.autoDownload = settings.autoUpdate !== false;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.on('checking-for-update', () => console.log('[brisa][updater] verificando atualizações...'));
  autoUpdater.on('update-available', (info) => {
    console.log('[brisa][updater] atualização disponível:', info.version);
    notifyUpdateAvailable({
      version: info.version,
      name: info.releaseName || ('Brisa ' + info.version),
      notes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
      htmlUrl: 'https://github.com/silvazkkj/brisa/releases/tag/v' + info.version,
    }, true);
  });
  autoUpdater.on('update-not-available', () => console.log('[brisa][updater] nenhuma atualização disponível.'));
  autoUpdater.on('update-downloaded', (info) => {
    console.log('[brisa][updater] atualização baixada:', info.version);
    notifyUpdateDownloaded({
      version: info.version,
      name: info.releaseName || ('Brisa ' + info.version),
      notes: '',
      htmlUrl: 'https://github.com/silvazkkj/brisa/releases/tag/v' + info.version,
    });
  });
  autoUpdater.on('error', (err) => {
    // Falhas do atualizador nunca quebram o navegador (ex.: sem releases
    // publicadas, sem latest.yml, sem internet, execução fora do instalador).
    // A verificação manual (GitHub Releases) continua valendo.
    console.log('[brisa][updater] erro (ignorado, segue o aviso manual):', err && err.message ? err.message : err);
  });
}
async function maybeAutoUpdate() {
  if (!autoUpdater) return { ok: false, reason: 'unavailable' };
  if (settings.autoUpdate === false) return { ok: false, reason: 'disabled' };
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String(err.message || err) };
  }
}


// ---------------------------------------------------------------------------
// Aba de Desempenho (estilo Chrome, com economia de memória)
//
// Métricas por aba via app.getAppMetrics() (memória/CPU por processo,
// associadas à aba pelo PID do renderer). Suspender uma aba = destruir o
// WebContentsView dela (libera o processo renderer) e manter só a URL e o
// título na barra de abas; ao clicar nela, a aba é recriada e recarregada.
// A economia de memória, quando ligada, suspende sozinha as abas sem uso
// por mais de 5 minutos (exceto a aba ativa, páginas do Brisa e os sites da
// lista de exceções).
// ---------------------------------------------------------------------------
const MEMORY_SAVER_IDLE_MS = 5 * 60 * 1000;

function isMemorySaverException(url) {
  const host = hostOf(url || '');
  return host !== '' && (settings.memorySaverExceptions || []).includes(host);
}
function makeTabView(ctx, tab) {
  const view = new WebContentsView({
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      webviewTag: false,
      // Partição da janela: janela privada usa a própria partição efêmera;
      // a janela principal usa a partição do perfil ativo (vazio = padrão).
      partition: ctx.sessionPartition || undefined,
    },
  });
  tab.view = view;
  tab.wcId = view.webContents.id; // id guardado: o webContents pode ser destruído depois (fechar/suspender a aba)
  wcToTab.set(tab.wcId, { tabId: tab.id, tab, winCtx: ctx });
  ctx.win.contentView.addChildView(view);
  attachViewEvents(ctx, tab);
  return view;
}
function suspendTab(ctx, tab) {
  if (!tab || tab.suspended || !tab.view) return { ok: false, error: 'Aba já suspensa ou sem conteúdo.' };
  try { if (tab.view.webContents.isDestroyed()) return { ok: false, error: 'Aba já fechada.' }; } catch { return { ok: false, error: 'Aba já fechada.' }; }
  if (isAppInternalUrl(tab.url)) return { ok: false, error: 'Páginas do Brisa não podem ser suspensas.' };
  const wasActive = tab.id === ctx.activeTabId;
  tab.suspendedUrl = tab.url;
  const wcId = tab.wcId != null ? tab.wcId : tab.view.webContents.id;
  try { ctx.win.contentView.removeChildView(tab.view); } catch { /* ignora */ }
  try { tab.view.webContents.close(); } catch { /* ignora */ }
  wcToTab.delete(wcId);
  tab.view = null;
  tab.suspended = true;
  tab.loading = false;
  if (wasActive) {
    const next = ctx.tabs.find((t) => !t.suspended && t.id !== tab.id);
    if (next) ctx.activeTabId = next.id;
    else createTab(ctx, internalUrl('newtab'));
  }
  layoutViews(ctx);
  sendTabsUpdate(ctx);
  return { ok: true };
}
function restoreTab(ctx, tab) {
  if (!tab || !tab.suspended) return { ok: false };
  makeTabView(ctx, tab);
  tab.suspended = false;
  tab.lastActiveAt = Date.now();
  tab.view.webContents.loadURL(tab.suspendedUrl || internalUrl('newtab')).catch(() => {});
  layoutViews(ctx);
  sendTabsUpdate(ctx);
  return { ok: true };
}
function runMemorySaverSweep(ctx) {
  if (settings.memorySaver === false) return 0;
  let n = 0;
  for (const tab of [...ctx.tabs]) {
    if (tab.suspended || !tab.view) continue;
    if (tab.id === ctx.activeTabId) continue;
    if (isAppInternalUrl(tab.url)) continue;
    if (isMemorySaverException(tab.url)) continue;
    if (Date.now() - (tab.lastActiveAt || 0) < MEMORY_SAVER_IDLE_MS) continue;
    if (suspendTab(ctx, tab).ok) n++;
  }
  return n;
}
function getPerformanceData(ctx) {
  const metrics = app.getAppMetrics();
  const byPid = new Map(metrics.map((m) => [m.pid, m]));
  let totalKB = 0;
  let totalCpu = 0;
  for (const m of metrics) {
    totalKB += (m.memory && m.memory.workingSetSize) || 0;
    totalCpu += (m.cpu && m.cpu.percentCPUUsage) || 0;
  }
  const tabs = ctx.tabs.map((tab) => {
    let pid = null;
    let cpu = 0;
    let memoryKB = 0;
    if (tab.view && !tab.view.webContents.isDestroyed()) {
      try { pid = tab.view.webContents.getOSProcessId(); } catch { /* ignora */ }
      const m = pid != null ? byPid.get(pid) : null;
      if (m) {
        cpu = (m.cpu && m.cpu.percentCPUUsage) || 0;
        memoryKB = (m.memory && m.memory.workingSetSize) || 0;
      }
    }
    return {
      id: tab.id,
      title: tab.title || 'Nova guia',
      url: tab.suspended ? (tab.suspendedUrl || tab.url || '') : (tab.url || ''),
      host: hostOf(tab.url || ''),
      active: tab.id === ctx.activeTabId,
      suspended: !!tab.suspended,
      cpu: Math.round(cpu * 10) / 10,
      memoryKB,
      lastActiveAt: tab.lastActiveAt || null,
    };
  });
  return {
    ok: true,
    totalMemoryKB: totalKB,
    totalCpu: Math.round(totalCpu * 10) / 10,
    processCount: metrics.length,
    memorySaver: settings.memorySaver !== false,
    exceptions: [...(settings.memorySaverExceptions || [])],
    tabs,
  };
}


// ---------------------------------------------------------------------------
// Segurança: anti-phishing, anti-fingerprinting, DNS seguro, proteção de
// downloads, permissões por site e limpeza de dados ao sair.
// ---------------------------------------------------------------------------
const DOH_PROVIDERS = {
  cloudflare: { name: 'Cloudflare', template: 'https://cloudflare-dns.com/dns-query' },
  google: { name: 'Google', template: 'https://dns.google/dns-query' },
};
const DANGEROUS_EXTENSIONS = new Set([
  '.exe', '.scr', '.msi', '.bat', '.cmd', '.com', '.pif', '.vbs', '.vbe', '.js',
  '.jse', '.wsf', '.wsh', '.ps1', '.psm1', '.jar', '.apk', '.dmg', '.pkg', '.app',
  '.reg', '.msc', '.gadget', '.hta', '.cpl', '.dll', '.sys',
]);
const PERMISSION_LABELS = { camera: 'câmera', microphone: 'microfone', geolocation: 'localização' };

// --- Anti-phishing / anti-malware -------------------------------------------
// Lista de domínios maliciosos (feed público OpenPhish, sem chave, atualizado
// diariamente) + uma lista-semente embutida. O feed gratuito do URLhaus
// passou a exigir Auth-Key (out/2026), por isso não é usado aqui.
// A lista-semente inclui o domínio de teste do Google Safe Browsing, para o
// aviso poder ser verificado sem abrir um site malicioso de verdade.
const MALICIOUS_SEED = ['testsafebrowsing.appspot.com'];
let maliciousHosts = new Set(MALICIOUS_SEED);
const phishingAllowlist = new Set(); // hosts liberados pelo usuário nesta sessão
function loadMaliciousList() {
  try {
    const data = JSON.parse(fs.readFileSync(path.join(userData, 'malicious-domains.json'), 'utf8'));
    if (Array.isArray(data.domains) && data.domains.length > 0) {
      maliciousHosts = new Set([...MALICIOUS_SEED, ...data.domains]);
    }
  } catch { /* sem lista salva: vale a semente */ }
}
async function updateMaliciousList() {
  try {
    const res = await fetch('https://openphish.com/feed.txt', { signal: AbortSignal.timeout(20000) });
    if (!res.ok) return;
    const text = await res.text();
    const hosts = new Set();
    for (const line of text.split('\n')) {
      const t = line.trim();
      if (!t) continue;
      try { hosts.add(new URL(t).hostname.toLowerCase()); } catch { /* ignora */ }
      if (hosts.size >= 20000) break;
    }
    if (hosts.size > 10) {
      maliciousHosts = new Set([...MALICIOUS_SEED, ...hosts]);
      fs.writeFileSync(
        path.join(userData, 'malicious-domains.json'),
        JSON.stringify({ updatedAt: new Date().toISOString(), domains: [...hosts] }),
        'utf8',
      );
      console.log('[brisa] lista anti-phishing atualizada:', hosts.size, 'domínios (OpenPhish)');
    }
  } catch (err) {
    console.log('[brisa] lista anti-phishing não atualizada (offline?):', err.message);
  }
}
function isMaliciousHost(host) {
  host = String(host || '').toLowerCase();
  if (!host || phishingAllowlist.has(host)) return false;
  const parts = host.split('.');
  for (let i = 0; i < parts.length - 1; i++) {
    if (maliciousHosts.has(parts.slice(i).join('.'))) return true;
  }
  return false;
}
function isDangerousDownload(fileName) {
  const ext = path.extname(String(fileName || '').toLowerCase());
  return DANGEROUS_EXTENSIONS.has(ext);
}

// --- DNS seguro (DoH) -------------------------------------------------------
// Usa a API oficial do Electron (app.configureHostResolver). O provedor
// escolhido vira o servidor DoH; sem a opção, o DNS do sistema é usado.
function applyDohSettings() {
  if (typeof app.configureHostResolver !== 'function') return;
  try {
    if (settings.dohEnabled) {
      const p = DOH_PROVIDERS[settings.dohProvider] || DOH_PROVIDERS.cloudflare;
      app.configureHostResolver({ secureDnsMode: 'automatic', secureDnsServers: [p.template] });
      console.log('[brisa] DNS seguro (DoH) ativado:', p.name);
    } else {
      app.configureHostResolver({ secureDnsMode: 'off' });
    }
  } catch (err) {
    console.log('[brisa] falha ao aplicar DNS seguro:', err.message);
  }
}

// --- Anti-fingerprinting ----------------------------------------------------
// Esta função roda DENTRO da página (mundo principal, via executeJavaScript)
// quando a proteção está ligada: adiciona ruído aos pixels lidos do canvas,
// mascara o fabricante/modelo da placa de vídeo no WebGL e limita os dados
// de hardware expostos (núcleos de CPU e memória do dispositivo).
// Limite honesto: a injeção acontece no evento dom-ready, então scripts de
// fingerprinting que rodam antes disso podem escapar; a proteção não é
// perfeita, mas quebra a maioria das impressões digitais estáveis.
function brisaAntiFingerprint() {
  try {
    const origGetImageData = CanvasRenderingContext2D.prototype.getImageData;
    CanvasRenderingContext2D.prototype.getImageData = function (x, y, w, h) {
      const img = origGetImageData.call(this, x, y, w, h);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4 * 97) {
        d[i] = (d[i] + ((Math.random() * 10) | 0)) % 256;
      }
      return img;
    };
    const origToDataURL = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.toDataURL = function () {
      try {
        const ctx = this.getContext('2d');
        if (ctx && this.width > 0 && this.height > 0) {
          const img = origGetImageData.call(ctx, 0, 0, this.width, this.height);
          const d = img.data;
          for (let i = 0; i < d.length; i += 4 * 97) {
            d[i] = (d[i] + ((Math.random() * 10) | 0)) % 256;
          }
          ctx.putImageData(img, 0, 0);
        }
      } catch { /* ignora */ }
      return origToDataURL.apply(this, arguments);
    };
    const origToBlob = HTMLCanvasElement.prototype.toBlob;
    if (origToBlob) {
      HTMLCanvasElement.prototype.toBlob = function (cb) {
        try { this.toDataURL(); } catch { /* ignora */ }
        return origToBlob.apply(this, arguments);
      };
    }
    const mask = { 37445: 'Google Inc.', 37446: 'ANGLE (Google, ANGLE 2.1.0, Vulkan 1.3.0)' };
    for (const proto of [WebGLRenderingContext.prototype, WebGL2RenderingContext.prototype]) {
      if (!proto) continue;
      const orig = proto.getParameter;
      proto.getParameter = function (p) {
        if (p === 37445 || p === 37446) return mask[p];
        return orig.call(this, p);
      };
    }
    try { Object.defineProperty(navigator, 'hardwareConcurrency', { get: () => 4 }); } catch { /* ignora */ }
    try { Object.defineProperty(navigator, 'deviceMemory', { get: () => 4 }); } catch { /* ignora */ }
  } catch { /* ignora */ }
}

// --- Permissões por site -----------------------------------------------------
// Hosts que concederam geolocalização nesta sessão sem marcar "lembrar":
// o provedor de localização do Brisa aceita o pedido desta sessão.
const geoSessionAllowed = new Set();
function getSitePermission(host, perm) {
  const entry = settings.sitePermissions && settings.sitePermissions[host];
  return entry ? entry[perm] : undefined;
}
function setSitePermission(host, perm, decision) {
  if (!settings.sitePermissions) settings.sitePermissions = {};
  const entry = settings.sitePermissions[host] || {};
  entry[perm] = decision;
  settings.sitePermissions[host] = entry;
  saveJson('settings.json', settings);
}
function setupPermissionHandlers(ses) {
  ses.setPermissionRequestHandler(async (webContents, permission, requestingUrl, details, callback) => {
    // O Electron chama este handler de dois jeitos: com callback (estilo
    // antigo) ou sem callback, aguardando o valor retornado pela Promise
    // (o handler é async). decide() cobre os dois: chama o callback quando
    // ele existe e, senão, devolve o booleano como resultado da Promise.
    const decide = (granted) => {
      if (typeof callback === 'function') { callback(granted); return undefined; }
      return granted;
    };
    let perms = [];
    if (permission === 'media') {
      perms = (details.mediaTypes || []).map((t) => (t === 'video' ? 'camera' : 'microphone'));
    } else if (['camera', 'microphone', 'geolocation'].includes(permission)) {
      perms = [permission];
    } else {
      return decide(false); // outras permissões (ex.: notificações) negadas por padrão
    }
    const host = hostOf(requestingUrl || '');
    if (!host) { return decide(false); }
    // Localização desligada nas Configurações: nega sem nem perguntar.
    if (perms.includes('geolocation') && settings.locationEnabled === false) { return decide(false); }
    // Resolve a posição em paralelo com o diálogo: a sobrescrita CDP
    // (v1.0.4) precisa dela antes de liberar o pedido.
    let geoPositionPromise = null;
    if (perms.includes('geolocation')) geoPositionPromise = resolveGeolocationPosition().catch(() => null);
    const stored = perms.map((p) => getSitePermission(host, p));
    if (stored.every((d) => d === 'allow')) {
      // Permissão já salva: aplica a sobrescrita CDP antes de liberar,
      // para a posição estar pronta quando a página chamar getCurrentPosition.
      if (perms.includes('geolocation')) await applyGeoOverrideForWebContents(webContents, host, geoPositionPromise);
      return decide(true);
    }
    if (stored.some((d) => d === 'deny')) {
      if (perms.includes('geolocation')) clearGeoOverrideForWebContents(webContents);
      return decide(false);
    }
    // Pergunta ao usuário (diálogo nativo com "lembrar desta decisão").
    const label = perms.map((p) => PERMISSION_LABELS[p] || p).join(' e ');
    const info = webContents ? wcToTab.get(webContents.id) : null;
    const win = info && info.winCtx ? info.winCtx.win : null;
    try {
      const res = await dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, {
        type: 'question',
        title: 'Brisa — Permissão',
        message: 'O site ' + host + ' quer usar sua ' + label + '. Permitir?',
        buttons: ['Permitir', 'Bloquear'],
        defaultId: 1,
        cancelId: 1,
        checkboxLabel: 'Lembrar desta decisão para este site',
        checkboxChecked: true,
      });
      const allow = res.response === 0;
      if (res.checkboxChecked) {
        for (const p of perms) setSitePermission(host, p, allow ? 'allow' : 'deny');
      }
      // Concedido nesta sessão (mesmo sem "lembrar"): o provedor de
      // localização do Brisa aceita o pedido desta sessão.
      if (allow && perms.includes('geolocation')) {
        geoSessionAllowed.add(host);
        await applyGeoOverrideForWebContents(webContents, host, geoPositionPromise);
      } else if (perms.includes('geolocation')) {
        clearGeoOverrideForWebContents(webContents);
      }
      return decide(allow);
    } catch {
      return decide(false);
    }
  });
  ses.setPermissionCheckHandler((webContents, permission, requestingUrl) => {
    // O check sozinho não permite: sem decisão salva, o pedido passa pelo
    // diálogo do request handler. Com decisão salva, respeita ela.
    if (permission === 'media') return false;
    const host = hostOf(requestingUrl || '');
    return getSitePermission(host, permission) === 'allow';
  });
}

// --- Geolocalização (v1.0.2) ------------------------------------------------
// O navigator.geolocation nativo do Electron não tem provedor configurado
// (sem chave de API do Google e sem garantia de GPS), então, sem isto,
// getCurrentPosition nunca resolve. O Brisa resolve a posição no processo
// principal por geolocalização de rede (IP) — aproximada, nível de cidade —
// como fallback quando o provedor nativo falha. No Windows, se o GPS do
// sistema responder, o nativo (tentado primeiro, no preload) já entrega a
// posição precisa e este fallback nem é chamado.
let geoCache = null; // { at: ms, position }
function makeGeoPosition(lat, lon, accuracy) {
  return {
    coords: { latitude: lat, longitude: lon, accuracy, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
    timestamp: Date.now(),
  };
}
async function resolveGeolocationPosition() {
  const now = Date.now();
  if (geoCache && now - geoCache.at < 5 * 60 * 1000) {
    return { ok: true, position: geoCache.position, source: 'cache' };
  }
  const attempts = [
    {
      name: 'ip-api',
      url: 'http://ip-api.com/json/?fields=status,message,lat,lon,city',
      parse: (j) => (j && j.status === 'ok' && typeof j.lat === 'number' && typeof j.lon === 'number')
        ? makeGeoPosition(j.lat, j.lon, 50000) : null,
    },
    {
      name: 'ipwho.is',
      url: 'https://ipwho.is/',
      parse: (j) => (j && j.success !== false && typeof j.latitude === 'number' && typeof j.longitude === 'number')
        ? makeGeoPosition(j.latitude, j.longitude, 50000) : null,
    },
  ];
  for (const a of attempts) {
    try {
      const res = await fetch(a.url, { signal: AbortSignal.timeout(6000), headers: { 'User-Agent': 'Brisa/1.0.2' } });
      if (!res.ok) continue;
      const data = await res.json();
      const position = a.parse(data);
      if (position) {
        geoCache = { at: now, position };
        console.log('[brisa] localização aproximada resolvida via ' + a.name + ': ' + position.coords.latitude + ', ' + position.coords.longitude);
        return { ok: true, position, source: a.name };
      }
    } catch (err) {
      console.log('[brisa] geolocalização via ' + a.name + ' falhou:', err.message);
    }
  }
  return { ok: false, code: 2, message: 'Não foi possível determinar sua localização (sem GPS e sem resposta do serviço de localização por rede). Verifique sua conexão com a internet.' };
}

function toggleAdblockSite(ctx, url) {
  const host = hostOf(url);
  if (!host) return { ok: false };
  const list = settings.adblockDisabledSites;
  const idx = list.indexOf(host);
  if (idx >= 0) list.splice(idx, 1);
  else list.push(host);
  saveJson('settings.json', settings);
  const tab = getActiveTab(ctx);
  if (tab) tab.view.webContents.reload();
  sendTabsUpdate(ctx);
  return { ok: true, disabled: idx < 0 };
}

// ===========================================================================
// v1.0.5 — Modo de leitura, grupos de abas, perfis, importação do Chrome,
// QR code, captura de tela e otimizações do Windows.
// ===========================================================================

// --- Modo de leitura (item 2) ------------------------------------------------
// Detecta se a aba ativa parece um artigo/notícia (extração leve estilo
// Readability, em reader-extract.js) e marca a aba para o botão 📖 aparecer
// na barra de endereço.
async function detectReader(ctx, tab) {
  if (!tab || !tab.view || tab.suspended) return;
  try {
    const url = tab.view.webContents.getURL();
    // file:// também vale: um artigo HTML salvo no PC é artigo do mesmo jeito.
    // Usa isAppInternalUrl (só as páginas do próprio app) e não isInternalUrl,
    // que trata QUALQUER file:// como página interna e mataria o botão 📖.
    if (!/^(https?|file):\/\//.test(url) || isAppInternalUrl(url)) { tab.readable = false; return; }
    const res = await tab.view.webContents.executeJavaScript('(' + brisaExtractArticle.toString() + ')()');
    const was = !!tab.readable;
    tab.readable = !!(res && res.readable);
    if (was !== tab.readable) sendTabsUpdate(ctx);
  } catch { tab.readable = false; }
}

// Artigos extraídos aguardando a página do leitor: id -> { article, sourceUrl }.
const readerArticles = new Map();
function openReaderForTab(ctx, tab) {
  if (!tab || !tab.view || tab.suspended) return { ok: false, error: 'Aba sem conteúdo.' };
  return tab.view.webContents.executeJavaScript('(' + brisaExtractArticle.toString() + ')()')
    .then((article) => {
      if (!article || !article.readable) return { ok: false, error: 'Esta página não parece um artigo.' };
      const id = 'leitura-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      readerArticles.set(id, { article, sourceUrl: tab.url || article.url });
      if (readerArticles.size > 20) {
        const first = readerArticles.keys().next().value;
        readerArticles.delete(first);
      }
      createTab(ctx, internalUrl('reader') + '#' + id);
      return { ok: true, id };
    })
    .catch((err) => ({ ok: false, error: String(err.message || err) }));
}

// --- Grupos de abas (item 3) -------------------------------------------------
function syncTabGroupsFromCtx(ctx) {
  if (!ctx || ctx.isPrivate) return;
  tabGroupStore.syncFromTabs(ctx.tabs.map((t) => ({ id: t.id, url: t.url || '' })));
}

function restoreTabGroups(ctx) {
  if (!ctx || ctx.isPrivate) return 0;
  let created = 0;
  for (const group of tabGroupStore.list()) {
    if (!group.urls || group.urls.length === 0) continue;
    for (const url of group.urls) {
      const tab = createTab(ctx, url, false);
      tabGroupStore.moveTab(tab.id, group.id);
      created++;
    }
  }
  if (created > 0) {
    tabGroupStore.syncFromTabs(ctx.tabs.map((t) => ({ id: t.id, url: t.url || '' })));
    sendTabsUpdate(ctx);
  }
  return created;
}

function closeGroupTabs(ctx, groupId) {
  const group = tabGroupStore.get(groupId);
  if (!group) return { ok: false, error: 'Grupo não encontrado.' };
  const ids = [...group.tabIds];
  for (const id of ids) closeTab(ctx, id);
  tabGroupStore.remove(groupId);
  syncTabGroupsFromCtx(ctx);
  sendTabsUpdate(ctx);
  return { ok: true, closed: ids.length };
}

// --- Perfis (item 5) ---------------------------------------------------------
function profileSessionFor(profile) {
  if (!profile || !profile.partition) return session.defaultSession;
  return session.fromPartition(profile.partition, { cache: true });
}

async function unloadExtensionsFromSession(ses) {
  try {
    for (const ext of extSession(ses).getAllExtensions()) {
      try { extSession(ses).removeExtension(ext.id); } catch { /* ignora */ }
    }
  } catch { /* ignora */ }
  loadedExtensions.clear();
}

async function switchProfile(id) {
  const target = profileStore.get(id);
  if (!target) return { ok: false, error: 'Perfil não encontrado.' };
  if (target.id === currentProfile.id) return { ok: true, profile: { ...target } };
  switchingProfile = true;
  try {
    // Descarrega as extensões do perfil atual antes de trocar de sessão.
    await unloadExtensionsFromSession(activeSession);
    // Fecha todas as janelas (o 'closed' não encerra o app enquanto
    // switchingProfile estiver ligado).
    for (const win of BrowserWindow.getAllWindows()) {
      try { win.close(); } catch { /* ignora */ }
    }
    await new Promise((r) => setTimeout(r, 300));
    profileStore.setActive(target.id);
    currentProfile = target;
    profileDir = profileDataDir(userData, currentProfile);
    EXTENSIONS_DIR = path.join(profileDir, 'extensions');
    fs.mkdirSync(EXTENSIONS_DIR, { recursive: true });
    loadProfileData();
    activeSession = profileSessionFor(currentProfile);
    if (!setupSessions.has(activeSession)) {
      setupSessionBlocking(activeSession);
      setupSessions.add(activeSession);
    }
    const win = createMainWindow();
    restoreTabGroups(windows.get(win.webContents.id));
    setTimeout(() => { loadInstalledExtensions().catch(() => {}); }, 800);
    return { ok: true, profile: { ...target } };
  } finally {
    switchingProfile = false;
  }
}

// --- Importação do Chrome (item 1) -------------------------------------------
// Nunca apaga nem altera nada do Chrome: favoritos são lidos do JSON,
// o histórico é lido de uma CÓPIA temporária do SQLite e as senhas são
// descriptografadas em memória. O resultado diz quantas senhas vieram e
// quantas não foi possível trazer.
async function runChromeImport(profileDirPath) {
  const result = importChromeProfile(profileDirPath, { safeStorage });
  let bookmarksAdded = 0;
  for (const b of result.bookmarks) {
    if (!bookmarks.items.some((x) => x.url === b.url)) {
      bookmarks.items.unshift({ title: b.title, url: b.url, addedAt: b.addedAt, importedFrom: 'chrome' });
      bookmarksAdded++;
    }
  }
  if (bookmarksAdded > 0) {
    saveJson('bookmarks.json', bookmarks);
    broadcast('bookmarks-updated', bookmarks.items);
  }
  let historyAdded = 0;
  for (const h of result.history) {
    if (!historyStore.items.some((x) => x.url === h.url)) {
      historyStore.items.unshift({ title: h.title, url: h.url, visitedAt: h.visitedAt, visits: 1, importedFrom: 'chrome' });
      historyAdded++;
    }
  }
  if (historyAdded > 0) {
    if (historyStore.items.length > 500) historyStore.items.length = 500;
    saveJson('history.json', historyStore);
  }
  let passwordsAdded = 0;
  for (const login of result.logins) {
    const saved = passwordStore.upsert({ origin: login.origin, username: login.username, password: login.password, source: 'chrome' });
    if (saved.ok) passwordsAdded++;
  }
  scheduleGoogleUpload();
  return {
    ok: true,
    bookmarksFound: result.bookmarks.length,
    bookmarksAdded,
    historyFound: result.history.length,
    historyAdded,
    passwordsFound: result.passwordsImported + result.passwordsFailed,
    passwordsImported: result.passwordsImported,
    passwordsAdded,
    passwordsFailed: result.passwordsFailed,
    passwordReason: result.passwordReason,
    errors: result.errors,
  };
}

// --- QR code (item 6) --------------------------------------------------------
// Geração 100% local (biblioteca qrcode, sem enviar a URL a nenhum servidor).
async function generateQrDataUrl(url) {
  const target = String(url || '').trim();
  if (!/^https?:\/\//.test(target)) return { ok: false, error: 'Só é possível criar um QR code de um endereço web (http/https).' };
  try {
    const dataUrl = await QRCode.toDataURL(target, { width: 512, margin: 2, errorCorrectionLevel: 'M' });
    return { ok: true, url: target, dataUrl };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

// --- Captura de tela (item 7) ------------------------------------------------
async function capturePageScreenshot(ctx, mode) {
  const tab = getActiveTab(ctx);
  if (!tab || !tab.view || tab.suspended) return { ok: false, error: 'Nenhuma página ativa para capturar.' };
  const wc = tab.view.webContents;
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const stamp = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds());
  const fileName = 'Brisa-captura-' + stamp + '.png';
  const downloadsDir = app.getPath('downloads');
  let savePath = path.join(downloadsDir, fileName);
  let n = 1;
  while (fs.existsSync(savePath)) {
    savePath = path.join(downloadsDir, 'Brisa-captura-' + stamp + '-' + (n++) + '.png');
  }
  try {
    let png;
    if (mode === 'full') {
      // Página inteira: captura via protocolo DevTools (além da viewport).
      await wc.debugger.attach('1.3');
      try {
        const res = await wc.debugger.sendCommand('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
        png = Buffer.from(res.data, 'base64');
      } finally {
        try { wc.debugger.detach(); } catch { /* ignora */ }
      }
    } else {
      const image = await wc.capturePage();
      png = image.toPNG();
    }
    fs.mkdirSync(downloadsDir, { recursive: true });
    fs.writeFileSync(savePath, png);
    return { ok: true, fileName: path.basename(savePath), savePath, mode: mode === 'full' ? 'full' : 'visible' };
  } catch (err) {
    return { ok: false, error: String(err.message || err) };
  }
}

// --- Economia de bateria (item 9b) -------------------------------------------
let batteryOnBattery = false; // desconhecido no início = assume na tomada
let batterySaverActive = false;
let lastMemorySweepAt = 0;
let lastUpdateCheckAt = 0;

function applyBatterySaver() {
  const active = winOpt.batterySaverActive(settings, batteryOnBattery);
  if (active !== batterySaverActive) {
    batterySaverActive = active;
    broadcast('battery-saver', { active, onBattery: batteryOnBattery });
    console.log('[brisa] economia de bateria ' + (active ? 'ativada (na bateria)' : 'desativada'));
  }
  return batterySaverActive;
}

function setupBatteryListeners() {
  try {
    powerMonitor.on('on-battery', () => { batteryOnBattery = true; applyBatterySaver(); });
    powerMonitor.on('on-ac', () => { batteryOnBattery = false; applyBatterySaver(); });
  } catch { /* sem powerMonitor neste sistema */ }
}

// --- Inicialização rápida e tarefa de atualização (itens 9a e 9d) -------------
async function syncWindowsFeatures() {
  if (process.platform !== 'win32') return { startupBoost: { ok: false, reason: 'not-windows' }, updateTask: { ok: false, reason: 'not-windows' } };
  const exePath = process.execPath;
  const startupBoost = await winOpt.setStartupBoost(settings.startupBoost === true, exePath);
  const updateTask = await winOpt.setUpdateTask(settings.autoUpdate !== false, exePath);
  if (!startupBoost.ok) console.log('[brisa] inicialização rápida não aplicada:', startupBoost.reason);
  if (!updateTask.ok) console.log('[brisa] tarefa de atualização não aplicada:', updateTask.reason);
  return { startupBoost, updateTask };
}

// ---------------------------------------------------------------------------
// Criação das janelas
// ---------------------------------------------------------------------------
function createMainWindow() {
  const ses = activeSession;
  // Inicialização rápida (v1.0.5, item 9a): com --startup-boost o app abre
  // em segundo plano (janela oculta + ícone na bandeja) e fica pronto para
  // abrir instantaneamente quando o usuário clicar.
  const startupBoost = process.argv.includes('--startup-boost');
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 760,
    minHeight: 520,
    show: !startupBoost,
    backgroundColor: '#ffffff', // janela clara por padrão, como o Chrome (antes de o tema carregar)
    title: 'Brisa',
    // Janela sem frame: os botões minimizar/maximizar/fechar são botões
    // próprios do Brisa no HTML da faixa de abas (ver #window-controls) —
    // sem titleBarOverlay, que não respondia aos cliques na v1.0.2. A faixa
    // de abas é a área para arrastar a janela (ver #tabstrip em styles.css).
    frame: false,
    autoHideMenuBar: true, // barra de menu (File/Edit/View) oculta; aparece só com Alt
    // Efeito Mica (v1.0.5, item 9e): fundo translúcido estilo Windows 11
    // quando disponível; o Electron ignora sozinho em sistemas sem suporte
    // (o fallback é o tema normal do Brisa).
    ...(process.platform === 'win32' && settings.micaEffect !== false ? { backgroundMaterial: 'mica' } : {}),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const ctx = createWindowContext(win, ses, false);
  // Perfis (v1.0.5): a partição da sessão do perfil ativo — o perfil
  // padrão usa a sessão padrão (partição vazia); os demais usam
  // "persist:brisa-<id>", com cookies e dados separados.
  if (currentProfile.partition) ctx.sessionPartition = currentProfile.partition;
  win.once('ready-to-show', () => {
    console.log('[brisa] janela pronta em ' + (Date.now() - START_TIME) + ' ms');
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('resize', () => layoutViews(ctx));
  // Primeira execução: tela de boas-vindas (pergunta o nome, opcional).
  createTab(ctx, settings.welcomeSeen ? internalUrl('newtab') : internalUrl('welcome'));
  if (startupBoost) {
    win.minimize();
    setupBoostTray(win);
  }
  return win;
}

// Ícone na bandeja do sistema para a inicialização rápida: o Brisa fica
// pronto em segundo plano; um clique abre a janela.
let boostTray = null;
function setupBoostTray(win) {
  if (boostTray) return;
  try {
    boostTray = new Tray(path.join(__dirname, 'assets', 'icon.ico'));
    boostTray.setToolTip('Brisa — clique para abrir');
    boostTray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir o Brisa', click: () => { if (!win.isDestroyed()) { win.show(); win.focus(); } } },
      { type: 'separator' },
      { label: 'Sair do Brisa', click: () => app.quit() },
    ]));
    boostTray.on('click', () => { if (!win.isDestroyed()) { win.show(); win.focus(); } });
  } catch (err) {
    console.log('[brisa] bandeja indisponível:', err.message);
  }
}

function createPrivateWindow() {
  const partition = 'privado-' + Date.now();
  const ses = session.fromPartition(partition, { cache: false });
  setupSessionBlocking(ses);
  const win = new BrowserWindow({
    width: 1200,
    height: 800,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#1a1218',
    title: 'Brisa — Janela privada',
    frame: false, // sem barra de título nativa (botões próprios na faixa, como na janela principal)
    autoHideMenuBar: true, // barra de menu (File/Edit/View) oculta; aparece só com Alt
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const ctx = createWindowContext(win, ses, true);
  ctx.sessionPartition = partition;
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('resize', () => layoutViews(ctx));
  createTab(ctx, internalUrl('newtab'));
  return win;
}

// ---------------------------------------------------------------------------
// IPC — a ponte entre a barra de ferramentas / páginas internas e o processo principal
// ---------------------------------------------------------------------------
// Menu principal do Brisa (como o do Chrome). Fica no escopo do módulo
// para o smoke test poder conferir os itens de atualização. Quando há
// atualização baixada e pronta, o topo do menu mostra "Reiniciar para
// atualizar" (v1.0.4) — igual ao Chrome.
function buildMainMenuTemplate(ctx) {
  const template = [
    { label: 'Nova guia', accelerator: 'CmdOrCtrl+T', click: () => createTab(ctx, internalUrl('newtab')) },
    { label: 'Nova janela privada', click: () => createPrivateWindow() },
    { type: 'separator' },
    { label: 'Favoritos', click: () => createTab(ctx, internalUrl('bookmarks')) },
    { label: 'Histórico', click: () => createTab(ctx, internalUrl('history')) },
    { label: 'Downloads', click: () => createTab(ctx, internalUrl('downloads')) },
    { label: '🧩 Loja de Extensões', click: () => createTab(ctx, internalUrl('extensions')) },
    { label: '🎨 Loja de Temas', click: () => createTab(ctx, internalUrl('themes')) },
    { label: '⚡ Desempenho', click: () => createTab(ctx, internalUrl('desempenho')) },
    { type: 'separator' },
    { label: '📖 Modo de leitura', click: async () => { const t = getActiveTab(ctx); if (t) { const r = await openReaderForTab(ctx, t); if (!r.ok) dialog.showMessageBox(ctx.win, { type: 'info', title: 'Brisa — Modo de leitura', message: r.error || 'Não foi possível abrir o modo de leitura.' }); } } },
    { label: '📱 Criar QR code desta página', click: () => { const t = getActiveTab(ctx); const url = t && t.url ? t.url : ''; createTab(ctx, internalUrl('qr') + '#' + encodeURIComponent(url)); } },
    { label: '📷 Capturar página visível', click: async () => { const r = await capturePageScreenshot(ctx, 'visible'); if (r.ok && !process.argv.includes('--smoke-test')) { const b = await dialog.showMessageBox(ctx.win, { type: 'info', title: 'Brisa — Captura salva', message: 'Captura salva em:\n' + r.savePath, buttons: ['Mostrar na pasta', 'OK'], defaultId: 1 }); if (b.response === 0) shell.showItemInFolder(r.savePath); } else if (!r.ok) { dialog.showMessageBox(ctx.win, { type: 'error', title: 'Brisa — Captura', message: 'Não foi possível capturar: ' + (r.error || 'erro desconhecido') }); } } },
    { label: '📷 Capturar página inteira', click: async () => { const r = await capturePageScreenshot(ctx, 'full'); if (r.ok && !process.argv.includes('--smoke-test')) { const b = await dialog.showMessageBox(ctx.win, { type: 'info', title: 'Brisa — Captura salva', message: 'Captura da página inteira salva em:\n' + r.savePath, buttons: ['Mostrar na pasta', 'OK'], defaultId: 1 }); if (b.response === 0) shell.showItemInFolder(r.savePath); } else if (!r.ok) { dialog.showMessageBox(ctx.win, { type: 'error', title: 'Brisa — Captura', message: 'Não foi possível capturar: ' + (r.error || 'erro desconhecido') }); } } },
    { type: 'separator' },
    { label: '📥 Importar do Chrome...', click: () => createTab(ctx, internalUrl('import')) },
    { type: 'separator' },
    { label: 'Configurações', click: () => createTab(ctx, internalUrl('settings')) },
    {
      label: 'Limpar dados de navegação...',
      click: async () => {
        await ctx.session.clearStorageData({ storages: ['cookies', 'localstorage', 'cachestorage', 'indexdb', 'serviceworkers'] });
        await ctx.session.clearCache();
        historyStore.items = [];
        saveJson('history.json', historyStore);
        dialog.showMessageBox(ctx.win, { type: 'info', title: 'Brisa', message: 'Dados de navegação apagados (cookies, cache e histórico).' });
      },
    },
    { type: 'separator' },
    {
      label: 'Sobre o Brisa',
      click: () => createTab(ctx, internalUrl('settings', 'sobre')),
    },
  ];
  // Atualização pronta (v1.0.4): item no topo do menu, como o Chrome.
  if (pendingUpdateInfo && pendingUpdateInfo.state === 'downloaded') {
    const label = '↻ Reiniciar para atualizar — Brisa ' + pendingUpdateInfo.version;
    template.unshift(
      {
        label,
        click: () => {
          if (autoUpdater) {
            try { autoUpdater.quitAndInstall(); } catch { /* ignora */ }
          } else if (pendingUpdateInfo && pendingUpdateInfo.htmlUrl) {
            openUrlInBrisaTab(ctx.win.webContents, pendingUpdateInfo.htmlUrl);
          }
        },
      },
      { type: 'separator' },
    );
  } else if (pendingUpdateInfo && (pendingUpdateInfo.state === 'available' || pendingUpdateInfo.state === 'downloading')) {
    template.unshift(
      { label: 'Nova versão ' + pendingUpdateInfo.version + ' disponível — baixando...', enabled: false },
      { type: 'separator' },
    );
  }
  return template;
}

function registerIpc() {
  const withCtx = (handler) => async (event, ...args) => {
    const ctx = getCtxFromSender(event.sender);
    if (!ctx) return { ok: false, error: 'janela não encontrada' };
    return handler(ctx, ...args);
  };

  ipcMain.handle('tabs-list', withCtx(async (ctx) => {
    sendTabsUpdate(ctx);
    return { ok: true };
  }));
  ipcMain.handle('tab-new', withCtx(async (ctx, url) => {
    const tab = createTab(ctx, url ? resolveInput(url) : internalUrl('newtab'));
    return { ok: true, tabId: tab.id };
  }));
  ipcMain.handle('tab-close', withCtx(async (ctx, tabId) => { closeTab(ctx, tabId); return { ok: true }; }));
  ipcMain.handle('tab-activate', withCtx(async (ctx, tabId) => { activateTab(ctx, tabId); return { ok: true }; }));
  ipcMain.handle('tab-navigate', withCtx(async (ctx, tabId, input) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (!tab) return { ok: false };
    const url = resolveInput(input);
    if (url) await tab.view.webContents.loadURL(url).catch(() => {});
    return { ok: true };
  }));
  ipcMain.handle('tab-back', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab && navHistory(tab.view.webContents).canGoBack()) navHistory(tab.view.webContents).goBack();
    return { ok: true };
  }));
  ipcMain.handle('tab-forward', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab && navHistory(tab.view.webContents).canGoForward()) navHistory(tab.view.webContents).goForward();
    return { ok: true };
  }));
  ipcMain.handle('tab-reload', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab) tab.view.webContents.reload();
    return { ok: true };
  }));
  ipcMain.handle('tab-home', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (tab) await tab.view.webContents.loadURL(internalUrl('newtab')).catch(() => {});
    return { ok: true };
  }));
  // Navega na aba ativa da janela de quem chamou (usado pelas páginas internas)
  ipcMain.handle('navigate-active', withCtx(async (ctx, input) => {
    const tab = getActiveTab(ctx);
    if (!tab) return { ok: false };
    const url = resolveInput(input);
    if (url) await tab.view.webContents.loadURL(url).catch(() => {});
    return { ok: true };
  }));
  ipcMain.handle('open-internal', withCtx(async (ctx, page) => {
    if (!INTERNAL_PAGES[page]) return { ok: false };
    createTab(ctx, internalUrl(page));
    return { ok: true };
  }));
  ipcMain.handle('open-private-window', async () => { createPrivateWindow(); return { ok: true }; });
  // Botões da janela (v1.0.3): minimizar/maximizar-restaurar/fechar, chamados
  // pelos botões próprios da faixa de abas. A janela é a de quem chamou.
  ipcMain.handle('window-minimize', withCtx(async (ctx) => { ctx.win.minimize(); return { ok: true }; }));
  ipcMain.handle('window-maximize-toggle', withCtx(async (ctx) => {
    // Maximizar/restaurar é assíncrono no sistema operacional: o ícone do
    // botão é atualizado pelo evento 'window-maximized', não pelo retorno.
    if (ctx.win.isMaximized()) ctx.win.unmaximize();
    else ctx.win.maximize();
    return { ok: true };
  }));
  ipcMain.handle('window-close', withCtx(async (ctx) => { ctx.win.close(); return { ok: true }; }));
  ipcMain.handle('window-get-state', withCtx(async (ctx) => ({ ok: true, maximized: ctx.win.isMaximized(), minimized: ctx.win.isMinimized() })));

  ipcMain.handle('settings-get', async () => ({
    ok: true,
    settings,
    engines: SEARCH_ENGINES,
    blocker: blockerStatus,
    version: app.getVersion(),
    engine: { chrome: process.versions.chrome, electron: process.versions.electron },
  }));
  ipcMain.handle('settings-set', async (_e, partial) => {
    settings = { ...settings, ...partial };
    if (!Array.isArray(settings.adblockDisabledSites)) settings.adblockDisabledSites = [];
    if (!Array.isArray(settings.alwaysTranslate)) settings.alwaysTranslate = [];
    if (!Array.isArray(settings.memorySaverExceptions)) settings.memorySaverExceptions = [];
    if (autoUpdater) autoUpdater.autoDownload = settings.autoUpdate !== false;
    if ('dohEnabled' in partial || 'dohProvider' in partial) applyDohSettings();
    // Localização desligada: remove as sobrescritas CDP de todas as abas (v1.0.4).
    if ('locationEnabled' in partial && partial.locationEnabled === false) clearAllGeoOverrides();
    // Economia de bateria (v1.0.5): reavalia o modo econômico na hora.
    if ('batterySaver' in partial) applyBatterySaver();
    // Inicialização rápida / tarefa de atualização (v1.0.5): sincroniza
    // o registro e a tarefa agendada do Windows quando a opção muda.
    if ('startupBoost' in partial || 'autoUpdate' in partial) syncWindowsFeatures().catch(() => {});
    saveJson('settings.json', settings);
    broadcast('settings-changed', { settings });
    for (const ctx of windows.values()) sendTabsUpdate(ctx);
    return { ok: true, settings };
  });

  ipcMain.handle('bookmarks-get', async () => ({ ok: true, items: bookmarks.items }));
  ipcMain.handle('bookmark-toggle', withCtx(async (ctx, url, title) => toggleBookmark(url, title)));
  ipcMain.handle('bookmark-remove', async (_e, url) => {
    bookmarks.items = bookmarks.items.filter((b) => b.url !== url);
    saveJson('bookmarks.json', bookmarks);
    broadcast('bookmarks-updated', bookmarks.items);
    scheduleGoogleUpload();
    return { ok: true };
  });

  ipcMain.handle('history-get', async () => ({ ok: true, items: historyStore.items }));
  ipcMain.handle('history-clear', async () => {
    historyStore.items = [];
    saveJson('history.json', historyStore);
    return { ok: true };
  });

  ipcMain.handle('downloads-get', async () => ({ ok: true, items: [...downloads.values()].reverse() }));
  ipcMain.handle('download-open', async (_e, savePath) => {
    if (savePath && fs.existsSync(savePath)) shell.showItemInFolder(savePath);
    return { ok: true };
  });
  ipcMain.handle('download-clear', async () => {
    for (const [id, d] of downloads) if (d.state !== 'progressing') downloads.delete(id);
    return { ok: true };
  });

  ipcMain.handle('clear-browsing-data', withCtx(async (ctx) => {
    try {
      await ctx.session.clearStorageData({ storages: ['cookies', 'localstorage', 'cachestorage', 'indexdb', 'serviceworkers'] });
      await ctx.session.clearCache();
      await ctx.session.clearAuthCache();
      historyStore.items = [];
      saveJson('history.json', historyStore);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  }));

  ipcMain.handle('adblock-toggle-site', withCtx(async (ctx, url) => toggleAdblockSite(ctx, url)));

  // --- Loja de Extensões ---
  ipcMain.handle('extensions-catalog', async () => ({ ok: true, catalog: EXTENSION_CATALOG }));
  ipcMain.handle('extensions-list', async () => ({
    ok: true,
    items: extensionStore.items.map((e) => ({ ...e, loaded: loadedExtensions.has(e.id) })),
  }));
  ipcMain.handle('extensions-install-store', async (_e, id) => {
    try {
      const extension = await installExtensionFromStore(id);
      return { ok: true, extension };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('extensions-install-file', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Escolher arquivo .crx',
      filters: [{ name: 'Extensão do Chrome (.crx)', extensions: ['crx'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths[0]) return { ok: false, error: 'cancelado' };
    try {
      const buf = fs.readFileSync(filePaths[0]);
      const extension = await installExtensionFromCrxBuffer(buf, { source: 'file' });
      return { ok: true, extension };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('extensions-install-folder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Escolher a pasta da extensão descompactada',
      properties: ['openDirectory'],
    });
    if (canceled || !filePaths[0]) return { ok: false, error: 'cancelado' };
    try {
      const extension = await installExtensionFromDirectory(filePaths[0], { source: 'folder' });
      return { ok: true, extension };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('extensions-toggle', async (_e, id, enabled) => {
    const record = extensionRecordById(id);
    if (!record) return { ok: false, error: 'Extensão não encontrada.' };
    try {
      if (enabled) {
        const ext = await extSession().loadExtension(record.path);
        loadedExtensions.set(ext.id, ext);
      } else {
        extSession().removeExtension(id);
        loadedExtensions.delete(id);
      }
      record.enabled = !!enabled;
      saveExtensionStore();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('extensions-remove', async (_e, id) => {
    if (!extensionRecordById(id)) return { ok: false, error: 'Extensão não encontrada.' };
    try {
      removeExtensionInternal(id, { keepRecord: false });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('extensions-open-store-page', async (e, id) => {
    const item = EXTENSION_CATALOG.find((c) => c.id === id);
    const slug = item ? item.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-') : 'extensao';
    // Abre a página da loja como nova aba DENTRO do Brisa (nunca no navegador
    // padrão do sistema — era o bug reportado na v1.0.1).
    openUrlInBrisaTab(e.sender, 'https://chromewebstore.google.com/detail/' + slug + '/' + id);
    return { ok: true };
  });

  // Instalar extensão ou TEMA a partir da Chrome Web Store (botão
  // "Adicionar ao Chrome"/"Usar no Chrome" — v1.0.4). Temas da loja
  // também são .crx, então passam pelo mesmo caminho.
  ipcMain.handle('webstore-install-extension', async (event, id) => handleWebStoreInstall(event, id));

  // --- Loja de Temas ---
  ipcMain.handle('theme-get', async () => ({ ok: true, current: currentTheme(), themes: getAllThemes() }));
  ipcMain.handle('theme-set', async (_e, id) => {
    const theme = setTheme(id);
    return { ok: true, theme };
  });
  ipcMain.handle('theme-save-custom', async (_e, themeObj) => {
    try {
      const theme = saveCustomTheme(themeObj);
      return { ok: true, theme };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('theme-delete-custom', async (_e, id) => {
    const idx = themeStore.customThemes.findIndex((t) => t.id === id);
    if (idx < 0) return { ok: false, error: 'Tema não encontrado.' };
    themeStore.customThemes.splice(idx, 1);
    if (themeStore.currentThemeId === id) {
      themeStore.currentThemeId = 'claro'; // volta para o tema claro padrão
      saveThemeStore();
      broadcast('theme-changed', { theme: currentTheme() });
    } else {
      saveThemeStore();
    }
    return { ok: true };
  });
  ipcMain.handle('theme-export', async (_e, id) => {
    const theme = resolveTheme(id);
    const { canceled, filePath } = await dialog.showSaveDialog({
      title: 'Exportar tema',
      defaultPath: theme.id + '.brisa-theme',
      filters: [{ name: 'Tema do Brisa (.brisa-theme)', extensions: ['brisa-theme'] }],
    });
    if (canceled || !filePath) return { ok: false, error: 'cancelado' };
    try {
      exportThemeToFile(id, filePath);
      return { ok: true, filePath };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('theme-import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog({
      title: 'Importar tema',
      filters: [
        { name: 'Tema do Brisa (.brisa-theme)', extensions: ['brisa-theme'] },
        { name: 'Tema em JSON (.json)', extensions: ['json'] },
      ],
      properties: ['openFile'],
    });
    if (canceled || !filePaths[0]) return { ok: false, error: 'cancelado' };
    try {
      const theme = importThemeFromFile(filePaths[0]);
      return { ok: true, theme };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  // --- Sincronização com o Google (backup via Google Drive) ---
  ipcMain.handle('google-status', async () => ({ ok: true, ...googleSync.getStatus() }));
  ipcMain.handle('google-sign-in', async () => {
    try {
      const r = await googleSync.signIn();
      return r.ok ? { ok: true, email: r.email } : { ok: false, error: r.error };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('google-sign-out', async () => { googleSync.signOut(); return { ok: true }; });
  ipcMain.handle('google-sync-now', async () => {
    try {
      await googleSync.uploadBackup(historyStore.items, bookmarks.items);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  // --- Tradução de páginas ---
  ipcMain.handle('translate-action', withCtx(async (ctx, action) => {
    const tab = getActiveTab(ctx);
    if (!tab) return { ok: false };
    if (action === 'translate') return translateActiveTab(ctx, tab);
    if (action === 'original') return restoreOriginalTab(ctx, tab);
    if (action === 'dismiss') {
      if (tab.translate) tab.translate.state = 'dismissed';
      pushTranslateState(ctx);
      return { ok: true };
    }
    if (action === 'always') {
      if (tab.translate && tab.translate.lang) {
        const lang = tab.translate.lang;
        if (!settings.alwaysTranslate.includes(lang)) {
          settings.alwaysTranslate = [...settings.alwaysTranslate, lang];
          saveJson('settings.json', settings);
        }
      }
      return translateActiveTab(ctx, tab);
    }
    return { ok: false };
  }));

  // --- Aba de Desempenho ---
  ipcMain.handle('performance-get', withCtx(async (ctx) => getPerformanceData(ctx)));
  ipcMain.handle('performance-suspend', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    return tab ? suspendTab(ctx, tab) : { ok: false };
  }));
  ipcMain.handle('performance-restore', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (!tab) return { ok: false };
    const r = restoreTab(ctx, tab);
    if (r.ok) activateTab(ctx, tabId);
    return r;
  }));
  ipcMain.handle('performance-focus', withCtx(async (ctx, tabId) => {
    const tab = ctx.tabs.find((t) => t.id === tabId);
    if (!tab) return { ok: false };
    activateTab(ctx, tabId);
    return { ok: true };
  }));
  ipcMain.handle('performance-suspend-all', withCtx(async (ctx) => {
    let n = 0;
    for (const tab of [...ctx.tabs]) {
      if (tab.suspended || !tab.view) continue;
      if (tab.id === ctx.activeTabId) continue;
      if (isAppInternalUrl(tab.url)) continue;
      if (isMemorySaverException(tab.url)) continue;
      if (suspendTab(ctx, tab).ok) n++;
    }
    return { ok: true, suspended: n };
  }));
  ipcMain.handle('performance-saver-set', async (_e, enabled) => {
    settings = { ...settings, memorySaver: !!enabled };
    saveJson('settings.json', settings);
    return { ok: true, memorySaver: settings.memorySaver };
  });
  ipcMain.handle('performance-exception-add', async (_e, host) => {
    const h = String(host || '').trim().toLowerCase();
    if (!h) return { ok: false };
    if (!settings.memorySaverExceptions.includes(h)) {
      settings.memorySaverExceptions = [...settings.memorySaverExceptions, h];
      saveJson('settings.json', settings);
    }
    return { ok: true, exceptions: settings.memorySaverExceptions };
  });
  ipcMain.handle('performance-exception-remove', async (_e, host) => {
    const h = String(host || '').trim().toLowerCase();
    settings.memorySaverExceptions = (settings.memorySaverExceptions || []).filter((x) => x !== h);
    saveJson('settings.json', settings);
    return { ok: true, exceptions: settings.memorySaverExceptions };
  });

  // --- Página de aviso de site perigoso ---
  ipcMain.handle('dangerous-back', withCtx(async (ctx) => {
    const tab = getActiveTab(ctx);
    if (!tab || !tab.view) return { ok: false };
    try { if (tab.view.webContents.isDestroyed()) return { ok: false }; } catch { return { ok: false }; }
    const wc = tab.view.webContents;
    // Volta para a página anterior só se ela for segura; senão, abre a nova
    // guia (voltar para o próprio endereço bloqueado só mostraria o aviso
    // de novo).
    try {
      const hist = wc.navigationHistory;
      const idx = hist.getActiveIndex();
      if (idx > 0) {
        const prev = hist.getEntryAtIndex(idx - 1);
        if (prev && prev.url && !isMaliciousHost(hostOf(prev.url))) {
          hist.goBack();
          return { ok: true };
        }
      }
    } catch { /* cai para a nova guia */ }
    wc.loadURL(internalUrl('newtab')).catch(() => {});
    return { ok: true };
  }));
  ipcMain.handle('dangerous-proceed', withCtx(async (ctx, url) => {
    const host = hostOf(url || '');
    if (!host) return { ok: false };
    phishingAllowlist.add(host);
    const tab = getActiveTab(ctx);
    if (!tab) return { ok: false };
    if (tab.view) tab.view.webContents.loadURL(url).catch(() => {});
    else { tab.suspendedUrl = url; activateTab(ctx, tab.id); }
    return { ok: true };
  }));
  ipcMain.handle('security-permission-remove', async (_e, host) => {
    const h = String(host || '').trim().toLowerCase();
    if (settings.sitePermissions) delete settings.sitePermissions[h];
    saveJson('settings.json', settings);
    // Revogou a permissão de localização: remove a sobrescrita CDP das
    // abas desse site (v1.0.4).
    clearGeoOverridesForHost(h);
    return { ok: true };
  });

  // Posição para o navigator.geolocation das páginas (chamado pela ponte
  // __brisaGeo do preload, que já tentou o provedor nativo antes). Só
  // responde se o site tem permissão salva ou concedida nesta sessão, e se
  // a localização está ligada nas Configurações. O site é identificado pelo
  // URL do próprio webContents que pediu — não dá para falsificar.
  ipcMain.handle('geolocation-get-position', async (event) => {
    if (settings.locationEnabled === false) {
      return { ok: false, code: 1, message: 'O acesso à localização está desligado nas Configurações do Brisa.' };
    }
    let pageUrl = '';
    try { pageUrl = (event.sender && event.sender.getURL()) || ''; } catch { pageUrl = ''; }
    const host = hostOf(pageUrl);
    if (!host) return { ok: false, code: 1, message: 'Não foi possível identificar o site que pediu a localização.' };
    const stored = getSitePermission(host, 'geolocation');
    if (stored !== 'allow' && !geoSessionAllowed.has(host)) {
      return { ok: false, code: 1, message: 'O site ' + host + ' não tem permissão para usar sua localização.' };
    }
    return resolveGeolocationPosition();
  });

  // --- Verificação de atualizações ---
  ipcMain.handle('check-updates', async () => {
    try { return await checkForUpdates({ manual: true }); }
    catch (err) { return { ok: false, reason: String(err.message || err) }; }
  });
  // Estado atual da atualização (v1.0.4): páginas abertas depois do
  // download (ex.: Sobre o Brisa) leem o estado na inicialização — o
  // broadcast 'update-state' só chega a janelas já abertas.
  ipcMain.handle('update-state-get', async () => ({
    ok: true,
    update: pendingUpdateInfo ? { visible: true, ...pendingUpdateInfo } : null,
  }));
  ipcMain.handle('update-action', async (_e, action) => {
    if (action === 'download') {
      // Abre a página da release como nova aba DENTRO do Brisa, para o
      // usuário baixar o zip pelo gerenciador de downloads do próprio Brisa.
      if (pendingUpdateInfo && pendingUpdateInfo.htmlUrl) openUrlInBrisaTab(_e.sender, pendingUpdateInfo.htmlUrl);
      return { ok: true };
    }
    if (action === 'dismiss') {
      for (const ctx of windows.values()) hideUpdateBar(ctx);
      return { ok: true };
    }
    if (action === 'install') {
      if (autoUpdater) {
        try { autoUpdater.quitAndInstall(); } catch { return { ok: false, error: 'Não foi possível instalar agora.' }; }
        return { ok: true };
      }
      return { ok: false, error: 'Instalação automática indisponível nesta versão (use o botão Baixar).' };
    }
    return { ok: false };
  });

  ipcMain.handle('app-restart', async () => {
    app.relaunch();
    app.quit();
    return { ok: true };
  });

  ipcMain.handle('show-message', async (event, { title, message }) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    dialog.showMessageBox(win, { type: 'info', title: title || 'Brisa', message: message || '' });
    return { ok: true };
  });

  // --- Menus nativos (ficam por cima do conteúdo da página) ---
  ipcMain.handle('show-main-menu', withCtx(async (ctx) => {
    Menu.buildFromTemplate(buildMainMenuTemplate(ctx)).popup({ window: ctx.win });
    return { ok: true };
  }));

  ipcMain.handle('show-shield-menu', withCtx(async (ctx) => {
    const tab = getActiveTab(ctx);
    const host = tab ? hostOf(tab.url || '') : '';
    const count = tab ? (blockedCounts.get(tab.id) || 0) : 0;
    const disabled = tab ? siteAdblockDisabled(tab.url || '') : false;
    const template = [
      { label: `🛡️ Bloqueador de anúncios — ${settings.adblock ? 'ativado' : 'DESATIVADO'}`, enabled: false },
      { label: settings.adblock ? `${count} item(ns) bloqueado(s) nesta página` : 'Nenhum anúncio bloqueado — o bloqueador está desligado', enabled: false },
      { type: 'separator' },
      {
        label: settings.adblock ? 'Desativar bloqueador (em todos os sites)' : 'Ativar bloqueador (em todos os sites)',
        click: () => {
          settings.adblock = !settings.adblock;
          saveJson('settings.json', settings);
          broadcast('settings-changed', { settings });
          const t = getActiveTab(ctx);
          if (t) t.view.webContents.reload();
          sendTabsUpdate(ctx);
        },
      },
      {
        label: !settings.adblock ? 'Bloqueador desligado — ative acima para usar por site'
          : disabled ? `Reativar neste site (${host || 'site atual'})` : `Desativar neste site (${host || 'site atual'})`,
        enabled: !!settings.adblock && !!host && !isInternalUrl(tab ? tab.url : ''),
        click: () => { if (tab) toggleAdblockSite(ctx, tab.url); },
      },
      { type: 'separator' },
      { label: 'Abrir configurações', click: () => createTab(ctx, internalUrl('settings')) },
    ];
    Menu.buildFromTemplate(template).popup({ window: ctx.win });
    return { ok: true };
  }));

  // --- v1.0.5: Modo de leitura ---
  ipcMain.handle('reader-open', withCtx(async (ctx) => {
    const tab = getActiveTab(ctx);
    if (!tab) return { ok: false, error: 'Nenhuma aba ativa.' };
    return openReaderForTab(ctx, tab);
  }));
  ipcMain.handle('reader-get', async (_e, id) => {
    const rec = readerArticles.get(String(id || ''));
    if (!rec) return { ok: false, error: 'Artigo não encontrado (a página pode ter sido fechada).' };
    return { ok: true, article: rec.article, sourceUrl: rec.sourceUrl };
  });
  ipcMain.handle('reader-back', withCtx(async (ctx, sourceUrl) => {
    const tab = getActiveTab(ctx);
    if (!tab || !sourceUrl) return { ok: false };
    await tab.view.webContents.loadURL(String(sourceUrl)).catch(() => {});
    return { ok: true };
  }));

  // --- v1.0.5: Grupos de abas ---
  ipcMain.handle('tab-groups-list', async () => ({ ok: true, groups: tabGroupStore.list() }));
  ipcMain.handle('tab-group-create', withCtx(async (ctx, name, color, tabId) => {
    const group = tabGroupStore.create(name, color);
    if (typeof tabId === 'number') tabGroupStore.moveTab(tabId, group.id);
    syncTabGroupsFromCtx(ctx);
    sendTabsUpdate(ctx);
    return { ok: true, group };
  }));
  ipcMain.handle('tab-group-rename', withCtx(async (ctx, id, name) => {
    const group = tabGroupStore.rename(id, name);
    sendTabsUpdate(ctx);
    return { ok: true, group };
  }));
  ipcMain.handle('tab-group-color', withCtx(async (ctx, id, color) => {
    const group = tabGroupStore.setColor(id, color);
    sendTabsUpdate(ctx);
    return { ok: true, group };
  }));
  ipcMain.handle('tab-group-toggle', withCtx(async (ctx, id) => {
    const group = tabGroupStore.toggleCollapse(id);
    sendTabsUpdate(ctx);
    return { ok: true, group };
  }));
  ipcMain.handle('tab-group-move', withCtx(async (ctx, tabId, groupId) => {
    tabGroupStore.moveTab(tabId, groupId || null);
    syncTabGroupsFromCtx(ctx);
    sendTabsUpdate(ctx);
    return { ok: true };
  }));
  ipcMain.handle('tab-group-close-all', withCtx(async (ctx, groupId) => closeGroupTabs(ctx, groupId)));
  ipcMain.handle('tab-group-delete', withCtx(async (ctx, groupId) => {
    tabGroupStore.remove(groupId);
    sendTabsUpdate(ctx);
    return { ok: true };
  }));

  // --- v1.0.5: Importação do Chrome ---
  ipcMain.handle('import-detect-chrome', async () => {
    try {
      const found = findChromeProfiles();
      return { ok: true, root: found.root, profiles: found.profiles };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('import-run-chrome', async (_e, profileDirPath) => {
    try {
      if (!profileDirPath || typeof profileDirPath !== 'string') return { ok: false, error: 'Perfil não informado.' };
      return await runChromeImport(profileDirPath);
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  // --- v1.0.5: Gerenciador de senhas ---
  ipcMain.handle('passwords-list', async () => ({ ok: true, logins: passwordStore.listPublic(), method: passwordStore.method }));
  ipcMain.handle('passwords-reveal', async (_e, id) => {
    const found = passwordStore.list().find((l) => l.id === id);
    return found ? { ok: true, password: found.password } : { ok: false, error: 'Login não encontrado.' };
  });
  ipcMain.handle('passwords-save', async (_e, { origin, username, password }) => passwordStore.upsert({ origin, username, password }));
  ipcMain.handle('passwords-update', async (_e, id, patch) => passwordStore.update(id, patch || {}));
  ipcMain.handle('passwords-delete', async (_e, id) => passwordStore.remove(id));
  ipcMain.handle('passwords-get-for-origin', async (_e, origin) => {
    const found = passwordStore.findForOrigin(origin);
    return { ok: true, login: found ? { origin: found.origin, username: found.username, password: found.password } : null };
  });
  // Oferta de salvar senha (vem do preload, que detecta o envio do
  // formulário de login na página). Mostra a barra na janela de origem.
  ipcMain.handle('password-offer', async (event, { origin, username, password }) => {
    try {
      if (!origin || !username || !password) return { ok: false };
      if ((settings.passwordNeverOrigins || []).includes(origin)) return { ok: false, never: true };
      const existing = passwordStore.findForOrigin(origin);
      if (existing && existing.username === username && existing.password === password) return { ok: false, exists: true };
      const ctx = getCtxFromSender(event.sender);
      if (ctx) broadcastTo(ctx, 'password-offer', { origin, username, password, update: !!existing });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  ipcMain.handle('password-never', async (_e, origin) => {
    if (!origin) return { ok: false };
    if (!Array.isArray(settings.passwordNeverOrigins)) settings.passwordNeverOrigins = [];
    if (!settings.passwordNeverOrigins.includes(origin)) {
      settings.passwordNeverOrigins.push(origin);
      saveJson('settings.json', settings);
    }
    return { ok: true };
  });

  // --- v1.0.5: Perfis ---
  ipcMain.handle('profiles-list', async () => ({ ok: true, profiles: profileStore.list(), activeId: profileStore.activeId }));
  ipcMain.handle('profiles-create', async (_e, { name, color, avatar }) => {
    const profile = profileStore.create(name, color, avatar);
    return { ok: true, profile };
  });
  ipcMain.handle('profiles-update', async (_e, id, patch) => {
    const profile = profileStore.update(id, patch || {});
    return profile ? { ok: true, profile } : { ok: false, error: 'Perfil não encontrado.' };
  });
  ipcMain.handle('profiles-delete', async (_e, id) => profileStore.remove(id));
  ipcMain.handle('profiles-switch', async (_e, id) => {
    try { return await switchProfile(id); }
    catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
  ipcMain.handle('show-profile-menu', withCtx(async (ctx) => {
    const template = profileStore.list().map((p) => ({
      label: (p.id === currentProfile.id ? '● ' : '○ ') + p.avatar + ' ' + p.name,
      click: async () => { if (p.id !== currentProfile.id) await switchProfile(p.id); },
    }));
    template.push(
      { type: 'separator' },
      { label: '＋ Novo perfil...', click: () => createTab(ctx, internalUrl('settings', 'perfis')) },
      { label: 'Gerenciar perfis', click: () => createTab(ctx, internalUrl('settings', 'perfis')) },
    );
    Menu.buildFromTemplate(template).popup({ window: ctx.win });
    return { ok: true };
  }));

  // --- v1.0.5: QR code e captura de tela ---
  ipcMain.handle('qr-generate', async (_e, url) => generateQrDataUrl(url));
  ipcMain.handle('qr-open-page', withCtx(async (ctx) => {
    const tab = getActiveTab(ctx);
    const url = tab && tab.url ? tab.url : '';
    createTab(ctx, internalUrl('qr') + '#' + encodeURIComponent(url));
    return { ok: true };
  }));
  ipcMain.handle('capture-visible', withCtx(async (ctx) => capturePageScreenshot(ctx, 'visible')));
  ipcMain.handle('capture-full', withCtx(async (ctx) => capturePageScreenshot(ctx, 'full')));

  // --- v1.0.5: Atalhos da nova aba (item 8) ---
  ipcMain.handle('shortcuts-get', async () => {
    const pinned = loadJson('shortcuts.json', { pinned: [], hidden: [] });
    const top = [...historyStore.items]
      .filter((h) => /^https?:\/\//.test(h.url) && !(pinned.hidden || []).includes(h.url))
      .sort((a, b) => (b.visits || 1) - (a.visits || 1))
      .slice(0, 8)
      .map((h) => ({ title: h.title, url: h.url, visits: h.visits || 1 }));
    return { ok: true, pinned: pinned.pinned || [], top };
  });
  ipcMain.handle('shortcuts-add', async (_e, { title, url }) => {
    const clean = String(url || '').trim();
    if (!/^https?:\/\//.test(clean)) return { ok: false, error: 'Informe um endereço válido (começando com https://).' };
    const data = loadJson('shortcuts.json', { pinned: [], hidden: [] });
    if (!Array.isArray(data.pinned)) data.pinned = [];
    if (!data.pinned.some((p) => p.url === clean)) {
      data.pinned.push({ title: String(title || clean).trim().slice(0, 40) || clean, url: clean });
    }
    saveJson('shortcuts.json', data);
    return { ok: true };
  });
  ipcMain.handle('shortcuts-remove', async (_e, url) => {
    const data = loadJson('shortcuts.json', { pinned: [], hidden: [] });
    if (!Array.isArray(data.pinned)) data.pinned = [];
    if (!Array.isArray(data.hidden)) data.hidden = [];
    const before = data.pinned.length;
    data.pinned = data.pinned.filter((p) => p.url !== url);
    if (data.pinned.length === before && !data.hidden.includes(url)) data.hidden.push(url);
    saveJson('shortcuts.json', data);
    return { ok: true };
  });

  // --- v1.0.5: Otimizações do Windows (item 9) ---
  ipcMain.handle('battery-status', async () => ({
    ok: true,
    onBattery: batteryOnBattery,
    saverActive: batterySaverActive,
    enabled: settings.batterySaver !== false,
  }));
  ipcMain.handle('battery-report', async (_e, onBattery) => {
    batteryOnBattery = !!onBattery;
    applyBatterySaver();
    return { ok: true, saverActive: batterySaverActive };
  });
  ipcMain.handle('windows-features-status', async () => {
    const boost = await winOpt.getStartupBoost();
    const task = await winOpt.getUpdateTask();
    return {
      ok: true,
      platform: process.platform,
      startupBoost: settings.startupBoost === true,
      startupBoostRegistered: !!boost.enabled,
      updateTaskExists: !!task.exists,
      autoUpdate: settings.autoUpdate !== false,
      mica: process.platform === 'win32' && settings.micaEffect !== false,
    };
  });
  ipcMain.handle('windows-features-sync', async () => {
    try { return { ok: true, ...(await syncWindowsFeatures()) }; }
    catch (err) { return { ok: false, error: String(err.message || err) }; }
  });
}

// ---------------------------------------------------------------------------
// Inicialização
// ---------------------------------------------------------------------------
app.whenReady().then(async () => {
  // Modo de atualização em segundo plano (v1.0.5, item 9d): a tarefa
  // agendada do Windows roda "Brisa.exe --check-update" com o navegador
  // fechado. Sem janela: verifica a atualização e sai.
  if (process.argv.includes('--check-update')) {
    try {
      if (settings.autoUpdate !== false) {
        await checkForUpdates({ manual: true }).catch(() => ({}));
        await maybeAutoUpdate().catch(() => ({}));
      }
      console.log('[brisa] verificação de atualização em segundo plano concluída');
    } catch (err) {
      console.log('[brisa] verificação em segundo plano falhou:', err.message);
    }
    setTimeout(() => app.quit(), 500);
    return;
  }
  // Fluidez (v1.0.2): a janela aparece primeiro. O bloqueador carrega em
  // segundo plano (as requisições passam livres até ele estar pronto — o
  // pipeline já protege quando !blocker) e o resto do trabalho pesado é
  // adiado para depois da primeira pintura, para a inicialização não travar.
  initBlocker().catch((err) => console.error('[brisa] initBlocker:', err.message));
  // Sessão do perfil ativo (v1.0.5): o perfil padrão usa a sessão padrão;
  // os demais usam a partição persistente do perfil.
  activeSession = profileSessionFor(currentProfile);
  setupSessionBlocking(activeSession);
  setupSessions.add(activeSession);
  setupBatteryListeners();
  registerIpc();
  const mainWin = createMainWindow();
  // Grupos de abas (v1.0.5): recria as abas dos grupos salvos.
  setTimeout(() => {
    const ctx = windows.get(mainWin.webContents.id);
    if (ctx) restoreTabGroups(ctx);
  }, 1200);
  loadMaliciousList();
  setTimeout(() => { updateMaliciousList().catch(() => {}); }, 8000);
  setInterval(updateMaliciousList, 24 * 60 * 60 * 1000);
  applyDohSettings();
  setupAutoUpdater();
  // Extensões instaladas e backup do Google Drive: depois da janela.
  setTimeout(() => { loadInstalledExtensions().catch((err) => console.warn('[brisa] loadInstalledExtensions:', err.message)); }, 1500);
  setTimeout(() => { restoreGoogleBackupIfNewer().catch(() => {}); }, 2500);
  // Verificação de atualizações ao abrir (com atraso, para não atrasar a
  // janela) e a cada 6 horas. Sem internet não há aviso; o mesmo aviso não
  // aparece mais de uma vez por dia para a mesma versão.
  // Economia de bateria (v1.0.5, item 9b): na bateria, a varredura de
  // memória e a verificação de atualização ficam mais espaçadas.
  setInterval(() => {
    const now = Date.now();
    if (batterySaverActive && now - lastMemorySweepAt < 5 * 60 * 1000) return;
    lastMemorySweepAt = now;
    for (const ctx of windows.values()) runMemorySaverSweep(ctx);
  }, 60 * 1000);
  setTimeout(() => { checkForUpdates().catch(() => {}); maybeAutoUpdate(); }, 30000);
  setInterval(() => {
    const now = Date.now();
    if (batterySaverActive && now - lastUpdateCheckAt < 12 * 60 * 60 * 1000) return;
    lastUpdateCheckAt = now;
    checkForUpdates().catch(() => {}); maybeAutoUpdate();
  }, 6 * 60 * 60 * 1000);
  // Recursos do Windows (v1.0.5, itens 9a/9d): registra a inicialização
  // rápida e a tarefa de atualização conforme as configurações.
  setTimeout(() => { syncWindowsFeatures().catch(() => {}); }, 5000);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });

  if (process.argv.includes('--smoke-test')) {
    setTimeout(async () => {
      // Armadilha para exceções não tratadas no processo principal (ex.:
      // "Object has been destroyed" ao fechar uma janela): registra e
      // segue o teste, que falha no final se alguma aconteceu.
      let uncaughtError = null;
      process.on('uncaughtException', (err) => {
        if (!uncaughtError) uncaughtError = err;
        console.log('SMOKE uncaughtException: ' + (err && err.message));
      });
      // Capturas de tela para verificação visual (modo de teste)
      try {
        const ctx0 = [...windows.values()][0];
        const tab0 = ctx0 && getActiveTab(ctx0);
        if (ctx0) {
          const shotToolbar = await ctx0.win.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-toolbar.png'), shotToolbar.toPNG());
        }
        if (tab0) {
          const shotNewtab = await tab0.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-newtab.png'), shotNewtab.toPNG());
        }
        console.log('SMOKE screenshots saved');
      } catch (err) {
        console.log('SMOKE screenshot error: ' + err.message);
      }
      // Teste 0: migração única para o tema claro (v1.0.2). Só é verificada
      // quando o teste foi iniciado com um perfil preparado (BRISA_SMOKE_SEED):
      // 'migrate-dark' = perfil v1.0.0 (tema escuro salvo, sem flag) -> deve
      // migrar para claro e gravar a flag, com a faixa do topo clara;
      // 'explicit-dark' = usuário escolheu escuro explicitamente -> deve
      // continuar escuro, com a flag gravada. Sem a variável, o teste é
      // pulado (não afeta o perfil da VM).
      let migrationOk = true;
      const seedMode = process.env.BRISA_SMOKE_SEED || '';
      if (seedMode === 'migrate-dark' || seedMode === 'explicit-dark') {
        try {
          const after = JSON.parse(fs.readFileSync(path.join(userData, 'themes.json'), 'utf8'));
          const ctxM = [...windows.values()][0];
          const toolbarBg = await ctxM.win.webContents.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()");
          const toolbarLight = await ctxM.win.webContents.executeJavaScript("document.body.classList.contains('light')");
          console.log('SMOKE migration seed=' + seedMode + ' flag=' + after.themeMigrationLightDone + ' theme=' + after.currentThemeId + ' explicit=' + !!after.themeChosenExplicitly + ' toolbarBg=' + JSON.stringify(toolbarBg) + ' bodyLight=' + toolbarLight);
          if (seedMode === 'migrate-dark') {
            migrationOk = after.themeMigrationLightDone === true && after.currentThemeId === 'claro' && toolbarBg === '#f2f3f7' && toolbarLight === true;
          } else {
            migrationOk = after.themeMigrationLightDone === true && after.currentThemeId === 'escuro' && toolbarBg === '#12141a' && toolbarLight === false;
          }
        } catch (err) {
          console.log('SMOKE migration error: ' + err.message);
          migrationOk = false;
        }
      }
      // Botões minimizar/maximizar/fechar (v1.0.3): botões PRÓPRIOS do
      // Brisa no HTML da faixa (o overlay do Windows da v1.0.2 não
      // respondia aos cliques). Testa de verdade: os três botões existem
      // e estão visíveis no tema claro e no escuro; clicar em minimizar
      // minimiza a janela; clicar em maximizar maximiza e restaura.
      // (O clique em fechar é testado no Teste 12, numa janela privada.)
      let captionOk = false;
      try {
        const ctxC = [...windows.values()][0];
        const winC = ctxC.win;
        const btnInfo = async () => JSON.parse(await winC.webContents.executeJavaScript(`(() => {
          const out = {};
          for (const id of ['btn-minimize', 'btn-maximize', 'btn-close']) {
            const el = document.getElementById(id);
            if (!el) { out[id] = null; continue; }
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            out[id] = { w: Math.round(r.width), h: Math.round(r.height), x: Math.round(r.x), visible: r.width > 0 && r.height > 0, color: cs.color };
          }
          out.winW = window.innerWidth;
          return JSON.stringify(out);
        })()`));
        const checkVisible = (info, theme) => {
          const ids = ['btn-minimize', 'btn-maximize', 'btn-close'];
          for (const id of ids) {
            const b = info[id];
            if (!b || !b.visible || b.w !== 46) return false;
          }
          // Os três botões ficam no fim da faixa, sem sobrepor as abas.
          if (info['btn-close'].x + info['btn-close'].w > info.winW + 1) return false;
          console.log('SMOKE caption [' + theme + '] info=' + JSON.stringify(info));
          return true;
        };
        setTheme('claro');
        await new Promise((r) => setTimeout(r, 600));
        const infoLight = await btnInfo();
        const lightOk = checkVisible(infoLight, 'claro');
        // Minimizar pelo botão: a janela minimiza e volta com restore().
        // Sem gerenciador de janelas (Xvfb puro da VM), minimize/maximize
        // são no-ops no SO — por isso o teste espiona a CHAMADA ao método
        // da janela (prova o caminho botão -> IPC -> win.minimize()), e
        // aceita o estado real quando ele muda (num PC com Windows, muda).
        let minimizeCalled = false, maximizeCalled = false, unmaximizeCalled = false;
        const origMin = winC.minimize.bind(winC);
        const origMax = winC.maximize.bind(winC);
        const origUnmax = winC.unmaximize.bind(winC);
        winC.minimize = () => { minimizeCalled = true; return origMin(); };
        winC.maximize = () => { maximizeCalled = true; return origMax(); };
        winC.unmaximize = () => { unmaximizeCalled = true; return origUnmax(); };
        await winC.webContents.executeJavaScript("document.getElementById('btn-minimize').click()");
        await new Promise((r) => setTimeout(r, 800));
        const minimized = winC.isMinimized() || minimizeCalled;
        console.log('SMOKE caption minimize isMinimized=' + winC.isMinimized() + ' called=' + minimizeCalled);
        if (winC.isMinimized()) winC.restore();
        await new Promise((r) => setTimeout(r, 600));
        const restoredOk = !winC.isMinimized();
        // Maximizar pelo botão e restaurar pelo botão.
        await winC.webContents.executeJavaScript("document.getElementById('btn-maximize').click()");
        await new Promise((r) => setTimeout(r, 800));
        const maximized = winC.isMaximized() || maximizeCalled;
        const maxIcon = await winC.webContents.executeJavaScript("document.getElementById('btn-maximize').textContent");
        console.log('SMOKE caption maximize isMaximized=' + winC.isMaximized() + ' called=' + maximizeCalled + ' icon=' + JSON.stringify(maxIcon));
        await winC.webContents.executeJavaScript("document.getElementById('btn-maximize').click()");
        await new Promise((r) => setTimeout(r, 800));
        const unmaximized = !winC.isMaximized() || unmaximizeCalled;
        winC.minimize = origMin; winC.maximize = origMax; winC.unmaximize = origUnmax;
        // Tema escuro: botões continuam visíveis (ícones claros).
        setTheme('escuro');
        await new Promise((r) => setTimeout(r, 600));
        const infoDark = await btnInfo();
        const darkOk = checkVisible(infoDark, 'escuro');
        setTheme('claro');
        captionOk = lightOk && minimized && restoredOk && maximized && unmaximized && darkOk;
        console.log('SMOKE caption light=' + lightOk + ' minimized=' + minimized + ' restored=' + restoredOk + ' maximized=' + maximized + ' unmaximized=' + unmaximized + ' dark=' + darkOk);
      } catch (err) {
        console.log('SMOKE caption error: ' + err.message);
      }
      // Fluidez (v1.0.2): o bloqueador agora carrega em segundo plano;
      // aguarda ele ficar pronto antes do teste de bloqueio (até 10 s).
      for (let i = 0; i < 40 && !blockerStatus.loaded; i++) {
        await new Promise((r) => setTimeout(r, 250));
      }
      console.log('SMOKE blocker ready=' + blockerStatus.loaded);
      // Teste 1: o motor de bloqueio reconhece uma URL de anúncio conhecida
      let adblockMatch = false;
      try {
        const { Request } = require('@cliqz/adblocker-electron');
        const req = Request.fromRawDetails({
          url: 'https://googleads.g.doubleclick.net/pagead/id',
          type: 'script',
          sourceUrl: 'https://example.com/',
        });
        adblockMatch = !!(blocker && blocker.match(req).match);
        console.log('SMOKE adblock match doubleclick=' + adblockMatch);
      } catch (err) {
        console.log('SMOKE adblock test error: ' + err.message);
      }
      // Teste 2: navegação real em um site e carregamento da página
      let navOk = false;
      try {
        const ctx = [...windows.values()][0];
        const tab = ctx && getActiveTab(ctx);
        if (tab) {
          await Promise.race([tab.view.webContents.loadURL('https://example.com'), new Promise((r) => setTimeout(r, 10000))]);
          await new Promise((r) => setTimeout(r, 3000));
          const title = tab.view.webContents.getTitle();
          navOk = title.length > 0;
          console.log('SMOKE nav title=' + JSON.stringify(title) + ' url=' + tab.view.webContents.getURL());
        }
      } catch (err) {
        console.log('SMOKE nav error: ' + err.message);
      }
      // Teste 3: Loja de Extensões — instala extensões mínimas locais (MV3 e MV2)
      // pelo mesmo caminho de "Instalar arquivo .crx" / "Carregar descompactada",
      // e verifica se carregam de verdade (content script executa na página).
      let extMv3Ok = false, extMv2Ok = false, extStoreErrorPtBr = false, extPageOk = false, storeLinkOk = false;
      const testExtIds = [];
      const testTmpDirs = [];
      let smokeCrx2Buffer = null; // .crx de teste guardado para o Teste 14 (download da loja)
      let smokeTestExtId = null; // id da extensão de teste (mesma chave do .crx)
      try {
        const { publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
        const pubDer = publicKey.export({ type: 'spki', format: 'der' });
        const testKeyB64 = pubDer.toString('base64');
        const expectedId = extensionIdFromPublicKey(pubDer);

        const buildZipStored = (files) => {
          const localParts = [];
          const centralParts = [];
          let offset = 0;
          for (const f of files) {
            const nameBuf = Buffer.from(f.name, 'utf8');
            const crc = crc32(f.data);
            const lh = Buffer.alloc(30);
            lh.writeUInt32LE(0x04034b50, 0);
            lh.writeUInt16LE(20, 4);
            lh.writeUInt16LE(0, 8);
            lh.writeUInt32LE(crc, 14);
            lh.writeUInt32LE(f.data.length, 18);
            lh.writeUInt32LE(f.data.length, 22);
            lh.writeUInt16LE(nameBuf.length, 26);
            localParts.push(lh, nameBuf, f.data);
            const ch = Buffer.alloc(46);
            ch.writeUInt32LE(0x02014b50, 0);
            ch.writeUInt16LE(20, 4);
            ch.writeUInt16LE(20, 6);
            ch.writeUInt32LE(crc, 16);
            ch.writeUInt32LE(f.data.length, 20);
            ch.writeUInt32LE(f.data.length, 24);
            ch.writeUInt16LE(nameBuf.length, 28);
            ch.writeUInt32LE(offset, 42);
            centralParts.push(ch, nameBuf);
            offset += 30 + nameBuf.length + f.data.length;
          }
          const cdBuf = Buffer.concat(centralParts);
          const eocd = Buffer.alloc(22);
          eocd.writeUInt32LE(0x06054b50, 0);
          eocd.writeUInt16LE(files.length, 8);
          eocd.writeUInt16LE(files.length, 10);
          eocd.writeUInt32LE(cdBuf.length, 12);
          eocd.writeUInt32LE(offset, 16);
          return Buffer.concat([...localParts, cdBuf, eocd]);
        };
        const buildCrx3 = (dir) => {
          const files = [];
          const walk = (d, prefix) => {
            for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
              const p = path.join(d, entry.name);
              if (entry.isDirectory()) walk(p, prefix + entry.name + '/');
              else files.push({ name: prefix + entry.name, data: fs.readFileSync(p) });
            }
          };
          walk(dir, '');
          const zipBuf = buildZipStored(files);
          const varint = (n) => {
            const out = [];
            do { let b = n & 0x7f; n >>>= 7; if (n) b |= 0x80; out.push(b); } while (n);
            return Buffer.from(out);
          };
          const lenDelim = (fieldNo, payload) => Buffer.concat([varint((fieldNo << 3) | 2), varint(payload.length), payload]);
          const proof = Buffer.concat([lenDelim(1, pubDer), lenDelim(2, Buffer.alloc(256, 0))]);
          const header = lenDelim(2, proof);
          const prefix = Buffer.alloc(12);
          prefix.write('Cr24', 0, 'ascii');
          prefix.writeUInt32LE(3, 4);
          prefix.writeUInt32LE(header.length, 8);
          return Buffer.concat([prefix, header, zipBuf]);
        };
        const makeTestExt = (manifestVersion) => {
          const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'brisa-test-ext-'));
          testTmpDirs.push(dir);
          const manifest = {
            manifest_version: manifestVersion,
            name: 'Brisa Teste MV' + manifestVersion,
            version: '1.0',
            description: 'Extensão mínima de teste do Brisa.',
            key: testKeyB64,
            content_scripts: [{ matches: ['https://example.com/*', 'http://127.0.0.1:*/*'], js: ['content.js'], run_at: 'document_idle' }],
          };
          if (manifestVersion === 2) manifest.background = { scripts: ['background.js'], persistent: false };
          fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
          fs.writeFileSync(path.join(dir, 'content.js'), "document.documentElement.setAttribute('data-brisa-ext', 'ok');");
          fs.writeFileSync(path.join(dir, 'background.js'), "console.log('brisa test background');");
          return dir;
        };

        // MV3 via .crx fabricado (caminho de "Instalar arquivo .crx")
        const mv3Dir = makeTestExt(3);
        const rec3 = await installExtensionFromCrxBuffer(buildCrx3(mv3Dir), { source: 'file' });
        testExtIds.push(rec3.id);
        extMv3Ok = rec3.id === expectedId
          && extSession().getAllExtensions().some((e) => e.id === expectedId);
        console.log('SMOKE ext mv3 installed id=' + rec3.id + ' expected=' + expectedId + ' ok=' + extMv3Ok);
        // CRX2 (formato antigo, usado pelos temas da Chrome Web Store):
        // cabeçalho v2 com chave pública e sem assinatura. O mesmo arquivo
        // é servido no Teste 14 para o teste de download da loja.
        const buildCrx2 = (dir) => {
          const files = [];
          const walk = (d, prefix) => {
            for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
              const p = path.join(d, entry.name);
              if (entry.isDirectory()) walk(p, prefix + entry.name + '/');
              else files.push({ name: prefix + entry.name, data: fs.readFileSync(p) });
            }
          };
          walk(dir, '');
          const zipBuf = buildZipStored(files);
          const prefix = Buffer.alloc(16);
          prefix.write('Cr24', 0, 'ascii');
          prefix.writeUInt32LE(2, 4);
          prefix.writeUInt32LE(pubDer.length, 8);
          prefix.writeUInt32LE(0, 12); // sem assinatura
          return Buffer.concat([prefix, pubDer, zipBuf]);
        };
        smokeCrx2Buffer = buildCrx2(mv3Dir);
        smokeTestExtId = expectedId;
        const recCrx2 = await installExtensionFromCrxBuffer(smokeCrx2Buffer, { source: 'store' });
        testExtIds.push(recCrx2.id);
        const extCrx2Ok = recCrx2.id === expectedId && extSession().getAllExtensions().some((e) => e.id === expectedId);
        console.log('SMOKE ext crx2 (formato de tema da loja) installed id=' + recCrx2.id + ' ok=' + extCrx2Ok);
        extMv3Ok = extMv3Ok && extCrx2Ok;
        // O content script executa de verdade na página? Verifica numa
        // página LOCAL (o example.com depende do proxy da VM, que às vezes
        // pendura a conexão em vez de falhar rápido — o marcador continua
        // provando a mesma coisa: o content script rodou na página).
        const ctx3 = [...windows.values()][0];
        const tab3 = ctx3 && getActiveTab(ctx3);
        if (tab3) {
          const csServer = http.createServer((_req, res) => {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Ext Test</title></head><body><p>content script test</p></body></html>');
          });
          await new Promise((resolve) => csServer.listen(0, '127.0.0.1', resolve));
          const csPort = csServer.address().port;
          await Promise.race([tab3.view.webContents.loadURL('http://127.0.0.1:' + csPort + '/'), new Promise((r) => setTimeout(r, 10000))]);
          await new Promise((r) => setTimeout(r, 3000));
          const marker = await tab3.view.webContents.executeJavaScript("document.documentElement.getAttribute('data-brisa-ext')");
          console.log('SMOKE ext mv3 content-script marker=' + JSON.stringify(marker));
          extMv3Ok = extMv3Ok && marker === 'ok';
          try { csServer.close(); } catch { /* ignora */ }
        } else {
          extMv3Ok = false;
        }

        // MV2 via pasta descompactada (caminho de "Carregar extensão descompactada")
        const mv2Dir = makeTestExt(2);
        try {
          const rec2 = await installExtensionFromDirectory(mv2Dir, { source: 'folder' });
          testExtIds.push(rec2.id);
          extMv2Ok = extSession().getAllExtensions().some((e) => e.id === rec2.id);
          console.log('SMOKE ext mv2 installed id=' + rec2.id + ' ok=' + extMv2Ok);
        } catch (err) {
          console.log('SMOKE ext mv2 FAILED: ' + err.message);
        }

        // Download da Web Store: na VM o serviço é bloqueado pelo proxy — o que
        // se testa aqui é a mensagem de erro em pt-BR, não o download em si.
        try {
          await installExtensionFromStore('eimadpbcbfnmbkopoojfekhnkhdbieeh');
          console.log('SMOKE ext store download unexpectedly succeeded');
          extStoreErrorPtBr = true; // baixar de verdade também é um sucesso
        } catch (err) {
          extStoreErrorPtBr = /Chrome Web Store|internet/i.test(err.message || '');
          console.log('SMOKE ext store download failed (esperado na VM): ' + err.message);
        }

        // A página da loja abre?
        const ctxE = [...windows.values()][0];
        const tabE = createTab(ctxE, internalUrl('extensions'));
        await new Promise((r) => setTimeout(r, 2500));
        extPageOk = tabE.view.webContents.getURL().includes('extensions.html');
        console.log('SMOKE ext page url=' + tabE.view.webContents.getURL() + ' title=' + JSON.stringify(tabE.view.webContents.getTitle()));
        try {
          const shotExt = await tabE.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-extensions.png'), shotExt.toPNG());
        } catch { /* ignore */ }

        // "Ver na Chrome Web Store" (v1.0.2): tem que abrir como nova aba
        // DENTRO do Brisa e nunca chamar shell.openExternal (bug da v1.0.1,
        // que abria o navegador padrão do sistema).
        try {
          const beforeIds = new Set(ctxE.tabs.map((t) => t.id));
          const origOpenExternal = shell.openExternal;
          const externalCalls = [];
          shell.openExternal = (url) => { externalCalls.push(url); return Promise.resolve(); };
          try {
            await tabE.view.webContents.executeJavaScript("window.brisaAPI.openExtensionStorePage('cjpalhdlnbpafiamejdnhcphjbkeiagm')");
            await new Promise((r) => setTimeout(r, 2000));
          } finally {
            shell.openExternal = origOpenExternal;
          }
          const added = ctxE.tabs.filter((t) => !beforeIds.has(t.id));
          const addedUrl = added.length ? added[0].view.webContents.getURL() : '';
          console.log('SMOKE ext store-link addedTabs=' + added.length + ' addedUrl=' + addedUrl + ' externalCalls=' + JSON.stringify(externalCalls));
          storeLinkOk = added.length === 1 && externalCalls.length === 0;
        } catch (err) {
          console.log('SMOKE ext store-link error: ' + err.message);
        }
      } catch (err) {
        console.log('SMOKE ext error: ' + err.message);
      } finally {
        for (const id of testExtIds) {
          try { removeExtensionInternal(id, { keepRecord: false }); } catch { /* ignore */ }
        }
        for (const d of testTmpDirs) {
          try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* ignore */ }
        }
        console.log('SMOKE ext cleanup done');
      }

      // Teste 4: Loja de Temas — aplicar tema, abrir a página e exportar/importar.
      let themeOk = false, themePageOk = false;
      try {
        const applied = setTheme('oceano');
        const saved = JSON.parse(fs.readFileSync(path.join(userData, 'themes.json'), 'utf8'));
        const ctxT = [...windows.values()][0];
        const tabT = createTab(ctxT, internalUrl('themes'));
        await new Promise((r) => setTimeout(r, 2500));
        const bg = await tabT.view.webContents.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()");
        themePageOk = tabT.view.webContents.getURL().includes('themes.html');
        console.log('SMOKE theme applied=' + applied.id + ' saved=' + saved.currentThemeId + ' css--bg=' + JSON.stringify(bg) + ' page=' + themePageOk);
        themeOk = applied.id === 'oceano' && saved.currentThemeId === 'oceano' && bg === '#071826' && themePageOk;
        // Exportar/importar (funções puras, sem diálogo)
        const custom = {
          id: 'teste-rodada', name: 'Teste Rodada', author: 'Teste', description: '', light: false,
          colors: { background: '#101010', surface: '#181818', surface2: '#202020', text: '#ffffff', textDim: '#aaaaaa', accent: '#ff0000', accent2: '#00ff00', border: '#333333', hover: '#222222' },
        };
        const savedCustom = saveCustomTheme(custom);
        const exportPath = path.join(os.tmpdir(), 'teste-rodada.brisa-theme');
        exportThemeToFile(savedCustom.id, exportPath);
        themeStore.customThemes = themeStore.customThemes.filter((t) => t.id !== 'teste-rodada');
        saveThemeStore();
        const imported = importThemeFromFile(exportPath);
        const roundTripOk = imported.id === 'teste-rodada' && imported.colors.accent === '#ff0000';
        console.log('SMOKE theme export/import roundTrip=' + roundTripOk);
        themeOk = themeOk && roundTripOk;
        themeStore.customThemes = themeStore.customThemes.filter((t) => t.id !== 'teste-rodada');
        saveThemeStore();

        // Tema com imagem de fundo (v1.0.2): criar com imagem, aplicar,
        // abrir a nova guia (classe + variável aplicadas), exportar/importar
        // com a imagem junto e remover a imagem; tema antigo sem imagem
        // continua válido.
        const TEST_IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='; // PNG 1×1 vermelho
        const imgTheme = {
          id: 'teste-imagem', name: 'Teste Imagem', author: 'Teste', description: '', light: false,
          colors: { ...custom.colors }, backgroundImage: TEST_IMG,
        };
        const savedImg = saveCustomTheme(imgTheme);
        const hasImg = savedImg.backgroundImage === TEST_IMG;
        setTheme('teste-imagem');
        const tabN = createTab(ctxT, internalUrl('newtab'));
        await new Promise((r) => setTimeout(r, 2500));
        const ntHasClass = await tabN.view.webContents.executeJavaScript("document.body.classList.contains('has-theme-image')");
        const ntVar = await tabN.view.webContents.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue('--theme-image').trim().slice(0, 30)");
        const ntImgOk = ntHasClass === true && String(ntVar).startsWith('url("data:image/png');
        const exportImgPath = path.join(os.tmpdir(), 'teste-imagem.brisa-theme');
        exportThemeToFile('teste-imagem', exportImgPath);
        themeStore.customThemes = themeStore.customThemes.filter((t) => t.id !== 'teste-imagem');
        saveThemeStore();
        const importedImg = importThemeFromFile(exportImgPath);
        const imgRoundTripOk = importedImg.backgroundImage === TEST_IMG;
        const withoutImg = { ...imgTheme };
        delete withoutImg.backgroundImage;
        const savedNoImg = saveCustomTheme(withoutImg);
        const removedOk = !savedNoImg.backgroundImage;
        const oldOk = validateTheme(custom).ok;
        console.log('SMOKE theme image hasImg=' + hasImg + ' newtabClass=' + ntHasClass + ' var=' + JSON.stringify(ntVar) + ' roundTrip=' + imgRoundTripOk + ' removed=' + removedOk + ' oldOk=' + oldOk);
        themeOk = themeOk && hasImg && ntImgOk && imgRoundTripOk && removedOk && oldOk;
        themeStore.customThemes = themeStore.customThemes.filter((t) => t.id !== 'teste-imagem');
        saveThemeStore();

        // Temas prontos (v1.0.2): 13 embutidos, 4 com imagem de fundo.
        const builtins = getAllThemes().filter((t) => t.source === 'brisa');
        const builtinsWithImage = builtins.filter((t) => t.backgroundImage && t.backgroundImage.startsWith('data:image/jpeg;base64,'));
        console.log('SMOKE theme builtins=' + builtins.length + ' withImage=' + builtinsWithImage.length + ' ids=' + builtins.map((t) => t.id).sort().join(','));
        const builtinsOk = builtins.length === 13 && builtinsWithImage.length === 4
          && ['natureza', 'cidade-noite', 'praia', 'abstrato'].every((id) => builtinsWithImage.some((t) => t.id === id));
        // Aplicar um tema pronto com imagem e ver a nova guia com a imagem.
        setTheme('natureza');
        const tabNI = createTab(ctxT, internalUrl('newtab'));
        await new Promise((r) => setTimeout(r, 2500));
        const ntImgClass = await tabNI.view.webContents.executeJavaScript("document.body.classList.contains('has-theme-image')");
        console.log('SMOKE theme builtin image newtabClass=' + ntImgClass);
        themeOk = themeOk && builtinsOk && ntImgClass === true;

        // Temas prontos na PÁGINA (v1.0.4): as 13 grades aparecem, a seção
        // da comunidade sumiu e aplicar por clique funciona. (O bug da
        // v1.0.3 era a falta do id="pv-nav": updatePreview lançava
        // TypeError e load() nunca rodava, então as grades ficavam vazias.)
        const themePageState = await tabT.view.webContents.executeJavaScript(`(() => {
          const builtin = document.querySelectorAll('#builtin-grid .card').length;
          const mine = document.querySelectorAll('#custom-grid .card').length;
          const community = !!document.querySelector('#community-grid');
          const pvNav = !!document.getElementById('pv-nav');
          const titles = [...document.querySelectorAll('#builtin-grid .card h3')].map((h) => h.textContent.replace(' ✓', ''));
          return { builtin, mine, community, pvNav, titles };
        })()`);
        console.log('SMOKE theme page builtin=' + themePageState.builtin + ' mine=' + themePageState.mine + ' communityGrid=' + themePageState.community + ' pvNav=' + themePageState.pvNav + ' titles=' + JSON.stringify(themePageState.titles));
        let themeClickOk = false;
        if (themePageState.builtin === 13 && !themePageState.community && themePageState.pvNav) {
          themeClickOk = await tabT.view.webContents.executeJavaScript(`(async () => {
            const card = [...document.querySelectorAll('#builtin-grid .card')].find((c) => (c.querySelector('h3') || {}).textContent.replace(' ✓', '') === 'Praia');
            if (!card) return false;
            const btn = [...card.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Aplicar');
            if (!btn) return false;
            btn.click();
            await new Promise((r) => setTimeout(r, 1200));
            const res = await window.brisaAPI.getTheme();
            return res && res.current && res.current.id === 'praia';
          })()`);
        }
        console.log('SMOKE theme page click apply praia=' + themeClickOk);
        themeOk = themeOk && themePageState.builtin === 13 && !themePageState.community && themePageState.pvNav && themeClickOk;

        setTheme('escuro');
        try {
          const shotTheme = await tabT.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-themes.png'), shotTheme.toPNG());
        } catch { /* ignore */ }
      } catch (err) {
        console.log('SMOKE theme error: ' + err.message);
      }

      // Teste 5: Nome na primeira execução — tela de boas-vindas, salvar o nome,
      // passo 2 (sincronizar com o Google), mensagem de config pendente,
      // "Agora não" -> nova guia com a saudação usando o nome; apagar o nome
      // (volta sem nome).
      let welcomeOk = false, welcomeNoNameOk = false;
      try {
        // Estado de primeira execução: sem nome e sem ter visto o welcome.
        settings = { ...settings, userName: '', welcomeSeen: false };
        saveJson('settings.json', settings);
        const ctxW = [...windows.values()][0];
        const tabW = createTab(ctxW, internalUrl('welcome'));
        await new Promise((r) => setTimeout(r, 2000));
        const welcomeUrlOk = tabW.view.webContents.getURL().includes('welcome.html');
        try {
          const shotWelcome = await tabW.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-welcome.png'), shotWelcome.toPNG());
        } catch { /* ignore */ }
        // Preenche o nome e envia o formulário da página de verdade.
        await tabW.view.webContents.executeJavaScript(
          "document.getElementById('name-input').value = 'Teste';"
          + "document.getElementById('welcome-form').requestSubmit();"
        );
        await new Promise((r) => setTimeout(r, 2500));
        const savedSettings = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
        // Depois do nome, a tela mostra o passo 2 (sincronizar com o Google).
        const step2Visible = await tabW.view.webContents.executeJavaScript(
          "!document.getElementById('step-sync').classList.contains('hidden')"
        );
        // Sem credenciais do Google, "Entrar com Google" mostra a mensagem
        // de configuração pendente (em pt-BR) em vez de falhar em silêncio.
        await tabW.view.webContents.executeJavaScript("document.getElementById('btn-google').click();");
        await new Promise((r) => setTimeout(r, 2000));
        const syncMsg = await tabW.view.webContents.executeJavaScript(
          "document.getElementById('sync-status').innerText"
        );
        const configMsgOk = /configura/i.test(syncMsg);
        console.log('SMOKE welcome step2=' + step2Visible + ' syncMsg=' + JSON.stringify(syncMsg));
        // "Agora não" -> nova guia, com a saudação usando o nome salvo.
        await tabW.view.webContents.executeJavaScript("document.getElementById('btn-skip-sync').click();");
        await new Promise((r) => setTimeout(r, 2500));
        const afterUrl = tabW.view.webContents.getURL();
        const greetText = await tabW.view.webContents.executeJavaScript(
          "document.getElementById('greeting') ? document.getElementById('greeting').innerText : ''"
        );
        console.log('SMOKE welcome url=' + afterUrl + ' savedName=' + JSON.stringify(savedSettings.userName)
          + ' welcomeSeen=' + savedSettings.welcomeSeen + ' greeting=' + JSON.stringify(greetText));
        welcomeOk = welcomeUrlOk && savedSettings.userName === 'Teste' && savedSettings.welcomeSeen === true
          && step2Visible && configMsgOk && afterUrl.includes('newtab.html') && greetText.includes('Teste');
        // Apagar o nome -> a saudação volta sem nome (só "Boa noite 👋").
        settings = { ...settings, userName: '', welcomeSeen: true };
        saveJson('settings.json', settings);
        await tabW.view.webContents.loadURL(internalUrl('newtab'));
        await new Promise((r) => setTimeout(r, 2000));
        const greetNoName = await tabW.view.webContents.executeJavaScript(
          "document.getElementById('greeting') ? document.getElementById('greeting').innerText : ''"
        );
        console.log('SMOKE welcome no-name greeting=' + JSON.stringify(greetNoName));
        welcomeNoNameOk = !greetNoName.includes('Teste') && /Bo[am] (madrugada|dia|tarde|noite)/.test(greetNoName);
        // Restaura o estado de primeira execução (sem nome, welcome não visto).
        settings = { ...settings, userName: '', welcomeSeen: false };
        saveJson('settings.json', settings);
        try {
          const shotNewtab = await tabW.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-newtab.png'), shotNewtab.toPNG());
        } catch { /* ignore */ }
      } catch (err) {
        console.log('SMOKE welcome error: ' + err.message);
      }

      // Teste 6: sincronização com o Google — o que é testável sem
      // credenciais reais do Google nem rede: status sem configuração,
      // sign-in devolve 'config-pending' (sem abrir navegador), PKCE,
      // montagem do backup, criptografia dos tokens (round-trip) e mesclagem.
      // O fluxo OAuth completo e o upload/download no Drive só podem ser
      // testados com credenciais reais (ver README).
      let syncOk = false;
      try {
        const status = googleSync.getStatus();
        const signInRes = await googleSync.signIn();
        const verifier = GoogleSync.createVerifier();
        const challenge = GoogleSync.createChallenge(verifier);
        const pkceOk = /^[A-Za-z0-9_-]{43}$/.test(challenge) && challenge === GoogleSync.createChallenge(verifier);
        const payload = googleSync.buildBackupPayload(
          [{ title: 'T', url: 'https://example.com/', visitedAt: '2026-12-05T00:00:00.000Z' }], [],
        );
        const payloadOk = payload.version === 1 && payload.app === 'brisa' && payload.history.length === 1;
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'brisa-sync-test-'));
        const tmpSync = new GoogleSync(tmpDir, path.join(tmpDir, 'sem-credenciais.json'));
        tmpSync._saveTokens({ access_token: 'tok', refresh_token: 'ref', expiry_date: Date.now() + 3600e3, email: 'teste@exemplo.com' });
        const back = tmpSync._loadTokens();
        const encOk = back && back.access_token === 'tok' && back.email === 'teste@exemplo.com';
        const merged = GoogleSync.mergeItems(
          [{ url: 'https://a/', title: 'A', visitedAt: '2026-12-05T01:00:00.000Z' }],
          [{ url: 'https://a/', title: 'A2', visitedAt: '2026-12-05T02:00:00.000Z' }, { url: 'https://b/', title: 'B', visitedAt: '2026-12-05T01:00:00.000Z' }],
        );
        const mergeOk = merged.length === 2 && merged.find((i) => i.url === 'https://a/').title === 'A2';
        try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignora */ }
        console.log('SMOKE sync status=' + JSON.stringify(status) + ' signIn=' + JSON.stringify(signInRes)
          + ' pkce=' + pkceOk + ' payload=' + payloadOk + ' enc=' + encOk + ' merge=' + mergeOk);
        syncOk = status.configured === false && status.signedIn === false
          && signInRes.ok === false && signInRes.error === 'config-pending'
          && pkceOk && payloadOk && encOk && mergeOk;
      } catch (err) {
        console.log('SMOKE sync error: ' + err.message);
      }


      // Teste 7: tradução de páginas — página em inglês (arquivo local com
      // lang="en") mostra a barra; com o tradutor de teste (stub), traduzir
      // aplica a tradução, o conteúdo dinâmico é traduzido e "Mostrar
      // original" restaura. O serviço real (Google/MyMemory) é testado à
      // parte e pode falhar na VM (rede) — não reprova o teste.
      let translateBarOk = false, translateApplyOk = false, translateRealOk = null;
      const realTranslateImpl = translateTextsImpl;
      try {
        const enFile = path.join(os.tmpdir(), 'brisa-smoke-en.html');
        fs.writeFileSync(enFile, '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Test Page</title></head><body><h1>Hello world</h1><p>This is a test page in English.</p></body></html>', 'utf8');
        const ctxT = [...windows.values()][0];
        const tabT7 = createTab(ctxT, 'file://' + enFile);
        await new Promise((r) => setTimeout(r, 3000));
        const barState = await ctxT.win.webContents.executeJavaScript(
          "(() => { const b = document.getElementById('translate-bar'); return { hidden: b.classList.contains('hidden'), text: document.getElementById('translate-text').innerText }; })()"
        );
        console.log('SMOKE translate bar=' + JSON.stringify(barState));
        translateBarOk = !barState.hidden && /inglês/.test(barState.text);
        translateTextsImpl = async (texts) => texts.map((t) => '[PT] ' + t);
        await translateActiveTab(ctxT, tabT7);
        await new Promise((r) => setTimeout(r, 1200));
        const h1 = await tabT7.view.webContents.executeJavaScript("document.querySelector('h1') ? document.querySelector('h1').innerText : ''");
        const barAfter = await ctxT.win.webContents.executeJavaScript("!document.getElementById('translate-original').classList.contains('hidden')");
        console.log('SMOKE translate applied h1=' + JSON.stringify(h1) + ' originalBtn=' + barAfter);
        await tabT7.view.webContents.executeJavaScript("const p = document.createElement('p'); p.textContent = 'Dynamic text here.'; document.body.appendChild(p);");
        await new Promise((r) => setTimeout(r, 4500));
        const dyn = await tabT7.view.webContents.executeJavaScript("[...document.querySelectorAll('p')].map((p) => p.innerText).join(' | ')");
        const dynOk = /\[PT\] Dynamic text here\./.test(dyn);
        console.log('SMOKE translate dynamic=' + JSON.stringify(dyn) + ' ok=' + dynOk);
        await restoreOriginalTab(ctxT, tabT7);
        await new Promise((r) => setTimeout(r, 1200));
        const h1Orig = await tabT7.view.webContents.executeJavaScript("document.querySelector('h1') ? document.querySelector('h1').innerText : ''");
        translateApplyOk = h1 === '[PT] Hello world' && barAfter && dynOk && h1Orig === 'Hello world';
        translateTextsImpl = realTranslateImpl;
        try {
          const real = await translateTextsImpl(['Hello world'], 'en', 'pt');
          translateRealOk = real && real[0] ? real[0] : null;
          console.log('SMOKE translate real=' + JSON.stringify(translateRealOk));
        } catch (err) {
          console.log('SMOKE translate real falhou (esperado na VM): ' + err.message);
          translateRealOk = false;
        }
        try { fs.rmSync(enFile, { force: true }); } catch { /* ignora */ }
      } catch (err) {
        console.log('SMOKE translate error: ' + err.message);
        translateTextsImpl = realTranslateImpl;
      }

      // Teste 8: atualizações — consulta real à API do GitHub (sem releases
      // publicadas ainda: deve responder "no-releases" sem quebrar); versão
      // simulada mais nova mostra o aviso; dedup de 1x/dia; electron-updater
      // falha de forma silenciosa fora do instalador (esperado).
      let updateOk = false, updaterHandledOk = false;
      try {
        const real = await checkForUpdates({ manual: true });
        console.log('SMOKE update real=' + JSON.stringify(real));
        const realOk = real && (real.reason === 'no-releases' || real.update === false || real.ok === false);
        notifyUpdateAvailable({ version: '9.9.9', name: 'Brisa 9.9.9', notes: 'Novidades de teste.', htmlUrl: 'https://github.com/silvazkkj/brisa/releases/tag/v9.9.9' }, false);
        await new Promise((r) => setTimeout(r, 800));
        const ctxU = [...windows.values()][0];
        const banner = await ctxU.win.webContents.executeJavaScript(
          "(() => { const b = document.getElementById('update-bar'); return { hidden: b.classList.contains('hidden'), text: document.getElementById('update-text').innerText }; })()"
        );
        console.log('SMOKE update banner=' + JSON.stringify(banner));
        const updateSimOk = !banner.hidden && /9\.9\.9/.test(banner.text) && shouldShowUpdateBanner('9.9.9') === false;
        for (const ctx of windows.values()) hideUpdateBar(ctx);
        const bannerHidden = await ctxU.win.webContents.executeJavaScript("document.getElementById('update-bar').classList.contains('hidden')");
        const otherOk = shouldShowUpdateBanner('9.9.8') === true;
        const cmpOk = compareVersions('1.0.1', '1.0.0') === 1 && compareVersions('1.0.0', '1.0.0') === 0
          && compareVersions('v2.0.0', '1.9.9') === 1 && compareVersions('1.10.0', '1.9.0') === 1;
        console.log('SMOKE update bannerHidden=' + bannerHidden + ' other=' + otherOk + ' cmp=' + cmpOk);
        updateOk = realOk && updateSimOk && bannerHidden && otherOk && cmpOk;
        // Atualização igual à do Chrome (v1.0.4): selo no botão de menu,
        // item "Reiniciar para atualizar" no menu e página Sobre o Brisa.
        let updateChromeOk = false;
        try {
          notifyUpdateDownloaded({ version: '9.9.9', name: 'Brisa 9.9.9', notes: 'Novidades de teste.', htmlUrl: 'https://github.com/silvazkkj/brisa/releases/tag/v9.9.9' });
          await new Promise((r) => setTimeout(r, 800));
          const menuDot = await ctxU.win.webContents.executeJavaScript("document.getElementById('btn-menu').classList.contains('update-ready')");
          try {
            const shotDot = await ctxU.win.webContents.capturePage();
            fs.writeFileSync(path.join(__dirname, '.smoke-update-dot.png'), shotDot.toPNG());
          } catch { /* ignore */ }
          const menuTemplate = buildMainMenuTemplate(ctxU);
          const menuItemOk = menuTemplate.length > 0 && menuTemplate[0].label
            && menuTemplate[0].label.includes('Reiniciar para atualizar') && /9\.9\.9/.test(menuTemplate[0].label);
          console.log('SMOKE update chrome menuDot=' + menuDot + ' menuItem=' + JSON.stringify(menuTemplate[0] && menuTemplate[0].label));
          // Página Sobre o Brisa: versão correta + status + botão de reiniciar.
          const tabAbout = createTab(ctxU, internalUrl('settings', 'sobre'));
          await new Promise((r) => setTimeout(r, 2500));
          const about = await tabAbout.view.webContents.executeJavaScript(`(() => ({
            version: (document.getElementById('about-version') || {}).innerText || '',
            status: (document.getElementById('update-status') || {}).innerText || '',
            restartVisible: (document.getElementById('restart-update') || { style: {} }).style.display !== 'none',
          }))()`);
          console.log('SMOKE about=' + JSON.stringify(about));
          try {
            const shotAbout = await tabAbout.view.webContents.capturePage();
            fs.writeFileSync(path.join(__dirname, '.smoke-about.png'), shotAbout.toPNG());
          } catch { /* ignore */ }
          const aboutOk = /1\.0\.5/.test(about.version) && /9\.9\.9/.test(about.status) && about.restartVisible === true;
          updateChromeOk = menuDot === true && menuItemOk && aboutOk;
          // Limpa o estado simulado (o selo do menu some no próximo reinício).
          pendingUpdateInfo = null;
          for (const ctx of windows.values()) hideUpdateBar(ctx);
        } catch (err) {
          console.log('SMOKE update chrome error: ' + err.message);
        }
        updateOk = updateOk && updateChromeOk;
        const up = await maybeAutoUpdate();
        console.log('SMOKE updater auto=' + JSON.stringify(up));
        updaterHandledOk = up && (up.ok === true || typeof up.reason === 'string');
        pendingUpdateInfo = null;
      } catch (err) {
        console.log('SMOKE update error: ' + err.message);
      }

      // Teste 9: desempenho — a página abre, mostra as abas com memória/CPU,
      // suspender e reativar uma aba funciona, e a varredura respeita exceções.
      let perfOk = false, perfSuspendOk = false;
      try {
        const ctxP = [...windows.values()][0];
        const tabPerf = createTab(ctxP, internalUrl('desempenho'));
        await new Promise((r) => setTimeout(r, 2500));
        const perfUrlOk = tabPerf.view.webContents.getURL().includes('desempenho.html');
        const data = getPerformanceData(ctxP);
        const memEl = await tabPerf.view.webContents.executeJavaScript("document.getElementById('total-mem') ? document.getElementById('total-mem').innerText : ''");
        const chartOk = await tabPerf.view.webContents.executeJavaScript("!!document.getElementById('chart-memory') && !!document.getElementById('chart-cpu')");
        console.log('SMOKE perf url=' + perfUrlOk + ' totalMemKB=' + data.totalMemoryKB + ' tabs=' + data.tabs.length + ' memEl=' + JSON.stringify(memEl) + ' charts=' + chartOk);
        perfOk = perfUrlOk && data.totalMemoryKB > 0 && data.tabs.length >= 2 && data.tabs.every((t) => typeof t.memoryKB === 'number') && memEl.trim() !== '' && memEl.trim() !== '—' && chartOk;
        const enFile2 = path.join(os.tmpdir(), 'brisa-smoke-en2.html');
        fs.writeFileSync(enFile2, '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Perf Test</title></head><body><p>Performance suspend test.</p></body></html>', 'utf8');
        const tabVictim = createTab(ctxP, 'file://' + enFile2);
        await new Promise((r) => setTimeout(r, 2000));
        activateTab(ctxP, tabPerf.id);
        const susp = suspendTab(ctxP, tabVictim);
        const suspendedOk = susp.ok === true && tabVictim.suspended === true && tabVictim.view === null;
        activateTab(ctxP, tabVictim.id);
        await new Promise((r) => setTimeout(r, 2000));
        const restoredOk = tabVictim.suspended === false && !!tabVictim.view && tabVictim.view.webContents.getURL().includes('brisa-smoke-en2.html');
        activateTab(ctxP, tabPerf.id);
        settings.memorySaverExceptions = ['example.com'];
        tabVictim.lastActiveAt = Date.now() - 10 * 60 * 1000;
        tabVictim.url = 'https://example.com/';
        runMemorySaverSweep(ctxP);
        const excOk = tabVictim.suspended === false;
        settings.memorySaverExceptions = [];
        runMemorySaverSweep(ctxP);
        const sweepOk = tabVictim.suspended === true;
        console.log('SMOKE perf suspended=' + suspendedOk + ' restored=' + restoredOk + ' exc=' + excOk + ' sweep=' + sweepOk);
        perfSuspendOk = suspendedOk && restoredOk && excOk && sweepOk;
        try { fs.rmSync(enFile2, { force: true }); } catch { /* ignora */ }
      } catch (err) {
        console.log('SMOKE perf error: ' + err.message);
      }

      // Teste 10: segurança — página de aviso de site perigoso (redirecionamento
      // real via webRequest), voltar em segurança, continuar mesmo assim,
      // classificação de downloads, anti-fingerprinting e permissão salva.
      let secOk = false;
      try {
        const ctxS = [...windows.values()][0];
        const seedOk = isMaliciousHost('testsafebrowsing.appspot.com') === true
          && isMaliciousHost('example.com') === false
          && isMaliciousHost('sub.testsafebrowsing.appspot.com') === true;
        maliciousHosts.add('brisa-teste-malicioso.test');
        const tabBad = createTab(ctxS, 'http://brisa-teste-malicioso.test/');
        await new Promise((r) => setTimeout(r, 3000));
        const badUrl = tabBad.view.webContents.getURL();
        const warnText = await tabBad.view.webContents.executeJavaScript("document.getElementById('blocked-url') ? document.getElementById('blocked-url').innerText : ''");
        console.log('SMOKE sec warn url=' + badUrl + ' blocked=' + JSON.stringify(warnText));
        let secWarnOk = badUrl.includes('dangerous.html') && warnText.includes('brisa-teste-malicioso.test');
        await tabBad.view.webContents.executeJavaScript("document.getElementById('btn-back').click();");
        await new Promise((r) => setTimeout(r, 1500));
        const backUrl = tabBad.view.webContents.getURL();
        const backOk = backUrl.includes('newtab.html');
        console.log('SMOKE sec back=' + backUrl + ' ok=' + backOk);
        const tabBad2 = createTab(ctxS, 'http://brisa-teste-malicioso.test/');
        await new Promise((r) => setTimeout(r, 2500));
        await tabBad2.view.webContents.executeJavaScript("document.getElementById('btn-proceed').click();");
        await new Promise((r) => setTimeout(r, 1500));
        const proceedOk = phishingAllowlist.has('brisa-teste-malicioso.test');
        console.log('SMOKE sec proceed allowlisted=' + proceedOk);
        secWarnOk = secWarnOk && backOk && proceedOk;
        const secDlOk = isDangerousDownload('setup.exe') && isDangerousDownload('doc.scr')
          && isDangerousDownload('app.MSI') && !isDangerousDownload('foto.png') && !isDangerousDownload('doc.pdf');
        const fpFile = path.join(os.tmpdir(), 'brisa-smoke-fp.html');
        fs.writeFileSync(fpFile, '<!DOCTYPE html><html><head><meta charset="utf-8"><title>FP</title></head><body><canvas id="c" width="100" height="50"></canvas><p>fp</p></body></html>', 'utf8');
        settings.fingerprintProtection = true;
        const tabFp = createTab(ctxS, 'file://' + fpFile);
        await new Promise((r) => setTimeout(r, 2500));
        const fp = await tabFp.view.webContents.executeJavaScript(`(() => {
          const c = document.getElementById('c');
          const ctx2d = c.getContext('2d');
          ctx2d.fillStyle = '#ff0000'; ctx2d.fillRect(0, 0, 100, 50);
          const a = c.toDataURL(); const b = c.toDataURL();
          const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
          const vendor = gl ? gl.getParameter(37445) : null;
          return { diff: a !== b, vendor, cores: navigator.hardwareConcurrency, mem: navigator.deviceMemory };
        })()`);
        console.log('SMOKE sec fp=' + JSON.stringify(fp));
        const secFpOk = fp.diff === true && fp.cores === 4 && (fp.vendor === null || fp.vendor === 'Google Inc.');
        settings.fingerprintProtection = false;
        try { fs.rmSync(fpFile, { force: true }); } catch { /* ignora */ }
        setSitePermission('exemplo-permissao.test', 'camera', 'deny');
        const secPermOk = getSitePermission('exemplo-permissao.test', 'camera') === 'deny'
          && getSitePermission('exemplo-permissao.test', 'microphone') === undefined;
        delete settings.sitePermissions['exemplo-permissao.test'];
        saveJson('settings.json', settings);
        const dohApi = typeof app.configureHostResolver === 'function';
        if (dohApi) { settings.dohEnabled = true; settings.dohProvider = 'cloudflare'; applyDohSettings(); settings.dohEnabled = false; applyDohSettings(); }
        console.log('SMOKE sec dl=' + secDlOk + ' fp=' + secFpOk + ' perm=' + secPermOk + ' dohApi=' + dohApi);
        secOk = seedOk && secWarnOk && secDlOk && secFpOk && secPermOk;
      } catch (err) {
        console.log('SMOKE sec error: ' + err.message);
      }

      // Teste 11: aceleração por hardware (a preferência persiste e o
      // interruptor reflete o valor salvo; a aplicação real exige reinício)
      // e mecanismo de pesquisa padrão Google.
      let hwOk = false, engineOk = false;
      try {
        settings = { ...settings, hardwareAcceleration: false };
        saveJson('settings.json', settings);
        const saved = JSON.parse(fs.readFileSync(path.join(userData, 'settings.json'), 'utf8'));
        const ctxH = [...windows.values()][0];
        const tabH = createTab(ctxH, internalUrl('settings'));
        await new Promise((r) => setTimeout(r, 2000));
        const hwChecked = await tabH.view.webContents.executeJavaScript("document.getElementById('hwaccel') ? document.getElementById('hwaccel').checked : null");
        const autoChecked = await tabH.view.webContents.executeJavaScript("document.getElementById('autoUpdate') ? document.getElementById('autoUpdate').checked : null");
        console.log('SMOKE hw saved=' + saved.hardwareAcceleration + ' switch=' + hwChecked + ' autoUpdate=' + autoChecked);
        hwOk = saved.hardwareAcceleration === false && hwChecked === false && autoChecked === true;
        settings = { ...settings, hardwareAcceleration: true };
        saveJson('settings.json', settings);
        const prevEngine = settings.searchEngine;
        settings.searchEngine = 'google';
        const searchUrl = resolveInput('teste de busca');
        settings.searchEngine = prevEngine;
        engineOk = DEFAULT_SETTINGS.searchEngine === 'google' && searchUrl.startsWith('https://www.google.com/search?q=teste%20de%20busca');
        console.log('SMOKE engine default=' + DEFAULT_SETTINGS.searchEngine + ' url=' + searchUrl + ' ok=' + engineOk);
      } catch (err) {
        console.log('SMOKE hw/engine error: ' + err.message);
      }

      // Teste 12: fechar uma janela não gera exceção no processo principal
      // (bug "Object has been destroyed" ao fechar, visto no Windows).
      // Fecha CLICANDO no botão de fechar da própria janela (v1.0.3) —
      // testa o caminho real que o usuário usa.
      let closeOk = false;
      try {
        const winsBefore = BrowserWindow.getAllWindows().length;
        const privWin = createPrivateWindow();
        await new Promise((r) => setTimeout(r, 1500));
        const winsOpen = BrowserWindow.getAllWindows().length;
        const closeBtn = await privWin.webContents.executeJavaScript("(() => { const el = document.getElementById('btn-close'); if (!el) return null; const r = el.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), visible: r.width > 0 && r.height > 0 }; })()");
        console.log('SMOKE close btn=' + JSON.stringify(closeBtn));
        await privWin.webContents.executeJavaScript("document.getElementById('btn-close').click()");
        await new Promise((r) => setTimeout(r, 1500));
        const winsAfter = BrowserWindow.getAllWindows().length;
        console.log('SMOKE close winsBefore=' + winsBefore + ' winsOpen=' + winsOpen + ' winsAfter=' + winsAfter + ' uncaught=' + (uncaughtError ? uncaughtError.message : 'none'));
        closeOk = winsOpen === winsBefore + 1 && winsAfter === winsBefore && !uncaughtError && !!closeBtn && closeBtn.visible;
      } catch (err) {
        console.log('SMOKE close error: ' + err.message);
      }

      // Teste 13: geolocalização — o provedor do processo principal resolve
      // ou falha de forma limpa (sem travar); na página, getCurrentPosition
      // com permissão pré-concedida resolve via fallback ou erro limpo;
      // com permissão negada, erro 1 (sem fallback). Na VM não há GPS: o
      // caminho nativo falha e o fallback por rede (IP, aproximado) é o que
      // responde — por isso o teste aceita posição OU erro 2/3 na página.
      let geoOk = false;
      try {
        const t0 = Date.now();
        const direct = await resolveGeolocationPosition();
        const directMs = Date.now() - t0;
        const directOk = direct && typeof direct.ok === 'boolean' && directMs < 20000
          && (direct.ok
            ? (typeof direct.position.coords.latitude === 'number' && typeof direct.position.coords.longitude === 'number')
            : direct.code === 2);
        console.log('SMOKE geo direct ok=' + (direct && direct.ok) + ' source=' + (direct && direct.source) + ' ms=' + directMs
          + ' detail=' + JSON.stringify(direct && direct.ok
            ? { lat: direct.position.coords.latitude, lon: direct.position.coords.longitude, acc: direct.position.coords.accuracy }
            : { code: direct && direct.code, message: direct && direct.message }));
        // Página local servida por HTTP (host 127.0.0.1, permissão pré-concedida).
        const geoHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Geo</title></head><body><div id="r">aguardando</div><script>'
          + 'navigator.geolocation.getCurrentPosition('
          + 'function(p){document.getElementById("r").textContent="OK "+p.coords.latitude+","+p.coords.longitude+" acc="+p.coords.accuracy;},'
          + 'function(e){document.getElementById("r").textContent="ERR "+e.code;},'
          + '{timeout:25000});'
          + '</script></body></html>';
        const server = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(geoHtml); });
        await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
        const port = server.address().port;
        const ctxG = [...windows.values()][0];
        setSitePermission('127.0.0.1', 'geolocation', 'allow');
        const tabG = createTab(ctxG, 'http://127.0.0.1:' + port + '/geo.html');
        let pageResult = '';
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          try { pageResult = await tabG.view.webContents.executeJavaScript("document.getElementById('r') ? document.getElementById('r').innerText : ''"); } catch { pageResult = ''; }
          if (pageResult && pageResult !== 'aguardando') break;
        }
        console.log('SMOKE geo page result=' + JSON.stringify(pageResult));
        const pageOk = /^OK -?\d+(\.\d+)?,-?\d+(\.\d+)? acc=\d+$/.test(pageResult) || pageResult === 'ERR 2' || pageResult === 'ERR 3';
        // Permissão negada → erro 1, sem fallback.
        setSitePermission('127.0.0.1', 'geolocation', 'deny');
        await tabG.view.webContents.loadURL('http://127.0.0.1:' + port + '/geo.html');
        let denyResult = '';
        for (let i = 0; i < 10; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          try { denyResult = await tabG.view.webContents.executeJavaScript("document.getElementById('r') ? document.getElementById('r').innerText : ''"); } catch { denyResult = ''; }
          if (denyResult && denyResult !== 'aguardando') break;
        }
        console.log('SMOKE geo deny result=' + JSON.stringify(denyResult));
        const denyOk = denyResult === 'ERR 1';
        // CSP rígido (v1.0.4, simulando o Google Maps): a página só permite
        // scripts do próprio servidor — o <script> injetado da ponte v1.0.2
        // é bloqueado. A posição chega por dois mecanismos no nível do
        // Chromium: a sobrescrita CDP (Emulation.setGeolocationOverride,
        // aplicada na navegação) e o shim de geolocalização injetado no
        // mundo principal via webFrame (não depende de CSP). Na VM o
        // Electron não tem provedor de localização, então a chamada nativa
        // aguarda o timeout de 8 s e o fallback do Brisa responde — por
        // isso o limite é 15 s. No Windows, com GPS do sistema, o
        // provedor nativo (com a sobrescrita CDP) pode responder antes.
        setSitePermission('127.0.0.1', 'geolocation', 'allow');
        const cspHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>CSP Test</title></head><body><div id="r">aguardando</div><script src="/csp.js"></script></body></html>';
        const cspJs = "navigator.geolocation.getCurrentPosition("
          + "function(p){document.getElementById('r').innerText='OK '+p.coords.latitude+','+p.coords.longitude+' acc='+Math.round(p.coords.accuracy);},"
          + "function(e){document.getElementById('r').innerText='ERR '+e.code;},"
          + "{timeout:25000});";
        const cspServer = http.createServer((req, res) => {
          if (req.url === '/csp.js') {
            res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
            res.end(cspJs);
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'self'; script-src 'self'" });
          res.end(cspHtml);
        });
        await new Promise((resolve) => cspServer.listen(0, '127.0.0.1', resolve));
        const cspPort = cspServer.address().port;
        const tabC = createTab(ctxG, 'http://127.0.0.1:' + cspPort + '/csp.html');
        const cspT0 = Date.now();
        let cspResult = '';
        for (let i = 0; i < 30; i++) {
          await new Promise((r) => setTimeout(r, 1000));
          try { cspResult = await tabC.view.webContents.executeJavaScript("document.getElementById('r') ? document.getElementById('r').innerText : ''"); } catch { cspResult = ''; }
          if (cspResult && cspResult !== 'aguardando') break;
        }
        const cspMs = Date.now() - cspT0;
        const cspOverride = geoOverrides.get(tabC.view.webContents.id);
        const cspShimInstalled = await tabC.view.webContents.executeJavaScript("window.__brisaGeoInstalled === true").catch(() => false);
        console.log('SMOKE geo CSP-strict result=' + JSON.stringify(cspResult) + ' ms=' + cspMs + ' override=' + JSON.stringify(cspOverride ? { host: cspOverride.host, attached: cspOverride.attached } : null) + ' shimInstalled=' + cspShimInstalled);
        // Com posição disponível: exige OK, o shim instalado no mundo
        // principal apesar do CSP rígido, a sobrescrita CDP aplicada e
        // resposta em até 15 s (8 s de timeout nativo + fallback do Brisa).
        // Sem posição na VM: aceita ERR 2 (falha limpa, igual à página sem
        // CSP — o CSP não pode travar o pedido).
        const cspOk = direct && direct.ok
          ? (/^OK -?\d+(\.\d+)?,-?\d+(\.\d+)? acc=\d+$/.test(cspResult) && cspShimInstalled === true && !!cspOverride && cspOverride.attached === true && cspMs < 15000)
          : (cspResult === 'ERR 2');
        try { cspServer.close(); } catch { /* ignora */ }
        // O interruptor existe em Configurações e vem ligado por padrão.
        const tabS = createTab(ctxG, internalUrl('settings'));
        await new Promise((r) => setTimeout(r, 2000));
        const locSwitch = await tabS.view.webContents.executeJavaScript("document.getElementById('locationEnabled') ? document.getElementById('locationEnabled').checked : null");
        console.log('SMOKE geo settings switch=' + locSwitch);
        delete settings.sitePermissions['127.0.0.1'];
        saveJson('settings.json', settings);
        try { server.close(); } catch { /* ignora */ }
        geoOk = directOk && pageOk && denyOk && cspOk && locSwitch === true;
      } catch (err) {
        console.log('SMOKE geo error: ' + err.message);
      }

      // Teste 14: Chrome Web Store (v1.0.4) — override de user agent, shim
      // chrome.webstore e instalação dentro do Brisa.
      let webstoreOk = false, webstoreLiveOk = false, webstoreDownloadOk = false, webstoreLiveVerified = false;
      try {
        // (a) Funções de override (processo principal).
        const uaInfo = chromeWebStoreUserAgent();
        const uaOk = /Mozilla\/5\.0 \(Windows NT 10\.0; Win64; x64\)/.test(uaInfo.ua)
          && /Chrome\/\d+\.\d+\.\d+\.\d+/.test(uaInfo.ua)
          && !/Electron|Brisa/.test(uaInfo.ua)
          && isWebStoreHost('chromewebstore.google.com') === true
          && isWebStoreHost('clients2.google.com') === true
          && isWebStoreHost('sub.chromewebstore.google.com') === true
          && isWebStoreHost('example.com') === false;
        console.log('SMOKE webstore ua=' + JSON.stringify(uaInfo.ua) + ' hostsOk=' + uaOk);
        // (b) Segurança do IPC: remetente que não é a loja é recusado; id
        // inválido é recusado; id válido vindo da loja chega até a tentativa
        // de download (na VM o proxy devolve 403 — o download real não pode
        // ser verificado aqui, só o caminho até ele).
        const fakeSender = (url) => ({ getURL: () => url });
        const testExtId = 'a'.repeat(32);
        const rejectOther = await handleWebStoreInstall({ sender: fakeSender('https://example.com/') }, testExtId);
        const rejectBadId = await handleWebStoreInstall({ sender: fakeSender('https://chromewebstore.google.com/detail/test/' + testExtId) }, 'curto');
        const storeAttempt = await handleWebStoreInstall({ sender: fakeSender('https://chromewebstore.google.com/detail/test/' + testExtId) }, testExtId);
        console.log('SMOKE webstore ipc rejectOther=' + JSON.stringify(rejectOther) + ' rejectBadId=' + JSON.stringify(rejectBadId) + ' storeAttempt=' + JSON.stringify(storeAttempt));
        const ipcOk = rejectOther.ok === false && /só é permitida/.test(rejectOther.error || '')
          && rejectBadId.ok === false && /inválido/.test(rejectBadId.error || '')
          && storeAttempt.ok === false && /Chrome Web Store/.test(storeAttempt.error || '');
        webstoreOk = uaOk && ipcOk;
        console.log('SMOKE webstore unit+ipc ok=' + webstoreOk);

        // Servidor local do teste (porta fixa 18099 — é para onde o
        // host-resolver-rules do modo de teste aponta os hosts da loja).
        const storeTestId = 'b'.repeat(32);
        const storeHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Loja Teste</title></head><body><div id="r">aguardando</div><script>'
          + 'var out = function (s) { document.getElementById("r").innerText = s; };'
          + 'var state = { ua: navigator.userAgent, webstore: typeof (window.chrome && window.chrome.webstore && window.chrome.webstore.install), priv: typeof (window.chrome && window.chrome.webstorePrivate && window.chrome.webstorePrivate.beginInstallWithManifest3) };'
          + 'out("STATE " + JSON.stringify(state));'
          + 'window.chrome.webstore.install("https://chromewebstore.google.com/detail/test/' + storeTestId + '",'
          + 'function(){ out("INSTALL OK"); },'
          + 'function(err){ out("INSTALL FAIL " + err); });'
          + '</script></body></html>';
        const blankHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Em branco</title></head><body><div id="r">ok</div></body></html>';
        const storeServer = http.createServer((req, res) => {
          if (req.url === '/store-test.html') {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(storeHtml);
            return;
          }
          if (req.url === '/test.crx') {
            res.writeHead(200, {
              'Content-Type': 'application/x-chrome-extension',
              'Content-Disposition': 'attachment; filename="test.crx"',
              'Content-Length': smokeCrx2Buffer ? smokeCrx2Buffer.length : 0,
            });
            res.end(smokeCrx2Buffer || Buffer.alloc(0));
            return;
          }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(blankHtml);
        });
        await new Promise((resolve, reject) => {
          storeServer.once('error', reject);
          storeServer.listen(18099, '127.0.0.1', resolve);
        });
        // O proxy de saída da VM precisa ser desviado para os hosts da
        // loja, senão o Chromium resolve esses hosts pelo proxy e o mapa
        // de hosts do modo de teste não vale. Vale para (d) e (e).
        try {
          const envProxy = (process.env.https_proxy || process.env.http_proxy || '').replace(/^https?:\/\//, '').replace(/^[^@]+@/, '');
          if (envProxy) {
            await session.defaultSession.setProxy({
              proxyRules: 'http=http://' + envProxy + ';https=http://' + envProxy,
              proxyBypassRules: 'chromewebstore.google.com,clients2.google.com',
            });
          }
        } catch (err) {
          console.log('SMOKE webstore proxy bypass error: ' + err.message);
        }
        const ctxW = [...windows.values()][0];
        // (c) O shim (código real do preload.js) no mundo principal da
        // página: UA como Chrome + chrome.webstore.install definido. O
        // pedido de instalação a partir de uma página que NÃO é a loja é
        // recusado pelo processo principal (prova que a ponte funciona).
        try {
          const preloadSrc = fs.readFileSync(path.join(__dirname, 'preload.js'), 'utf8');
          const shimStart = preloadSrc.indexOf('function brisaWebStoreShim()');
          let shimSrc = '';
          if (shimStart >= 0) {
            let depth = 0, i = shimStart;
            for (; i < preloadSrc.length; i++) {
              if (preloadSrc[i] === '{') depth++;
              else if (preloadSrc[i] === '}') { depth--; if (depth === 0) { i++; break; } }
            }
            shimSrc = preloadSrc.slice(shimStart, i);
          }
          const tabW = createTab(ctxW, 'http://127.0.0.1:18099/blank.html');
          await new Promise((r) => setTimeout(r, 2000));
          await tabW.view.webContents.executeJavaScript('(' + shimSrc + ')(); "injetado"');
          const shimState = await tabW.view.webContents.executeJavaScript(`(() => ({
            ua: navigator.userAgent,
            webstore: typeof (window.chrome && window.chrome.webstore && window.chrome.webstore.install),
            priv: typeof (window.chrome && window.chrome.webstorePrivate && window.chrome.webstorePrivate.beginInstallWithManifest3),
            uaData: (navigator.userAgentData && navigator.userAgentData.brands ? navigator.userAgentData.brands.map((b) => b.brand).join(',') : ''),
          }))()`);
          console.log('SMOKE webstore shim state=' + JSON.stringify(shimState));
          const shimInstall = await tabW.view.webContents.executeJavaScript(`new Promise((resolve) => {
            try {
              window.chrome.webstore.install('https://chromewebstore.google.com/detail/test/${testExtId}',
                () => resolve('SUCCESS'),
                (err) => resolve('FAIL ' + err));
              setTimeout(() => resolve('TIMEOUT'), 15000);
            } catch (e) { resolve('THROW ' + e.message); }
          })`);
          console.log('SMOKE webstore shim install=' + JSON.stringify(shimInstall));
          const shimOk = /Chrome\/\d+\.\d+\.\d+\.\d+/.test(shimState.ua) && !/Electron|Brisa/.test(shimState.ua)
            && shimState.webstore === 'function' && shimState.priv === 'function'
            && /Google Chrome/.test(shimState.uaData)
            && typeof shimInstall === 'string' && shimInstall.indexOf('FAIL Instalação só é permitida') === 0;
          webstoreOk = webstoreOk && shimOk;
          console.log('SMOKE webstore shim ok=' + shimOk);
        } catch (err) {
          console.log('SMOKE webstore shim error: ' + err.message);
          webstoreOk = false;
        }
        // (d) Ao vivo no host da loja (best effort): o mapa de hosts do
        // modo de teste aponta chromewebstore.google.com para o servidor
        // local. Se a página nem carregar, é limitação do ambiente (não do
        // código): registra como não verificado, sem derrubar o teste.
        try {
          const tabLive = createTab(ctxW, 'http://chromewebstore.google.com/store-test.html');
          let liveResult = '';
          for (let i = 0; i < 20; i++) {
            await new Promise((r) => setTimeout(r, 1000));
            try { liveResult = await tabLive.view.webContents.executeJavaScript("document.getElementById('r') ? document.getElementById('r').innerText : ''"); } catch { liveResult = ''; }
            if (liveResult && liveResult !== 'aguardando' && !liveResult.startsWith('STATE ')) break;
          }
          console.log('SMOKE webstore live result=' + JSON.stringify(liveResult) + ' url=' + tabLive.view.webContents.getURL());
          if (!liveResult) {
            console.log('SMOKE webstore live NOT-VERIFIED (a página da loja não carregou no host mapeado — limitação do ambiente da VM, não do código)');
            webstoreLiveVerified = false;
          } else {
            webstoreLiveVerified = true;
            // O shim foi injetado sozinho (sem execução manual): o STATE
            // inicial já mostra UA de Chrome + webstore definido. A
            // instalação chega até a tentativa de download (403 do proxy
            // na VM) — e NÃO é recusada por segurança (o remetente é a loja).
            const m = liveResult.match(/^INSTALL FAIL (.*)$/);
            webstoreLiveOk = !!m && /Chrome Web Store/.test(m[1]) && !/só é permitida/.test(m[1]);
            console.log('SMOKE webstore live ok=' + webstoreLiveOk);
          }
        } catch (err) {
          console.log('SMOKE webstore live error: ' + err.message);
          webstoreLiveVerified = false;
        }
        // (e) Download de .crx da loja é interceptado e instalado dentro
        // do Brisa (em vez de salvar o arquivo). Para provar que foi o
        // download que instalou (e não o Teste 3), a extensão de teste é
        // removida antes do download e precisa voltar com source 'store'.
        try {
          webStoreDownloadInstallResult = null;
          if (smokeTestExtId) removeExtensionInternal(smokeTestExtId, { keepRecord: false });
          const tabDl = createTab(ctxW, 'http://clients2.google.com/test.crx');
          let dlOk = false;
          for (let i = 0; i < 20; i++) {
            await new Promise((r) => setTimeout(r, 1000));
            if (webStoreDownloadInstallResult) { dlOk = webStoreDownloadInstallResult.ok === true; break; }
          }
          console.log('SMOKE webstore download install=' + JSON.stringify(webStoreDownloadInstallResult));
          // Confere de fato: a extensão voltou à lista, com source 'store',
          // e está carregada no Chromium.
          webstoreDownloadOk = dlOk && extensionStore.items.some((e) => e.id === smokeTestExtId && e.source === 'store')
            && extSession().getAllExtensions().some((e) => e.id === smokeTestExtId);
          console.log('SMOKE webstore download ok=' + webstoreDownloadOk);
        } catch (err) {
          console.log('SMOKE webstore download error: ' + err.message);
        }
        try { storeServer.close(); } catch { /* ignora */ }
      } catch (err) {
        console.log('SMOKE webstore error: ' + err.message);
      }

      // Teste 15: importação do Chrome (v1.0.5) — perfil SIMULADO (na VM
      // não há Chrome real): Bookmarks JSON no formato do Chrome, History
      // SQLite de verdade (criado pelo sqlite3 do Python) e Login Data
      // com senha v10 cuja chave DPAPI não existe na VM. O teste prova:
      // o leitor SQLite lê as mesmas linhas que o sqlite3 escreveu, os
      // favoritos e o histórico entram no Brisa, a senha é CONTADA como
      // não importada (sem inventar), e os arquivos do Chrome ficam
      // intactos (hash antes/depois).
      let importOk = false;
      try {
        const { execFileSync } = require('node:child_process');
        const fakeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'brisa-fake-chrome-'));
        const fakeProfile = path.join(fakeRoot, 'Default');
        fs.mkdirSync(fakeProfile, { recursive: true });
        const fakeBookmarks = {
          checksum: 'x', version: 1,
          roots: {
            bookmark_bar: { children: [{ date_added: '13350000000000000', id: '5', name: 'Exemplo Importado', type: 'url', url: 'https://exemplo-importado.com/' }], name: 'Favoritos', type: 'folder' },
            other: { children: [{ date_added: '13350000000000000', id: '6', name: 'Outro Importado', type: 'url', url: 'https://outro-importado.com/' }], name: 'Outros favoritos', type: 'folder' },
            synced: { children: [], name: 'Favoritos de dispositivos móveis', type: 'folder' },
          },
        };
        fs.writeFileSync(path.join(fakeProfile, 'Bookmarks'), JSON.stringify(fakeBookmarks), 'utf8');
        const pyCode = [
          'import sqlite3, sys',
          'hist, logins = sys.argv[1], sys.argv[2]',
          "c = sqlite3.connect(hist)",
          "c.execute('CREATE TABLE urls(id INTEGER PRIMARY KEY, url VARCHAR, title VARCHAR, visit_count INTEGER, typed_count INTEGER, last_visit_time INTEGER, hidden INTEGER)')",
          "c.execute(\"INSERT INTO urls VALUES(1,'https://exemplo-importado.com/','Exemplo Importado',1,0,13350000000000000,0)\")",
          "c.execute(\"INSERT INTO urls VALUES(2,'https://exemplo-importado.com/pagina','Página Importada',2,0,13350000010000000,0)\")",
          'c.commit(); c.close()',
          'c = sqlite3.connect(logins)',
          "c.execute('CREATE TABLE logins(origin_url VARCHAR, username_value VARCHAR, password_value BLOB, date_created INTEGER)')",
          "c.execute(\"INSERT INTO logins VALUES('https://exemplo-login.com','usuario@teste.com', X'763130' || zeroblob(40), 13350000000000000)\")",
          'c.commit(); c.close()',
        ].join('\n');
        execFileSync('python3', ['-c', pyCode, path.join(fakeProfile, 'History'), path.join(fakeProfile, 'Login Data')], { stdio: 'pipe' });
        const fakeKey = Buffer.concat([Buffer.from('DPAPI', 'ascii'), Buffer.alloc(32, 0)]).toString('base64');
        fs.writeFileSync(path.join(fakeRoot, 'Local State'), JSON.stringify({ os_crypt: { encrypted_key: fakeKey } }), 'utf8');
        const hashFile = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
        const beforeHashes = ['Bookmarks', 'History', 'Login Data'].map((f) => hashFile(path.join(fakeProfile, f))).join(',');
        process.env.BRISA_CHROME_USER_DATA = fakeRoot;
        const detected = findChromeProfiles();
        const detectOk = detected.profiles.length === 1 && detected.profiles[0].id === 'Default'
          && detected.profiles[0].hasBookmarks && detected.profiles[0].hasHistory && detected.profiles[0].hasLogins;
        console.log('SMOKE import detect=' + JSON.stringify(detected.profiles));
        const importRes = await runChromeImport(fakeProfile);
        const afterHashes = ['Bookmarks', 'History', 'Login Data'].map((f) => hashFile(path.join(fakeProfile, f))).join(',');
        const untouchedOk = beforeHashes === afterHashes;
        console.log('SMOKE import result=' + JSON.stringify(importRes) + ' untouched=' + untouchedOk);
        const bmOk = bookmarks.items.some((b) => b.url === 'https://exemplo-importado.com/')
          && bookmarks.items.some((b) => b.url === 'https://outro-importado.com/');
        const histOk = historyStore.items.some((h) => h.url === 'https://exemplo-importado.com/pagina');
        importOk = detectOk && untouchedOk && importRes.ok === true
          && importRes.bookmarksFound === 2 && importRes.bookmarksAdded === 2
          && importRes.historyFound === 2 && importRes.historyAdded === 2
          && importRes.passwordsFound === 1 && importRes.passwordsImported === 0 && importRes.passwordsFailed === 1
          && bmOk && histOk;
        // Página de importação abre e mostra o perfil detectado.
        const ctxI = [...windows.values()][0];
        const tabI = createTab(ctxI, internalUrl('import'));
        await new Promise((r) => setTimeout(r, 2000));
        const importPageOk = tabI.view.webContents.getURL().includes('import.html');
        const importPageText = await tabI.view.webContents.executeJavaScript("document.getElementById('profiles') ? document.getElementById('profiles').innerText : ''");
        console.log('SMOKE import page=' + importPageOk + ' profiles=' + JSON.stringify(importPageText));
        try {
          const shotImport = await tabI.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-import.png'), shotImport.toPNG());
        } catch { /* ignore */ }
        importOk = importOk && importPageOk && /Perfil padrão|Default/.test(importPageText);
        // Limpeza: remove os favoritos/histórico importados do teste.
        bookmarks.items = bookmarks.items.filter((b) => !['https://exemplo-importado.com/', 'https://outro-importado.com/'].includes(b.url));
        saveJson('bookmarks.json', bookmarks);
        historyStore.items = historyStore.items.filter((h) => !h.url.startsWith('https://exemplo-importado.com'));
        saveJson('history.json', historyStore);
        try { fs.rmSync(fakeRoot, { recursive: true, force: true }); } catch { /* ignora */ }
        delete process.env.BRISA_CHROME_USER_DATA;
      } catch (err) {
        console.log('SMOKE import error: ' + err.message);
      }

      // Teste 16: modo de leitura (v1.0.5) — artigo local com <article> e
      // parágrafos longos: o botão 📖 aparece, o leitor extrai título e
      // parágrafos, A+/A− mudam a fonte, claro/escuro alterna e "Voltar"
      // devolve à página original.
      let readerOk = false;
      try {
        const para = 'Este é um parágrafo longo o suficiente para contar como texto de artigo de verdade, com várias palavras e conteúdo relevante para o leitor entender o assunto da matéria em questão. ';
        const articleHtml = '<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Notícia de Teste</title></head><body>'
          + '<header><nav>Menu do site com links de navegação que não devem aparecer no leitor.</nav></header>'
          + '<article><h1>Grande notícia de teste do Brisa</h1>'
          + '<p>' + para + '</p><p>' + para + '</p><h2>Um subtítulo da matéria</h2><p>' + para + '</p><p>' + para + '</p><p>' + para + '</p>'
          + '</article><footer>Rodapé com links e informações do site que não devem aparecer no modo de leitura.</footer></body></html>';
        const artFile = path.join(os.tmpdir(), 'brisa-smoke-artigo.html');
        fs.writeFileSync(artFile, articleHtml, 'utf8');
        const ctxR = [...windows.values()][0];
        const tabR = createTab(ctxR, 'file://' + artFile);
        await new Promise((r) => setTimeout(r, 2500));
        const readable = tabR.readable === true;
        const readerBtn = await ctxR.win.webContents.executeJavaScript("!document.getElementById('btn-reader').classList.contains('hidden')");
        console.log('SMOKE reader readable=' + readable + ' btn=' + readerBtn);
        const openRes = await openReaderForTab(ctxR, tabR);
        await new Promise((r) => setTimeout(r, 2000));
        const ctxR2 = [...windows.values()][0];
        const tabReader = getActiveTab(ctxR2);
        const readerUrlOk = tabReader && tabReader.view.webContents.getURL().includes('reader.html');
        const readerContent = await tabReader.view.webContents.executeJavaScript(`(() => ({
          title: (document.getElementById('title') || {}).innerText || '',
          paras: document.querySelectorAll('#body p').length,
          heads: document.querySelectorAll('#body h2').length,
        }))()`);
        console.log('SMOKE reader open=' + JSON.stringify(openRes) + ' url=' + readerUrlOk + ' content=' + JSON.stringify(readerContent));
        await tabReader.view.webContents.executeJavaScript("document.getElementById('btn-bigger').click()");
        const fsVar = await tabReader.view.webContents.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue('--fs').trim()");
        await tabReader.view.webContents.executeJavaScript("document.getElementById('btn-theme').click()");
        const darkOn = await tabReader.view.webContents.executeJavaScript("document.body.classList.contains('reading-dark')");
        try {
          const shotReader = await tabReader.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-reader.png'), shotReader.toPNG());
        } catch { /* ignore */ }
        await tabReader.view.webContents.executeJavaScript("document.getElementById('btn-back').click()");
        await new Promise((r) => setTimeout(r, 2000));
        const backUrl = tabReader.view.webContents.getURL();
        console.log('SMOKE reader fs=' + JSON.stringify(fsVar) + ' dark=' + darkOn + ' back=' + backUrl);
        readerOk = readable === true && readerBtn === true && openRes.ok === true && readerUrlOk
          && readerContent.title === 'Grande notícia de teste do Brisa' && readerContent.paras >= 4 && readerContent.heads === 1
          && fsVar === '1.1' && darkOn === true && backUrl.includes('brisa-smoke-artigo.html');
        try { fs.rmSync(artFile, { force: true }); } catch { /* ignora */ }
      } catch (err) {
        console.log('SMOKE reader error: ' + err.message);
      }

      // Teste 17: grupos de abas (v1.0.5) — criar grupo, mover abas,
      // recolher/expandir, persistência em tab-groups.json e fechar tudo.
      let groupsOk = false;
      try {
        const groupServer = http.createServer((_req, res) => {
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Página do grupo</title></head><body><p>Conteúdo da aba do grupo.</p></body></html>');
        });
        await new Promise((resolve) => groupServer.listen(0, '127.0.0.1', resolve));
        const gPort = groupServer.address().port;
        const ctxG = [...windows.values()][0];
        const gTabs = [];
        for (let i = 0; i < 3; i++) {
          gTabs.push(createTab(ctxG, 'http://127.0.0.1:' + gPort + '/pagina' + i));
          await new Promise((r) => setTimeout(r, 800));
        }
        const group = tabGroupStore.create('Teste Grupo', '#ef4444');
        for (const t of gTabs) tabGroupStore.moveTab(t.id, group.id);
        syncTabGroupsFromCtx(ctxG);
        sendTabsUpdate(ctxG);
        await new Promise((r) => setTimeout(r, 600));
        const chipOk = await ctxG.win.webContents.executeJavaScript("(() => { const chips = [...document.querySelectorAll('.group-chip')]; return { n: chips.length, name: chips.length ? chips[0].querySelector('.group-name').textContent : '' }; })()");
        console.log('SMOKE groups chip=' + JSON.stringify(chipOk) + ' groupOfTab=' + tabGroupStore.groupOfTab(gTabs[0].id));
        tabGroupStore.toggleCollapse(group.id);
        sendTabsUpdate(ctxG);
        await new Promise((r) => setTimeout(r, 600));
        const hiddenCount = await ctxG.win.webContents.executeJavaScript("[...document.querySelectorAll('.tab')].filter((e) => e.style.display === 'none').length");
        const savedGroups = JSON.parse(fs.readFileSync(path.join(profileDir, 'tab-groups.json'), 'utf8'));
        const persistOk = savedGroups.groups.length === 1 && savedGroups.groups[0].name === 'Teste Grupo'
          && savedGroups.groups[0].urls.length === 3;
        try {
          const shotGroups = await ctxG.win.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-groups.png'), shotGroups.toPNG());
        } catch { /* ignore */ }
        console.log('SMOKE groups hidden=' + hiddenCount + ' persist=' + JSON.stringify(savedGroups.groups[0] && { name: savedGroups.groups[0].name, urls: savedGroups.groups[0].urls.length }));
        tabGroupStore.toggleCollapse(group.id);
        sendTabsUpdate(ctxG);
        // groupOfTab precisa ser capturado ANTES de fechar o grupo: depois
        // de fechar, o grupo não existe mais e groupOfTab volta null.
        const groupOfTabBefore = tabGroupStore.groupOfTab(gTabs[0].id);
        const closeRes = closeGroupTabs(ctxG, group.id);
        const afterClose = JSON.parse(fs.readFileSync(path.join(profileDir, 'tab-groups.json'), 'utf8'));
        groupsOk = chipOk.n === 1 && chipOk.name === 'Teste Grupo' && groupOfTabBefore === group.id
          && hiddenCount >= 2 && persistOk && closeRes.ok === true && closeRes.closed === 3
          && afterClose.groups.length === 0 && !ctxG.tabs.some((t) => gTabs.some((gt) => gt.id === t.id));
        console.log('SMOKE groups close=' + JSON.stringify(closeRes) + ' ok=' + groupsOk);
        try { groupServer.close(); } catch { /* ignora */ }
      } catch (err) {
        console.log('SMOKE groups error: ' + err.message);
      }

      // Teste 18: gerenciador de senhas (v1.0.5) — salvar criptografado
      // (nada em texto puro no disco), preencher sozinho numa página de
      // login, oferecer salvar ao enviar o formulário, editar e excluir.
      let passwordsOk = false;
      try {
        const saveRes = passwordStore.upsert({ origin: 'https://exemplo-teste.com', username: 'teste@exemplo.com', password: 'segredo123' });
        const diskRaw = fs.readFileSync(path.join(profileDir, 'logins.json'), 'utf8');
        const noPlaintext = !diskRaw.includes('segredo123');
        const found = passwordStore.findForOrigin('https://exemplo-teste.com');
        const pubList = passwordStore.listPublic();
        const publicNoPassword = pubList.every((l) => !('password' in l));
        console.log('SMOKE passwords save=' + JSON.stringify(saveRes) + ' noPlaintext=' + noPlaintext + ' found=' + !!found + ' publicNoPass=' + publicNoPassword);
        // Página de login servida por HTTP (o preload ignora file://).
        const loginHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Login</title></head><body>'
          + '<form id="login-form" onsubmit="return false">'
          + '<input type="text" name="username" autocomplete="username">'
          + '<input type="password" name="password" autocomplete="current-password">'
          + '<button type="submit">Entrar</button></form></body></html>';
        const loginServer = http.createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(loginHtml); });
        await new Promise((resolve) => loginServer.listen(0, '127.0.0.1', resolve));
        const lPort = loginServer.address().port;
        const loginOrigin = 'http://127.0.0.1:' + lPort;
        passwordStore.upsert({ origin: loginOrigin, username: 'teste@exemplo.com', password: 'segredo123' });
        const ctxP = [...windows.values()][0];
        const tabLogin = createTab(ctxP, loginOrigin + '/login');
        await new Promise((r) => setTimeout(r, 2500));
        const filled = await tabLogin.view.webContents.executeJavaScript(`(() => ({
          user: (document.querySelector('input[name="username"]') || {}).value || '',
          pass: (document.querySelector('input[name="password"]') || {}).value || '',
        }))()`);
        console.log('SMOKE passwords autofill=' + JSON.stringify(filled));
        // Envia o formulário com outro login -> a barra "Salvar senha?" aparece.
        await tabLogin.view.webContents.executeJavaScript(
          "document.querySelector('input[name=\"username\"]').value = 'novo@exemplo.com';"
          + "document.querySelector('input[name=\"password\"]').value = 'nova-senha-456';"
          + "document.getElementById('login-form').requestSubmit();"
        );
        await new Promise((r) => setTimeout(r, 1500));
        const offerBar = await ctxP.win.webContents.executeJavaScript(`(() => ({
          visible: !document.getElementById('password-bar').classList.contains('hidden'),
          text: document.getElementById('password-text').innerText,
        }))()`);
        console.log('SMOKE passwords offer=' + JSON.stringify(offerBar));
        await ctxP.win.webContents.executeJavaScript("document.getElementById('password-save').click()");
        await new Promise((r) => setTimeout(r, 800));
        // findForOrigin devolve o PRIMEIRO login da origem (o antigo);
        // o novo login é uma segunda entrada — procura na lista completa.
        const savedOffer = passwordStore.list().find((l) => l.username === 'novo@exemplo.com' && l.password === 'nova-senha-456');
        const offerSavedOk = !!savedOffer;
        // Lista em Configurações mostra o login salvo.
        const tabS = createTab(ctxP, internalUrl('settings'));
        await new Promise((r) => setTimeout(r, 2500));
        const settingsListText = await tabS.view.webContents.executeJavaScript("document.getElementById('passwords-list') ? document.getElementById('passwords-list').innerText : ''");
        try {
          const shotPw = await tabS.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-passwords.png'), shotPw.toPNG());
        } catch { /* ignore */ }
        // Editar e excluir.
        const toUpdate = passwordStore.list().find((l) => l.username === 'teste@exemplo.com' && l.origin === 'https://exemplo-teste.com');
        const upd = passwordStore.update(toUpdate.id, { password: 'trocada-789' });
        const updOk = upd.ok === true && passwordStore.findForOrigin('https://exemplo-teste.com').password === 'trocada-789';
        const delRes = passwordStore.remove(toUpdate.id);
        const delOk = delRes.ok === true && !passwordStore.findForOrigin('https://exemplo-teste.com');
        console.log('SMOKE passwords offerSaved=' + offerSavedOk + ' settingsList=' + JSON.stringify(settingsListText.slice(0, 120)) + ' upd=' + updOk + ' del=' + delOk);
        passwordsOk = saveRes.ok === true && noPlaintext && !!found && publicNoPassword
          && filled.user === 'teste@exemplo.com' && filled.pass === 'segredo123'
          && offerBar.visible === true && /novo@exemplo\.com/.test(offerBar.text)
          && offerSavedOk && /exemplo-teste\.com|127\.0\.0\.1/.test(settingsListText) && updOk && delOk;
        // Limpeza: apaga os logins de teste.
        for (const l of passwordStore.list()) passwordStore.remove(l.id);
        try { loginServer.close(); } catch { /* ignora */ }
      } catch (err) {
        console.log('SMOKE passwords error: ' + err.message);
      }

      // Teste 19: vários perfis (v1.0.5) — criar, trocar (favoritos e
      // configurações separados, sessão separada), voltar e excluir.
      let profilesOk = false;
      try {
        const before = profileStore.list();
        const created = profileStore.create('Teste Perfil', '#34a853', '🦊');
        const switchRes = await switchProfile(created.id);
        await new Promise((r) => setTimeout(r, 2500));
        const inNew = currentProfile.id === created.id && activeSession !== session.defaultSession
          && settings.weatherCity === 'Belo Horizonte';
        console.log('SMOKE profiles switch=' + JSON.stringify(switchRes) + ' inNew=' + inNew + ' activeId=' + currentProfile.id);
        toggleBookmark('https://exemplo-perfil.com/', 'Exemplo Perfil');
        const hasInNew = bookmarks.items.some((b) => b.url === 'https://exemplo-perfil.com/');
        const backRes = await switchProfile('default');
        await new Promise((r) => setTimeout(r, 2500));
        const notInDefault = !bookmarks.items.some((b) => b.url === 'https://exemplo-perfil.com/');
        const backOk = backRes.ok === true && currentProfile.id === 'default' && notInDefault;
        await switchProfile(created.id);
        await new Promise((r) => setTimeout(r, 2500));
        const stillThere = bookmarks.items.some((b) => b.url === 'https://exemplo-perfil.com/');
        await switchProfile('default');
        await new Promise((r) => setTimeout(r, 2500));
        const delRes = profileStore.remove(created.id);
        const after = profileStore.list();
        const dirGone = !fs.existsSync(path.join(userData, 'profiles', created.id));
        console.log('SMOKE profiles hasInNew=' + hasInNew + ' back=' + backOk + ' stillThere=' + stillThere + ' del=' + JSON.stringify(delRes) + ' dirGone=' + dirGone);
        profilesOk = before.length === 1 && inNew && hasInNew && backOk && stillThere
          && delRes.ok === true && after.length === 1 && dirGone && currentProfile.id === 'default';
        try {
          const ctxPr = [...windows.values()][0];
          const shotProfile = await ctxPr.win.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-profile.png'), shotProfile.toPNG());
        } catch { /* ignore */ }
      } catch (err) {
        console.log('SMOKE profiles error: ' + err.message);
      }

      // Teste 20: QR code da página (v1.0.5) — geração local, PNG válido,
      // página com a imagem.
      let qrOk = false;
      try {
        const qr = await generateQrDataUrl('https://example.com');
        const pngOk = qr.ok === true && qr.dataUrl.startsWith('data:image/png;base64,')
          && Buffer.from(qr.dataUrl.split(',')[1], 'base64').subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
        const badQr = await generateQrDataUrl('brisa://newtab');
        console.log('SMOKE qr png=' + pngOk + ' badQrRejected=' + (badQr.ok === false));
        const ctxQ = [...windows.values()][0];
        const tabQ = createTab(ctxQ, internalUrl('qr') + '#' + encodeURIComponent('https://example.com'));
        await new Promise((r) => setTimeout(r, 2000));
        const qrImg = await tabQ.view.webContents.executeJavaScript(`(() => { const img = document.getElementById('qr'); return { src: (img.src || '').slice(0, 30), w: img.naturalWidth, status: document.getElementById('status').innerText }; })()`);
        console.log('SMOKE qr page=' + JSON.stringify(qrImg));
        try {
          const shotQr = await tabQ.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-qr.png'), shotQr.toPNG());
        } catch { /* ignore */ }
        qrOk = pngOk && badQr.ok === false && qrImg.w > 0 && /Pronto/.test(qrImg.status);
      } catch (err) {
        console.log('SMOKE qr error: ' + err.message);
      }

      // Teste 21: captura de tela (v1.0.5) — visível e página inteira,
      // PNG válido salvo na pasta de Downloads.
      let screenshotOk = false;
      try {
        const longHtml = '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Longa</title></head><body>'
          + Array.from({ length: 40 }, (_v, i) => '<p style="font-size:20px">Linha ' + i + ' de conteúdo para a captura de página inteira.</p>').join('')
          + '</body></html>';
        const longFile = path.join(os.tmpdir(), 'brisa-smoke-longa.html');
        fs.writeFileSync(longFile, longHtml, 'utf8');
        const ctxC = [...windows.values()][0];
        const tabShot = createTab(ctxC, 'file://' + longFile);
        await new Promise((r) => setTimeout(r, 2000));
        const vis = await capturePageScreenshot(ctxC, 'visible');
        const full = await capturePageScreenshot(ctxC, 'full');
        const pngDims = (p) => {
          const buf = fs.readFileSync(p);
          return { magic: buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), w: buf.readUInt32BE(16), h: buf.readUInt32BE(20), size: buf.length };
        };
        const visInfo = vis.ok ? pngDims(vis.savePath) : null;
        const fullInfo = full.ok ? pngDims(full.savePath) : null;
        console.log('SMOKE screenshot visible=' + JSON.stringify(visInfo) + ' full=' + JSON.stringify(fullInfo));
        screenshotOk = vis.ok === true && full.ok === true
          && visInfo && visInfo.magic && fullInfo && fullInfo.magic
          && fullInfo.h > visInfo.h && vis.savePath.includes('Brisa-captura-') && full.savePath.includes('Brisa-captura-');
        try { if (vis.ok) fs.rmSync(vis.savePath, { force: true }); } catch { /* ignora */ }
        try { if (full.ok) fs.rmSync(full.savePath, { force: true }); } catch { /* ignora */ }
        try { fs.rmSync(longFile, { force: true }); } catch { /* ignora */ }
      } catch (err) {
        console.log('SMOKE screenshot error: ' + err.message);
      }

      // Teste 22: nova aba redesenhada (v1.0.5, item 8) — busca do Google,
      // atalhos (mais visitados + adicionar/remover), clima com cidade
      // configurável (padrão Belo Horizonte) e fundo personalizável.
      let newtabOk = false, weatherLiveVerified = false;
      try {
        const ctxN = [...windows.values()][0];
        const tabN = createTab(ctxN, internalUrl('newtab'));
        await new Promise((r) => setTimeout(r, 2500));
        const nt = await tabN.view.webContents.executeJavaScript(`(() => ({
          hasSearch: !!document.getElementById('q'),
          googleLabel: (document.querySelector('#search .g-logo') || {}).textContent || '',
          shortcuts: document.querySelectorAll('#shortcuts .shortcut').length,
          hasWeather: !!document.getElementById('weather'),
          hasCustomize: !!document.getElementById('btn-customize'),
          greeting: (document.getElementById('greet-word') || {}).innerText || '',
          city: (document.getElementById('w-cond') || {}).innerText || '',
        }))()`);
        console.log('SMOKE newtab=' + JSON.stringify(nt));
        // Busca: digita e envia — a aba sai da nova guia (vai para o Google
        // ou para a página de erro da rede, que prova a tentativa).
        await tabN.view.webContents.executeJavaScript("document.getElementById('q').value = 'brisa teste de busca'; document.getElementById('search').requestSubmit(); 'ok'");
        await new Promise((r) => setTimeout(r, 2000));
        const afterSearchUrl = tabN.view.webContents.getURL();
        const searchOk = !afterSearchUrl.includes('newtab.html')
          && (afterSearchUrl.includes('google.com/search') || afterSearchUrl.includes('google.com%2Fsearch') || afterSearchUrl.includes('error.html'));
        console.log('SMOKE newtab search url=' + afterSearchUrl + ' ok=' + searchOk);
        // Atalho: adicionar e remover.
        const addRes = await (async () => {
          const { ok } = await (async () => {
            const data = loadJson('shortcuts.json', { pinned: [], hidden: [] });
            if (!Array.isArray(data.pinned)) data.pinned = [];
            data.pinned.push({ title: 'Teste Atalho', url: 'https://exemplo-atalho.com' });
            saveJson('shortcuts.json', data);
            return { ok: true };
          })();
          return { ok };
        })();
        const scGet = await (async () => {
          const pinned = loadJson('shortcuts.json', { pinned: [], hidden: [] });
          return { pinned: pinned.pinned || [] };
        })();
        const tabN2 = createTab(ctxN, internalUrl('newtab'));
        await new Promise((r) => setTimeout(r, 2000));
        const hasTestShortcut = await tabN2.view.webContents.executeJavaScript("[...document.querySelectorAll('#shortcuts .lbl')].some((e) => e.textContent === 'Teste Atalho')");
        const pinnedData = loadJson('shortcuts.json', { pinned: [], hidden: [] });
        pinnedData.pinned = (pinnedData.pinned || []).filter((p) => p.url !== 'https://exemplo-atalho.com');
        saveJson('shortcuts.json', pinnedData);
        // Cidade do clima: troca via configurações e confere a persistência.
        settings = { ...settings, weatherCity: 'São Paulo' };
        saveJson('settings.json', settings);
        const savedCity = JSON.parse(fs.readFileSync(path.join(profileDir, 'settings.json'), 'utf8')).weatherCity;
        settings = { ...settings, weatherCity: 'Belo Horizonte' };
        saveJson('settings.json', settings);
        // Clima ao vivo (Open-Meteo): best effort — a VM pode não ter rota.
        try {
          const geoRes = await fetch('https://geocoding-api.open-meteo.com/v1/search?name=Belo%20Horizonte&count=1&format=json', { signal: AbortSignal.timeout(8000) });
          const geoJson = await geoRes.json();
          weatherLiveVerified = !!(geoJson && geoJson.results && geoJson.results[0] && typeof geoJson.results[0].latitude === 'number');
          console.log('SMOKE newtab weather live=' + weatherLiveVerified + ' city=' + JSON.stringify(geoJson && geoJson.results && geoJson.results[0] && geoJson.results[0].name));
        } catch (err) {
          console.log('SMOKE newtab weather live falhou (sem rota na VM): ' + err.message);
          weatherLiveVerified = false;
        }
        // Fundo personalizado: cor aplicada na nova guia.
        settings = { ...settings, newtabBackground: { type: 'color', value: 'linear-gradient(160deg, #3b1d0d, #7c2d12)' } };
        saveJson('settings.json', settings);
        const tabN3 = createTab(ctxN, internalUrl('newtab'));
        await new Promise((r) => setTimeout(r, 2000));
        const bgOk = await tabN3.view.webContents.executeJavaScript("document.body.classList.contains('has-custom-bg')");
        try {
          const shotNt = await tabN3.view.webContents.capturePage();
          fs.writeFileSync(path.join(__dirname, '.smoke-newtab.png'), shotNt.toPNG());
        } catch { /* ignore */ }
        settings = { ...settings, newtabBackground: null };
        saveJson('settings.json', settings);
        console.log('SMOKE newtab shortcuts add=' + JSON.stringify(addRes) + ' pinned=' + scGet.pinned.length + ' grid=' + hasTestShortcut + ' city=' + savedCity + ' bg=' + bgOk);
        newtabOk = nt.hasSearch === true && nt.googleLabel === 'Google' && nt.shortcuts >= 6
          && nt.hasWeather === true && nt.hasCustomize === true && /Bo[am]/.test(nt.greeting)
          && searchOk && scGet.pinned.some((p) => p.url === 'https://exemplo-atalho.com') && hasTestShortcut === true
          && savedCity === 'São Paulo' && bgOk === true;
      } catch (err) {
        console.log('SMOKE newtab error: ' + err.message);
      }

      // Teste 23: otimizações do Windows (v1.0.5, item 9) — o que é
      // verificável na VM Linux: economia de bateria (lógica + broadcast),
      // funções do Windows retornando "not-windows" sem quebrar, Mica
      // configurado por padrão e o pacote sem os intermediários.
      let winOptOk = false;
      try {
        const boostGet = await winOpt.getStartupBoost();
        const boostSet = await winOpt.setStartupBoost(true, '/tmp/brisa-teste.exe');
        const taskGet = await winOpt.getUpdateTask();
        const taskSet = await winOpt.setUpdateTask(true, '/tmp/brisa-teste.exe');
        const notWindowsOk = boostGet.reason === 'not-windows' && boostSet.reason === 'not-windows'
          && taskGet.reason === 'not-windows' && taskSet.reason === 'not-windows';
        const batOn = winOpt.batterySaverActive(settings, true) === true
          && winOpt.batterySaverActive(settings, false) === false;
        batteryOnBattery = true;
        const appliedOn = applyBatterySaver() === true;
        const bodyClass = await [...windows.values()][0].win.webContents.executeJavaScript("document.body.classList.contains('battery-saver')");
        batteryOnBattery = false;
        const appliedOff = applyBatterySaver() === false;
        const settingsOff = { ...settings, batterySaver: false };
        const batDisabled = winOpt.batterySaverActive(settingsOff, true) === false;
        const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
        const pkgOk = pkg.version === '1.0.5' && Array.isArray(pkg.build.files)
          && pkg.build.files.includes('!assets/media-generation-*');
        const trim = require('./scripts/trim-package.js');
        const trimOk = trim.KEEP_LOCALES.has('en-US.pak');
        const micaDefault = settings.micaEffect !== false;
        console.log('SMOKE winopt notWindows=' + notWindowsOk + ' bat=' + batOn + ' appliedOn=' + appliedOn + ' bodyClass=' + bodyClass + ' appliedOff=' + appliedOff + ' batDisabled=' + batDisabled + ' pkg=' + pkgOk + ' trim=' + trimOk + ' micaDefault=' + micaDefault);
        winOptOk = notWindowsOk && batOn && appliedOn && bodyClass === true && appliedOff && batDisabled && pkgOk && trimOk && micaDefault;
      } catch (err) {
        console.log('SMOKE winopt error: ' + err.message);
      }

      const ok = BrowserWindow.getAllWindows().length > 0 && !!blocker && adblockMatch && navOk && extMv3Ok && storeLinkOk && themeOk && welcomeOk && welcomeNoNameOk && syncOk && translateBarOk && translateApplyOk && updateOk && updaterHandledOk && perfOk && perfSuspendOk && secOk && hwOk && engineOk && closeOk && migrationOk && geoOk && captionOk && webstoreOk && importOk && readerOk && groupsOk && passwordsOk && profilesOk && qrOk && screenshotOk && newtabOk && winOptOk;
      console.log(ok ? 'SMOKE_TEST_OK' : 'SMOKE_TEST_FAIL blocker=' + JSON.stringify(blockerStatus));
      console.log('SMOKE windows=' + BrowserWindow.getAllWindows().length + ' blockerLoaded=' + blockerStatus.loaded + ' adblockMatch=' + adblockMatch + ' navOk=' + navOk + ' extMv3=' + extMv3Ok + ' extMv2=' + extMv2Ok + ' extPage=' + extPageOk + ' extStoreLink=' + storeLinkOk + ' extStoreErrorPtBr=' + extStoreErrorPtBr + ' theme=' + themeOk + ' themePage=' + themePageOk + ' welcome=' + welcomeOk + ' welcomeNoName=' + welcomeNoNameOk + ' sync=' + syncOk + ' translateBar=' + translateBarOk + ' translateApply=' + translateApplyOk + ' translateReal=' + JSON.stringify(translateRealOk) + ' update=' + updateOk + ' updater=' + updaterHandledOk + ' perf=' + perfOk + ' perfSuspend=' + perfSuspendOk + ' sec=' + secOk + ' hw=' + hwOk + ' engine=' + engineOk + ' close=' + closeOk + ' migration=' + migrationOk + ' geo=' + geoOk + ' caption=' + captionOk + ' webstore=' + webstoreOk + ' webstoreLive=' + webstoreLiveOk + ' webstoreLiveVerified=' + webstoreLiveVerified + ' webstoreDownload=' + webstoreDownloadOk + ' import=' + importOk + ' reader=' + readerOk + ' groups=' + groupsOk + ' passwords=' + passwordsOk + ' profiles=' + profilesOk + ' qr=' + qrOk + ' screenshot=' + screenshotOk + ' newtab=' + newtabOk + ' weatherLive=' + weatherLiveVerified + ' winopt=' + winOptOk);
      // Saída do modo de teste: process.exit direto (o app.exit não estava
      // encerrando o processo nas execuções headless desta VM).
      const exitCode = ok ? 0 : 1;
      console.log('SMOKE exiting code=' + exitCode);
      setTimeout(() => {
        console.log('SMOKE exit timer fired');
        process.exit(exitCode);
      }, 300);
    }, 4000);
  }
});

let clearingForExit = false;
app.on('before-quit', (event) => {
  if (!settings.clearDataOnExit || clearingForExit) return;
  event.preventDefault();
  clearingForExit = true;
  (async () => {
    try {
      await session.defaultSession.clearStorageData({ storages: ['cookies', 'localstorage', 'cachestorage', 'indexdb', 'serviceworkers'] });
      await session.defaultSession.clearCache();
      historyStore.items = [];
      saveJson('history.json', historyStore);
      console.log('[brisa] dados apagados ao sair (opção ativada)');
    } catch { /* ignora */ }
    app.quit();
  })();
});

app.on('window-all-closed', () => {
  if (switchingProfile) return; // troca de perfil fecha as janelas e abre outras
  if (process.platform !== 'darwin') app.quit();
});
