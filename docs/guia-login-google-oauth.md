# Guia: criar as credenciais do Google para o login do Brisa

Este guia é para o dono do Brisa (João) criar as credenciais que faltam para
o botão **"Entrar com Google"** funcionar. Sem elas, o Brisa mostra a
mensagem *"A sincronização com o Google ainda não foi configurada"* — e é
isso mesmo que deve acontecer até este passo a passo ser feito.

**Tempo:** uns 10 minutos. **Custo:** zero (o Google Cloud tem cota gratuita
e o Brisa usa pouquíssimo da API do Drive).

**O que você vai criar:** um projeto no Google Cloud Console, com a
Google Drive API ativada e um "ID do cliente OAuth" do tipo **App para
computador**. No final você baixa um arquivo JSON e coloca na pasta do Brisa.

> ⚠️ **Nunca compartilhe esse arquivo JSON nem o `client_secret` dele com
> ninguém, e nunca suba ele no GitHub.** Ele já está no `.gitignore` do
> projeto, então não vai para o repositório por acidente — mas não mande
> por e-mail, WhatsApp ou print.

---

## Passo 1 — Criar o projeto no Google Cloud

1. Abra o navegador e entre em **https://console.cloud.google.com/** com a
   sua conta do Google (o seu Gmail).
2. No topo da página, clique no seletor de projeto (onde aparece o nome do
   projeto atual, ou "Selecione um projeto").
3. Clique em **Novo projeto**.
4. Em **Nome do projeto**, escreva `Brisa` e clique em **Criar**.
5. Aguarde alguns segundos e confirme que o projeto `Brisa` está selecionado
   no topo da página.

## Passo 2 — Ativar a Google Drive API

1. No menu lateral (☰, no canto superior esquerdo), abra
   **APIs e serviços → Biblioteca**.
2. Na busca, digite `Google Drive API` e clique no resultado
   **Google Drive API**.
3. Clique em **Ativar** e aguarde.

## Passo 3 — Configurar a tela de consentimento OAuth

