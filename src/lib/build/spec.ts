import { createHash } from "node:crypto";
import { z } from "zod";
import type { DesignV1 } from "../design/contract";

// Spec de construção (J1-01). O modelo propõe; este schema e o catálogo de
// capacidades decidem o que é construível. Nada fora do catálogo vira código.

export const T1_CAPABILITIES = {
  paginas_publicas: "Páginas públicas do negócio (início, serviços, seções)",
  formulario_pedidos: "Formulário de pedidos ou contato com validação e antispam",
  painel_titular: "Painel do titular com login, lista, detalhe e anotações",
  workflow_status: "Estados de atendimento configuráveis",
  exportacao: "Exportação CSV dos pedidos",
  direitos_titular: "Canal de direitos do titular com eliminação efetiva",
  retencao: "Retenção e expurgo automáticos",
  politicas_legais: "Políticas e termos gerados da matriz de dados (rascunho)",
  acessibilidade: "Acessibilidade WCAG básica e página de acessibilidade",
} as const;

export const UNSUPPORTED_CAPABILITIES = {
  pagamentos: "Pagamentos, cobrança ou assinaturas",
  ecommerce: "Loja online, carrinho ou checkout",
  contas_clientes: "Contas e login para clientes finais",
  agendamento: "Agenda com disponibilidade e reserva de horários",
  upload_arquivos: "Envio de arquivos pelos visitantes",
  dados_sensiveis: "Dados pessoais sensíveis (saúde, religião, biometria etc.)",
  publico_infantil: "Produto direcionado a crianças e adolescentes",
  marketplace: "Marketplace com vários vendedores",
  app_nativo: "Aplicativo móvel nativo",
  integracao_externa: "Integrações com sistemas externos",
  email_automatico: "Envio automático de e-mails",
  analytics_terceiros: "Medição por fornecedor de analytics",
  outra_jurisdicao: "Operação fora do Brasil",
} as const;

export type Capability = keyof typeof T1_CAPABILITIES | keyof typeof UNSUPPORTED_CAPABILITIES;
const ALL_CAPS = [...Object.keys(T1_CAPABILITIES), ...Object.keys(UNSUPPORTED_CAPABILITIES)] as [Capability, ...Capability[]];

const text = (max: number) => z.string().trim().min(1).max(max);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const key = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);

const FieldSchema = z.object({
  key, label: text(120), type: z.enum(["text", "email", "tel", "textarea", "select", "date"]), required: z.boolean(),
  options: z.array(text(80)).min(1).max(20).optional(),
  purpose: text(300),
}).refine((f) => f.type !== "select" || !!f.options, { message: "select exige options" });

export const BuildSpecSchema = z.object({
  schemaVersion: z.literal(1),
  productType: z.literal("T1"),
  jurisdiction: z.string().regex(/^[A-Z]{2}$/),
  language: z.literal("pt-BR"),
  summary: text(1200),
  business: z.object({
    name: text(120), tagline: text(200), description: text(2000), sector: text(120),
    holderType: z.enum(["PJ", "PF", "desconhecido"]),
    legalName: text(300).optional(), document: text(60).optional(), address: text(300).optional(),
    contactEmail: z.email().max(200),
  }),
  audience: z.object({ description: text(500), includesMinors: z.boolean() }),
  sensitiveData: z.boolean(),
  requirements: z.array(z.object({
    id: z.string().regex(/^RF-\d{2}$/), title: text(160), description: text(600), capability: z.enum(ALL_CAPS), essential: z.boolean(),
  })).min(1).max(40),
  form: z.object({
    title: text(120), intro: text(600), submitLabel: text(60), successMessage: text(300),
    fields: z.array(FieldSchema).min(1).max(12),
  }),
  statuses: z.array(z.object({ key, label: text(60) })).min(2).max(8),
  pages: z.object({
    hero: z.object({ title: text(160), subtitle: text(400), cta: text(60) }),
    sections: z.array(z.object({ title: text(120), body: text(3000) })).max(8),
    services: z.array(z.object({ name: text(120), description: text(800) })).max(12),
  }),
  theme: z.object({ primary: hex, primaryText: hex, background: hex, text: hex, accent: hex }),
  /** Marca do fluxo de criação (D33): símbolo SVG já sanitizado e fontes com pilha de reserva. */
  brand: z.object({ logoSvg: z.string().max(12_000), headingFont: z.string().max(120), bodyFont: z.string().max(120) }).optional(),
  /** Design próprio do site (D41), já aprovado nos critérios; revalidado no pacote e no runtime. */
  design: z.custom<DesignV1>((v) => !!v && typeof v === "object" && (v as { version?: unknown }).version === 1, "design inválido").optional(),
  privacy: z.object({
    controller: text(300), contactEmail: z.email().max(200),
    dpo: z.object({ name: text(120), email: z.email() }).nullable(),
    retentionDays: z.number().int().min(1).max(3650),
  }),
}).superRefine((s, ctx) => {
  if (!s.form.fields.some((f) => f.type === "email" && f.required)) {
    ctx.addIssue({ code: "custom", path: ["form", "fields"], message: "é preciso um e-mail obrigatório (resposta e direitos do titular)" });
  }
  const keys = new Set<string>();
  for (const f of s.form.fields) {
    if (keys.has(f.key) || ["website", "csrf"].includes(f.key)) ctx.addIssue({ code: "custom", path: ["form", "fields"], message: `chave ${f.key} repetida ou reservada` });
    keys.add(f.key);
  }
});

