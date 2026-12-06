/**
 * Brisa — Calculadora e conversor na barra de endereço (v1.0.6, lote 5).
 *
 * Avaliador de expressões SEGURO (tokenizer + shunting-yard — nunca usa
 * eval/Function). Conversão de moeda: dólar via API pública do Banco
 * Central (mesma do lote 2, série PTAX 10813), com cache no processo
 * principal; euro (série 21619) quando a fonte responder. Outras moedas:
 * "não suportado" em vez de inventar cotação. Conversão de medidas é
 * local, sem rede (km/milha, kg/libra, °C/°F, m/pé, L/galão).
 */
'use strict';

// --- Avaliador de expressões (sem eval) --------------------------------------
function tokenize(expr) {
  const tokens = [];
  const s = String(expr).replace(/,/g, '.').replace(/x/gi, '*').replace(/÷/g, '/').replace(/−/g, '-');
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }
    if (/[0-9.]/.test(ch)) {
      let num = '';
      while (i < s.length && /[0-9.]/.test(s[i])) num += s[i++];
      const v = parseFloat(num);
      if (!Number.isFinite(v)) throw new Error('Número inválido.');
      tokens.push({ type: 'num', value: v });
      continue;
    }
    if ('+-*/%^()'.includes(ch)) { tokens.push({ type: 'op', value: ch }); i++; continue; }
    throw new Error('Caractere inválido: ' + ch);
  }
  return tokens;
}
const PRECEDENCE = { '+': 1, '-': 1, '*': 2, '/': 2, '%': 2, '^': 3 };
function evalMath(expr) {
  const tokens = tokenize(expr);
  if (!tokens.length) throw new Error('Expressão vazia.');
  // Shunting-yard -> RPN -> avaliação.
  const out = [];
  const ops = [];
  let prev = null;
  for (const t of tokens) {
    if (t.type === 'num') { out.push(t); prev = t; continue; }
    const op = t.value;
    if (op === '(') { ops.push(op); prev = t; continue; }
    if (op === ')') {
      while (ops.length && ops[ops.length - 1] !== '(') out.push({ type: 'op', value: ops.pop() });
      if (!ops.length) throw new Error('Parênteses desequilibrados.');
      ops.pop();
      prev = t;
      continue;
    }
    // Menos unário: "-5" ou "(-5" ou "2*-3".
    if (op === '-' && (!prev || (prev.type === 'op' && prev.value !== ')'))) {
      out.push({ type: 'num', value: 0 });
    }
    while (ops.length && ops[ops.length - 1] !== '('
      && PRECEDENCE[ops[ops.length - 1]] >= PRECEDENCE[op]) {
      out.push({ type: 'op', value: ops.pop() });
    }
    ops.push(op);
    prev = t;
  }
  while (ops.length) {
    const op = ops.pop();
    if (op === '(') throw new Error('Parênteses desequilibrados.');
    out.push({ type: 'op', value: op });
  }
  const stack = [];
  for (const t of out) {
    if (t.type === 'num') { stack.push(t.value); continue; }
    const b = stack.pop();
    const a = stack.pop();
    if (a === undefined || b === undefined) throw new Error('Expressão incompleta.');
    let r;
    if (t.value === '+') r = a + b;
    else if (t.value === '-') r = a - b;
    else if (t.value === '*') r = a * b;
    else if (t.value === '/') { if (b === 0) throw new Error('Divisão por zero.'); r = a / b; }
    else if (t.value === '%') r = a % b;
    else if (t.value === '^') r = Math.pow(a, b);
    if (!Number.isFinite(r)) throw new Error('Resultado inválido.');
    stack.push(r);
  }
  if (stack.length !== 1) throw new Error('Expressão inválida.');
  return stack[0];
}
function looksLikeMath(text) {
  const t = String(text || '').trim();
  if (!/^[0-9.,\s+\-*/%^()x÷−]+$/.test(t)) return false;
  if (!/\d/.test(t)) return false;
  if (!/[+\-*/%^x÷]/.test(t)) return false;
  return true;
}

