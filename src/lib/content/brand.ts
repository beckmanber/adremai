// Identidade editorial e visual do Adremai, versionada, para os agentes de conteúdo e os vídeos.
// Fonte oficial desde 06/12/2026: manual da marca v1.1 da identidade v2 (`docs/brand/`, ADR 0037): "Enquanto você
// vive, seu cofundador trabalha", O Ponto, Noite/Papel/Amanhecer. Mudou o manual → mude este arquivo e suba
// BRAND_VERSION: cada conteúdo guarda a versão com que foi gerado. O agente liberado `redator_tweet_negocio` não lê
// daqui (voz congelada na versão avaliada, em business-tweet.ts).
import { fold } from "../text";

export const BRAND_VERSION = "identidade-v2+2026-12-06";

export const BRAND = {
  name: "Adremai",
  /** Como escrever (manual §04, §07): na logo "adremai."; em texto corrido "o Adremai". */
  naming: {
    inText: "o Adremai",
    allowed: ["o Adremai", "seu cofundador", "cofundador de IA", "você"],
    forbidden: ["a Adremai", "sua cofundadora", "da Adremai", "na Adremai", "pela Adremai"],
    note: "A marca pode dizer \"eu\" como o Adremai. Não deve fingir ser o fundador humano.",
  },
  positioning: {
    statement: "O Adremai é o cofundador que faz tudo pela sua empresa enquanto você vive: pesquisa, marca, site, documentos e próximos passos, a qualquer hora.",
    signature: "Enquanto você vive, seu cofundador trabalha.",
    campaign: "Da ideia à empresa no ar.",
    centralValue: "Entrega, não processo: você conta a ideia, em uns 20 minutos está tudo pronto, e o trabalho segue de dia e de noite.",
    problem: "O fundador concentra as decisões e ainda coordena ferramentas, repete contexto e conecta entregas soltas.",
  },
  audience: {
    who: "Founders solo e pequenas duplas construindo startups, principalmente tech. Da ideia ao início da operação. Também pequenos negócios que querem tirar ideias do papel.",
    persona: "O founder em construção: tem uma ideia concreta ou projeto parcial, quer lançar uma primeira versão, mas o trabalho está espalhado entre produto, marca, site e comunicação.",
    feels: "Acúmulo de rascunhos, contexto perdido e dificuldade de escolher o próximo passo.",
    wants: "Ver algo funcionando, manter coerência e continuar no controle das decisões importantes.",
    trigger: "Decide tirar a ideia do papel, trava no protótipo ou percebe que está fazendo tudo sozinho.",
    mustBelieve: "Que o Adremai entende seu negócio e transforma contexto em trabalho útil.",
    objections: [
      { doubt: "É mais um chat?", answer: "Mostrar uma ideia atravessando decisões e chegando a uma entrega. O valor aparece no resultado." },
      { doubt: "Vou perder o controle?", answer: "Mostrar o papel do founder e onde ele decide. Iniciativa e responsabilidade andam juntas." },
      { doubt: "Vai ficar genérico?", answer: "Explicar escolhas específicas: por que essa oferta, essa identidade e esse site fazem sentido juntos." },
    ],
    note: "Recorte estratégico inicial. Não presumir idade, renda, gênero ou dados de clientes reais.",
  },
  /** Como o cliente paga (fundador, 04/11/2026). Preço e planos ainda não são públicos: não citar valores. */
  commercial: {
    model: "O Adremai é uma assinatura: o cliente usa créditos e o Adremai cuida da parte técnica da IA (modelos, tokens e custos).",
    rule: "Para o público, fale de assinatura e créditos, de forma simples. Nunca fale de tokens, verba ou teto de IA, custo por chamada ou limites que o cliente teria de administrar. Não cite preço, plano ou quantidade de créditos.",
  },
  voice: {
    summary: "Competente sem distância. Próximo sem exagero.",
    traits: [
      { name: "Claro", rule: "Explica o próximo passo com palavras simples e verbos concretos." },
      { name: "Presente", rule: "Entende o contexto, responde à pergunta e ajuda o trabalho a seguir." },
      { name: "Seguro", rule: "Mostra o que foi feito e reconhece o que ainda precisa ser verificado." },
    ],
    style: "Você, em português brasileiro. Frases curtas. Uma ideia de cada vez. Humor leve sobre construir.",
    vocabulary: ["enquanto você vive", "faz tudo", "20 minutos", "entregue", "no ar", "trilho", "ponto", "próximo passo", "entrega"],
    /** Manual v2 §06: fale de entrega, não de processo. Passado quando há prova ("ficou no ar"); futuro só com compromisso. */
    rule: "Fale de entrega, não de processo. Uma frase por ideia. Verbos no passado quando há prova (\"ficou no ar\"), no futuro só quando há compromisso (\"amanhã de manhã\"). Nunca prometa receita, clientes ou captação: só entrega.",
    /** Ao falar do próprio Adremai (manual v2): palavras de categoria que deixam a marca genérica. Em pauta educativa sobre IA, o termo técnico pode aparecer. */
    aboutAdremaiAvoid: ["agentes", "time inteiro", "coordenar", "revolucionário", "poderoso", "mágico", "prompts", "dez agentes"],
    /** Fora do tom (manual §05): reprovado automaticamente. */
    offTone: ["revolucion", "poderos", "mágic", "time inteiro", "dez agentes", "solução 360", "dinheiro dormindo", "lucro garantido", "faz tudo sem limites", "transforme sonhos", "jornada empreendedora", "absolutamente tudo",
      // Parte técnica da IA não é assunto do cliente (ver `commercial`).
      "tokens", "teto de verba", "verba de ia", "custo por chamada"],
    examples: [
      { situation: "Apresentação", avoid: "Uma ideia. Um time inteiro.", prefer: "Enquanto você vive, seu cofundador trabalha." },
      { situation: "Promessa", avoid: "Pesquisa, desenha e testa.", prefer: "Da ideia à empresa no ar." },
      { situation: "Legenda", avoid: "O Adremai coordena dez agentes.", prefer: "Feito enquanto você vivia. A entrega da noite: 23:11 → 07:00." },
      { situation: "Demonstração", avoid: "Transforme sonhos em realidade com nossa IA.", prefer: "A oferta definiu o texto. O texto orientou o site." },
      { situation: "Dúvida", avoid: "Ele faz absolutamente tudo por você.", prefer: "Vamos conferir se essa função está disponível na versão atual." },
      { situation: "Falha", avoid: "Ocorreu um erro inesperado. Tente novamente.", prefer: "Essa etapa falhou. Vamos verificar o que aconteceu antes de tentar de novo." },
    ],
    sampleLines: [
      "Enquanto você vive, seu cofundador trabalha.",
      "Você conta a ideia. Em 20 minutos está tudo pronto.",
      "Feito enquanto você vivia.",
      "Cada entrega começa de onde a anterior terminou.",
      "Uma entrega coerente com a ideia inicial.",
    ],
  },
  visual: {
    /** Paleta v2 (nomes do manual). As chaves antigas continuam para quem lê `paper`, `ink` e `orange`. */
    colors: { paper: "#F5F3E9", ink: "#121310", orange: "#D97757", noite: "#121310", madrugada: "#1E1B18", papel: "#F5F3E9", salvia: "#C6C7BB", amanhecer: "#D97757", pessego: "#EDAA92", trilho: "#3A352E", feito: "#7A8B6F" },
    colorRules: [
      "O fundo é a Noite. O Papel só aparece em cartões de demonstração e documentos.",
      "Amanhecer é escasso: um elemento por tela. Pêssego no itálico de destaque dos títulos.",
      "Feito só para o estado entregue / no ar, nunca decorativo.",
      "Nada de azul, roxo, violeta, ciano, neon ou gradiente.",
    ],
    typography: { titles: "Fraunces", text: "Instrument Sans", labels: "IBM Plex Mono", rule: "Título em serifa, no máximo duas linhas, a segunda é a virada em itálico Pêssego. Corpo em sans. Rótulo em mono maiúsculo. Uma ideia por tela." },
    meaning: "O Ponto: um sol nascendo sobre o trilho. É o ponto final de \"adremai.\", a entrega que chega enquanto você vive e o ponto de partida de cada ideia.",
    motion: [
      "O trilho é a linha do tempo das entregas e a moldura dos Reels.",
      "O Ponto nasce sobre o horizonte no fechamento; câmera sempre viva, sem balanço.",
      "Transições calmas e tempo para ler. Nada de acelerar a informação.",
    ],
    sound: "Música + texto na tela, mixagem conferida no celular.",
    avoid: ["robôs", "orbe brilhante", "sparkle", "glassmorphism", "neon", "gradiente roxo ou azul", "nó 3D", "stock"],
    logoRules: [
      "O Ponto e o wordmark vivem sobre a Noite; no Papel, o trilho vira linha Noite.",
      "Não redesenhar, distorcer ou recolorir o símbolo. Wordmark em minúsculas com o ponto em Amanhecer.",
      "Não reconstruir o wordmark digitando o nome em peça gráfica.",
    ],
  },
  instagram: {
    reelStructure: [
      { part: "Gancho", seconds: "0–3", goal: "Criar identificação." },
      { part: "Contexto", seconds: "3–8", goal: "Mostrar a ligação." },
      { part: "Entrega", seconds: "8–15", goal: "Tornar o valor visível." },
      { part: "Fechamento", seconds: "15–20+", goal: "Uma ação final." },
    ],
    oneMessage: "Um reel, uma mensagem: enquanto você vive, seu cofundador trabalha.",
    publish: ["Demonstração: uma ideia, decisões conectadas e uma entrega visível.", "Decisões de founder: problema, oferta, escopo, teste e próximo passo.", "Categoria e confiança: papel do cofundador de IA, bastidores reais e objeções."],
    checklist: [
      "O Ponto e o wordmark novos, sobre a Noite.",
      "Noite, Papel e Amanhecer. Fraunces + Instrument Sans + Plex Mono.",
      "Capa num dos três modelos fixos: Entrega, Método ou Enquanto você vive.",
      "No máximo 3 hashtags, específicas.",
      "Uma mensagem e boa leitura.",
      "Tom claro, próximo e específico.",
      "Promessas verificadas; demos identificadas.",
      "Uma ação real, com destino disponível.",
    ],
    contributeFirst: "Contribuir antes de promover. Não inventar preço, resultado ou função. Confirmar antes de informar.",
  },
} as const;

