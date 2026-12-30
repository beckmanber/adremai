import { z } from "zod";
import { restrictedTopics } from "../../../build/spec";
import type { Block } from "../../../documents/model";
import {
  ALERT_JSON, AlertSchema, allStrings, FINDING_JSON, FindingSchema, findingText, GAP_JSON, GapSchema, js, sourcesBlocks,
  type CreationContract, type CreationInput, t
} from "../contract";
import type { Source } from "../sources";

// Estrategista (fase discovery → entrega "estrategia"). Com ideia do fundador: enquadra, testa
// contra o mercado e propõe a tese. Sem ideia (botão dado): pesquisa oportunidades atuais no
// ângulo sorteado, compara três e escolhe uma, com evidência de fontes reais.

const Oportunidade = z.object({
  ideia: t(300).min(1), problema: t(400).min(1), publico: t(300).min(1), por_que_agora: t(500).min(1),
  evidencias: z.array(FindingSchema).max(4),
});

const EstrategiaOut = z.object({
  resumo: t(1200).min(1),
  origem: z.enum(["ideia_do_fundador", "concebida_pelo_cofundador"]),
  oportunidades: z.array(Oportunidade).min(1).max(3),
  escolhida: z.object({ indice: z.number().int().min(0).max(2), justificativa: t(700).min(1) }),
  tese: z.object({
    ideia: t(300).min(1), problema: t(500).min(1), publico_alvo: t(400).min(1), proposta_de_valor: t(400).min(1),
    diferencial: t(400).min(1), modelo_de_receita: t(400).min(1), por_que_agora: t(500).min(1),
  }),
  achados: z.array(FindingSchema).max(10),
  riscos: z.array(z.object({ risco: t(300).min(1), mitigacao: t(300) })).max(5),
  hipoteses: z.array(z.object({ hipotese: t(400).min(1), como_validar: t(400), criterio_de_sucesso: t(300) })).min(1).max(5),
  experimento_inicial: z.object({ descricao: t(600).min(1), metrica: t(200).min(1), meta_proposta: t(200).min(1), prazo_dias: z.number().int().min(1).max(90) }),
  lacunas: z.array(GapSchema).max(5),
  alertas: z.array(AlertSchema).max(3),
  limites: t(600),
});
export type EstrategiaT = z.infer<typeof EstrategiaOut>;

const JSON_SCHEMA = js.obj({
  resumo: js.str("Até 3 frases: a tese escolhida e por quê."),
  origem: js.enum(["ideia_do_fundador", "concebida_pelo_cofundador"]),
  oportunidades: js.arr(js.obj({
    ideia: js.str("Negócio em uma frase."), problema: js.str("Dor concreta de quem."), publico: js.str("Quem paga."),
    por_que_agora: js.str("O que mudou recentemente (com base na pesquisa)."),
    evidencias: js.arr(FINDING_JSON, "Até 4 evidências da pesquisa."),
  }), "1 se o fundador trouxe a ideia; 3 se você concebeu (botão dado)."),
  escolhida: js.obj({ indice: js.int("Índice (0, 1 ou 2) da oportunidade escolhida.", [0, 1, 2]), justificativa: js.str("Por que esta, comparando com as outras.") }),
  tese: js.obj({
    ideia: js.str("O negócio em uma frase."), problema: js.str(""), publico_alvo: js.str("Perfil de cliente ideal, concreto."),
    proposta_de_valor: js.str(""), diferencial: js.str("Contra os concorrentes encontrados."),
    modelo_de_receita: js.str("Proposta a testar, não fato."), por_que_agora: js.str(""),
  }),
  achados: js.arr(FINDING_JSON, "Até 10 sinais de mercado, tendências e fatos que sustentam a tese."),
  riscos: js.arr(js.obj({ risco: js.str(""), mitigacao: js.str("") }), "Até 5."),
  hipoteses: js.arr(js.obj({ hipotese: js.str(""), como_validar: js.str(""), criterio_de_sucesso: js.str("") }), "1 a 5, as que mais mudam a decisão."),
  experimento_inicial: js.obj({
    descricao: js.str("Teste barato de demanda nas próximas semanas."), metrica: js.str(""),
    meta_proposta: js.str("Meta proposta a testar."), prazo_dias: js.int("Entre 1 e 90."),
  }),
  lacunas: js.arr(GAP_JSON, "Até 5."),
  alertas: js.arr(ALERT_JSON, "Até 3."),
  limites: js.str("Até 2 frases: o que a pesquisa não permite concluir."),
});

