/**
 * Brisa — Verificador de senhas vazadas (v1.0.6, lote 1).
 *
 * Usa a API de k-anonymity do Have I Been Pwned:
 *   GET https://api.pwnedpasswords.com/range/<primeiros 5 caracteres do SHA-1>
 * Só os 5 primeiros caracteres do hash saem do aparelho; a senha NUNCA é
 * enviada, e nem o hash completo. A resposta traz os sufixos de hash e a
 * contagem de aparições — a comparação é feita localmente.
 *
 * Verificação em segundo plano (o chamador itera as senhas sem travar a
 * interface); resultado por senha (vezes que apareceu em vazamentos, ou
 * "não encontrada"). Se a rede bloquear a API, o erro é reportado por
 * senha e nada é inventado.
 */
'use strict';

const crypto = require('node:crypto');

const HIBP_RANGE_URL = 'https://api.pwnedpasswords.com/range/';

function sha1Hex(password) {
  return crypto.createHash('sha1').update(String(password), 'utf8').digest('hex').toUpperCase();
}

async function checkPassword(password, fetchImpl) {
  const impl = fetchImpl || fetch;
  const hash = sha1Hex(password);
  const prefix = hash.slice(0, 5);
  const suffix = hash.slice(5);
  const res = await impl(HIBP_RANGE_URL + prefix, {
    headers: { 'User-Agent': 'Brisa Password Checker', 'Add-Padding': 'true' },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error('A API do Have I Been Pwned respondeu ' + res.status + '.');
  const text = await res.text();
  for (const line of text.split('\n')) {
    const [hashSuffix, count] = line.trim().split(':');
    if (hashSuffix && hashSuffix.toUpperCase() === suffix) {
      return { pwned: true, count: parseInt(count, 10) || 0, prefix };
    }
  }
  return { pwned: false, count: 0, prefix };
}

// Verifica uma lista de logins ({id, origin, username, password}) com
// pausa entre chamadas (a API pede no máximo 1 req/1,5 s por IP sem chave;
// aqui usamos 300 ms entre senhas e o chamador mostra o progresso).
// onProgress({done, total, current}) é chamado a cada senha.
async function checkLogins(logins, fetchImpl, onProgress) {
  const results = [];
  const list = Array.isArray(logins) ? logins : [];
  for (let i = 0; i < list.length; i++) {
    const login = list[i];
    if (onProgress) { try { onProgress({ done: i, total: list.length, current: login.origin }); } catch { /* ignora */ } }
    try {
      const r = await checkPassword(login.password, fetchImpl);
      results.push({ id: login.id, origin: login.origin, username: login.username, ...r });
    } catch (err) {
      results.push({ id: login.id, origin: login.origin, username: login.username, error: String(err.message || err) });
    }
    if (i < list.length - 1) await new Promise((r) => setTimeout(r, 300));
  }
  if (onProgress) { try { onProgress({ done: list.length, total: list.length, current: null }); } catch { /* ignora */ } }
  return results;
}

module.exports = { checkPassword, checkLogins, sha1Hex, HIBP_RANGE_URL };