// --- Conversões ----------------------------------------------------------------
const UNITS = {
  // [unidade] -> { nome, paraBase, deBase } (base = SI)
  km: { name: 'quilômetros', toBase: (v) => v * 1000, fromBase: (v) => v / 1000 },
  milha: { name: 'milhas', toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344 },
  milhas: { name: 'milhas', toBase: (v) => v * 1609.344, fromBase: (v) => v / 1609.344 },
  m: { name: 'metros', toBase: (v) => v, fromBase: (v) => v },
  metro: { name: 'metros', toBase: (v) => v, fromBase: (v) => v },
  metros: { name: 'metros', toBase: (v) => v, fromBase: (v) => v },
  pe: { name: 'pés', toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048 },
  pes: { name: 'pés', toBase: (v) => v * 0.3048, fromBase: (v) => v / 0.3048 },
  kg: { name: 'quilos', toBase: (v) => v, fromBase: (v) => v },
  quilo: { name: 'quilos', toBase: (v) => v, fromBase: (v) => v },
  quilos: { name: 'quilos', toBase: (v) => v, fromBase: (v) => v },
  libra: { name: 'libras', toBase: (v) => v * 0.45359237, fromBase: (v) => v / 0.45359237 },
  libras: { name: 'libras', toBase: (v) => v * 0.45359237, fromBase: (v) => v / 0.45359237 },
  l: { name: 'litros', toBase: (v) => v, fromBase: (v) => v },
  litro: { name: 'litros', toBase: (v) => v, fromBase: (v) => v },
  litros: { name: 'litros', toBase: (v) => v, fromBase: (v) => v },
  galao: { name: 'galões', toBase: (v) => v * 3.78541, fromBase: (v) => v / 3.78541 },
  c: { name: '°C', toBase: (v) => v, fromBase: (v) => v, temp: true },
  f: { name: '°F', toBase: (v) => (v - 32) * 5 / 9, fromBase: (v) => v * 9 / 5 + 32, temp: true },
};
const UNIT_ALIASES = { mi: 'milha', ft: 'pe', feet: 'pe', lb: 'libra', lbs: 'libra', gal: 'galao', celsius: 'c', fahrenheit: 'f', cm: 'm' };
function normUnit(u) {
  const low = String(u || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return UNITS[low] ? low : (UNIT_ALIASES[low] || null);
}

const CURRENCIES = {
  dolar: { code: 'USD', name: 'dólares', bcbSeries: 10813 },
  dolares: { code: 'USD', name: 'dólares', bcbSeries: 10813 },
  usd: { code: 'USD', name: 'dólares', bcbSeries: 10813 },
  'us$': { code: 'USD', name: 'dólares', bcbSeries: 10813 },
  euro: { code: 'EUR', name: 'euros', bcbSeries: 21619 },
  euros: { code: 'EUR', name: 'euros', bcbSeries: 21619 },
  eur: { code: 'EUR', name: 'euros', bcbSeries: 21619 },
  real: { code: 'BRL', name: 'reais', bcbSeries: null },
  reais: { code: 'BRL', name: 'reais', bcbSeries: null },
  brl: { code: 'BRL', name: 'reais', bcbSeries: null },
  'r$': { code: 'BRL', name: 'reais', bcbSeries: null },
};
function normCurrency(c) {
  const low = String(c || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  return CURRENCIES[low] || null;
}

// "100 dólares em reais" | "10 km em milhas" | "100 c em f"
function parseConversion(text) {
  const t = String(text || '').trim();
  const m = /^([\d.,]+)\s+(.+?)\s+em\s+(.+?)\s*$/.exec(t);
  if (!m) return null;
  const value = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const from = m[2].trim();
  const to = m[3].trim();
  const fromCur = normCurrency(from);
  const toCur = normCurrency(to);
  if (fromCur && toCur) return { kind: 'currency', value, from: fromCur, to: toCur };
  const fromUnit = normUnit(from);
  const toUnit = normUnit(to);
  if (fromUnit && toUnit) {
    // Temperatura só converte entre C e F; o resto precisa da mesma dimensão.
    const tempFrom = !!UNITS[fromUnit].temp;
    const tempTo = !!UNITS[toUnit].temp;
    if (tempFrom !== tempTo) return { kind: 'unsupported', reason: 'Conversão entre ' + from + ' e ' + to + ' não é suportada.' };
    if (!tempFrom) {
      const dims = { km: 'len', milha: 'len', milhas: 'len', m: 'len', metro: 'len', metros: 'len', pe: 'len', pes: 'len', kg: 'mass', quilo: 'mass', quilos: 'mass', libra: 'mass', libras: 'mass', l: 'vol', litro: 'vol', litros: 'vol', galao: 'vol' };
      if (dims[fromUnit] !== dims[toUnit]) return { kind: 'unsupported', reason: 'Conversão entre ' + from + ' e ' + to + ' não é suportada.' };
    }
    return { kind: 'unit', value, from: fromUnit, to: toUnit };
  }
  return { kind: 'unsupported', reason: 'Não sei converter "' + from + '" para "' + to + '". Suportado: dólar/euro ↔ real, km/milha, kg/libra, °C/°F, L/galão.' };
}
function convertUnit(parsed) {
  const base = UNITS[parsed.from].toBase(parsed.value);
  return UNITS[parsed.to].fromBase(base);
}
// Moeda: rates = { USD: 5.42, EUR: 5.91 } (valor em BRL). Retorna null se faltar a taxa.
function convertCurrency(parsed, rates) {
  const r = rates || {};
  const fromRate = parsed.from.code === 'BRL' ? 1 : r[parsed.from.code];
  const toRate = parsed.to.code === 'BRL' ? 1 : r[parsed.to.code];
  if (!fromRate || !toRate) return null;
  return (parsed.value * fromRate) / toRate;
}

function formatNumber(v) {
  if (!Number.isFinite(v)) return '—';
  return Number(v.toFixed(6)).toLocaleString('pt-BR', { maximumFractionDigits: 6 });
}

module.exports = {
  evalMath, looksLikeMath, parseConversion, convertUnit, convertCurrency,
  formatNumber, normUnit, normCurrency,
};