const BRIEF_IDEA = `Pesquise a ideia do fundador contra o mercado atual: o problema existe e é recente? Quem já resolve (concorrentes diretos e substitutos)? O que mudou nos últimos 12 a 24 meses (tecnologia, regulação, comportamento, custo) que abre ou fecha a janela? Há sinais de demanda (comunidades, buscas, vagas, investimentos, lançamentos)? Procure fontes brasileiras e internacionais.`;

const BRIEF_DICE = (a: NonNullable<CreationInput["angle"]>) => `O fundador não trouxe ideia: conceba a startup. Ponto de partida sorteado (pode desviar se a pesquisa mostrar oportunidade melhor, explicando por quê): setor "${a.setor}", cliente "${a.cliente}", modelo "${a.modelo}".
Pesquise tendências e problemas atuais e concretos deste espaço no Brasil e no mundo: o que mudou nos últimos 12 a 24 meses, dores relatadas por clientes, lacunas deixadas pelos concorrentes, regulação nova, investimentos e lançamentos recentes. Levante pelo menos três oportunidades diferentes, cada uma com evidências, para depois escolher uma.
Evite, como primeiro produto, negócios que dependam de dados pessoais sensíveis (saúde, biometria etc.), de público infantil, de licença financeira ou de capital intensivo: o site inicial precisa ser possível sem avaliação profissional prévia.`;

