import { z } from "zod";
import type { Block } from "../../../documents/model";
import {
  ALERT_JSON, AlertSchema, allStrings, FINDING_JSON, FindingSchema, findingText, js, sourcesBlocks,
  type CreationContract, type CreationInput, type GateContext, t
} from "../contract";
import type { Source } from "../sources";

// Redator (fase copy → entregas "voz_textos" e "aquisicao"): voz da marca, mensagens, todos os
// textos do site T1 e o plano inicial de aquisição. Pesquisa como o público fala e onde está.
// Código veta depoimento, número e promessa sem base (CDC, art. 37: publicidade enganosa).

const FORM_TYPES = ["lista_de_espera", "pedido_de_demonstracao", "contato"] as const;

export const TextosOut = z.object({
  resumo: t(1000).min(1),
  voz: z.object({
    atributos: z.array(z.object({ atributo: t(60).min(1), faz: t(300).min(1), evita: t(300).min(1) })).min(3).max(5),
    exemplos: z.array(z.object({ evitar: t(300).min(1), preferir: t(300).min(1) })).max(3),
    vocabulario_do_publico: z.array(FindingSchema).max(5),
  }),
  mensagens: z.object({ promessa: t(200).min(1), pilares: z.array(t(200).min(1)).min(3).max(4), provas_disponiveis: z.array(t(300)).max(4) }),
  // 0.3.0 (D40): documento "Missão" (por que existe, o que constrói, para onde vai).
  missao: z.object({ missao: t(300).min(1), o_que_construimos: t(700).min(1), para_onde_vamos: t(900).min(1) }),
  site: z.object({
    hero: z.object({ titulo: t(80).min(1), subtitulo: t(220).min(1), cta: t(30).min(1) }),
    secoes: z.array(z.object({ titulo: t(80).min(1), corpo: t(900).min(1) })).min(3).max(6),
    beneficios: z.array(z.object({ nome: t(60).min(1), descricao: t(300).min(1) })).min(3).max(6),
    faq: z.array(z.object({ pergunta: t(160).min(1), resposta: t(600).min(1) })).min(3).max(6),
    formulario: z.object({ tipo: z.enum(FORM_TYPES), titulo: t(80).min(1), intro: t(400).min(1), botao: t(30).min(1), sucesso: t(200).min(1) }),
  }),
  aquisicao: z.object({
    canais: z.array(z.object({ canal: t(80).min(1), por_que: FindingSchema, primeira_acao: t(300).min(1), metrica: t(120).min(1) })).min(2).max(5),
    mensagens_iniciais: z.array(z.object({ canal: t(80).min(1), texto: t(600).min(1) })).max(3),
  }),
  alertas: z.array(AlertSchema).max(3),
  limites: t(600),
});
export type TextosT = z.infer<typeof TextosOut>;

const JSON_SCHEMA = js.obj({
  resumo: js.str("Até 3 frases."),
  voz: js.obj({
    atributos: js.arr(js.obj({ atributo: js.str(""), faz: js.str(""), evita: js.str("") }), "3 a 5."),
    exemplos: js.arr(js.obj({ evitar: js.str(""), preferir: js.str("") }), "Até 3."),
    vocabulario_do_publico: js.arr(FINDING_JSON, "Até 5: palavras e dores como o público as escreve, da pesquisa."),
  }),
  mensagens: js.obj({ promessa: js.str("Uma frase."), pilares: js.arr(js.str(""), "3 ou 4."),
    provas_disponiveis: js.arr(js.str(""), "Só provas que existem no contexto; vazio se não houver.") }),
  missao: js.obj({
    missao: js.str("Uma frase: por que a empresa existe, para quem."),
    o_que_construimos: js.str("Até 3 frases: o produto em linguagem concreta, sem jargão."),
    para_onde_vamos: js.str("Até 5 frases: o mundo que a empresa quer ajudar a criar. Sem promessa de lucro, número ou resultado garantido."),
  }),
  site: js.obj({
    hero: js.obj({ titulo: js.str("Até 80 caracteres."), subtitulo: js.str("Até 220 caracteres."), cta: js.str("Até 30 caracteres.") }),
    secoes: js.arr(js.obj({ titulo: js.str(""), corpo: js.str("Até 900 caracteres.") }), "3 a 6."),
    beneficios: js.arr(js.obj({ nome: js.str(""), descricao: js.str("") }), "3 a 6."),
    faq: js.arr(js.obj({ pergunta: js.str(""), resposta: js.str("") }), "3 a 6, honestas sobre o estágio do produto."),
    formulario: js.obj({ tipo: js.enum(FORM_TYPES), titulo: js.str(""), intro: js.str("O que acontece com o contato."), botao: js.str(""), sucesso: js.str("") }),
  }),
  aquisicao: js.obj({
    canais: js.arr(js.obj({ canal: js.str(""), por_que: FINDING_JSON, primeira_acao: js.str("Sem gastar e sem publicar nada por conta própria."), metrica: js.str("") }), "2 a 5."),
    mensagens_iniciais: js.arr(js.obj({ canal: js.str(""), texto: js.str("Rascunho para o fundador revisar e enviar.") }), "Até 3."),
  }),
  alertas: js.arr(ALERT_JSON, "Até 3."),
  limites: js.str("Até 2 frases."),
});