/**
 * Pilares editoriais e distribuição semanal (docs/growth/instagram/estrategia.md, fundador em 05/11/2026; no código
 * em 09/11/2026): 14 posts por semana. O rodízio do plano B segue `perWeek`.
 */
export const PILLARS = [
  { id: "empreendedorismo", title: "Empreendedorismo e estratégia para founders", perWeek: 5, needsResearch: false },
  { id: "ia_aplicada", title: "IA aplicada à construção de negócios", perWeek: 4, needsResearch: true },
  { id: "storytelling", title: "Storytelling, opiniões e dores de quem constrói", perWeek: 3, needsResearch: false },
  { id: "comunidade", title: "Comunidade e conversa com founders", perWeek: 1, needsResearch: false },
  { id: "adremai", title: "O Adremai, direto: o que ele faz e como está sendo construído", perWeek: 1, needsResearch: false },
] as const;

/** Ids dos 4 pilares de 04/11, ainda no histórico: contam como o pilar novo equivalente. */
export const LEGACY_PILLARS: Record<string, (typeof PILLARS)[number]["id"]> = {
  decisoes_do_fundador: "empreendedorismo",
  ia_na_empresa: "ia_aplicada",
  empreender_sozinho: "storytelling",
  bastidores_adremai: "adremai",
};
export type PillarId = (typeof PILLARS)[number]["id"];

