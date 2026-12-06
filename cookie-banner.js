/**
 * Brisa — Bloqueador de banner de cookies (v1.0.6, lote 2).
 *
 * Dispensa automaticamente os avisos de "aceita cookies?": tenta clicar
 * em "Recusar/Rejeitar" (nunca em "Aceitar tudo" — o Brisa não aceita
 * cookies pelo usuário) e, quando não há botão de recusa visível, esconde
 * o banner. Roda no mundo principal da página (preload, via
 * webFrame.executeJavaScriptInIsolatedWorld(0)), com MutationObserver
 * para banners que surgem depois do carregamento.
 *
 * Limite honesto: banners com botões de recusa escondidos atrás de
 * "Configurar/Preferências" ou em shadow DOM fechado podem não ser
 * dispensados — nesses casos o banner é escondido (display:none) quando
 * identificado, mas o consentimento não é registrado; o site pode mostrar
 * o aviso de novo na próxima visita.
 */
'use strict';

// Seletores comuns de banners de consentimento (id/classe/rótulo).
const COOKIE_SELECTORS = [
  '#onetrust-consent-sdk', '#onetrust-banner-sdk', '.ot-sdk-container',
  '#cookie-banner', '#cookie-consent', '#cookie-notice', '#cookies-banner',
  '[id*="cookie-banner" i]', '[id*="cookie-consent" i]', '[id*="cookie-notice" i]',
  '[class*="cookie-banner" i]', '[class*="cookie-consent" i]', '[class*="cookie-notice" i]',
  '[class*="cookiebar" i]', '[id*="cookiebar" i]',
  '[aria-label*="cookie" i]', '[role="dialog"][aria-label*="privacidade" i]',
  '.cc-window', '#cc-window', '.gdpr-banner', '[id*="gdpr" i]',
  '.fc-consent-root', '#qc-cmp2-container', '.didomi-popup',
];
// Textos de botões de RECUSA (nunca de aceite).
const REJECT_TEXTS = [
  'recusar', 'rejeitar', 'recusar tudo', 'rejeitar tudo', 'recusar todos',
  'negar', 'não aceitar', 'nao aceitar', 'apenas necessários', 'só necessários',
  'so necessarios', 'somente necessários', 'somente necessarios',
  'reject', 'reject all', 'decline', 'deny', 'only necessary', 'necessary only',
  'refuser', 'tout refuser', 'rechazar', 'rechazar todo',
];
const ACCEPT_TEXTS = ['aceitar tudo', 'accept all', 'aceitar', 'accept'];

function brisaCookieBanner() {
  // Roda NO MUNDO PRINCIPAL da página (serializada com toString) — por
  // isso só usa globais da página e nada do preload.
  try {
    if (window.__brisaCookieBannerInstalled) return;
    window.__brisaCookieBannerInstalled = true;
    var SELECTORS = __SELECTORS__;
    var REJECT = __REJECT__;
    function norm(s) { return String(s || '').toLowerCase().replace(/\s+/g, ' ').trim(); }
    function isVisible(el) {
      if (!el || el.nodeType !== 1) return false;
      var r = el.getBoundingClientRect();
      if (r.width < 10 || r.height < 10) return false;
      var cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.opacity !== '0';
    }
    function findBanner() {
      for (var i = 0; i < SELECTORS.length; i++) {
        var els = document.querySelectorAll(SELECTORS[i]);
        for (var j = 0; j < els.length; j++) {
          if (isVisible(els[j])) return els[j];
        }
      }
      return null;
    }
    function findRejectButton(root) {
      var btns = root.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]');
      for (var i = 0; i < btns.length; i++) {
        var t = norm(btns[i].textContent || btns[i].value || btns[i].getAttribute('aria-label') || '');
        if (!t) continue;
        for (var j = 0; j < REJECT.length; j++) {
          if (t === REJECT[j] || t.indexOf(REJECT[j]) === 0) return btns[i];
        }
      }
      return null;
    }
    function dismiss() {
      var banner = findBanner();
      if (!banner) return false;
      var btn = findRejectButton(banner);
      if (btn) {
        try { btn.click(); } catch (e) { /* cai para esconder */ }
        setTimeout(function () {
          if (isVisible(banner)) { try { banner.style.display = 'none'; } catch (e) {} }
        }, 600);
        return true;
      }
      try { banner.style.display = 'none'; } catch (e) {}
      return true;
    }
    function run() { try { dismiss(); } catch (e) {} }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, { once: true });
    else run();
    setTimeout(run, 1500);
    setTimeout(run, 4000);
    try {
      var obs = new MutationObserver(function () { run(); });
      obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
      setTimeout(function () { try { obs.disconnect(); } catch (e) {} }, 30000);
    } catch (e) { /* sem observer */ }
  } catch (e) { /* sem bloqueador de cookies nesta página */ }
}

function cookieBannerSource() {
  return '(' + brisaCookieBanner.toString()
    .replace('__SELECTORS__', JSON.stringify(COOKIE_SELECTORS))
    .replace('__REJECT__', JSON.stringify(REJECT_TEXTS)) + ')();';
}

module.exports = { COOKIE_SELECTORS, REJECT_TEXTS, ACCEPT_TEXTS, cookieBannerSource, brisaCookieBanner };
