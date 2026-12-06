/**
 * Brisa — Prévia de segurança do link + resolvedor de link encurtado
 * (v1.0.6, lotes 8 e 9).
 *
 * Ao passar o mouse num link, o Brisa mostra a URL de destino + o selo
 * de segurança (anti-phishing/malware já existente, com cache).
 * Quando o destino é um encurtador conhecido (bit.ly e afins), o Brisa
 * resolve o destino real seguindo os redirecionamentos (HEAD/GET sem
 * baixar o corpo, no máximo 5 redirecionamentos, timeout de 8 s) e
 * mostra a URL final + o selo do destino final. Se não der para
 * resolver, mostra "destino não verificado" — nunca inventa o destino.
 */
'use strict';

const SHORTENER_HOSTS = new Set([
  'bit.ly', 'tinyurl.com', 'goo.gl', 't.co', 'ow.ly', 'is.gd', 'buff.ly',
  'cutt.ly', 'shorte.st', 'adf.ly', 'bit.do', 'mcaf.ee', 'su.pr', 'bc.vc',
  'tiny.cc', 'rb.gy', 'shorturl.at', 'encurtador.com.br', 'bitly.is',
]);

function isShortener(url) {
  try {
    const host = new URL(String(url)).hostname.toLowerCase().replace(/^www\./, '');
    return SHORTENER_HOSTS.has(host);
  } catch { return false; }
}

// Segue redirecionamentos sem baixar o corpo. Retorna { finalUrl, hops }
// ou { error } quando não dá para resolver.
async function resolveShortUrl(url, fetchImpl) {
  const impl = fetchImpl || fetch;
  let current = String(url);
  const hops = [];
  for (let i = 0; i < 5; i++) {
    let res;
    try {
      res = await impl(current, {
        method: 'GET',
        redirect: 'manual',
        headers: { 'User-Agent': 'Mozilla/5.0 (Brisa)', Range: 'bytes=0-0' },
        signal: AbortSignal.timeout(8000),
      });
    } catch (err) {
      return { ok: false, error: 'Não foi possível resolver: ' + (err.message || err) };
    }
    const loc = res.headers && typeof res.headers.get === 'function' ? res.headers.get('location') : null;
    if (res.status >= 300 && res.status < 400 && loc) {
      try {
        current = new URL(loc, current).toString();
      } catch {
        return { ok: false, error: 'Redirecionamento inválido.' };
      }
      hops.push(current);
      continue;
    }
    return { ok: true, finalUrl: current, hops, status: res.status };
  }
  return { ok: false, error: 'Muitos redirecionamentos (limite de 5).' };
}

module.exports = { SHORTENER_HOSTS, isShortener, resolveShortUrl };
