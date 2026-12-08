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
- **☁️ Sincronização pelo Google Drive** — entre com o Google na primeira execução (ou depois, em Configurações) e o histórico e os favoritos fazem backup no seu Google Drive para restaurar em outro computador. Não é o Chrome Sync (ele só existe no Chrome oficial). **Status:** o login ainda precisa das credenciais OAuth criadas pelo desenvolvedor — ver "Sincronização pelo Google Drive" abaixo e o guia `docs/guia-login-google-oauth.md`.
- **🌐 Tradução de páginas** — quando a página está em outro idioma, o Brisa oferece traduzir para o seu idioma, com botão "Mostrar original" e opção "Sempre traduzir"
- **🔄 Atualizações** — o Brisa verifica novas versões no GitHub ao abrir e avisa; com o instalador, baixa e instala a atualização sozinho ao reiniciar (dá para desligar em Configurações)
- **⚡ Aceleração por hardware** — usa a placa de vídeo para vídeos, animações e rolagem mais lisos; dá para desligar em Configurações (vale após reiniciar)
- **⚡ Desempenho** — memória e CPU de cada aba ao vivo, com gráficos, economia de memória que suspende abas sem uso e lista de sites sempre ativos (`brisa://desempenho`)
- **🛡️ Segurança** — bloqueio de sites de phishing/malware, proteção contra impressão digital, DNS seguro (DoH), aviso de downloads perigosos, permissões por site e limpeza de dados ao sair

## 🆕 Novidades da 1.0.8

- **☰ Menu reformulado** — menu principal reorganizado em grupos (Favoritos, Privacidade e segurança, Foco e bem-estar, Ferramentas, Brisa) com submenus; nenhuma funcionalidade removida.
- **☁️ Login com Google pronto** — fluxo de login com mensagens de erro claras em pt-BR e guia passo a passo em `docs/guia-login-google-oauth.md` para criar as credenciais OAuth (falta o João criar o arquivo `google-oauth.json` na conta dele). O arquivo de credenciais agora é guardado na pasta de dados do usuário e sobrevive às atualizações.
- **🌐 Tradução mais robusta** — fallback em 3 serviços (Google → MyMemory → LibreTranslate), detecção de idioma mesmo sem atributo `lang` e mensagem clara quando indisponível.
- **⛔ Anti-phishing ampliado** — OpenPhish + PhishTank + Phishunt, com cache local; campo em Configurações para a chave do Google Safe Browsing (opcional).
- **🎭 Impressão digital mais cedo** — proteção injetada via preload da sessão, antes dos scripts da página.
- **💤 Aba suspensa preserva formulários** — texto digitado e rolagem voltam ao restaurar a aba (senhas e campos ocultos nunca são guardados).
- **🧩 Extensões** — MV3 com status visível; MV2 recusada com explicação clara; motivo de falha de carregamento mostrado na lista.
- **🔐 VPN** — detecção do Cloudflare WARP e do WireGuard no Windows corrigida; importação com validação e orientação clara.
- **⬇️ Download de vídeo** — mais formatos diretos detectados; streams segmentados (HLS/DASH) explicados como não-baixáveis.
- **🛡️ Bloqueador offline** — listas básicas locais embutidas (`assets/adblock-fallback.txt`) para a primeira execução sem internet.

## 🆕 Novidades da 1.0.7

- **🔒 Atualização de segurança do Electron** — Electron 45.6.1 → 45.6.2 (Chromium 156.0.8078.129, sem mudança). Instalador publicado no GitHub (`Brisa.Setup.1.0.7.exe`); o site já aponta para ele.
- **☁️ Login com Google com mensagens claras** — quando as credenciais do Google ainda não existem, o Brisa explica o que falta e aponta para o guia `docs/guia-login-google-oauth.md`; erros de rede e de autenticação agora dizem o motivo provável e o que tentar, em português.
- **🧪 Testado no Windows** — o João testou a v1.0.6 no PC real e disse que "funcionou perfeitamente"; ver "Testado em" no fim do README.

