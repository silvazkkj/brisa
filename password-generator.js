/**
 * Brisa — Gerador de senha forte (v1.0.6, lote 4).
 *
 * Gera senhas com crypto.randomInt (aleatoriedade criptográfica, sem
 * Math.random). Tamanho configurável (8–64), com letras, números e
 * símbolos. A senha gerada pode ser salva no gerenciador de senhas
 * (passwords.js) quando o usuário aceita — nunca é enviada para lugar
 * nenhum.
 */
'use strict';

const crypto = require('node:crypto');

const LOWER = 'abcdefghjkmnpqrstuvwxyz'; // sem l (confunde com 1)
const UPPER = 'ABCDEFGHJKMNPQRSTUVWXYZ'; // sem I, O
const DIGITS = '23456789'; // sem 0, 1
const SYMBOLS = '!@#$%&*?+-_=~';

function generatePassword(options) {
  const opts = {
    length: 16,
    lowercase: true,
    uppercase: true,
    numbers: true,
    symbols: true,
    ...(options || {}),
  };
  const length = Math.max(8, Math.min(64, parseInt(opts.length, 10) || 16));
  let pool = '';
  const required = [];
  if (opts.lowercase) { pool += LOWER; required.push(LOWER); }
  if (opts.uppercase) { pool += UPPER; required.push(UPPER); }
  if (opts.numbers) { pool += DIGITS; required.push(DIGITS); }
  if (opts.symbols) { pool += SYMBOLS; required.push(SYMBOLS); }
  if (!pool) { pool = LOWER + UPPER + DIGITS; required.push(LOWER, UPPER, DIGITS); }
  const chars = [];
  // Garante pelo menos um caractere de cada grupo escolhido.
  for (const group of required) chars.push(group[crypto.randomInt(group.length)]);
  while (chars.length < length) chars.push(pool[crypto.randomInt(pool.length)]);
  // Embaralha (Fisher–Yates com randomInt).
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    const tmp = chars[i]; chars[i] = chars[j]; chars[j] = tmp;
  }
  const password = chars.join('');
  const entropy = Math.round(length * Math.log2(pool.length));
  return { password, entropy, strength: entropy < 50 ? 'fraca' : entropy < 80 ? 'boa' : 'forte' };
}

module.exports = { generatePassword };
