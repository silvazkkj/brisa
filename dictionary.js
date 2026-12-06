/**
 * Brisa — Dicionário com duplo clique (v1.0.6, lote 6).
 *
 * Duplo clique numa palavra mostra o significado num popup. Fontes:
 *  1. Dicionário embutido (palavras comuns do pt-BR, offline);
 *  2. API pública do Dicionário Aberto (https://api.dicionario-aberto.net)
 *     quando houver rede.
 * Sem rede e sem a palavra no dicionário embutido, mostra honestamente
 * "definição indisponível offline" — nunca inventa significado.
 */
'use strict';

// Dicionário embutido (offline) — palavras comuns do dia a dia.
const EMBEDDED = {
  casa: 'Moradia; lugar onde se vive.',
  tempo: 'Duração das coisas; estado do clima.',
  vida: 'Existência; o período entre nascer e morrer.',
  amor: 'Sentimento de afeição profunda por alguém.',
  trabalho: 'Atividade profissional; esforço para produzir algo.',
  dinheiro: 'Moeda; meio de troca para comprar bens e serviços.',
  escola: 'Instituição de ensino.',
  livro: 'Obra escrita, impressa ou digital, formada por páginas.',
  computador: 'Máquina que processa informações e executa programas.',
  internet: 'Rede mundial de computadores interligados.',
  telefone: 'Aparelho para comunicação por voz à distância.',
  carro: 'Veículo automotor de quatro rodas para transporte.',
  cidade: 'Aglomerado urbano com ruas, casas e serviços.',
  familia: 'Grupo de pessoas ligadas por parentesco.',
  família: 'Grupo de pessoas ligadas por parentesco.',
  amigo: 'Pessoa com quem se tem amizade.',
  saude: 'Estado de bem-estar físico e mental.',
  saúde: 'Estado de bem-estar físico e mental.',
  feliz: 'Que sente felicidade; contente.',
  triste: 'Que sente tristeza; abatido.',
  rapido: 'Que se move ou acontece com velocidade.',
  rápido: 'Que se move ou acontece com velocidade.',
  devagar: 'Lentamente; sem pressa.',
  grande: 'De tamanho considerável; extenso.',
  pequeno: 'De tamanho reduzido.',
  bonito: 'Que agrada aos olhos; belo.',
  feio: 'Que desagrada aos olhos.',
  novo: 'Recente; que ainda não foi usado.',
  velho: 'Antigo; de idade avançada.',
  agua: 'Líquido incolor que cobre a maior parte da Terra.',
  água: 'Líquido incolor que cobre a maior parte da Terra.',
  comida: 'Aquilo que se come; alimento.',
  pao: 'Alimento feito de farinha, água e fermento, assado no forno.',
  pão: 'Alimento feito de farinha, água e fermento, assado no forno.',
  vento: 'Ar em movimento.',
  brisa: 'Vento leve e suave.',
  sol: 'Estrela que ilumina e aquece a Terra.',
  lua: 'Satélite natural da Terra, visível à noite.',
  estrela: 'Astro que brilha no céu à noite.',
  mar: 'Grande massa de água salgada.',
  rio: 'Curso natural de água que corre para o mar.',
  flor: 'Parte da planta, geralmente colorida e perfumada.',
  arvore: 'Planta de tronco lenhoso, com galhos e folhas.',
  árvore: 'Planta de tronco lenhoso, com galhos e folhas.',
  cachorro: 'Animal doméstico de quatro patas, conhecido como o melhor amigo do homem.',
  gato: 'Animal doméstico felino, de hábitos independentes.',
  musica: 'Arte de combinar sons de forma agradável.',
  música: 'Arte de combinar sons de forma agradável.',
  filme: 'Obra cinematográfica; história contada em imagens em movimento.',
  jogo: 'Atividade de entretenimento com regras.',
  esporte: 'Atividade física com regras, praticada por lazer ou competição.',
  futebol: 'Esporte com bola jogado com os pés, o mais popular do Brasil.',
  viagem: 'Deslocamento para outro lugar, geralmente por lazer.',
  sonho: 'Desejo; imagens e histórias que a mente cria enquanto dormimos.',
  medo: 'Sentimento de apreensão diante de um perigo.',
  coragem: 'Capacidade de enfrentar o medo.',
  paz: 'Ausência de guerra ou conflito; tranquilidade.',
  guerra: 'Conflito armado entre países ou grupos.',
  verdade: 'Aquilo que é real; conformidade com os fatos.',
  mentira: 'Afirmação falsa, dita para enganar.',
  'dia': 'Período de 24 horas; parte clara do dia.',
  noite: 'Período escuro do dia, entre o pôr e o nascer do sol.',
  manha: 'Período da manhã, do nascer do sol ao meio-dia.',
  manhã: 'Período da manhã, do nascer do sol ao meio-dia.',
  tarde: 'Período entre o meio-dia e o pôr do sol.',
  hoje: 'Neste dia; no dia atual.',
  ontem: 'No dia anterior ao atual.',
  'amanha': 'No dia seguinte ao atual.',
  amanhã: 'No dia seguinte ao atual.',
  sempre: 'Em todo o tempo; todas as vezes.',
  nunca: 'Em nenhum tempo; jamais.',
  talvez: 'Possivelmente; pode ser.',
  obrigado: 'Expressão de agradecimento.',
  desculpa: 'Pedido de perdão.',
  palavra: 'Unidade da língua, formada por letras, com significado.',
  significado: 'Sentido de uma palavra ou expressão.',
  idioma: 'Língua falada por um povo.',
  portugues: 'Língua oficial do Brasil e de Portugal.',
  português: 'Língua oficial do Brasil e de Portugal.',
  brasil: 'País da América do Sul, o maior do continente.',
  mundo: 'A Terra; o conjunto de tudo o que existe.',
  ceu: 'Espaço acima da Terra onde estão o sol, a lua e as estrelas.',
  céu: 'Espaço acima da Terra onde estão o sol, a lua e as estrelas.',
  terra: 'Planeta onde vivemos; solo, chão.',
  fogo: 'Chama; combustão que produz luz e calor.',
  luz: 'Radiação que permite enxergar.',
  sombra: 'Área escura formada quando algo bloqueia a luz.',
  chuva: 'Água que cai das nuvens.',
  neve: 'Precipitação de cristais de gelo.',
  pedra: 'Material sólido e duro, formado na natureza.',
  ouro: 'Metal precioso de cor amarela.',
  prata: 'Metal precioso de cor branca e brilhante.',
  ferro: 'Metal duro, usado em ferramentas e construções.',
};