## 🆕 Novidades da 1.0.6 (68 recursos)

### Sincronização e dispositivos
- **🔄 Sincronização PC ↔ celular** — favoritos, histórico e senhas sincronizados pelo Google Drive (arquivo `brisa-sync.json`, criptografado com AES-256-GCM e a chave de sincronização). O código de sincronização (base64url) é digitado no outro aparelho, estilo Brave Sync. Merge aditivo: união por URL (favoritos/histórico) e por site+usuário (senhas); em conflito, vence o `updatedAt` mais recente; nada é apagado. Contrato completo em `brisa-sync.js`. Sem o Drive conectado, a UI diz "Conecte o Google Drive primeiro".
- **📤 Mandar aba do PC pro celular** — campo `sentTabs: [{url, title, sentAt, fromDeviceId}]` no envelope; o PC também recebe as abas enviadas pelo celular em `brisa://other-tabs`.
- **📱 Abas de outros aparelhos** — campo `openTabs: [{deviceId, deviceName, url, title, updatedAt}]` no envelope; tela `brisa://other-tabs` para ver e abrir.
- **🧩 Sincronizar extensões** — campo `extensions: [{storeId, name, enabled, installedAt}]`; o PC instala automaticamente as que vieram do outro aparelho (via instalador .crx) e desliga as removidas lá, avisando na tela de sincronização.
- **☁️ Backup automático diário** — sobre o backup em Drive existente; opção em Configurações (ligado por padrão quando o Drive já está conectado); roda 1× por dia e ao fechar com mudanças; última execução visível na tela de sincronização. Nunca roda sem o Drive.

### Interface
- **🧹 Barra de ferramentas limpa** — na barra só fica o essencial (voltar, avançar, recarregar, início, endereço, escudo e menu ☰). Todos os botões das funções novas vivem dentro do menu ☰, organizados por seção (Navegação, Privacidade e segurança, Foco e bem-estar, Ferramentas, Brisa). Em Configurações → "Barra de ferramentas" o usuário escolhe quais botões quer ver na barra (`settings.toolbarButtons`, persiste em `settings.json`); os botões de leitura/vídeo continuam contextuais dentro da barra de endereço, como no Chrome.
- **▤ Barra lateral estilo Opera** — WhatsApp Web, Instagram e player de música (YouTube Music embutido) em webviews laterais, painel redimensionável; acesso pelo menu ☰ (ou pelo botão ▤, se ligado em Configurações → "Barra de ferramentas").
- **↕️ Abas verticais** — abas na lateral esquerda, largura ajustável (arrastar), recolhimento para só ícones; funciona com grupos de abas; persiste em `settings.json`.
- **🌙 Modo escuro para qualquer site** — injeção de CSS de escurecimento (inversão com re-inversão de imagens/vídeo); respeita sites que já têm modo escuro próprio; acesso pelo menu ☰ (ou pelo botão 🌙, se ligado em Configurações → "Barra de ferramentas").
- **🌓 Temas que mudam sozinhos** — claro 07h–19h, escuro 19h–07h (horários configuráveis); só vale com o automático ligado; a escolha manual continua valendo.
- **🌊 Temas animados na nova aba** — vento e ondas em canvas leve, por cima do fundo escolhido; desliga sozinho com o economizador de bateria.
- **🔊 Temas com som** — tons curtos de interface gerados por WebAudio (sem arquivos externos), com mudo global e por tema; só tocam depois de interagir.
- **⬌ Tela dividida** — duas abas lado a lado, colunas redimensionáveis, sair da divisão; as metades continuam sendo abas normais.
- **🚨 Botão de pânico** — um toque esconde todas as abas e mostra a nova aba neutra; segundo toque restaura. Nada é fechado, nada é apagado.
- **💼 Workspaces** — trabalho, estudo, lazer: cada um com suas abas e favoritos; criar/renomear/excluir/trocar; persiste em JSON; integra com grupos de abas.
- **🗂 Salvar sessão** — salva o conjunto de abas (URLs, títulos, ordem, grupo/workspace) com nome; restaura na mesma ordem.
- **⌨️ Atalhos personalizáveis** — escolha as teclas de cada ação em Configurações, com detecção de conflitos e "Restaurar padrões"; persiste em `settings.json`.
- **🖱️ Gestos do mouse** — botão direito + arrastar: ← voltar, ↓→ fechar aba, →/← trocar de aba; trilha visual; clique simples continua abrindo o menu.
- **🔍 Busca na página melhorada** — barra própria (Ctrl+F) com contador ("3 de 12"), destaque de todas as ocorrências e navegação (usa `findInPage`).

