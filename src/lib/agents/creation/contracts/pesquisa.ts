import { z } from "zod";
import type { Block } from "../../../documents/model";
import {
  ALERT_JSON, AlertSchema, allStrings, FINDING_JSON, FindingSchema, findingText, GAP_JSON, GapSchema, js, sourcesBlocks,
  type CreationContract, type CreationInput, t
} from "../contract";
import { unsupportedAnyNumbers, type Source } from "../sources";

// Pesquisador de mercado (fase research → entrega "pesquisa"): dossiê com concorrentes, preços
// observados, sinais de demanda, tendências, canais e regulação, tudo com fonte e data. Preço
// de concorrente só entra se o número estiver no trecho da fonte citada.

const ids = z.array(z.string().regex(/^[A-Z]\d{1,3}$/)).max(5);

const PesquisaOut = z.object({
  resumo: t(1200).min(1),
  concorrentes: z.array(z.object({
    nome: t(120).min(1), tipo: z.enum(["direto", "indireto", "substituto"]), o_que_oferece: t(400).min(1),
    preco_observado: t(200), publico: t(300), pontos_fortes: t(400), brechas: t(400), fontes: ids,
  })).max(8),
  sinais_de_demanda: z.array(FindingSchema).max(8),
  tendencias: z.array(FindingSchema).max(6),
  canais_observados: z.array(FindingSchema).max(5),
  regulacao: z.array(z.object({ tema: t(160).min(1), situacao: z.enum(["verificado", "nao_verificado"]), o_que_diz: t(500).min(1), fontes: ids,
    precisa_revisao_profissional: z.boolean() })).max(5),
  posicionamento: z.object({ espaco_livre: t(500).min(1), por_que: t(500).min(1), riscos: t(400) }),
  hipoteses: z.array(z.object({ hipotese: t(400).min(1), como_validar: t(400) })).max(5),
  lacunas: z.array(GapSchema).max(6),
  alertas: z.array(AlertSchema).max(3),
  limites: t(600),
});
export type PesquisaT = z.infer<typeof PesquisaOut>;

const idArr = js.arr(js.str("Id do registro de fontes."), "Até 5 ids.");
const JSON_SCHEMA = js.obj({
  resumo: js.str("Até 3 frases: o que o mercado mostra e onde está o espaço."),
  concorrentes: js.arr(js.obj({
    nome: js.str("Nome como aparece na fonte."), tipo: js.enum(["direto", "indireto", "substituto"]), o_que_oferece: js.str(""),
    preco_observado: js.str("Preço público como aparece na fonte citada, ou vazio se não encontrado."), publico: js.str(""),
    pontos_fortes: js.str(""), brechas: js.str("O que deixam de atender, segundo a pesquisa."), fontes: idArr,
  }), "Até 8, cada um com ao menos uma fonte."),
  sinais_de_demanda: js.arr(FINDING_JSON, "Até 8."),
  tendencias: js.arr(FINDING_JSON, "Até 6, recentes."),
  canais_observados: js.arr(FINDING_JSON, "Até 5: onde este público se informa e compra."),
  regulacao: js.arr(js.obj({ tema: js.str(""),
    situacao: js.enum(["verificado", "nao_verificado"], "verificado: a norma está numa fonte do registro (cite). nao_verificado: tema provável, sem fonte encontrada; vira pendência."),
    o_que_diz: js.str("Verificado: o que a fonte diz. Não verificado: o que precisa ser checado e onde."), fontes: idArr,
    precisa_revisao_profissional: js.bool("true quando a conclusão depende de advogado ou contador.") }), "Até 5."),
  posicionamento: js.obj({ espaco_livre: js.str(""), por_que: js.str(""), riscos: js.str("") }),
  hipoteses: js.arr(js.obj({ hipotese: js.str(""), como_validar: js.str("") }), "Até 5."),
  lacunas: js.arr(GAP_JSON, "Até 6: o que a pesquisa não encontrou."),
  alertas: js.arr(ALERT_JSON, "Até 3."),
  limites: js.str("Até 2 frases."),
});

