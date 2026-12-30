import type { ReelScript } from "./script";

// Roteiros de REFERÊNCIA escritos à mão (Claude Code, 04/11/2026) para validar formato, vídeo e critérios
// antes e além das gerações reais. Não são saída do agente: o modo simulado do gerador devolve o primeiro,
// marcado como simulado, e ele nunca é publicado automaticamente.

/** Decisões de founder: cinco apostas disputam a primeira versão; uma vence e vira teste. */
export const SAMPLE_SCRIPT: ReelScript = {
  pilar: "empreendedorismo",
  pauta: "A primeira versão precisa responder uma pergunta, não provar cinco coisas ao mesmo tempo.",
  objetivo: "O founder sai sabendo escolher a única hipótese que o primeiro lançamento vai testar.",
  argumento: "Quando oferta, preço, público e canal mudam juntos, nenhum resultado ensina nada. Uma hipótese por vez transforma o lançamento em aprendizado.",
  cenas: [
    { tipo: "gancho", rotulo: "Decisões de founder", linhas: ["Sua primeira versão", "tenta provar", "cinco coisas?"], enfase: "cinco coisas", narracao: "", evidencias: [], fontes: [] },
    {
      tipo: "afirmacao", rotulo: "O problema", linhas: ["Quando tudo muda,", "nada é aprendido."], enfase: "nada é aprendido",
      apoio: "Se o lançamento falha, você não sabe se foi a oferta, o preço, o público ou o canal.", narracao: "", evidencias: [], fontes: [],
    },
    {
      tipo: "escolha", titulo: "Cinco apostas, um lançamento", opcoes: ["Preço novo", "Público novo", "Canal novo", "Oferta nova", "Site novo"], escolhida: 3,
      motivo: "Uma aposta por vez: a única que o resultado consegue explicar.", narracao: "", evidencias: [], fontes: [],
    },
    {
      tipo: "experimento", hipotese: "Clínicas pequenas confirmam mais consultas com lembrete?",
      passos: ["Defina o número", "Lance só o lembrete", "Meça por duas semanas", "Leia o resultado"],
      resultado: { rotulo: "Decisão", texto: "Manter, ajustar ou trocar a aposta." }, narracao: "", evidencias: [], fontes: [],
    },
    {
      tipo: "lista", titulo: "Antes de lançar, responda",
      itens: [
        { rotulo: "Quem sente a dor?", detalhe: "Um público que você alcança nesta semana." },
        { rotulo: "O que muda para ele?", detalhe: "Uma promessa que dá para conferir no uso." },
        { rotulo: "Como você vai medir?", detalhe: "Um número decidido antes, não depois." },
      ],
      narracao: "", evidencias: [], fontes: [],
    },
    { tipo: "fechamento", linha: "Uma hipótese por vez. O resto espera.", narracao: "", evidencias: [], fontes: [] },
  ],
  legenda: {
    abertura: "Primeira versão não é vitrine. É uma pergunta bem feita.",
    corpo: "Quando oferta, preço, público e canal mudam juntos, o resultado não diz o que funcionou.\n\nAntes de construir, escreva a hipótese que o lançamento vai responder, o público que você alcança nesta semana e o número que decide se ela passou.\n\nO resto entra na próxima versão.",
    chamada: "Salve para revisar no seu próximo passo.",
    hashtags: ["#empreendedorismo", "#startups", "#founders"],
  },
  capa: { rotulo: "Decisões de founder", linhas: ["Uma hipótese", "por vez."] },
  afirmacoes: [],
  marcas: { exemplos: ["cinco apostas ao mesmo tempo", "clínicas e lembrete de consulta"], palavras_chave: ["hipótese", "primeira versão", "métrica de decisão"] },
  variacao: { layout: "esquerda", ritmo: "dinamico" },
};

/** Empreender sozinho: o contexto que se perde entre ferramentas (outra estrutura, outro layout, outro ritmo). */
export const SAMPLE_SCRIPT_2: ReelScript = {
  pilar: "storytelling",
  pauta: "Quem empreende sozinho perde contexto entre ferramentas e repete a mesma explicação.",
  objetivo: "O founder sai com um ritual simples para manter as decisões num lugar só.",
  argumento: "Decisão espalhada vira retrabalho; um documento vivo, revisado toda semana, devolve o contexto sem depender da memória.",
  cenas: [
    { tipo: "gancho", rotulo: "Empreender sozinho", linhas: ["Você explica a", "mesma ideia", "toda semana?"], enfase: "toda semana", narracao: "", evidencias: [], fontes: [] },
    {
      tipo: "contraste", titulo: "Onde o contexto se perde",
      antes: { rotulo: "Hoje", texto: "Notas no celular, planilha no drive e decisões no chat." },
      depois: { rotulo: "Melhor", texto: "Um documento vivo com o que já foi decidido." },
      narracao: "", evidencias: [], fontes: [],
    },
    {
      tipo: "documento", rotulo: "Documento vivo", titulo: "Decisões",
      linhas: [
        { chave: "Público", valor: "clínicas pequenas" },
        { chave: "Oferta", valor: "lembrete de consulta" },
        { chave: "Não agora", valor: "aplicativo próprio" },
        { chave: "Próximo", valor: "testar com dez clínicas" },
      ],
      narracao: "", evidencias: [], fontes: [],
    },
    { tipo: "passos", titulo: "Toda segunda-feira", passos: ["Releia as decisões", "Risque o que mudou", "Escolha um próximo passo"], narracao: "", evidencias: [], fontes: [] },
    { tipo: "destaque", citacao: "Contexto escrito é contexto que não depende da sua memória.", narracao: "", evidencias: [], fontes: [] },
    { tipo: "fechamento", linha: "Escreva uma vez. Use toda semana.", narracao: "", evidencias: [], fontes: [] },
  ],
  legenda: {
    abertura: "Se você explica a mesma ideia toda semana, o problema não é a ideia.",
    corpo: "Notas no celular, planilha no drive e decisões perdidas no chat fazem você recomeçar sempre do zero.\n\nUm documento vivo com público, oferta, o que fica para depois e o próximo passo resolve mais do que outra ferramenta.\n\nRevise toda segunda-feira e risque o que mudou.",
    chamada: "Mande para quem está construindo sozinho.",
    hashtags: ["#empreendedorismo", "#founders", "#produtividade"],
  },
  capa: { rotulo: "Empreender sozinho", linhas: ["Contexto não", "mora na memória."] },
  afirmacoes: [],
  marcas: { exemplos: ["notas, planilha e chat espalhados", "documento vivo semanal"], palavras_chave: ["contexto", "documento vivo", "ritual semanal"] },
  variacao: { layout: "centro", ritmo: "calmo" },
};
