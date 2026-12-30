import type { CarouselSlide } from "./Carousel";

// Carrossel "O que é o Adremai" (04/11/2026). Texto conferido contra o registro de evidências
// (src/lib/content/evidence.ts): o que é visão aparece como direção ("estamos construindo"), o que existe
// aparece como fato. Nada de preço, número ou resultado inventado.
export const O_QUE_E_O_ADREMAI: CarouselSlide[] = [
  {
    kind: "gancho",
    kicker: "Para quem constrói sozinho",
    title: ["Você tem a ideia.", "Quem faz", "o resto?"],
    accent: "o resto?",
    body: "Produto, marca, site, conteúdo, lançamento. Tudo cabe numa cabeça só, até não caber.",
  },
  {
    kind: "problema",
    kicker: "O problema",
    title: ["O trabalho se espalha.", "O contexto se perde."],
    pills: ["pesquisa", "nome", "identidade", "site", "textos", "posts", "anúncios", "e-mail"],
    body: "Cada ferramenta começa do zero. E a decisão de ontem não chega no trabalho de hoje.",
  },
  {
    kind: "afirmacao",
    kicker: "O Adremai",
    title: ["Um cofundador", "de IA."],
    accent: "de IA.",
    body: "Você conversa. Ele pesquisa, propõe, executa e mostra a entrega, mantendo o contexto do negócio de uma etapa para a outra.",
    tag: "Direção do produto, em construção",
  },
  {
    kind: "passos",
    kicker: "Como ele trabalha",
    title: ["Da ideia ao", "próximo passo"],
    steps: [
      { title: "Você conta a ideia", text: "Ou o que já existe: ele aproveita o que está bom." },
      { title: "Ele pesquisa e propõe", text: "Com fonte registrada. O que falta vira hipótese." },
      { title: "Você decide", text: "As escolhas importantes continuam suas." },
      { title: "Ele executa e mostra", text: "Cada entrega começa de onde a anterior terminou." },
    ],
  },
  {
    kind: "lista",
    kicker: "Você no controle",
    title: ["Iniciativa com", "responsabilidade."],
    items: [
      { title: "Nada sai sem você", text: "Publicar, conectar conta ou gastar pede a sua autorização." },
      { title: "Simples de usar", text: "Assinatura com créditos. A parte técnica da IA fica por conta do Adremai." },
      { title: "Agentes com limites", text: "Eles não alteram a própria plataforma. Restrição técnica, testada." },
    ],
  },
  {
    kind: "afirmacao",
    kicker: "Bastidores",
    title: ["Construído", "em público."],
    accent: "em público.",
    body: "Cada mudança concluída vira um post no diário do X. Os vídeos daqui são feitos em código, com sons sintetizados.",
  },
  {
    kind: "fechamento",
    title: ["Seu cofundador de IA", "para fazer o negócio avançar."],
    cta: "Siga para acompanhar",
  },
];
