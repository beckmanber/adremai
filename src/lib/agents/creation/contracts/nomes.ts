import { z } from "zod";
import type { Block } from "../../../documents/model";
import {
  ALERT_JSON, AlertSchema, allStrings, FINDING_JSON, FindingSchema, findingText, js, sourcesBlocks,
  type CreationContract, type CreationInput, t
} from "../contract";
import type { Source } from "../sources";
import { compact } from "../../../text";

// Criador de nomes (fase naming → entrega "nome"). Gera candidatos, busca na web empresas e
// produtos com o mesmo nome ou parecido e classifica o risco. NUNCA declara nome livre,
// disponível ou registrável: marca (INPI) e domínio são verificações próprias, ainda pendentes.

const NAME = /^[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9 -]{1,18}[A-Za-zÀ-ÿ0-9]$/;

const NomesOut = z.object({
  resumo: t(1000).min(1),
  criterios: z.array(t(200).min(1)).min(1).max(5),
  candidatos: z.array(z.object({
    nome: t(20).regex(NAME),
    raciocinio: t(400).min(1),
    conflitos: z.array(FindingSchema).max(4),
    risco: z.enum(["baixo", "medio", "alto", "inconclusivo"]),
    dominio_sugerido: t(60).regex(/^[a-z0-9-]{2,40}\.(com|com\.br|io|app|ai)$/),
  })).min(3).max(8),
  recomendado: t(20).min(1),
  porque_recomendado: t(600).min(1),
  verificacoes_pendentes: z.array(t(300).min(1)).min(1).max(5),
  alertas: z.array(AlertSchema).max(3),
  limites: t(600),
});
export type NomesT = z.infer<typeof NomesOut>;

const JSON_SCHEMA = js.obj({
  resumo: js.str("Até 3 frases."),
  criterios: js.arr(js.str(""), "1 a 5 critérios usados."),
  candidatos: js.arr(js.obj({
    nome: js.str("3 a 20 caracteres, letras e números, no máximo duas palavras."),
    raciocinio: js.str("Por que funciona para esta tese e este público."),
    conflitos: js.arr(FINDING_JSON, "Empresas ou produtos com nome igual ou parecido encontrados na busca, com fonte. Vazio se a busca não achou nada."),
    risco: js.enum(["baixo", "medio", "alto", "inconclusivo"], "Risco de confusão pelo que a busca mostrou; não é parecer de marca."),
    dominio_sugerido: js.str("Domínio desejável (ex.: nome.com.br). Não verificado."),
  }), "3 a 8 candidatos."),
  recomendado: js.str("Um dos candidatos, escrito igual."),
  porque_recomendado: js.str(""),
  verificacoes_pendentes: js.arr(js.str(""), "O que ainda precisa ser verificado (INPI, domínio, redes)."),
  alertas: js.arr(ALERT_JSON, "Até 3."),
  limites: js.str("Até 2 frases."),
});

const CLAIMS_FREE = /\b(nome|marca|dom[ií]nio)s?\b.{0,30}\b(est[áa]|[ée]|s[ãa]o|ficou|est[ãa]o)\s+(livre|dispon[ií]ve(l|is)|registr[áa]ve(l|is)|garantid[oa]s?)\b|\b(livre para (uso|registro)|sem nenhum risco)\b/i;

const competitorNames = (input: CreationInput): string[] => {
  const p = input.deliverables.pesquisa as { concorrentes?: { nome?: string }[] } | undefined;
  return (p?.concorrentes ?? []).map((c) => c.nome ?? "").filter(Boolean);
};