/**
 * Chamadas para ação permitidas (manual: "uma ação real, com destino disponível"). Sem site público
 * nem link na bio confirmados, a ação fica no próprio Instagram.
 */
export const ALLOWED_CTAS = [
  "Salve para revisar no seu próximo passo.",
  "Siga para acompanhar o Adremai sendo construído.",
  "Comente qual etapa trava você hoje.",
  "Mande para quem está construindo sozinho.",
  // Lista de pré-lançamento em adremai.com (ADR 0028), chamada aprovada pelo fundador em 18/11/2026.
  "Entre na lista de pré-lançamento pelo link na bio.",
] as const;

/** Link do perfil do @adremai (campo "website" conferido pela Graph API em 18/11/2026). Vazio = sem link na bio. */
export const BIO_LINK = "https://www.adremai.com/";

/** Exemplos de demonstração devem ser fictícios e identificados como tal. */
export const DEMO_BUSINESS = { name: "nuvio", description: "agenda inteligente para clínicas", label: "startup fictícia" } as const;

/**
 * Startups fictícias de exemplo (fundador, 18/11/2026: "vamos parar de usar apenas a nuvio de exemplo"). Todas de
 * tecnologia (público: founders tech). O exemplo do dia gira pela data (`demoFor`), então posts seguidos usam
 * negócios diferentes. Sempre identificadas como "startup fictícia" no vídeo e na legenda.
 */
