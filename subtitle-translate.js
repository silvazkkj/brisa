/**
 * Brisa — Tradução de legendas ao vivo (v1.0.6, lote 5).
 *
 * Em vídeos em outro idioma, mostra a legenda traduzida para português
 * em tempo real. Forma viável: usa as legendas que o próprio player do
 * site já oferece — captura a faixa de legenda ativa via WebVTT /
 * textTracks quando disponível — e traduz o texto com o serviço de
 * tradução já existente no Brisa (translateRaw). Quando o site não
 * expuser legendas acessíveis, mostra honestamente "legendas não
 * disponíveis neste vídeo". NÃO inventa transcrição de áudio: sem
 * serviço de speech-to-text, não há como legendar vídeo sem legenda.
 *
 * A função brisaSubtitleWatch roda no mundo principal da página
 * (preload, via webFrame.executeJavaScriptInIsolatedWorld(0)) e usa a
 * ponte __brisaSubtitles para pedir a tradução ao processo principal e
 * receber o texto traduzido de volta.
 */
'use strict';

function brisaSubtitleWatch() {
  // Roda NO MUNDO PRINCIPAL da página — só usa globais da página.
  try {
    if (window.__brisaSubtitlesInstalled) return;
    window.__brisaSubtitlesInstalled = true;
    var overlay = null;
    var lastCue = '';
    function ensureOverlay(video) {
      if (overlay && document.contains(overlay)) return overlay;
      overlay = document.createElement('div');
      overlay.id = 'brisa-subtitle-overlay';
      overlay.style.cssText = 'position:fixed;left:50%;bottom:8%;transform:translateX(-50%);max-width:80%;' +
        'background:rgba(0,0,0,.75);color:#fff;font-size:20px;line-height:1.4;text-align:center;' +
        'padding:6px 14px;border-radius:8px;z-index:2147483647;pointer-events:none;font-family:sans-serif;display:none';
      document.body.appendChild(overlay);
      return overlay;
    }
    function showTranslated(text) {
      var v = document.querySelector('video');
      if (!v) return;
      var ov = ensureOverlay(v);
      if (!text) { ov.style.display = 'none'; return; }
      ov.textContent = text;
      ov.style.display = 'block';
    }
    window.__brisaShowSubtitle = showTranslated;
    function watchVideo(video) {
      if (!video || video.__brisaSubWatched) return;
      video.__brisaSubWatched = true;
      var tracks = video.textTracks;
      if (!tracks) return;
      function attach(track) {
        if (!track || track.__brisaAttached) return;
        track.__brisaAttached = true;
        track.mode = track.mode === 'disabled' ? 'hidden' : track.mode;
        track.addEventListener('cuechange', function () {
          try {
            var cue = track.activeCues && track.activeCues[0];
            var text = cue ? (cue.text || '') : '';
            if (text === lastCue) return;
            lastCue = text;
            if (!text) { showTranslated(''); return; }
            var bridge = window.__brisaSubtitles;
            if (bridge && typeof bridge.translateCue === 'function') {
              bridge.translateCue(text).catch(function () {});
            }
          } catch (e) {}
        });
      }
      for (var i = 0; i < tracks.length; i++) attach(tracks[i]);
      video.addEventListener('loadedmetadata', function () {
        for (var j = 0; j < video.textTracks.length; j++) attach(video.textTracks[j]);
      });
    }
    function scan() {
      var videos = document.querySelectorAll('video');
      for (var i = 0; i < videos.length; i++) watchVideo(videos[i]);
      // Estado para a UI: há vídeo com legenda acessível?
      var hasTrack = false;
      for (var k = 0; k < videos.length; k++) {
        var t = videos[k].textTracks;
        if (t && t.length > 0) { hasTrack = true; break; }
      }
      window.__brisaSubtitleState = { hasVideo: videos.length > 0, hasTrack: hasTrack };
    }
    scan();
    try {
      var obs = new MutationObserver(function () { scan(); });
      obs.observe(document.documentElement || document.body, { childList: true, subtree: true });
    } catch (e) {}
  } catch (e) { /* sem legendas nesta página */ }
}

module.exports = { brisaSubtitleWatch };
