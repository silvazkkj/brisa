/**
 * Brisa — motor de temas (script compartilhado).
 *
 * Todas as páginas internas e a barra de ferramentas carregam este script.
 * Ele busca o tema ativo no processo principal (via brisaAPI), aplica as
 * cores como variáveis CSS no :root e reage a trocas ao vivo.
 *
 * As páginas usam as variáveis com fallback, ex.: background: var(--bg, #12141a).
 * Assim, mesmo antes do tema carregar, a página já nasce com as cores certas.
 */
'use strict';

(function () {
  var VAR_MAP = {
    background: '--bg',
    surface: '--bg-2',
    surface2: '--bg-3',
    text: '--text',
    textDim: '--text-dim',
    accent: '--accent',
    accent2: '--accent-2',
    border: '--border',
    hover: '--hover',
  };

  function applyTheme(theme) {
    if (!theme || !theme.colors) return;
    var root = document.documentElement;
    for (var key in VAR_MAP) {
      if (theme.colors[key]) root.style.setProperty(VAR_MAP[key], theme.colors[key]);
    }
    if (theme.colors.accent && theme.colors.accent2) {
      root.style.setProperty('--gradient', 'linear-gradient(135deg, ' + theme.colors.accent + ', ' + theme.colors.accent2 + ')');
    }
    // Imagem de fundo do tema (opcional, v1.0.2): fica na variável
    // --theme-image e na classe has-theme-image. Só a nova guia e a barra
    // de ferramentas usam essa variável — as outras páginas internas
    // continuam com o fundo sólido do tema, para o texto ficar legível.
    if (theme.backgroundImage) {
      root.style.setProperty('--theme-image', 'url("' + theme.backgroundImage + '")');
      if (document.body) document.body.classList.add('has-theme-image');
    } else {
      root.style.removeProperty('--theme-image');
      if (document.body) document.body.classList.remove('has-theme-image');
    }
    if (document.body) document.body.classList.toggle('light', theme.light === true);
    root.setAttribute('data-theme-id', theme.id || '');
  }

  async function init() {
    var api = window.brisaAPI;
    if (!api || !api.getTheme) return;
    try {
      var res = await api.getTheme();
      if (res && res.ok && res.current) applyTheme(res.current);
    } catch (e) { /* mantém o tema padrão da página */ }
    if (api.onThemeChanged) {
      api.onThemeChanged(function (data) {
        if (data && data.theme) applyTheme(data.theme);
      });
    }
  }

  window.BrisaTheme = { init: init, applyTheme: applyTheme };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
