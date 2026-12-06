/**
 * Brisa — Modo lite (v1.0.6, lote 4) — SEJA HONESTO.
 *
 * NÃO existe servidor de compressão do Brisa (o Data Saver do Chrome
 * usava um proxy do Google, descontinuado). O modo lite do Brisa é
 * economia CLIENT-SIDE de verdade:
 *  - bloqueia o carregamento automático de imagens e vídeos (mídia
 *    pesada) — a página carrega só texto e estrutura;
 *  - modo só-texto opcional: esconde também imagens que já estão no
 *    cache/página;
 *  - adia autoplay (junto com o bloqueador de autoplay);
 *  - força carregamento preguiçoso (loading=lazy) nas imagens.
 *
 * A economia mostrada é uma ESTIMATIVA: o Brisa conta os itens
 * bloqueados e estima o tamanho por tipo de recurso (média pública de
 * peso de imagens/vídeos na web). A interface diz "estimativa" — nunca
 * apresenta como medição exata de bytes.
 */
'use strict';

// Estimativa média de peso por recurso bloqueado (ordem de grandeza da
// web em 2026; usada SÓ para a estimativa exibida, sempre rotulada).
const ESTIMATED_BYTES = { image: 120 * 1024, media: 900 * 1024, font: 40 * 1024, other: 30 * 1024 };

class LiteMode {
  constructor() {
    this.stats = { blockedImages: 0, blockedMedia: 0, blockedOther: 0, estimatedBytesSaved: 0 };
  }
  // Decide se a requisição deve ser bloqueada (chamado no onBeforeRequest).
  shouldBlock(details, settings) {
    if (!settings || !settings.liteMode) return false;
    if (details.resourceType === 'image') return true;
    if (details.resourceType === 'media') return true;
    if (settings.liteTextOnly && details.resourceType === 'font') return true;
    return false;
  }
  recordBlocked(resourceType) {
    if (resourceType === 'image') {
      this.stats.blockedImages++;
      this.stats.estimatedBytesSaved += ESTIMATED_BYTES.image;
    } else if (resourceType === 'media') {
      this.stats.blockedMedia++;
      this.stats.estimatedBytesSaved += ESTIMATED_BYTES.media;
    } else {
      this.stats.blockedOther++;
      this.stats.estimatedBytesSaved += ESTIMATED_BYTES.other;
    }
  }
  getStats() {
    return { ...this.stats, note: 'Estimativa — o tamanho real de cada recurso bloqueado não é conhecido antes do download.' };
  }
  reset() {
    this.stats = { blockedImages: 0, blockedMedia: 0, blockedOther: 0, estimatedBytesSaved: 0 };
  }
}

// Injeção na página: loading=lazy em todas as imagens + esconde imagens
// no modo só-texto (serializada com toString, roda no mundo principal).
function brisaLiteInject(textOnly) {
  try {
    var imgs = document.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      try { imgs[i].setAttribute('loading', 'lazy'); } catch (e) {}
      if (textOnly) {
        try { imgs[i].style.display = 'none'; } catch (e2) {}
      }
    }
    var vids = document.querySelectorAll('video');
    for (var j = 0; j < vids.length; j++) {
      try { vids[j].setAttribute('preload', 'none'); } catch (e) {}
    }
  } catch (e) { /* sem injeção lite */ }
}

module.exports = { LiteMode, ESTIMATED_BYTES, brisaLiteInject };
