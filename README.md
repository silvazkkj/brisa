# 🌐 Navegador

Um navegador de internet **bonito, leve e seguro**, feito com Electron (motor **Chromium atualizado** — o mesmo do Chrome e do Edge). Com **bloqueador de anúncios e rastreadores** integrado.

![Feito com Electron](https://img.shields.io/badge/Electron-Chromium-47848F)
![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)

## ✨ Recursos

- **Abas** — abrir, fechar e trocar de aba (atalhos `Ctrl+T` / `Ctrl+W` / `Ctrl+Tab`)
- **Barra de endereço inteligente** — digite um site ou pesquise direto (DuckDuckGo por padrão; Google, Bing e Brave nas configurações)
- **🛡️ Bloqueador de anúncios** — EasyList + EasyPrivacy: bloqueia anúncios, rastreadores e banners; mostra quantos itens foram bloqueados em cada página e permite desativar por site (clique no escudo 🛡️)
- **🔒 Segurança** — modo somente-HTTPS (sobe `http://` para `https://` automaticamente), bloqueio de cookies de terceiros, aviso de site não seguro
- **🕶️ Janela privada** — nada é salvo (histórico, cookies e cache descartados ao fechar)
- **⭐ Favoritos** — salve sites com `Ctrl+D` e acesse na página inicial
- **🕘 Histórico** — páginas visitadas, com busca e limpeza
- **⤓ Downloads** — gerenciador com progresso e atalho para a pasta
- **🏠 Nova guia bonita** — relógio, saudação, pesquisa e atalhos
- **⚙️ Configurações** — mecanismo de pesquisa, tema claro/escuro, bloqueador, HTTPS e limpeza de dados

## 🚀 Como rodar (Windows)

Pré-requisito: [Node.js LTS](https://nodejs.org) instalado.

```bat
npm install
npm start
```

O navegador abre. Para fechar, feche a janela normalmente.

## 📦 Como gerar o instalador para Windows

```bat
npm run dist
```

O instalador (`.exe`) é gerado na pasta `dist/`. Ele instala o Navegador no PC com atalho na área de trabalho e no menu Iniciar.

> 💡 O download do Electron (~90 MB) acontece no primeiro `npm install`. Depois disso, rodar o navegador é leve: ele usa só o Chromium e mais uma dependência (o bloqueador).

## 📤 Como subir este projeto no GitHub (pela interface web)

1. Acesse [github.com/new](https://github.com/new) e crie um repositório chamado **`navegador`** (público).
2. Na página do repositório vazio, clique em **"uploading an existing file"**.
3. Arraste **todos os arquivos desta pasta** (menos a pasta `node_modules`, que é gerada pelo `npm install`) para a área de upload.
4. Clique em **Commit changes**. Pronto — o projeto está no GitHub! 🎉

Depois, qualquer pessoa pode baixar com `git clone` ou em **Code → Download ZIP**.

## 🛠️ Tecnologias

- [Electron](https://www.electronjs.org/) — Chromium atualizado + Node.js
- [@cliqz/adblocker-electron](https://github.com/ghostery/adblocker) — bloqueio de anúncios (listas EasyList e EasyPrivacy)
- JavaScript puro, sem frameworks — para manter o app leve

## ⚠️ Limitações honestas

- **Tamanho**: por usar Electron, o instalador tem ~90–150 MB (o Chromium vai junto). É mais pesado que um navegador nativo como o Firefox, mas o app em si é enxuto — só 2 dependências.
- **Listas do bloqueador**: as listas EasyList/EasyPrivacy são baixadas na primeira execução (precisa de internet). Sem internet, o bloqueador fica indisponível e o navegador avisa em Configurações.
- **Bloqueio por site**: desativar o bloqueador em um site desliga o bloqueio de rede dele; os filtros cosméticos (esconder espaços de anúncio) podem continuar ativos nesse site.
- **Sincronização**: não há conta nem sincronização de favoritos/histórico entre dispositivos.
- **Extensões**: não há suporte a extensões de navegador (Chrome Web Store).
- **Testado em**: Linux (ambiente de desenvolvimento). O fluxo de Windows (`npm start` e `npm run dist`) segue o padrão do Electron, mas o instalador `.exe` ainda não foi gerado/testado em um PC com Windows.

## 📄 Licença

MIT — use, modifique e compartilhe à vontade.

Feito com 💜 por **silvazkkj**.