### Conteúdo e leitura
- **⬇️ Baixar vídeo** — detecta `<video>` e URLs de mídia da página; baixa arquivos diretos. **Limite honesto:** streams protegidos/segmentados (ex.: YouTube) não podem ser baixados como arquivo — a UI diz isso. Nada de quebrar DRM.
- **⧉ Vídeo flutuante (PiP)** — API Picture-in-Picture do Chromium; botão no player e na barra.
- **🔊 Ler em voz alta** — `speechSynthesis`, voz pt-BR quando disponível, play/pausa e velocidade (0,75×–2×).
- **📖 Tradução de legendas ao vivo** — captura a faixa de legenda ativa (WebVTT/textTracks) e traduz com o serviço já existente; sem legenda acessível, mostra "legendas não disponíveis neste vídeo". Sem transcrição de áudio.
- **📄 Leitor de PDF com anotações** — pdf.js embutido (`assets/pdfjs/`), realce e notas por arquivo/URL, persistência local.
- **🔖 Lista de leitura** — salva páginas para ler depois (JSON local), com tela para ver/abrir/remover.
- **📝 Notas rápidas por site** — nota grudada na URL, indicador na barra de endereço, lista para gerenciar.
- **📷 Captura com recorte e anotação** — seleção por arrastar, editor com seta, círculo e texto; salva PNG nos Downloads ou copia.
- **🖨 Impressão limpa** — versão só com o conteúdo principal (reaproveita a extração do modo leitura); se a extração falhar, imprime a página normal e avisa.
- **📄 Salvar como PDF** — `printToPDF` do Electron, salva nos Downloads; a impressão limpa é uma opção do diálogo.
- **🔤 Fonte acessível no modo leitura** — OpenDyslexic (fonte aberta, OFL) com espaçamento reforçado; baixada sob demanda de fonte pública (jsDelivr); sem rede, usa fonte sem serifa com espaçamento reforçado e avisa.
- **📰 Feed de notícias na nova aba** — RSS públicos (G1 Brasil e G1 Grande Minas/Montes Claros), atualização periódica; sem itens, mostra o estado vazio honestamente.
- **📰 Feeds RSS na nova aba** — o usuário adiciona URLs de feeds RSS/Atom; título + link + data, cache local; um feed que falha mostra o erro sem quebrar os outros.
- **💵 Dólar e futebol na nova aba** — cotação do dólar da API pública do Banco Central (PTAX); futebol brasileiro (TheSportsDB, Brasileirão) com fallback para manchetes do GE; "indisponível" quando a API está fora do ar.
- **🧮 Calculadora e conversor na barra de endereço** — "15 x 8" ou "100 dólares em reais" no dropdown; avaliador seguro (sem `eval`); moeda com cotação do BCB (cache); medidas locais (km/milha, kg/libra, °C/°F).
- **💱 Conversor de moeda ao selecionar** — selecione "$ 49,99" e veja o valor em reais (BCB, com cache); sem valor reconhecível, não mostra popup.
- **💰 Comparador de preços e cupons** — em páginas de produto da Shopee, Mercado Livre e Amazon: mostra cupons e alertas disponíveis na página + histórico local de preços. **Nunca inventa preço histórico ou cupom.**
- **🔍 Pesquisa por imagem** — botão direito numa imagem: "Pesquisar imagem no Google/Lens".
- **📚 Dicionário com duplo clique** — duplo clique mostra o significado num popup; dicionário pt-BR embutido offline + API pública (Dicionário Aberto) com rede; sem rede, "definição indisponível offline".
- **🍪 Bloqueador de banner de cookies** — clica em recusar quando possível, ou esconde o banner; opção em Configurações.