const briefOf = (input: CreationInput) => `Faça um dossiê de mercado profundo para a tese abaixo.
1. Concorrentes: encontre de 4 a 8 (diretos, indiretos e substitutos), no Brasil e fora. Para cada um, abra o site oficial ou a página de preços e anote o que oferece, para quem, o preço público (se houver) e as brechas que clientes relatam (avaliações, comunidades, artigos).
2. Sinais de demanda: buscas, comunidades, vagas, investimentos, lançamentos e relatos de clientes, com data.
3. Tendências dos últimos 12 a 24 meses que afetam este mercado.
4. Canais onde este público se informa e compra.
5. Regulação brasileira aplicável (fonte oficial: Planalto, agências, ANPD), dizendo quando a conclusão depende de profissional.
Use várias consultas diferentes, em português e inglês, e prefira fontes primárias e recentes.${input.deliverables.estrategia ? "" : " A tese ainda não foi definida: pesquise a partir da ideia e do público decididos."}`;

export const pesquisaContract: CreationContract<PesquisaT> = {
  kind: "pesquisa",
  prefix: "P",
  schema: PesquisaOut,
  jsonSchema: JSON_SCHEMA,
  minSources: 10,
  minDomains: 6,
  requirements: [
    "Pelo menos 3 concorrentes.",
    "Somando sinais de demanda e tendências, pelo menos 4 itens do tipo \"fato_pesquisado\" com id de fonte.",
    "Preço observado de concorrente só se o número aparece no trecho da fonte citada por ele; senão, deixe o preço vazio.",
    "Regulação com situação \"verificado\" precisa de fonte; sem fonte, use \"nao_verificado\".",
  ],
  brief: briefOf,
  findings: (o) => [...o.sinais_de_demanda, ...o.tendencias, ...o.canais_observados,
    ...o.concorrentes.map((c) => ({ afirmacao: `${c.nome}: ${c.o_que_oferece}`, tipo: "fato_pesquisado" as const, fontes: c.fontes })),
    // Regulação sem fonte é pendência de verificação (hipótese), nunca fato.
    ...o.regulacao.map((r) => ({ afirmacao: `${r.tema}: ${r.o_que_diz}`, tipo: r.situacao === "verificado" ? "fato_pesquisado" as const : "hipotese" as const, fontes: r.fontes }))],
  texts: (o) => allStrings(o),
  alerts: (o) => o.alertas,
  gates: (o, g) => {
    const gates = [];
    gates.push({ id: "concorrentes_suficientes", hard: true, passed: o.concorrentes.length >= 3, detail: `${o.concorrentes.length} concorrente(s); mínimo 3` });
    // Preço de concorrente é número de mercado: precisa estar no trecho da fonte que o concorrente cita.
    const badPrices = o.concorrentes.filter((c) => c.preco_observado.trim() && (c.fontes.length === 0
      || unsupportedAnyNumbers(c.preco_observado, c.fontes, g.registry).length > 0));
    gates.push({ id: "precos_com_fonte", hard: true, passed: badPrices.length === 0, detail: badPrices.length ? badPrices.map((c) => `${c.nome}: ${c.preco_observado}`).join(" | ") : undefined });
    const dated = [...o.tendencias, ...o.sinais_de_demanda].filter((f) => f.tipo === "fato_pesquisado").length;
    gates.push({ id: "demanda_e_tendencias_pesquisadas", hard: true, passed: dated >= 4, detail: `${dated} sinal(is)/tendência(s) pesquisados; mínimo 4` });
    // Regulação dada como verificada precisa de fonte; sem fonte, ela é "não verificada" (pendência).
    const lawNoSource = o.regulacao.filter((r) => r.situacao === "verificado" && r.fontes.length === 0);
    gates.push({ id: "regulacao_com_fonte", hard: true, passed: lawNoSource.length === 0, detail: lawNoSource.length ? lawNoSource.map((r) => r.tema).join(" | ") : undefined });
    return gates;
  },
  sanitizeExtra: (o, registry) => {
    const removed: { trecho: string; numeros: string[]; fontes: string[] }[] = [];
    const concorrentes = o.concorrentes.map((c) => {
      const bad = c.preco_observado.trim() ? (c.fontes.length ? unsupportedAnyNumbers(c.preco_observado, c.fontes, registry) : [c.preco_observado]) : [];
      if (!bad.length) return c;
      removed.push({ trecho: `${c.nome}: preço ${c.preco_observado}`, numeros: bad, fontes: c.fontes });
      return { ...c, preco_observado: "" };
    });
    return { output: { ...o, concorrentes }, removed };
  },
  simulated: (_input, registry) => simulatedPesquisa(registry),
  title: () => "Pesquisa de mercado",
  summary: (o) => o.resumo,
  document: (o, registry) => pesquisaBlocks(o, registry),
};

