/**
 * Brisa — Comparador de preços e cupons (v1.0.6, lote 3).
 *
 * Na Shopee, no Mercado Livre e na Amazon (quando a página é de produto),
 * mostra se o preço está bom e encontra cupons disponíveis.
 *
 * HONESTIDADE: sem fonte pública de histórico de preços, o Brisa NÃO
 * inventa "preço histórico" nem cupom. O que ele mostra:
 *  - o preço atual lido da página do produto;
 *  - o histórico LOCAL: preços que o próprio Brisa já viu neste produto
 *    (guardado em price-history.json) — "menor preço já visto por você";
 *  - cupons encontrados NA PRÓPRIA PÁGINA (textos "cupom", "% OFF", "R$
 *    OFF" visíveis no DOM);
 *  - comparação entre anúncios similares SÓ quando a página de busca
 *    lista outros preços (o Brisa lê os preços visíveis na busca).
 * Fontes: a própria página do produto + o histórico local do usuário.
 * Nada é enviado para servidor nenhum.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const SHOPS = [
  { id: 'shopee', hosts: ['shopee.com.br'], name: 'Shopee' },
  { id: 'mercadolivre', hosts: ['mercadolivre.com.br', 'mercado-livre.com.br'], name: 'Mercado Livre' },
  { id: 'amazon', hosts: ['amazon.com.br'], name: 'Amazon' },
];

function detectShop(url) {
  if (!url) return null;
  let host = '';
  try { host = new URL(url).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; }
  for (const shop of SHOPS) {
    if (shop.hosts.some((h) => host === h || host.endsWith('.' + h))) return shop;
  }
  return null;
}
function isProductUrl(url) {
  if (!url) return false;
  if (/shopee\.com\.br\/.*-i\.\d+\.\d+/.test(url)) return true;
  if (/mercadolivre\.com\.br\/.*\/_JM#/.test(url) || /\/MLB-\d+/.test(url)) return true;
  if (/amazon\.com\.br\/.*\/dp\/[A-Z0-9]{10}/.test(url)) return true;
  return false;
}

// Extrai preço de um texto ("R$ 1.299,90" -> 1299.9). null se não achar.
function parsePrice(text) {
  if (!text) return null;
  const m = String(text).replace(/\u00a0/g, ' ').match(/R\$\s*([\d.]+,\d{2})/);
  if (!m) return null;
  const v = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

class PriceHistory {
  constructor(dir) {
    this.file = path.join(dir, 'price-history.json');
    this._cache = null;
  }
  _load() {
    if (this._cache) return this._cache;
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this._cache = Array.isArray(raw) ? raw : [];
    } catch { this._cache = []; }
    return this._cache;
  }
  _save() {
    try { fs.writeFileSync(this.file, JSON.stringify(this._cache, null, 2), 'utf8'); } catch { /* ignora */ }
  }
  record(url, title, price) {
    if (!url || price == null) return null;
    const items = this._load();
    items.push({ url, title: title || url, price, at: new Date().toISOString() });
    // Guarda no máximo 200 registros de preço por produto.
    const mine = items.filter((i) => i.url === url);
    if (mine.length > 200) {
      const drop = mine.length - 200;
      let n = 0;
      this._cache = items.filter((i) => {
        if (i.url === url && n < drop) { n++; return false; }
        return true;
      });
    }
    this._save();
    return this.statsFor(url);
  }
  statsFor(url) {
    const mine = this._load().filter((i) => i.url === url);
    if (!mine.length) return { count: 0, lowest: null, highest: null, last: null };
    const prices = mine.map((i) => i.price);
    return {
      count: mine.length,
      lowest: Math.min(...prices),
      highest: Math.max(...prices),
      last: mine[mine.length - 1],
      firstSeen: mine[0].at,
    };
  }
}

// Função que roda na página (mundo principal, via runInPage): lê o preço
// do produto e os cupons visíveis na página.
function brisaPriceScan() {
  try {
    var text = document.body ? document.body.innerText || '' : '';
    var price = null;
    var m = text.match(/R\$\s*([\d.]+,\d{2})/);
    if (m) price = parseFloat(m[1].replace(/\./g, '').replace(',', '.'));
    var title = '';
    var og = document.querySelector('meta[property="og:title"]');
    if (og) title = og.getAttribute('content') || '';
    if (!title) title = document.title || '';
    // Cupons visíveis na página: elementos com "cupom" + desconto.
    var coupons = [];
    var els = document.querySelectorAll('[class*="coupon" i], [class*="cupom" i], [id*="coupon" i], [id*="cupom" i]');
    var seen = {};
    function scanText(t) {
      if (!t) return;
      var low = t.toLowerCase();
      if (low.indexOf('cupom') === -1 && low.indexOf('coupon') === -1) return;
      var clean = t.replace(/\s+/g, ' ').trim().slice(0, 120);
      if (clean.length < 4 || seen[clean]) return;
      seen[clean] = true;
      coupons.push(clean);
    }
    for (var i = 0; i < els.length; i++) scanText(els[i].innerText || els[i].textContent || '');
    // Varre textos curtos da página que mencionem cupom + valor.
    if (coupons.length === 0) {
      var spans = document.querySelectorAll('span, div, p, b, strong');
      for (var j = 0; j < spans.length && coupons.length < 5; j++) {
        var t = spans[j].innerText || '';
        if (t.length > 140) continue;
        var l = t.toLowerCase();
        if ((l.indexOf('cupom') !== -1 || l.indexOf('% off') !== -1) && /(\d+\s*%|\br\$\s*\d+)/.test(l)) scanText(t);
      }
    }
    return { price: price, title: title, coupons: coupons.slice(0, 5) };
  } catch (e) { return { price: null, title: '', coupons: [] }; }
}

module.exports = { SHOPS, detectShop, isProductUrl, parsePrice, PriceHistory, brisaPriceScan };