### Privacidade, segurança e controle
- **🔐 VPN embutida — honesta** — o Brisa **não tem servidor VPN próprio**. A interface importa configurações WireGuard/OpenVPN do usuário (`.conf`/`.ovpn`) e conecta pelo cliente do sistema (`wg-quick`/`openvpn`) quando instalado, ou usa o Cloudflare WARP quando instalado (detectado). Sem configuração, o botão diz "Nenhuma VPN configurada". Nunca mostra um estado "conectado" falso. Detalhes em `vpn.js`.
- **🕵️ Verificador de senhas vazadas** — Have I Been Pwned, k-anonymity: só os 5 primeiros caracteres do SHA-1 saem do aparelho; a senha nunca é enviada. Verificação em segundo plano, resultado por senha.
- **⛏️ Bloqueador de mineração de cripto** — lista de domínios/scripts conhecidos (Coinhive e derivados) + alerta quando uma aba usa CPU demais sem motivo.
- **🔒 Selo de segurança do site** — na barra de endereço: HTTPS + verificação anti-phishing/malware + "seguro / atenção / perigoso"; sem dados, mostra "sem informações" (nunca um selo verde inventado).
- **🔗 Prévia de segurança do link** — passe o mouse no link: destino completo + selo de segurança (com cache). Para encurtadores conhecidos (bit.ly etc.), resolve o destino real (HEAD/GET, máx. 5 redirecionamentos, timeout) e mostra a URL final + selo; sem resolver, "destino não verificado".
- **🔔 Bloqueador de pedidos de notificação** — ligado por padrão; nega automaticamente via `setPermissionRequestHandler`, com contador de pedidos bloqueados e lista de exceções.
- **🧹 Limpar tudo com um clique** — histórico, cookies, cache e dados de sites de uma vez, com confirmação e resumo do que foi apagado.
- **🍪 Gerenciador de cookies por site** — lista sites com cookies (via `session.cookies`), busca, quantidade por site, apagar por site ou todos, com domínio, nome e expiração.
- **🕘 Busca no histórico pelo conteúdo** — índice local de título + trecho do texto visível (limite de 2 KB por página); nada é enviado.
- **🕘 Continuar de onde parou** — abas fechadas recentemente na nova aba, com reabrir uma ou todas; abas privadas nunca aparecem.
- **🍅 Modo de foco (Pomodoro)** — timer 25/5 configurável, lista de sites bloqueados editável (padrão: redes sociais e vídeo), página de bloqueio amigável, pausa/encerramento.
- **🧒 Modo infantil** — só os sites liberados pelos pais, PIN simples (hash SHA-256), página amigável de bloqueio, saída só com o PIN; sem histórico de busca exposto.
- **🎤 Comandos de voz** — "Brisa, abre o YouTube" (Web Speech API, botão de microfone, palavra de ativação "Brisa"). Depende do serviço de voz do Chromium/sistema e da permissão de microfone; sem ele, mostra "reconhecimento de voz indisponível". Nada é gravado nem enviado a nenhum servidor do Brisa.

