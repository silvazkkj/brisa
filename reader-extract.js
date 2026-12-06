/**
 * Brisa — Modo de leitura (v1.0.5): extração do artigo da página.
 *
 * Extração leve estilo Readability, sem dependências: pontua os
 * elementos da página pela quantidade de texto em parágrafos, com bônus
 * para <article>/<main> e penalidade para navegação, menus, rodapés,
 * comentários e publicidade. A função abaixo roda NO MUNDO PRINCIPAL da
 * página (é serializada com toString() e executada via
 * webContents.executeJavaScript), por isso só usa globais da página.
 */
'use strict';

// Roda na página: não referencia nada do processo principal.
function brisaExtractArticle() {
  try {
    var BAD_RE = /comment|sidebar|footer|header|nav|menu|ad[s]?-|advert|popup|modal|share|related|newsletter|cookie|banner|widget/i;
    var GOOD_RE = /article|content|post|entry|main|story|texto|materia|noticia/i;

    function textOf(el) {
      return (el.innerText || '').replace(/\s+/g, ' ').trim();
    }
    function isVisible(el) {
      if (!el || el.offsetParent === null && el.tagName !== 'BODY') {
        var cs = null;
        try { cs = getComputedStyle(el); } catch (e) { return false; }
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
      }
      return true;
    }

    var title = '';
    var h1 = document.querySelector('h1');
    if (h1 && textOf(h1)) title = textOf(h1);
    if (!title) {
      var og = document.querySelector('meta[property="og:title"]');
      if (og && og.getAttribute('content')) title = og.getAttribute('content').trim();
    }
    if (!title) title = (document.title || '').trim();

    var byline = '';
    var author = document.querySelector('meta[name="author"]');
    if (author && author.getAttribute('content')) byline = author.getAttribute('content').trim();

    // Imagem principal: og:image ou a primeira imagem grande do artigo.
    var image = '';
    var ogImg = document.querySelector('meta[property="og:image"]');
    if (ogImg && ogImg.getAttribute('content')) image = ogImg.getAttribute('content').trim();

    // Candidatos: elementos com parágrafos; pontua por texto.
    var candidates = [];
    var all = document.querySelectorAll('article, main, section, div');
    var seen = new Set();
    for (var i = 0; i < all.length; i++) {
      var el = all[i];
      if (seen.has(el)) continue;
      seen.add(el);
      var tag = (el.tagName || '').toLowerCase();
      if (tag === 'nav' || tag === 'aside' || tag === 'footer' || tag === 'header' || tag === 'form') continue;
      var cls = (el.className && typeof el.className === 'string' ? el.className : '') + ' ' + (el.id || '');
      if (BAD_RE.test(cls) && !GOOD_RE.test(cls)) continue;
      var paras = el.querySelectorAll('p');
      var total = 0;
      var count = 0;
      for (var j = 0; j < paras.length; j++) {
        var t = textOf(paras[j]);
        if (t.length > 40) { total += t.length; count++; }
      }
      if (count < 2 || total < 400) continue;
      var score = total + count * 40;
      if (tag === 'article' || tag === 'main') score += 500;
      if (GOOD_RE.test(cls)) score += 200;
      if (BAD_RE.test(cls)) score -= 300;
      candidates.push({ el: el, score: score, total: total, count: count });
    }
    // Sem candidato estruturado: usa o <body> inteiro como último recurso.
    var best = null;
    for (var k = 0; k < candidates.length; k++) {
      if (!best || candidates[k].score > best.score) best = candidates[k];
    }
    var container = best ? best.el : document.body;
    var paragraphs = [];
    var heads = container.querySelectorAll('p, h2, h3');
    for (var h = 0; h < heads.length; h++) {
      var node = heads[h];
      if (!isVisible(node)) continue;
      // Não pega parágrafos dentro de nav/aside/footer aninhados.
      var badParent = false;
      var p = node.parentElement;
      while (p && p !== container) {
        var pt = (p.tagName || '').toLowerCase();
        if (pt === 'nav' || pt === 'aside' || pt === 'footer' || pt === 'header') { badParent = true; break; }
        p = p.parentElement;
      }
      if (badParent) continue;
      var txt = textOf(node);
      var nodeTag = (node.tagName || '').toLowerCase();
      // Parágrafos precisam de corpo; subtítulos são curtos por natureza.
      if (nodeTag === 'p' ? txt.length < 40 : txt.length < 3) continue;
      paragraphs.push({ type: nodeTag === 'p' ? 'p' : 'h', text: txt });
    }
    var totalText = paragraphs.reduce(function (acc, x) { return acc + x.text.length; }, 0);
    if (!image && best) {
      var imgs = container.querySelectorAll('img');
      for (var im = 0; im < imgs.length; im++) {
        var src = imgs[im].getAttribute('src') || imgs[im].getAttribute('data-src') || '';
        var w = imgs[im].naturalWidth || imgs[im].width || 0;
        if (src && w >= 200 && !/logo|icon|avatar|sprite/i.test(src)) { image = src; break; }
      }
    }
    var readable = paragraphs.length >= 3 && totalText >= 500;
    return {
      readable: readable,
      title: title,
      byline: byline,
      image: image,
      paragraphs: readable ? paragraphs : [],
      totalText: totalText,
      paragraphCount: paragraphs.length,
      url: location.href,
    };
  } catch (e) {
    return { readable: false, title: document.title || '', byline: '', image: '', paragraphs: [], totalText: 0, paragraphCount: 0, url: location.href, error: String((e && e.message) || e) };
  }
}

module.exports = { brisaExtractArticle };