export const estrategiaContract: CreationContract<EstrategiaT> = {
  kind: "estrategia",
  prefix: "E",
  schema: EstrategiaOut,
  jsonSchema: JSON_SCHEMA,
  minSources: 6,
  requirements: [
    "Com ideia do fundador: origem \"ideia_do_fundador\" e exatamente 1 oportunidade. Sem ideia (botão dado): origem \"concebida_pelo_cofundador\" e 2 ou 3 oportunidades comparadas.",
    "Cada oportunidade precisa de pelo menos 1 evidência do tipo \"fato_pesquisado\" com id de fonte do registro; oportunidade sem isso não pode entrar na lista.",
    "Pelo menos 3 achados do tipo \"fato_pesquisado\".",
    "\"escolhida.indice\" aponta para uma das oportunidades listadas (começa em 0).",
  ],
  minDomains: 4,
  brief: (input) => (input.decisions.ideia ? BRIEF_IDEA : BRIEF_DICE(input.angle ?? { setor: "software B2B", cliente: "pequenas empresas", modelo: "assinatura" })),
  findings: (o) => [...o.achados, ...o.oportunidades.flatMap((x) => x.evidencias)],
  texts: (o) => allStrings(o),
  alerts: (o) => o.alertas,
  gates: (o, g) => {
    const founderIdea = Boolean(g.input.decisions.ideia);
    const gates = [];
    const shapeOk = founderIdea ? o.origem === "ideia_do_fundador" && o.oportunidades.length === 1
      : o.origem === "concebida_pelo_cofundador" && o.oportunidades.length >= 2;
    gates.push({ id: "origem_coerente", hard: true, passed: shapeOk,
      detail: founderIdea ? "com ideia do fundador: origem ideia_do_fundador e 1 oportunidade" : "botão dado: origem concebida e ao menos 2 oportunidades comparadas" });
    gates.push({ id: "escolha_valida", hard: true, passed: o.escolhida.indice < o.oportunidades.length });
    const evidenced = o.oportunidades.filter((x) => x.evidencias.some((e) => e.tipo === "fato_pesquisado" && e.fontes.length > 0)).length;
    gates.push({ id: "oportunidades_com_evidencia", hard: true, passed: evidenced === o.oportunidades.length,
      detail: `${evidenced}/${o.oportunidades.length} oportunidade(s) com evidência pesquisada` });
    const researched = o.achados.filter((f) => f.tipo === "fato_pesquisado").length;
    gates.push({ id: "tese_sustentada", hard: true, passed: researched >= 3, detail: `${researched} achado(s) pesquisado(s); mínimo 3` });
    // Botão dado: o cofundador não escolhe, por conta própria, negócio que exige avaliação profissional antes do site.
    const restricted = founderIdea ? [] : restrictedTopics(`${o.tese.ideia} ${o.tese.publico_alvo} ${o.tese.problema}`);
    gates.push({ id: "escolha_sem_tema_restrito", hard: true, passed: restricted.length === 0, detail: restricted.length ? restricted.join(", ") : undefined });
    return gates;
  },
  simulated: (input, registry) => simulatedEstrategia(input, registry),
  title: () => "Estratégia",
  summary: (o) => o.resumo,
  document: (o, registry) => estrategiaBlocks(o, registry),
  decisions: (o, input) => {
    const out: { topic: "ideia" | "publico" | "oferta"; value: string; rationale: string }[] = [];
    if (!input.decisions.ideia) out.push({ topic: "ideia", value: o.tese.ideia, rationale: `Escolhida entre ${o.oportunidades.length} oportunidades pesquisadas: ${o.escolhida.justificativa}`.slice(0, 1000) });
    if (!input.decisions.publico) out.push({ topic: "publico", value: o.tese.publico_alvo, rationale: "Perfil de cliente da tese, a validar no experimento inicial." });
    if (!input.decisions.oferta) out.push({ topic: "oferta", value: `${o.tese.proposta_de_valor} Modelo proposto: ${o.tese.modelo_de_receita}`.slice(0, 2000), rationale: "Proposta da tese, a testar." });
    return out;
  },
};

function estrategiaBlocks(o: EstrategiaT, registry: Source[]): Block[] {
  const chosen = o.oportunidades[o.escolhida.indice];
  const b: Block[] = [
    { t: "h", text: "Resumo" }, { t: "p", text: o.resumo },
    { t: "note", tone: "info", text: o.origem === "ideia_do_fundador" ? "Partimos da sua ideia e a testamos contra o mercado." : "Você jogou o dado: o seu cofundador pesquisou oportunidades e escolheu esta. Você pode trocar a qualquer momento." },
    { t: "h", text: "Tese" },
    { t: "fields", items: [
      { label: "Negócio", value: o.tese.ideia }, { label: "Problema", value: o.tese.problema }, { label: "Cliente ideal", value: o.tese.publico_alvo },
      { label: "Proposta de valor", value: o.tese.proposta_de_valor }, { label: "Diferencial", value: o.tese.diferencial },
      { label: "Modelo de receita (proposta)", value: o.tese.modelo_de_receita }, { label: "Por que agora", value: o.tese.por_que_agora },
    ] },
  ];
  if (o.oportunidades.length > 1) {
    b.push({ t: "h", text: "Oportunidades comparadas" }, { t: "list", items: o.oportunidades.map((x, i) =>
      `${i === o.escolhida.indice ? "Escolhida: " : ""}${x.ideia}. Problema: ${x.problema} Público: ${x.publico}. Por que agora: ${x.por_que_agora}`) },
    { t: "p", text: `Por que esta: ${o.escolhida.justificativa}` });
  } else if (chosen) {
    b.push({ t: "h", text: "Evidências" }, { t: "list", items: chosen.evidencias.map(findingText) });
  }
  if (o.achados.length) b.push({ t: "h", text: "O que a pesquisa mostrou" }, { t: "list", items: o.achados.map(findingText) });
  if (o.riscos.length) b.push({ t: "h", text: "Riscos" }, { t: "list", items: o.riscos.map((r) => `${r.risco}${r.mitigacao ? ` Mitigação: ${r.mitigacao}` : ""}`) });
  b.push({ t: "h", text: "Hipóteses para validar" }, { t: "list", items: o.hipoteses.map((h) => `${h.hipotese} Como validar: ${h.como_validar} Sucesso: ${h.criterio_de_sucesso}`) });
  b.push({ t: "h", text: "Experimento inicial" }, { t: "fields", items: [
    { label: "O que fazer", value: o.experimento_inicial.descricao }, { label: "Métrica", value: o.experimento_inicial.metrica },
    { label: "Meta proposta", value: o.experimento_inicial.meta_proposta }, { label: "Prazo", value: `${o.experimento_inicial.prazo_dias} dias` },
  ] });
  if (o.lacunas.length) b.push({ t: "h", text: "O que falta saber" }, { t: "list", items: o.lacunas.map((l) => l.pergunta || l.descricao) });
  if (o.alertas.length) b.push({ t: "h", text: "Alertas" }, { t: "list", items: o.alertas.map((a) => a.descricao) });
  if (o.limites) b.push({ t: "h", text: "Limites" }, { t: "p", text: o.limites });
  b.push(...sourcesBlocks(registry, "E"));
  return b;
}