export type BuildSpec = z.infer<typeof BuildSpecSchema>;

/** Requisitos de conformidade e acessibilidade presentes em todo site T1. */
export const COMPLIANCE_REQUIREMENTS: BuildSpec["requirements"] = [
  { id: "RF-06", title: "Atender direitos dos titulares", description: "Pedido e eliminação efetiva", capability: "direitos_titular", essential: true },
  { id: "RF-07", title: "Reter só o necessário", description: "Expurgo automático", capability: "retencao", essential: true },
  { id: "RF-08", title: "Políticas e termos", description: "Gerados da matriz de dados", capability: "politicas_legais", essential: true },
  { id: "RF-09", title: "Acessibilidade", description: "WCAG básica e página de acessibilidade", capability: "acessibilidade", essential: true },
];

export type Gap = { capability: Capability; label: string; reason: string; requirementIds: string[]; proposal: string };

// Rede de segurança determinística: palavras que indicam capacidade fora do T1,
// mesmo que o modelo não as tenha marcado (o modelo propõe; o código verifica).
const KEYWORDS: [Capability, RegExp][] = [
  ["pagamentos", /\b(pagamento|pagar online|cobran[çc]a|assinatura|mensalidade|pix|cart[aã]o de cr[eé]dito|checkout)\b/i],
  ["ecommerce", /\b(loja virtual|loja online|e-?commerce|carrinho|vender produtos online)\b/i],
  ["contas_clientes", /\b(login (de|para) clientes|[aá]rea do cliente|conta de usu[aá]rio|cadastro de (clientes|usu[aá]rios)|clientes fa[cç]am login)\b/i],
  ["agendamento", /\b(agendamento online|agenda online|marcar hor[aá]rio|reserva de hor[aá]rio|calend[aá]rio de disponibilidade)\b/i],
  ["upload_arquivos", /\b(upload|anexar arquivos?|enviar arquivos?|enviar fotos)\b/i],
  // Categorias do art. 5º, II da LGPD (origem racial ou étnica, convicção religiosa, opinião política,
  // filiação sindical/religiosa/filosófica/política, saúde, vida sexual, genético, biométrico).
  // "Diagnóstico" só em contexto de saúde: "diagnóstico de prontidão" de uma empresa não é dado sensível
  // (falso positivo que reprovou o estrategista no onboarding real de 11/12/2026).
  ["dados_sensiveis", /\b(prontu[aá]rios?|dados de sa[uú]de|sa[uú]de mental|exames?|laudos?|atestados? m[eé]dicos?|hist[oó]rico m[eé]dico|diagn[oó]sticos? (m[eé]dicos?|cl[ií]nicos?|de (doen[cç]as?|sa[uú]de|pacientes?))|doen[cç]as?|condi[cç][aã]o de sa[uú]de|receitas? m[eé]dicas?|religi[aã]o|convic[cç][aã]o religiosa|opini[aã]o pol[ií]tica|filia[cç][aã]o (sindical|partid[aá]ria|pol[ií]tica)|orienta[cç][aã]o sexual|vida sexual|origem (racial|[eé]tnica)|ra[cç]a|etnia|biometria|biom[eé]tric[oa]s?|gen[eé]tic[oa]s?|dna)\b/i],
  ["publico_infantil", /\b(crian[cç]as?|infantil|menores de idade|adolescentes|escola infantil)\b/i],
  ["marketplace", /\b(marketplace|v[aá]rios vendedores|multivendedor)\b/i],
  ["app_nativo", /\b(app (ios|android)|aplicativo (m[oó]vel|nativo)|play store|app store)\b/i],
  ["email_automatico", /\b(e-?mail autom[aá]tico|newsletter|disparo de e-?mails?|e-?mail marketing)\b/i],
  ["analytics_terceiros", /\b(google analytics|pixel do facebook|meta pixel|rastreamento de visitantes)\b/i],
];

