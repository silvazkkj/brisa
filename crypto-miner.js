/**
 * Brisa — Bloqueador de mineração de cripto (v1.0.6, lote 6).
 *
 * Impede sites de usarem o aparelho para minerar criptomoeda escondido:
 *  1. Lista de bloqueio de domínios/scripts conhecidos de mineração
 *     (Coinhive e derivados, baseada nas listas públicas minerBlock /
 *     noCoin — nomes de domínio, não código copiado): qualquer requisição
 *     para esses hosts é cancelada no onBeforeRequest.
 *  2. Monitoramento de CPU por aba: se uma aba ficar com CPU muito alta
 *     por tempo prolongado sem motivo (vídeo em reprodução não conta),
 *     o Brisa avisa na interface para o usuário fechar ou suspender a aba.
 *
 * Limite honesto: mineração embutida no próprio JavaScript do site (sem
 * buscar script externo) não é detectável por lista de domínios — aí só
 * o alerta de CPU ajuda.
 */
'use strict';

// Domínios/padrões conhecidos de mineração em navegador (listas públicas
// minerBlock/noCoin — só os nomes de host, para bloqueio por URL).
const MINER_HOSTS = [
  'coinhive.com', 'coin-hive.com', 'cnhv.co', 'coinimp.com', 'cryptoloot.pro',
  'crypto-loot.com', 'coinerra.com', 'minero.cc', 'webminepool.com',
  'webminerpool.com', 'coinmine.com', 'cryptonight', 'mineralt.io',
  'authedmine.com', 'jsecoin.com', '2giga.link', 'papoto.com',
  'monerominer.rocks', 'crypto-mine', 'mining', 'miner.', 'xmrig',
  'coinhive.min.js', 'coin-hive.min.js', 'crypta.js', 'miner.js',
];
const MINER_SUBSTRINGS = [
  'coinhive', 'coin-hive', 'cryptoloot', 'crypto-loot', 'coinimp',
  'webminepool', 'authedmine', 'jsecoin', 'cryptonight', 'xmrig',
  'monero-miner', 'browser-mine', 'miner.js', 'crypta.js',
];

function isMinerUrl(url) {
  if (!url) return false;
  const low = String(url).toLowerCase();
  try {
    const host = new URL(low).hostname;
    for (const h of MINER_HOSTS) {
      if (host === h || host.endsWith('.' + h)) return true;
    }
  } catch { /* URL inválida: cai para substring */ }
  for (const s of MINER_SUBSTRINGS) {
    if (low.includes(s)) return true;
  }
  return false;
}

// Alerta de CPU: uma aba é suspeita se passar de 75% de CPU por mais de
// 15 s seguidos sem estar reproduzindo mídia (o monitor em main.js usa
// app.getAppMetrics e alimenta esta função).
function cpuAlertCheck(samples) {
  // samples: [{ cpu, audible, at }] — últimos 15 s da aba.
  if (!Array.isArray(samples) || samples.length < 5) return false;
  const recent = samples.slice(-5);
  const high = recent.filter((s) => (s.cpu || 0) > 75 && !s.audible);
  return high.length >= 4;
}

module.exports = { MINER_HOSTS, MINER_SUBSTRINGS, isMinerUrl, cpuAlertCheck };