function simulatedEstrategia(input: CreationInput, registry: Source[]): EstrategiaT {
  const tag = "[Simulação]";
  const ids = registry.filter((s) => s.id.startsWith("E")).map((s) => s.id);
  const ev = (i: number) => [{ afirmacao: `${tag} Sinal de mercado ${i + 1}, sem pesquisa real.`, tipo: "fato_pesquisado" as const, fontes: [ids[i % Math.max(1, ids.length)]].filter(Boolean) }];
  const idea = input.decisions.ideia;
  const a = input.angle ?? { setor: "software B2B", cliente: "pequenas empresas", modelo: "assinatura" };
  const ops = idea ? [{ ideia: idea.slice(0, 300), problema: `${tag} Problema a confirmar.`, publico: input.decisions.publico ?? `${tag} Público a definir.`, por_que_agora: `${tag} Janela não pesquisada.`, evidencias: ev(0) }]
    : [0, 1, 2].map((i) => ({ ideia: `${tag} Oportunidade ${i + 1} em ${a.setor} para ${a.cliente}`, problema: `${tag} Dor ${i + 1} a confirmar.`, publico: a.cliente, por_que_agora: `${tag} Mudança recente a confirmar.`, evidencias: ev(i) }));
  return {
    resumo: `${tag} Estratégia simulada sem modelo nem pesquisa real.`,
    origem: idea ? "ideia_do_fundador" : "concebida_pelo_cofundador",
    oportunidades: ops,
    escolhida: { indice: 0, justificativa: `${tag} Escolha de demonstração.` },
    tese: { ideia: ops[0].ideia, problema: ops[0].problema, publico_alvo: ops[0].publico, proposta_de_valor: `${tag} Proposta a definir.`,
      diferencial: `${tag} Diferencial a definir.`, modelo_de_receita: `${tag} ${a.modelo}, a testar.`, por_que_agora: ops[0].por_que_agora },
    achados: [0, 1, 2].map((i) => ev(i)[0]),
    riscos: [{ risco: `${tag} Demanda não comprovada.`, mitigacao: `${tag} Lista de espera antes de construir.` }],
    hipoteses: [{ hipotese: `${tag} O público paga pela solução.`, como_validar: `${tag} Entrevistas e lista de espera.`, criterio_de_sucesso: `${tag} A definir.` }],
    experimento_inicial: { descricao: `${tag} Página com lista de espera.`, metrica: "inscrições", meta_proposta: `${tag} a definir`, prazo_dias: 21 },
    lacunas: [], alertas: [], limites: `${tag} Nada aqui foi pesquisado.`,
  };
}