// Depoimento, cliente, número de usuários ou superlativo sem base: proibidos em texto público.
export const FAKE_PROOF = /(depoimento|"[^"]{10,}"\s*[-–—]\s*[A-ZÀ-Ú]|\bclientes? (satisfeitos|felizes)\b|\bmilhares de\b|\bcentenas de\b|\bmais de \d|\b(?:o|a|os|as) melhor(?:es)?\b|\bn[ºo°]\s?1\b|\bnúmero 1\b|\blíder (do|de|no) mercado\b|\bgarantid[oa]s?\b|\b100% (seguro|garantido|eficaz)\b|\bresultado garantido\b|\bsem risco\b)/i;

const siteStrings = (o: TextosT) => allStrings(o.site);
// Textos que o público lê (site e missão): sem prova inventada nem número sem origem.
const publicStrings = (o: TextosT) => allStrings({ site: o.site, missao: o.missao });

// Declarar que NÃO há depoimentos ou garantias é honestidade, não prova inventada (falso positivo medido em 28/10/2026).
const fakeProofs = (strings: string[]) => strings.filter((s) => [...s.matchAll(new RegExp(FAKE_PROOF.source, "gi"))]
  .some((m) => !/\b(n[ãa]o|nem|nenhum|nenhuma|sem|ainda n[ãa]o)\b/i.test(s.slice(Math.max(0, (m.index ?? 0) - 40), m.index ?? 0))));