### Produtividade e dados
- **📊 Estatísticas na nova aba** — anúncios bloqueados, dados economizados (estimativa) e tempo de navegação do dia/semana, estilo Brave; contadores locais começando em zero, com opção de zerar. Zero honesto quando o bloqueador está desligado.
- **🏠 Preenchimento automático de endereço** — dados cadastrados em Configurações, guardados localmente, nunca enviados; completa nome/endereço/CEP em formulários. **Só endereço — nada de cartão de crédito.**
- **📅 Calendário na nova aba** — compromissos do dia e próximos, de arquivo local controlado pelo usuário (adicionar/remover no próprio Brisa); "nenhum compromisso hoje" quando vazio. Google Calendar fica como opção futura documentada.
- **⏰ Lembretes na nova aba** — texto + horário, persistência local, notificação do sistema na hora marcada (mesmo minimizado, enquanto estiver rodando), concluir/adiar.
- **🔑 Gerador de senha forte** — detecta formulário de cadastro (dois campos de senha ou `autocomplete="new-password"`), sugere senha forte configurável e salva no gerenciador ao aceitar.
- **📱 Abrir link de rede social direto no app** — instagram.com, tiktok.com, x.com, youtube.com abrem no app correspondente (`instagram://` etc. via `shell.openExternal`), conforme a opção em Configurações; sem o app instalado, abre no Brisa e avisa.
- **📷 Ler QR code com a câmera** — botão em `brisa://qr`: pede permissão de câmera, mostra o preview e decodifica com jsQR (local); sem câmera/permissão, "câmera indisponível".
- **▶️ Bloqueador de autoplay** — ligado por padrão; pausa vídeos com som até o usuário apertar play; vídeo mudo continua liberado; liberação por site.
- **⏸️ Download com pausa e retomada** — pausa/retomada com Range quando o servidor aceita; quando não aceita, recomeça do zero e avisa; mostra velocidade (bytes/s) e progresso.
- **🔊 Volume por aba** — indicador de som na aba, mudo por aba (API nativa `setAudioMuted`) + volume por aba via controle dos elementos de mídia da página. **Limite honesto:** o Electron não tem volume por aba nativo — o mudo é nativo, o volume é aplicado nos elementos `<video>`/`<audio>` da página.
- **🪶 Modo lite — honesto** — sem servidor de compressão: bloqueia imagens/vídeos pesados, modo só-texto opcional, adia autoplay, carregamento preguiçoso; mostra a economia estimada.
- **🔋 Economia extrema de bateria** — desliga animações (incluindo temas animados), suspende abas em segundo plano com mais força, bloqueia autoplay, reduz verificações em segundo plano; estado na barra de ferramentas.
- **⭐ Extensões recomendadas pra você** — regras transparentes a partir do uso local ("porque você visita muito X"); nada é enviado; nunca inventa popularidade.
- **🔥 Extensões em alta na loja** — ordenadas por popularidade conhecida da Chrome Web Store, com a fonte declarada; sem dados, ordena por avaliação e diz a fonte.
- **📱 Atalhos de apps na nova aba** — YouTube, Gmail, Drive, WhatsApp Web, Instagram + apps do usuário, além dos atalhos de sites mais visitados.
- **💬 Compartilhar rápido no WhatsApp** — botão de compartilhar: WhatsApp Web (`wa.me`) ou copiar o link; o Instagram não aceita compartilhamento direto por link — nesse caso o link é copiado e a UI diz isso.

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

**Status atual — o que falta:** o login com o Google ainda **não funciona** para o usuário final, porque as credenciais OAuth do Google (client ID e client secret) ainda não foram criadas. Sem o arquivo `google-oauth.json`, o botão "Entrar com Google" mostra uma mensagem explicando o que falta e apontando para o guia — o fluxo em si já está pronto e testado sem credenciais (o smoke test cobre o caso sem configuração, o PKCE, a montagem do backup, a criptografia dos tokens e a mesclagem). O fluxo completo (login real + upload/download no Drive) só pode ser testado depois que as credenciais existirem.