function pesquisaBlocks(o: PesquisaT, registry: Source[]): Block[] {
  const b: Block[] = [{ t: "h", text: "Resumo" }, { t: "p", text: o.resumo }];
  if (o.concorrentes.length) b.push({ t: "h", text: "Concorrentes" }, { t: "list", items: o.concorrentes.map((c) =>
    `${c.nome} (${c.tipo}). ${c.o_que_oferece}${c.preco_observado ? ` Preço público: ${c.preco_observado}.` : ""}${c.publico ? ` Para: ${c.publico}.` : ""}${c.brechas ? ` Brechas: ${c.brechas}` : ""}${c.fontes.length ? ` (fontes ${c.fontes.join(", ")})` : ""}`) });
  if (o.sinais_de_demanda.length) b.push({ t: "h", text: "Sinais de demanda" }, { t: "list", items: o.sinais_de_demanda.map(findingText) });
  if (o.tendencias.length) b.push({ t: "h", text: "Tendências" }, { t: "list", items: o.tendencias.map(findingText) });
  if (o.canais_observados.length) b.push({ t: "h", text: "Onde este público está" }, { t: "list", items: o.canais_observados.map(findingText) });
  if (o.regulacao.length) b.push({ t: "h", text: "Regulação" }, { t: "list", items: o.regulacao.map((r) =>
    `${r.situacao === "verificado" ? "" : "Não verificado: "}${r.tema}: ${r.o_que_diz}${r.fontes.length ? ` (fontes ${r.fontes.join(", ")})` : ""}${r.precisa_revisao_profissional ? " Depende de avaliação profissional." : ""}`) });
  b.push({ t: "h", text: "Posicionamento recomendado" }, { t: "fields", items: [
    { label: "Espaço livre", value: o.posicionamento.espaco_livre }, { label: "Por quê", value: o.posicionamento.por_que },
    { label: "Riscos", value: o.posicionamento.riscos || "—" },
  ] });
  if (o.hipoteses.length) b.push({ t: "h", text: "Hipóteses para validar" }, { t: "list", items: o.hipoteses.map((h) => `${h.hipotese} Como validar: ${h.como_validar}`) });
  // Lacunas: nos dados (saida.lacunas), fora do documento do cliente (fundador, 16/11/2026).
  if (o.alertas.length) b.push({ t: "h", text: "Alertas" }, { t: "list", items: o.alertas.map((a) => a.descricao) });
  if (o.limites) b.push({ t: "h", text: "Limites" }, { t: "p", text: o.limites });
  b.push(...sourcesBlocks(registry, "P"));
  return b;
}

function simulatedPesquisa(registry: Source[]): PesquisaT {
  const tag = "[Simulação]";
  const ids = registry.filter((s) => s.id.startsWith("P")).map((s) => s.id);
  const id = (i: number) => (ids.length ? [ids[i % ids.length]] : []);
  const f = (i: number, what: string) => ({ afirmacao: `${tag} ${what} ${i + 1}, sem pesquisa real.`, tipo: "fato_pesquisado" as const, fontes: id(i) });
  return {
    resumo: `${tag} Dossiê simulado: nenhuma fonte real foi consultada.`,
    concorrentes: [0, 1, 2].map((i) => ({ nome: `${tag} Concorrente ${i + 1}`, tipo: "direto" as const, o_que_oferece: `${tag} Oferta não pesquisada.`,
      preco_observado: "", publico: "", pontos_fortes: "", brechas: "", fontes: id(i) })),
    sinais_de_demanda: [0, 1].map((i) => f(i, "Sinal de demanda")),
    tendencias: [2, 3].map((i) => f(i, "Tendência")),
    canais_observados: [f(4, "Canal")],
    regulacao: [],
    posicionamento: { espaco_livre: `${tag} A definir com pesquisa real.`, por_que: `${tag} Sem pesquisa.`, riscos: "" },
    hipoteses: [], lacunas: [], alertas: [], limites: `${tag} Nada aqui foi pesquisado.`,
  };
}