// Número no site só se veio do fundador ou das entregas (preço decidido, prazo da oferta etc.).
const unknownNumbers = (strings: string[], g: GateContext) => {
  const known = new Set([...JSON.stringify([g.input.decisions, g.input.deliverables]).matchAll(/\d[\d.,]*\d|\d/g)].map((m) => m[0].replace(/\D/g, "")));
  return strings.flatMap((s) => [...s.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => m[0])).filter((n) => !known.has(n.replace(/\D/g, "")));
};
// Ação proibida na aquisição. A própria instrução diz "nada de comprar lista…", e o modelo repete a negação
// ("Listar, sem comprar lista, …"): menção logo depois de uma negação não é a ação (falso positivo visto em
// 06/12/2026, demo de reservas, duas reprovações seguidas). A negação precisa estar colada ao termo (no máximo um
// verbo neutro entre eles), para "não deixe de comprar lista" ou "não hesite em fazer spam" continuarem barrados.
const FORBIDDEN_ACQ = /\b(comprar (lista|base|contatos)|disparo em massa|spam|an[úu]ncio pago imediatamente|impulsionar agora)\b/gi;
const NEGATED_BEFORE = /(?:^|[\s(,;])(sem|nada de|nunca|jamais|n[ãa]o|nem|evit(?:e|ar|ando))\s+(?:(?:fazer|usar|enviar|mandar|fazemos|usamos|enviamos)\s+)?$/i;
export const unsafeAcquisitionText = (s: string) =>
  [...s.matchAll(FORBIDDEN_ACQ)].some((m) => !NEGATED_BEFORE.test(s.slice(0, m.index)));
const unsafeAcquisition = (o: TextosT) => [...o.aquisicao.canais.map((c) => c.primeira_acao), ...o.aquisicao.mensagens_iniciais.map((m) => m.texto)]
  .filter(unsafeAcquisitionText);

const PROPS = (JSON_SCHEMA as { properties: Record<string, unknown> }).properties;
const part = (id: string, keys: string[], instruction: string) => ({ id, keys, instruction, jsonSchema: js.obj(Object.fromEntries(keys.map((k) => [k, PROPS[k]]))) });

export const textosContract: CreationContract<TextosT> = {
  kind: "voz_textos",
  // O schema inteiro passou do limite de gramática da API (400 "compiled grammar is too large", 28/10/2026):
  // três sínteses menores, juntadas e validadas pelo código como uma entrega só.
  parts: [
    part("voz", ["resumo", "voz", "mensagens", "missao", "alertas", "limites"], "Nesta parte, responda só com resumo, voz, mensagens, missão, alertas e limites."),
    part("site", ["site"], "Nesta parte, responda só com todos os textos do site."),
    part("aquisicao", ["aquisicao"], "Nesta parte, responda só com o plano de aquisição."),
  ],
  prefix: "T",
  schema: TextosOut,
  jsonSchema: JSON_SCHEMA,
  minSources: 3,
  requirements: [
    "No site e na missão, nenhum número que não venha do contexto do fundador ou das entregas anteriores (nem em prazo, quantidade, passo ou exemplo): descreva a ideia sem o número.",
    "No site e na missão, nada de depoimento, \"clientes satisfeitos\", \"milhares de\", \"mais de N\", \"o melhor\", \"nº 1\", \"líder\" nem \"garantido\".",
    "Na aquisição, nada de comprar lista ou contatos, disparo em massa, spam ou anúncio pago imediato.",
  ],
  minDomains: 2,
  brief: () => `Pesquise como o público desta startup descreve o problema com as próprias palavras (comunidades, fóruns, avaliações de concorrentes, redes) e onde ele se reúne e se informa hoje no Brasil. Veja também como os concorrentes encontrados se comunicam, para não soar igual. Anote expressões reais e canais com data e fonte.`,
  findings: (o) => [...o.voz.vocabulario_do_publico, ...o.aquisicao.canais.map((c) => c.por_que)],
  texts: (o) => allStrings(o),
  alerts: (o) => o.alertas,
  gates: (o, g) => {
    const gates = [];
    const fake = fakeProofs(publicStrings(o));
    gates.push({ id: "sem_prova_inventada", hard: true, passed: fake.length === 0, detail: fake.length ? fake[0].slice(0, 120) : undefined });
    const nums = unknownNumbers(publicStrings(o), g);
    gates.push({ id: "site_sem_numero_inventado", hard: true, passed: nums.length === 0, detail: nums.length ? nums.slice(0, 6).join(", ") : undefined });
    const name = g.input.decisions.nome ?? g.input.companyName;
    gates.push({ id: "nome_no_site", hard: false, passed: siteStrings(o).some((s) => s.includes(name)), detail: `"${name}" ${siteStrings(o).some((s) => s.includes(name)) ? "aparece" : "não aparece"} nos textos` });
    const unsafe = unsafeAcquisition(o);
    gates.push({ id: "aquisicao_sem_acao_proibida", hard: true, passed: unsafe.length === 0, detail: unsafe.length ? unsafe[0].slice(0, 120) : undefined });
    return gates;
  },
  // Retentativa parcial (economia, 27/11/2026): os critérios próprios dizem em que parte está o problema
  // (site na parte "site"; missão na parte "voz"; aquisição na parte "aquisicao"). Critério comum
  // (fontes, números das afirmações, formato) não tem parte certa: refaz todas.
  retryParts: (o, failed, g) => {
    const redo = new Set<string>();
    const missao = allStrings({ missao: o.missao });
    for (const id of failed) {
      if (id === "aquisicao_sem_acao_proibida") redo.add("aquisicao");
      else if (id === "sem_prova_inventada" || id === "site_sem_numero_inventado") {
        const bad = id === "sem_prova_inventada" ? (x: string[]) => fakeProofs(x).length > 0 : (x: string[]) => unknownNumbers(x, g).length > 0;
        if (bad(siteStrings(o))) redo.add("site");
        if (bad(missao)) redo.add("voz");
        if (!bad(siteStrings(o)) && !bad(missao)) return null;
      } else return null;
    }
    return redo.size ? [...redo] : null;
  },
  simulated: (input, registry) => simulatedTextos(input, registry),
  title: () => "Voz e textos",
  summary: (o) => o.resumo,
  document: (o, registry) => textosBlocks(o, registry),
};

/** Documento da entrega "aquisicao" (mesma saída do redator). */
export function aquisicaoBlocks(o: Pick<TextosT, "aquisicao">, registry: Source[]): Block[] {
  return [
    { t: "note", tone: "info", text: "Plano inicial sem verba e sem publicação automática: cada ação é sua, ou pede autorização própria." },
    { t: "h", text: "Canais para começar" }, { t: "list", items: o.aquisicao.canais.map((c) =>
      `${c.canal}. Por quê: ${findingText(c.por_que)} Primeira ação: ${c.primeira_acao} Métrica: ${c.metrica}`) },
    ...(o.aquisicao.mensagens_iniciais.length ? [{ t: "h" as const, text: "Rascunhos de primeiras mensagens" },
      { t: "list" as const, items: o.aquisicao.mensagens_iniciais.map((m) => `${m.canal}: ${m.texto}`) }] : []),
    ...sourcesBlocks(registry, "T"),
  ];
}

function textosBlocks(o: TextosT, registry: Source[]): Block[] {
  const b: Block[] = [
    { t: "h", text: "Resumo" }, { t: "p", text: o.resumo },
    { t: "h", text: "Voz" }, { t: "list", items: o.voz.atributos.map((a) => `${a.atributo}: faz ${a.faz}; evita ${a.evita}`) },
  ];
  if (o.voz.exemplos.length) b.push({ t: "h", text: "Exemplos" }, { t: "list", items: o.voz.exemplos.map((e) => `Em vez de “${e.evitar}”, “${e.preferir}”`) });
  if (o.voz.vocabulario_do_publico.length) b.push({ t: "h", text: "Como o público fala" }, { t: "list", items: o.voz.vocabulario_do_publico.map(findingText) });
  b.push({ t: "h", text: "Mensagens" }, { t: "fields", items: [{ label: "Promessa", value: o.mensagens.promessa }, ...o.mensagens.pilares.map((p, i) => ({ label: `Pilar ${i + 1}`, value: p }))] });
  b.push({ t: "h", text: "Textos do site" }, { t: "fields", items: [
    { label: "Título", value: o.site.hero.titulo }, { label: "Subtítulo", value: o.site.hero.subtitulo }, { label: "Botão", value: o.site.hero.cta },
  ] });
  for (const s of o.site.secoes) b.push({ t: "h", text: s.titulo }, { t: "p", text: s.corpo });
  b.push({ t: "h", text: "Benefícios" }, { t: "list", items: o.site.beneficios.map((x) => `${x.nome}: ${x.descricao}`) });
  b.push({ t: "h", text: "Perguntas frequentes" }, { t: "list", items: o.site.faq.map((x) => `${x.pergunta} ${x.resposta}`) });
  b.push({ t: "h", text: "Formulário" }, { t: "fields", items: [
    { label: "Título", value: o.site.formulario.titulo }, { label: "Introdução", value: o.site.formulario.intro },
    { label: "Botão", value: o.site.formulario.botao }, { label: "Após enviar", value: o.site.formulario.sucesso },
  ] });
  if (o.alertas.length) b.push({ t: "h", text: "Alertas" }, { t: "list", items: o.alertas.map((a) => a.descricao) });
  if (o.limites) b.push({ t: "h", text: "Limites" }, { t: "p", text: o.limites });
  b.push(...sourcesBlocks(registry, "T"));
  return b;
}

function simulatedTextos(input: CreationInput, registry: Source[]): TextosT {
  const tag = "[Simulação]";
  const name = input.decisions.nome ?? input.companyName;
  const id = registry.find((s) => s.id.startsWith("T"))?.id;
  const f = { afirmacao: `${tag} Sem pesquisa real.`, tipo: "fato_pesquisado" as const, fontes: id ? [id] : [] };
  const L = ["A", "B", "C"];
  const three = <T,>(fn: (i: string) => T) => L.map(fn);
  return {
    resumo: `${tag} Textos de demonstração, sem redação real.`,
    voz: { atributos: three((i) => ({ atributo: `${tag} Atributo ${i}`, faz: "fala claro", evita: "jargão" })), exemplos: [], vocabulario_do_publico: [f] },
    mensagens: { promessa: `${tag} Promessa a definir.`, pilares: three((i) => `${tag} Pilar ${i}`), provas_disponiveis: [] },
    missao: { missao: `${tag} Missão a definir.`, o_que_construimos: `${tag} Produto a descrever.`, para_onde_vamos: `${tag} Visão a escrever.` },
    site: {
      hero: { titulo: `${name}`, subtitulo: `${tag} Subtítulo a definir.`, cta: "Entrar na lista" },
      secoes: three((i) => ({ titulo: `${tag} Seção ${i}`, corpo: `${tag} Texto a definir.` })),
      beneficios: three((i) => ({ nome: `${tag} Benefício ${i}`, descricao: `${tag} A definir.` })),
      faq: three((i) => ({ pergunta: `${tag} Pergunta ${i}?`, resposta: `${tag} Resposta a definir.` })),
      formulario: { tipo: "lista_de_espera", titulo: "Entre na lista de espera", intro: `Deixe seu e-mail e ${name} avisa quando abrir.`, botao: "Quero entrar", sucesso: "Pronto, você está na lista." },
    },
    aquisicao: { canais: [{ canal: `${tag} Canal A`, por_que: f, primeira_acao: `${tag} A definir.`, metrica: "inscrições" },
      { canal: `${tag} Canal B`, por_que: f, primeira_acao: `${tag} A definir.`, metrica: "inscrições" }], mensagens_iniciais: [] },
    alertas: [], limites: `${tag} Nada aqui foi escrito de verdade.`,
  };
}
