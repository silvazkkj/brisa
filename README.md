# 🌐 Brisa

Um navegador de internet **bonito, leve e seguro**, feito com Electron (motor **Chromium atualizado** — o mesmo do Chrome e do Edge). Com **bloqueador de anúncios e rastreadores** integrado (desligado por padrão — ligue com um clique no escudo 🛡️).

![Feito com Electron](https://img.shields.io/badge/Electron-Chromium-47848F)
![Licença MIT](https://img.shields.io/badge/licen%C3%A7a-MIT-green)

## ✨ Recursos

- **Abas** — abrir, fechar e trocar de aba (atalhos `Ctrl+T` / `Ctrl+W` / `Ctrl+Tab`)
- **Barra de endereço inteligente** — digite um site ou pesquise direto (Google por padrão; DuckDuckGo, Bing e Brave nas configurações)
- **🛡️ Bloqueador de anúncios** — EasyList + EasyPrivacy: bloqueia anúncios, rastreadores e banners; mostra quantos itens foram bloqueados em cada página e permite ligar/desligar por site (clique no escudo 🛡️). **Vem desligado por padrão** em instalações novas — ligue no escudo 🛡️ ou em Configurações; quem já tinha ligado continua com ele ligado
- **🔒 Segurança** — modo somente-HTTPS (sobe `http://` para `https://` automaticamente), bloqueio de cookies de terceiros, aviso de site não seguro
- **🕶️ Janela privada** — nada é salvo (histórico, cookies e cache descartados ao fechar)
- **⭐ Favoritos** — salve sites com `Ctrl+D` e acesse na página inicial
- **🕘 Histórico** — páginas visitadas, com busca e limpeza
- **⤓ Downloads** — gerenciador com progresso e atalho para a pasta
- **🏠 Nova guia bonita** — relógio, saudação, pesquisa e atalhos
- **👋 Boas-vindas** — na primeira execução o Brisa pergunta como você quer ser chamado e usa o nome na saudação da nova guia (opcional — dá para pular; sem nome, a saudação aparece sem nome; dá para mudar depois em Configurações → Seu nome)
- **🧩 Loja de Extensões** — instale extensões da Chrome Web Store com um clique (uBlock Origin, Dark Reader, SponsorBlock, Return YouTube Dislike, Video Speed Controller e Bitwarden), ou instale um arquivo `.crx` / uma pasta descompactada; ative, desative e remova em `brisa://extensions`. Dá também para instalar **qualquer extensão ou tema direto da Chrome Web Store** (o botão "Adicionar ao Chrome" funciona dentro do Brisa).
- **🎨 Loja de Temas** — 13 temas prontos (Claro, Escuro, Oceano, Floresta, Pôr do Sol, Roxo Neon, Café, Rosa e Meia-Noite, e mais 4 com imagem de fundo: Natureza, Cidade à Noite, Praia e Abstrato), com construtor para criar o seu próprio tema e compartilhar como arquivo `.brisa-theme`; acesse em `brisa://themes`
- **⚙️ Configurações** — mecanismo de pesquisa, tema claro/escuro, bloqueador, HTTPS e limpeza de dados
- **☁️ Sincronização pelo Google Drive** — entre com o Google na primeira execução (ou depois, em Configurações) e o histórico e os favoritos fazem backup no seu Google Drive para restaurar em outro computador. Não é o Chrome Sync (ele só existe no Chrome oficial)
- **🌐 Tradução de páginas** — quando a página está em outro idioma, o Brisa oferece traduzir para o seu idioma, com botão "Mostrar original" e opção "Sempre traduzir"
- **🔄 Atualizações** — o Brisa verifica novas versões no GitHub ao abrir e avisa; com o instalador, baixa e instala a atualização sozinho ao reiniciar (dá para desligar em Configurações)
- **⚡ Aceleração por hardware** — usa a placa de vídeo para vídeos, animações e rolagem mais lisos; dá para desligar em Configurações (vale após reiniciar)
- **⚡ Desempenho** — memória e CPU de cada aba ao vivo, com gráficos, economia de memória que suspende abas sem uso e lista de sites sempre ativos (`brisa://desempenho`)
- **🛡️ Segurança** — bloqueio de sites de phishing/malware, proteção contra impressão digital, DNS seguro (DoH), aviso de downloads perigosos, permissões por site e limpeza de dados ao sair

## 🧩 Loja de Extensões

Abra em `brisa://extensions`, pelo atalho na nova guia, no menu (☰) ou nas Configurações.

- **Catálogo**: extensões conhecidas e gratuitas da Chrome Web Store, com instalação em um clique. O download é feito direto do serviço de atualização do Google, descompactado e carregado no navegador.
- **Aviso**: o Brisa tem bloqueador de anúncios embutido (EasyList + EasyPrivacy), mas ele vem **desligado por padrão** — ligue no escudo 🛡️ da barra de endereço ou em Configurações. O **uBlock Origin** é uma ótima opção para quem quer um bloqueador com mais recursos e filtros.
- **Instalar manualmente**: botão para instalar um arquivo `.crx` ou carregar uma extensão descompactada (pasta com `manifest.json`).
- **Gerenciar**: ative/desative e remova as extensões instaladas. Elas ficam salvas em `extensions/` dentro da pasta de dados do usuário e são carregadas automaticamente ao abrir o navegador.

> ⚠️ O suporte a extensões do Electron não cobre 100% das APIs do Chrome. A maioria das extensões populares funciona, mas algumas podem ter recursos limitados (ex.: janelas popup da barra de ferramentas). Extensões no formato antigo (Manifest V2, como o uBlock Origin e o Video Speed Controller) podem não carregar nas versões mais novas do Chromium — prefira as versões Manifest V3 quando disponíveis.

## 🎨 Loja de Temas

Abra em `brisa://themes`, pelo atalho na nova guia, no menu (☰) ou nas Configurações.

- **Temas prontos**: Claro, Escuro, Oceano, Floresta, Pôr do Sol, Roxo Neon, Café, Rosa e Meia-Noite — e mais 4 com imagem de fundo: Natureza, Cidade à Noite, Praia e Abstrato. Um clique aplica na hora em toda a interface (barra de ferramentas, abas e páginas internas) e a imagem aparece na nova guia e no topo do navegador.
- **Migração para o tema claro (v1.0.2)**: quem atualizou a partir da v1.0.0 e nunca escolheu um tema passa para o tema claro (estilo Chrome) uma única vez na inicialização — a barra do topo fica clara como a do Chrome. Quem já escolheu um tema (inclusive o Escuro) continua com o dele para sempre.
- **Botões da janela (v1.0.2)**: minimizar, maximizar e fechar seguem o tema — claros no tema claro, escuros só no tema escuro, como no Chrome. O Brisa usa janela sem barra de título nativa: os botões são o overlay do Windows sobre a faixa de abas, com a cor definida pelo tema a cada troca. *Limite honesto: os botões em si são desenhados pelo Windows; a cor do fundo e dos ícones é a que o Brisa define — a confirmação visual final é no PC com Windows.*
- **Criar meu tema**: construtor com nome, autor, seletores de cor e prévia ao vivo. Dá para escolher uma **imagem de fundo** do computador (a foto é reduzida para no máximo 1920 px e comprimida, aparece na nova guia e no topo do navegador, e pode ser removida depois). O tema é salvo no seu Brisa e pode ser **exportado como arquivo `.brisa-theme`** (JSON, com a imagem junto) para compartilhar, ou **importado** de um arquivo recebido de alguém.

> ℹ️ Na v1.0.4 a seção "Temas da comunidade" foi removida da loja: a loja fica só com os temas prontos do Brisa, "Meus temas" e o construtor. Quem já tinha um tema da comunidade aplicado não perde o tema — ele passa a ser um tema próprio ("Meus temas") e continua funcionando.

Formato do tema (JSON):

```json
{
  "id": "meu-tema",
  "name": "Meu Tema",
  "author": "Seu nome",
  "description": "Descrição curta do tema.",
  "light": false,
  "colors": {
    "background": "#12141a",
    "surface": "#1a1d27",
    "surface2": "#232736",
    "text": "#eef0f6",
    "textDim": "#9aa3b2",
    "accent": "#7c5cff",
    "accent2": "#22d3ee",
    "border": "#2c3040",
    "hover": "#2a2f42"
  }
}
```

## ☁️ Sincronização pelo Google Drive

Na primeira execução, depois do nome, o Brisa pergunta se você quer sincronizar seu histórico com o Google. Também dá para entrar depois, em **Configurações → Sincronizar pelo Google Drive**.

**O que é:** backup do histórico e dos favoritos na pasta do aplicativo no seu Google Drive (`appDataFolder`). Ao abrir o Brisa em outro computador com a mesma conta, o backup mais novo é baixado e mesclado com os dados locais. **O que NÃO é:** isto **não é o Chrome Sync** do Google — o Chrome Sync só funciona no Chrome oficial e não está disponível para navegadores de terceiros. Por isso a interface sempre diz "Sincronizar pelo Google Drive".

**Para o desenvolvedor — configurar as credenciais do Google:**

1. Acesse o [Google Cloud Console](https://console.cloud.google.com/) e crie um projeto (ou use um existente).
2. Em **APIs e serviços → Biblioteca**, ative a **Google Drive API**.
3. Em **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**, escolha o tipo de aplicativo **App para computador** (Desktop app).
4. Baixe o JSON das credenciais e salve como `google-oauth.json` na raiz do projeto (ao lado do `main.js`). **Nunca commite esse arquivo** — ele já está no `.gitignore`.
5. Reinicie o Brisa. Sem esse arquivo, o botão "Entrar com Google" mostra uma mensagem explicando que a configuração ainda está pendente, em vez de falhar silenciosamente.

**Segurança dos tokens:** os tokens do Google ficam cifrados na pasta de dados do usuário. No Windows e no macOS, o Electron usa o cofre do sistema (DPAPI/Keychain). No Linux sem chaveiro, os tokens são cifrados (AES-256-GCM) com uma chave derivada do perfil local — isso ofusca os tokens no disco, mas não é tão seguro quanto o cofre do sistema.

## 🌐 Tradução de páginas

Quando você abre uma página em outro idioma, o Brisa mostra uma barra no topo: **"Traduzir esta página de inglês para português?"**, com os botões **Traduzir**, **Sempre traduzir inglês** e **Não, obrigado**. Depois de traduzida, aparece o botão **Mostrar original** para voltar ao texto original.

- A detecção usa o atributo `lang` da página (e as metas `content-language` / `og:locale`). Páginas sem informação de idioma não recebem a oferta.
- A tradução usa o endpoint público do **Google Tradutor** (sem chave), com o **MyMemory** como alternativa gratuita. Os textos visíveis são traduzidos nó a nó, sem quebrar a estrutura da página; conteúdo carregado depois (rolagem infinita, comentários) também é traduzido.
- Em **Configurações → Tradução de páginas** dá para mudar o idioma de destino (português por padrão), desligar a oferta de tradução e ver/remover os idiomas da lista "Sempre traduzir".

## 🔄 Atualizações

O Brisa verifica se há versão nova ao abrir (com um pequeno atraso) e a cada 6 horas, consultando as Releases do GitHub (`silvazkkj/brisa`). Sem internet, não há aviso; o mesmo aviso não aparece mais de uma vez por dia para a mesma versão. Também há o botão **Verificar atualizações** em **Configurações → Sobre o Brisa**, que mostra a versão atual, o status da atualização e o botão **Reiniciar para atualizar** quando a atualização já foi baixada — igual ao Chrome. Quando há atualização pronta, o botão de menu (☰) também ganha um selo verde e o menu mostra **Reiniciar para atualizar** no topo.

- **Versão portátil:** quando há versão nova, aparece um aviso no topo com o botão **Baixar atualização**, que abre a página da release. Atualizar é baixar o zip novo e extrair por cima da pasta antiga.
- **Versão instalada (NSIS):** com a opção **Atualizar o Brisa automaticamente** ligada (padrão), o navegador baixa a nova versão em segundo plano sozinho (via `electron-updater`) e a instala ao reiniciar — sem baixar nada manualmente. Quando o download termina, aparece o botão **Reiniciar e instalar**.
- **Limite honesto:** a atualização automática só funciona com o instalador NSIS. Na versão portátil ou em desenvolvimento, o `electron-updater` falha de forma silenciosa (não há `latest.yml` nem app empacotado) e vale o caminho de avisar + baixar. A configuração de publicação já está no `package.json` (`build.publish`, GitHub, owner `silvazkkj`, repo `brisa`); basta publicar a release com o instalador (`npm run dist`) para a atualização automática passar a funcionar.
- **Publicar uma versão nova:** suba o número em `package.json`, rode `npm run dist` e publique os arquivos gerados (instalador + `latest.yml`) numa Release no GitHub com a tag `vX.Y.Z`.

## ⚡ Desempenho

Abra em `brisa://desempenho`, pelo menu (☰) ou nas Configurações.

- **Inicialização mais rápida (v1.0.2)**: a janela aparece primeiro; o bloqueador de anúncios, as extensões instaladas e o backup do Google Drive carregam depois, em segundo plano. A barra de ferramentas também não recria mais as abas a cada evento — só o que mudou é atualizado — então a interface não trava durante a navegação.
- **Ao vivo**: memória total e CPU total do navegador, gráficos de linha/área atualizados a cada 2 segundos e um cartão por aba com barra de uso, ordenado por maior consumo (dá para ordenar por CPU ou por nome).
- **Ações por aba**: **Focar na aba**, **Suspender agora** (libera a memória da aba — ela volta ao normal quando você clica nela) e **Manter ativo** (o site entra na lista de exceções e nunca é suspenso).
- **Economia de memória**: quando ligada (padrão), abas sem uso por mais de 5 minutos "dormem" sozinhas. O interruptor fica na página de Desempenho e em Configurações. Páginas do próprio Brisa e a aba ativa nunca dormem.
- As métricas vêm de `app.getAppMetrics()` do Electron (memória/CPU por processo, associadas à aba pelo PID do renderer). Abas do mesmo site podem compartilhar um processo e mostrar o mesmo valor.

## 🛡️ Segurança

Tudo reunido em **Configurações → Segurança**.

- **⛔ Bloquear sites perigosos** (ligado por padrão): páginas de phishing e malware são bloqueadas com uma página de aviso em português ("Site perigoso bloqueado"), com o botão **Voltar em segurança** e a opção **Continuar mesmo assim** (libera só naquela sessão). A lista vem do feed público **OpenPhish** (sem chave), atualizada todos os dias e salva localmente; recursos de domínios maliciosos dentro de uma página também são bloqueados. *Limite honesto: o feed gratuito do URLhaus passou a exigir Auth-Key (out/2026), por isso não é usado; o feed do OpenPhish é menor (~300 URLs).*
- **🎭 Proteção contra impressão digital** (desligada por padrão): adiciona ruído aos pixels lidos do canvas, mascara o fabricante/modelo da placa de vídeo no WebGL e limita os dados de hardware expostos (`hardwareConcurrency` e `deviceMemory` passam a 4). *Limite honesto: a proteção é injetada quando a página termina de carregar, então scripts que rodam antes disso podem escapar — não é perfeita, mas quebra a maioria das impressões digitais estáveis. Pode afetar alguns sites e jogos.*
- **🔐 DNS seguro (DoH)** (desligado por padrão): usa `app.configureHostResolver` do Electron para resolver endereços de forma criptografada, com provedor **Cloudflare** ou **Google** selecionável. Vale a partir da próxima navegação, sem precisar reiniciar.
- **⬇️ Proteção de downloads** (ligada por padrão): antes de baixar arquivos potencialmente perigosos (`.exe`, `.msi`, `.scr`, `.bat`, `.ps1`, `.jar`, `.apk` e outros), o Brisa pergunta se você quer baixar mesmo assim.
- **📷 Permissões por site**: quando um site pede câmera, microfone ou localização, o Brisa pergunta (Permitir/Bloquear) com a opção **Lembrar desta decisão para este site**. As decisões ficam salvas e podem ser apagadas em Configurações → Permissões por site.
- **📍 Acesso à localização (GPS)** (ligado por padrão): quando um site pede sua localização, o Brisa usa o GPS do sistema quando disponível; sem ele, usa uma localização aproximada (nível de cidade) pela rede, para o `navigator.geolocation` responder de verdade em vez de ficar sem resposta. A posição é aplicada no nível do Chromium (v1.0.4), então funciona até em páginas com CSP rígido, como o Google Maps. Dá para desligar tudo em Configurações → Segurança. *Limite honesto: a posição por rede é aproximada (cidade, não rua); a precisão de GPS depende do GPS do Windows no PC.*
- **🧹 Limpar dados ao sair** (desligada por padrão): apaga cookies e histórico sempre que o navegador é fechado.

## 🚀 Como rodar (Windows)

Pré-requisito: [Node.js LTS](https://nodejs.org) instalado.

```bat
npm install
npm start
```

O Brisa abre. Para fechar, feche a janela normalmente.

## 📦 Como gerar o instalador para Windows

```bat
npm run dist
```

O instalador (`.exe`) é gerado na pasta `dist/`. Ele instala o Brisa no PC com atalho na área de trabalho e no menu Iniciar.

> 💡 O download do Electron (~90 MB) acontece no primeiro `npm install`. Depois disso, rodar o Brisa é leve: ele usa só o Chromium e mais uma dependência (o bloqueador).

## 📤 Como subir este projeto no GitHub (pela interface web)

1. Acesse [github.com/new](https://github.com/new) e crie um repositório chamado **`brisa`** (público).
2. Na página do repositório vazio, clique em **"uploading an existing file"**.
3. Arraste **todos os arquivos desta pasta** (menos a pasta `node_modules`, que é gerada pelo `npm install`) para a área de upload.
4. Clique em **Commit changes**. Pronto — o projeto está no GitHub! 🎉

Depois, qualquer pessoa pode baixar com `git clone` ou em **Code → Download ZIP**.

## 🛠️ Tecnologias

- [Electron](https://www.electronjs.org/) — Chromium atualizado + Node.js
- [@cliqz/adblocker-electron](https://github.com/ghostery/adblocker) — bloqueio de anúncios (listas EasyList e EasyPrivacy)
- [electron-updater](https://www.electron.build/auto-update) — atualização automática a partir das Releases do GitHub (só com o instalador NSIS)
- JavaScript puro, sem frameworks — para manter o app leve

## ⚠️ Limitações honestas

- **Tamanho**: por usar Electron, o instalador tem ~90–150 MB (o Chromium vai junto). É mais pesado que um navegador nativo como o Firefox, mas o app em si é enxuto — só 3 dependências de produção.
- **Tradução**: usa endpoints públicos gratuitos (Google Tradutor e MyMemory) sem chave — eles podem ficar indisponíveis ou limitar o uso; páginas sem atributo `lang` não recebem a oferta de tradução.
- **Atualização automática**: só funciona com o instalador NSIS e com uma release publicada no GitHub (instalador + `latest.yml`). Na versão portátil, a atualização é manual (baixar o zip novo).
- **Desempenho**: suspender uma aba recarrega a página quando ela volta (o estado da página — ex.: texto digitado num formulário — pode se perder). Abas do mesmo site podem compartilhar o processo e mostrar o mesmo consumo.
- **Segurança**: a lista anti-phishing cobre domínios conhecidos do feed gratuito (não é o Google Safe Browsing, que exige chave de API); a proteção contra impressão digital não é perfeita (ver acima); o DNS seguro depende do provedor escolhido estar acessível.
- **Listas do bloqueador**: as listas EasyList/EasyPrivacy são baixadas na primeira execução (precisa de internet). Sem internet, o bloqueador fica indisponível e o navegador avisa em Configurações.
- **Bloqueador desligado por padrão**: em instalações novas o bloqueador embutido vem desligado; ligue com um clique no escudo 🛡️ da barra de endereço (lá também dá para ligar/desligar por site) ou em Configurações. Quem já tinha ligado continua com ele ligado.
- **Bloqueio por site**: desativar o bloqueador em um site desliga o bloqueio de rede dele; os filtros cosméticos (esconder espaços de anúncio) podem continuar ativos nesse site.
- **Sincronização**: o backup pelo Google Drive sincroniza histórico e favoritos, mas não é o Chrome Sync — não sincroniza senhas, abas abertas nem extensões, e precisa das credenciais do Google configuradas pelo desenvolvedor (`google-oauth.json`).
- **Testado em**: Linux (ambiente de desenvolvimento). O fluxo de Windows (`npm start` e `npm run dist`) segue o padrão do Electron, mas o instalador `.exe` ainda não foi gerado/testado em um PC com Windows.

## 📄 Licença

MIT — use, modifique e compartilhe à vontade.

Feito com 💜 por **silvazkkj**.