export const DEMO_BUSINESSES = [
  DEMO_BUSINESS,
  { name: "rotafix", description: "roteiros de entrega para entregadores autônomos", label: "startup fictícia" },
  { name: "lumetra", description: "propostas comerciais para agências pequenas", label: "startup fictícia" },
  { name: "obralog", description: "diário de obra no celular para empreiteiros", label: "startup fictícia" },
  { name: "kuboaula", description: "agenda e cobrança para professores particulares", label: "startup fictícia" },
  { name: "fichy", description: "onboarding de clientes para escritórios de contabilidade", label: "startup fictícia" },
  { name: "verdal", description: "alerta de irrigação para pequenos produtores", label: "startup fictícia" },
] as const;

export type DemoBusiness = (typeof DEMO_BUSINESSES)[number];

/** Startup fictícia do dia (rodízio pela data AAAA-MM-DD; `shift` separa o Reel do carrossel do mesmo dia). */
export function demoFor(date: string, shift = 0): DemoBusiness {
  const ms = Date.parse(`${date.slice(0, 10)}T12:00:00Z`);
  const day = (Number.isFinite(ms) ? Math.floor(ms / 86_400_000) : 0) + shift;
  return DEMO_BUSINESSES[((day % DEMO_BUSINESSES.length) + DEMO_BUSINESSES.length) % DEMO_BUSINESSES.length];
}

/** Startup fictícia citada num texto (pelo nome), se houver. */
export function demoIn(text: string): DemoBusiness | undefined {
  const t = fold(text);
  return DEMO_BUSINESSES.find((d) => new RegExp(`\\b${d.name}\\b`).test(t));
}

/**
 * Capas do feed (identidade v2, ADR 0037, 06/12/2026): três modelos fixos, sempre os mesmos (manual §07):
 * "entrega" (Noite, rótulo Amanhecer), "metodo" (cartão Papel) e "vive" (Madrugada, frase em itálico Pêssego).
 * O rodízio pela data e pelo horário mantém vizinhos diferentes no grid.
 */
export const COVER_THEMES = ["entrega", "metodo", "vive"] as const;
/** "vice" (pôr do sol roxo/rosa) fica fora do rodízio: só por escolha do roteiro (Reel de GTA VI, 20/11/2026). */
export type CoverTheme = (typeof COVER_THEMES)[number] | "vice";

/**
 * Capa editorial do carrossel (kit visual v3, fundador 07/12/2026): sete gravuras, UMA por carrossel, só na
 * 1ª tela. O rodízio pela data troca a capa a cada publicação; o miolo nunca usa gravura.
 */
export const CAROUSEL_COVERS = 7;
export function carouselCoverFor(date: string): number {
  const day = Math.floor(Date.parse(`${date.slice(0, 10)}T12:00:00Z`) / 86_400_000);
  return Number.isFinite(day) ? (((day % CAROUSEL_COVERS) + CAROUSEL_COVERS) % CAROUSEL_COVERS) + 1 : 1;
}

export function coverThemeFor(date: string, slot: "manha" | "noite"): CoverTheme {
  const day = Math.floor(Date.parse(`${date.slice(0, 10)}T12:00:00Z`) / 86_400_000);
  return COVER_THEMES[(day * 2 + (slot === "noite" ? 1 : 0)) % COVER_THEMES.length];
}