async function lookupOnline(word, fetchImpl) {
  const impl = fetchImpl || fetch;
  const url = 'https://api.dicionario-aberto.net/word/' + encodeURIComponent(word.toLowerCase());
  const res = await impl(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error('Dicionário online respondeu ' + res.status + '.');
  const data = await res.json();
  if (!data || !data.length || !data[0].xml) return null;
  const xml = String(data[0].xml);
  const defMatch = /<def>([\s\S]*?)<\/def>/i.exec(xml);
  if (!defMatch) return null;
  const clean = defMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return clean ? { definition: clean, source: 'Dicionário Aberto' } : null;
}

async function lookup(word, fetchImpl) {
  const w = String(word || '').trim().toLowerCase();
  if (!w || w.length > 40 || !/^[a-zà-úç-]+$/i.test(w)) return { found: false, word: w };
  if (EMBEDDED[w]) return { found: true, word: w, definition: EMBEDDED[w], source: 'dicionário do Brisa (offline)' };
  try {
    const online = await lookupOnline(w, fetchImpl);
    if (online) return { found: true, word: w, ...online };
  } catch (err) {
    return { found: false, word: w, error: 'offline', message: 'Definição indisponível offline — sem internet, só as palavras do dicionário embutido funcionam.' };
  }
  return { found: false, word: w, message: 'Nenhuma definição encontrada para "' + w + '".' };
}

module.exports = { EMBEDDED, lookup, lookupOnline };