**Para o dono do Brisa — criar as credenciais do Google:** siga o passo a passo simples em **`docs/guia-login-google-oauth.md`** (criar o projeto no Google Cloud Console, ativar a Google Drive API, configurar a tela de consentimento OAuth e adicionar você como usuário de teste, criar o ID do cliente OAuth do tipo **App para computador**, baixar o JSON e salvar como `google-oauth.json` na raiz do projeto, ao lado do `main.js`). **Nunca commite esse arquivo** — ele já está no `.gitignore`. Depois de colocar o arquivo, reinicie o Brisa.

**Segurança dos tokens:** os tokens do Google ficam cifrados na pasta de dados do usuário. No Windows e no macOS, o Electron usa o cofre do sistema (DPAPI/Keychain). No Linux sem chaveiro, os tokens são cifrados (AES-256-GCM) com uma chave derivada do perfil local — isso ofusca os tokens no disco, mas não é tão seguro quanto o cofre do sistema.

**Mensagens de erro:** toda falha do login/sincronização devolve um código curto e estável e uma mensagem em português explicando o motivo provável e o que tentar (ver `GoogleSync.describeError()` em `google-sync.js`). Falha de rede vira "Sem conexão com o Google"; acesso revogado pede para entrar de novo; e um erro temporário do Google não apaga a sessão do usuário.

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
- **Sincronização**: o backup pelo Google Drive sincroniza histórico e favoritos, mas não é o Chrome Sync — não sincroniza senhas, abas abertas nem extensões, e precisa das credenciais do Google configuradas pelo dono (`google-oauth.json`, ver o guia `docs/guia-login-google-oauth.md`).
- **Sincronização PC ↔ celular (v1.0.6)**: o envelope `brisa-sync.json` sincroniza favoritos, histórico, senhas, abas enviadas, abas abertas e extensões — mas precisa do Drive conectado **e** do mesmo código de sincronização nos dois aparelhos. A chave fica só no aparelho (nunca vai ao Drive em claro).
- **VPN (v1.0.6)**: o Brisa não tem servidor VPN próprio. Sem uma configuração WireGuard/OpenVPN importada ou o Cloudflare WARP instalado, a VPN não conecta — e a interface diz isso claramente.
- **Modo lite (v1.0.6)**: não há servidor de compressão — a economia é client-side (bloqueio de recursos pesados, modo só-texto, autoplay adiado) e os valores mostrados são estimativas.
- **Download de vídeo (v1.0.6)**: só arquivos de mídia diretos. Streams protegidos/segmentados (YouTube, TikTok, Instagram) não podem ser baixados como arquivo; a UI diz isso.
- **Legendas ao vivo (v1.0.6)**: só traduz legendas que o player do site já expõe (WebVTT/textTracks). Sem legenda acessível, não há transcrição de áudio.
- **Volume por aba (v1.0.6)**: o Electron não tem volume por aba nativo — o mudo é nativo, o volume é aplicado nos elementos de mídia da página.
- **Comparador de preços (v1.0.6)**: mostra só cupons e alertas disponíveis na página + histórico local; nunca inventa preço histórico ou cupom.
- **Comandos de voz (v1.0.6)**: dependem do serviço de voz do Chromium/sistema e da permissão de microfone; sem ele, o botão avisa que está indisponível.
- **Modo infantil (v1.0.6)**: PIN simples com hash SHA-256 — proteção familiar, não segurança corporativa.
- **Testado em**: Linux (ambiente de desenvolvimento) e **Windows (PC real)** — o João testou a v1.0.6 no PC dele e disse que "funcionou perfeitamente"; a v1.0.7 também já foi publicada com instalador (ver "Novidades da 1.0.7"). O fluxo de login com Google ainda não foi testado com credenciais reais (elas ainda não foram criadas — ver "Sincronização pelo Google Drive").

## 📄 Licença

MIT — use, modifique e compartilhe à vontade.

Feito com 💜 por **silvazkkj**.