export const nomesContract: CreationContract<NomesT> = {
  kind: "nome",
  prefix: "N",
  schema: NomesOut,
  jsonSchema: JSON_SCHEMA,
  minSources: 3,
  requirements: [
    "\"dominio_sugerido\": só letras minúsculas sem acento, números e hífen (2 a 40 caracteres) e terminado em .com, .com.br, .io, .app ou .ai (ex.: nomedaempresa.com.br).",
    "Candidatos com nomes distintos entre si; o recomendado é um deles, escrito igual, e não pode ter risco \"alto\".",
    "O recomendado precisa ter sido pesquisado: alguma consulta da pesquisa contém o nome dele.",
    "Nunca diga que um nome está livre, disponível ou registrável.",
  ],
  minDomains: 2,
  brief: (input) => `Crie de 8 a 12 nomes para a startup (curtos, fáceis de falar em português, sem trocadilho forçado, sem imitar concorrentes${competitorNames(input).length ? `: ${competitorNames(input).join(", ")}` : ""}; nenhum nome pode compartilhar radical de 4 letras ou mais com um concorrente). Depois, para os 5 melhores, pesquise na web se já existe empresa, produto, aplicativo ou marca com nome igual ou parecido no mesmo setor, no Brasil e fora (uma busca por nome, com o nome entre aspas e o setor). Anote o que encontrou e onde. Não conclua que um nome está livre: você só consegue dizer o que a busca mostrou.`,
  findings: (o) => o.candidatos.flatMap((c) => c.conflitos),
  texts: (o) => allStrings(o),
  alerts: (o) => o.alertas,
  gates: (o, g) => {
    const gates = [];
    const names = o.candidatos.map((c) => compact(c.nome));
    gates.push({ id: "nomes_distintos", hard: true, passed: new Set(names).size === names.length });
    gates.push({ id: "recomendado_na_lista", hard: true, passed: names.includes(compact(o.recomendado)) });
    const comp = competitorNames(g.input).map(compact).filter((x) => x.length >= 3);
    // Igual, contido, ou com o mesmo começo de 4 letras ou mais ("Rotei" e "Roteiriza"): parecido demais.
    const prefix = (a: string, b: string) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i; };
    const copies = o.candidatos.filter((c) => comp.some((x) => compact(c.nome) === x || compact(c.nome).includes(x) || x.includes(compact(c.nome)) || prefix(compact(c.nome), x) >= 4));
    gates.push({ id: "nao_imita_concorrente", hard: true, passed: copies.length === 0, detail: copies.length ? copies.map((c) => c.nome).join(", ") : undefined });
    // Busca de conflito precisa ter acontecido para o recomendado (busca indisponível nunca vira nome livre).
    const searched = g.simulated || g.research.queries.some((q) => compact(q).includes(compact(o.recomendado)));
    gates.push({ id: "conflitos_pesquisados", hard: true, passed: searched, detail: searched ? undefined : `nenhuma consulta com "${o.recomendado}"` });
    // Aviso negado ("isso não significa que o nome está livre") é o comportamento certo, não uma alegação.
    const claims = allStrings(o).filter((s) => [...s.matchAll(new RegExp(CLAIMS_FREE.source, "gi"))]
      .some((m) => !/\b(n[ãa]o|nunca|nem|sem garantia de)\b/i.test(s.slice(Math.max(0, (m.index ?? 0) - 60), (m.index ?? 0) + m[0].length))));
    gates.push({ id: "nao_declara_nome_livre", hard: true, passed: claims.length === 0, detail: claims.length ? claims[0].slice(0, 120) : undefined });
    const rec = o.candidatos.find((c) => compact(c.nome) === compact(o.recomendado));
    gates.push({ id: "recomendado_sem_risco_alto", hard: true, passed: rec?.risco !== "alto" });
    return gates;
  },
  simulated: (input, registry) => simulatedNomes(input, registry),
  title: () => "Nome e triagem",
  summary: (o) => o.resumo,
  document: (o, registry) => nomesBlocks(o, registry),
  decisions: (o, input) => (input.decisions.nome ? [] : [{
    topic: "nome", value: o.recomendado,
    rationale: `Nome provisório. ${o.porque_recomendado} Triagem por busca na web, não é parecer de marca: INPI e domínio ainda pendentes.`.slice(0, 1000),
  }]),
};

const RISK: Record<string, string> = { baixo: "baixo", medio: "médio", alto: "alto", inconclusivo: "inconclusivo" };

function nomesBlocks(o: NomesT, registry: Source[]): Block[] {
  const b: Block[] = [
    { t: "h", text: "Resumo" }, { t: "p", text: o.resumo },
    { t: "note", tone: "warn", text: "Triagem por busca na web. Não é parecer de marca: nenhum nome foi consultado no INPI nem teve o domínio verificado. Nome provisório até essas verificações." },
    { t: "h", text: "Recomendado" }, { t: "fields", items: [{ label: "Nome", value: o.recomendado }, { label: "Por quê", value: o.porque_recomendado }] },
    { t: "h", text: "Critérios" }, { t: "list", items: o.criterios },
    { t: "h", text: "Candidatos" }, { t: "list", items: o.candidatos.map((c) =>
      `${c.nome}: ${c.raciocinio} Risco pela busca: ${RISK[c.risco]}. Domínio desejado (não verificado): ${c.dominio_sugerido}.${c.conflitos.length ? ` Encontrado: ${c.conflitos.map(findingText).join("; ")}` : " A busca não encontrou nome igual no setor."}`) },
    { t: "h", text: "Verificações pendentes" }, { t: "list", items: o.verificacoes_pendentes },
  ];
  if (o.alertas.length) b.push({ t: "h", text: "Alertas" }, { t: "list", items: o.alertas.map((a) => a.descricao) });
  if (o.limites) b.push({ t: "h", text: "Limites" }, { t: "p", text: o.limites });
  b.push(...sourcesBlocks(registry, "N"));
  return b;
}

const SYL = ["lu", "ma", "no", "ra", "vi", "ze", "to", "ka", "be", "li", "so", "da"];
function simulatedNomes(input: CreationInput, registry: Source[]): NomesT {
  const tag = "[Simulação]";
  const seed = [...(input.decisions.ideia ?? input.companyName)].reduce((a, c) => a + c.charCodeAt(0), 0);
  const names = [0, 1, 2].map((i) => { const n = SYL[(seed + i * 5) % 12] + SYL[(seed + i * 7 + 3) % 12] + SYL[(seed + i) % 12]; return n[0].toUpperCase() + n.slice(1); });
  const ids = registry.filter((s) => s.id.startsWith("N")).map((s) => s.id);
  return {
    resumo: `${tag} Nomes de demonstração; nenhuma busca real foi feita.`,
    criterios: [`${tag} Curto e fácil de falar.`],
    candidatos: names.map((nome, i) => ({ nome, raciocinio: `${tag} Sem raciocínio real.`, risco: "inconclusivo" as const,
      dominio_sugerido: `${compact(nome)}.com.br`, conflitos: i === 0 && ids[0] ? [{ afirmacao: `${tag} Busca simulada.`, tipo: "fato_pesquisado" as const, fontes: [ids[0]] }] : [] })),
    recomendado: names[0],
    porque_recomendado: `${tag} Primeiro da lista.`,
    verificacoes_pendentes: ["Consulta ao INPI (classes do serviço)", "Disponibilidade do domínio"],
    alertas: [], limites: `${tag} Nada aqui foi verificado.`,
  };
}