/** Temas que exigem avaliação profissional antes de construir (dados sensíveis, público infantojuvenil). */
export function restrictedTopics(text: string): Capability[] {
  return KEYWORDS.filter(([cap, re]) => (cap === "dados_sensiveis" || cap === "publico_infantil") && re.test(text)).map(([cap]) => cap);
}

const PROPOSALS: Partial<Record<Capability, string>> = {
  pagamentos: "Fase 1: pedidos pelo formulário com confirmação manual; pagamentos em fase própria com provedor do titular.",
  ecommerce: "Fase 1: catálogo de serviços e pedido pelo formulário; loja com checkout em fase própria.",
  contas_clientes: "Fase 1: atendimento pelo formulário e e-mail; área do cliente em fase própria.",
  agendamento: "Fase 1: pedido de horário pelo formulário (data desejada) com confirmação pelo titular; agenda com disponibilidade em fase própria.",
  upload_arquivos: "Fase 1: descrição em texto; envio de arquivos em fase própria com armazenamento e varredura.",
  dados_sensiveis: "Não construir até avaliação profissional (LGPD art. 11) e RIPD.",
  publico_infantil: "Não construir até avaliação profissional (ECA Digital, Lei 15.211/2025).",
  outra_jurisdicao: "Não publicar até pesquisa jurídica da jurisdição.",
};

export function detectGaps(description: string, spec: BuildSpec): Gap[] {
  const found = new Map<Capability, Gap>();
  const add = (cap: Capability, reason: string, ids: string[] = []) => {
    if (cap in T1_CAPABILITIES) return;
    const g = found.get(cap) ?? {
      capability: cap, label: UNSUPPORTED_CAPABILITIES[cap as keyof typeof UNSUPPORTED_CAPABILITIES], reason, requirementIds: [],
      proposal: PROPOSALS[cap] ?? "Fora do tipo homologado T1: propor fase própria e acordar com o titular antes do consumo.",
    };
    g.requirementIds.push(...ids);
    found.set(cap, g);
  };
  for (const r of spec.requirements) add(r.capability, `requisito ${r.id}: ${r.title}`, [r.id]);
  for (const [cap, re] of KEYWORDS) if (re.test(description)) add(cap, "mencionado na descrição");
  if (spec.sensitiveData) add("dados_sensiveis", "spec indica dados sensíveis");
  if (spec.audience.includesMinors) add("publico_infantil", "spec indica público infantojuvenil");
  if (spec.jurisdiction !== "BR") add("outra_jurisdicao", `jurisdição ${spec.jurisdiction}`);
  return [...found.values()];
}

/** Hash canônico (chaves ordenadas) do spec: vincula avaliação, build e aprovação à versão exata. */
export function specHash(spec: BuildSpec): string {
  const canon = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(canon) : v && typeof v === "object"
      ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon((v as Record<string, unknown>)[k])])) : v;
  return createHash("sha256").update(JSON.stringify(canon(spec))).digest("hex");
}