É a tela que o Google mostra quando você entra com a conta ("O Brisa quer
acessar o seu Google Drive"). Sem ela configurada, não dá para criar as
credenciais.

1. No menu lateral, abra **Google Auth Platform** (em consoles mais antigos
   aparece como **APIs e serviços → Tela de consentimento OAuth**).
2. Clique em **Começar** (ou **Get started**).
3. Preencha:
   - **Nome do app:** `Brisa`
   - **E-mail de suporte ao usuário:** escolha o seu Gmail na lista.
   - **Público-alvo (Audience):** escolha **Externo** (o app é para qualquer
     conta Google, não só de uma empresa).
   - **Informações de contato:** coloque o seu e-mail de novo.
4. Aceite os termos da política de dados do usuário e clique em **Criar**.
5. Na tela seguinte (escopos), você pode clicar em **Salvar e continuar** sem
   adicionar nada — o Brisa pede as permissões na hora do login.
   (Opcional: em **Acesso aos dados**, dá para adicionar o escopo
   `https://www.googleapis.com/auth/drive.appdata`, que é o que o Brisa usa.
   Não é obrigatório.)
6. Clique em **Salvar e continuar** até terminar.

### Adicionar você como usuário de teste (obrigatório)

Um app novo começa com o status **Em teste**: só as contas listadas como
usuários de teste conseguem entrar. Se você não fizer este passo, o login
dá erro de acesso negado.

1. Ainda no **Google Auth Platform**, abra **Público-alvo** (Audience).
2. Role até **Usuários de teste** e clique em **Adicionar usuários**.
3. Digite o seu Gmail e clique em **Salvar**.

## Passo 4 — Criar o ID do cliente OAuth (App para computador)

1. No **Google Auth Platform**, abra **Clientes** (em consoles mais antigos:
   **APIs e serviços → Credenciais → Criar credenciais → ID do cliente OAuth**).
2. Clique em **Criar cliente**.
3. Em **Tipo de aplicativo**, escolha **App para computador** (Desktop app).
   > Não escolha "Aplicativo da Web": o Brisa é um aplicativo de computador
   > e usa o endereço local (`http://127.0.0.1`) para receber a resposta do
   > login. O Google já configura isso sozinho para o tipo computador —
   > não precisa cadastrar nenhum endereço de redirecionamento.
4. Em **Nome**, escreva `Brisa` e clique em **Criar**.
5. Vai aparecer uma tela com o **ID do cliente** e o **Segredo do cliente**.
   Clique em **Fazer download do JSON** (ou no ícone de download ao lado da
   credencial criada).

## Passo 5 — Colocar o arquivo no Brisa

1. O arquivo baixado vem com um nome parecido com
   `client_secret_123456789012-abc...apps.googleusercontent.com.json`.
   **Renomeie para `google-oauth.json`**.
2. Coloque o arquivo na pasta do Brisa, **no mesmo lugar onde está o
   `main.js`** (na versão de desenvolvimento, é a pasta do projeto
   `~/workspace/navegador/`).
3. **Não edite o conteúdo do arquivo.** Ele deve ter este formato (os valores
   abaixo são só um exemplo, com placeholders — não são credenciais reais):

   ```json
   {
     "installed": {
       "client_id": "SEU_CLIENT_ID_AQUI.apps.googleusercontent.com",
       "client_secret": "SEU_CLIENT_SECRET_AQUI",
       "redirect_uris": ["http://127.0.0.1"]
     }
   }
   ```

   O Brisa aceita tanto este formato quanto um JSON simples com
   `client_id` e `client_secret` direto na raiz.

4. Feche o Brisa e abra de novo (ele só lê o arquivo ao iniciar).

> ℹ️ Na versão instalada (pelo instalador `.exe`), o arquivo fica dentro da
> pasta de instalação do Brisa, junto do `main.js`. Na primeira vez que o
> Brisa abrir com o arquivo lá, ele copia o arquivo para a pasta de dados do
> usuário (que não é apagada nas atualizações) — então você só precisa
> colocar o arquivo uma vez. Mesmo assim, guarde uma cópia do arquivo num
> lugar seguro (só seu) para não precisar refazer o passo 4 se algum dia
> precisar.

## Passo 6 — Testar o login

1. Abra o Brisa e vá em **Configurações → Sincronizar pelo Google Drive**.
2. Clique em **Entrar com Google**. O navegador vai abrir a página do Google.
3. Escolha a sua conta do Google.
4. Vai aparecer um aviso **"O Google não verificou este app"**. Isso é
   normal: o Brisa é um app em teste, só para você, e o Google não verificou
   apps pessoais. Clique em **Avançado** e depois em
   **Acessar Brisa (não seguro)**.
5. Na tela de permissões, clique em **Permitir** (o Brisa pede acesso para ver
   o seu e-mail e para guardar o backup na pasta do aplicativo no Drive).
6. Vai aparecer a página **"Login concluído ✓"**. Pode fechar a janela e
   voltar ao Brisa.
7. Nas Configurações, deve aparecer **"Conectado como seu-e-mail ✓"**.
   Clique em **Sincronizar agora** para enviar o primeiro backup.

Pronto — a partir daí o histórico e os favoritos fazem backup no seu Google
Drive e podem ser restaurados em outro computador com a mesma conta.

---

## O que o Brisa sincroniza (e o que não sincroniza)

- **Sincroniza:** histórico de navegação e favoritos, guardados num arquivo
  `brisa-backup.json` na pasta do aplicativo no seu Google Drive
  (`appDataFolder`) — só o Brisa vê esse arquivo, ele não aparece no seu
  Drive normal.
- **Não é o Chrome Sync:** o Chrome Sync só existe no Chrome oficial. O
  Brisa **não** sincroniza senhas, abas abertas nem extensões por este
  botão (a sincronização PC ↔ celular, que inclui senhas e abas, usa o
  mesmo login do Google mais um código de sincronização — ver o README).
- Os tokens de login ficam cifrados na pasta de dados do Brisa, no cofre do
  sistema (Windows).

## Se der erro

| O que aparece | O que significa / o que fazer |
|---|---|
| *"A sincronização ainda não foi configurada"* | O `google-oauth.json` não está na pasta do Brisa ou o Brisa foi aberto antes de você colocar o arquivo. Confira o passo 5 e reinicie o Brisa. |
| *"O arquivo google-oauth.json está inválido"* | O arquivo está quebrado ou sem `client_id`. Baixe o JSON de novo no passo 4 e substitua o arquivo. |
| *"O Google recusou as credenciais"* | O `client_id` ou `client_secret` do arquivo está errado. Baixe o JSON de novo no passo 4. |
| *"Acesso bloqueado" / erro 403 ao entrar* | A conta que você usou não está na lista de usuários de teste. Refaça o passo 3 ("Adicionar você como usuário de teste") com o Gmail certo. |
| *"Sem conexão com o Google"* | Sem internet no momento. Verifique a conexão e tente de novo. |
| *"O login demorou demais e expirou"* | Você levou mais de 5 minutos na tela do Google. Clique em **Entrar com Google** de novo. |
| Precisa entrar de novo toda semana | Enquanto o app está com status **Em teste**, o Google faz o login expirar depois de 7 dias — é uma regra do Google para apps não verificados. É só entrar de novo; o backup continua no Drive. Para não expirar, o app precisaria passar pela verificação do Google (processo longo, com análise do Google) — fica para depois, se um dia o Brisa for publicado para outras pessoas. |

Se nada disso resolver, apague o `google-oauth.json` e refaça do passo 4 em
diante — é o caminho mais rápido.
