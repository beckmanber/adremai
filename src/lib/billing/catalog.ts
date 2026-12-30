// Definição comercial aprovada pelo fundador (10/12/2026, ADR 0039). Os valores que valem para cobrança estão no banco
// (public.billing_plans e public.credit_packs, migração 048); este arquivo é a cópia para a tela e para os testes,
// que conferem os dois lados. O cliente só vê plano e créditos: nada de tokens, modelos, custo de IA ou teto de gasto.

export type PlanId = "essencial" | "pro" | "max";
export type Interval = "mensal" | "anual";
export type PackId = "p25" | "p100" | "p300";

export type Plan = {
  id: PlanId;
  name: string;
  rank: number;
  monthlyCents: number;
  annualCents: number;
  companies: number;
  credits: number;
  /** Frase de uso do card. */
  tagline: string;
  highlight: boolean;
  customDomain: boolean;
};

export const PLANS: Plan[] = [
  { id: "essencial", name: "Essencial", rank: 1, monthlyCents: 9700, annualCents: 93120, companies: 1, credits: 40,
    tagline: "Para tirar uma ideia do papel.", highlight: false, customDomain: false },
  { id: "pro", name: "Pro", rank: 2, monthlyCents: 29700, annualCents: 285120, companies: 3, credits: 150,
    tagline: "Para quem toca mais de um projeto.", highlight: true, customDomain: true },
  { id: "max", name: "Max", rank: 3, monthlyCents: 89700, annualCents: 861120, companies: 10, credits: 500,
    tagline: "Para estúdios e founders em série.", highlight: false, customDomain: true },
];

export const PACKS: { id: PackId; credits: number; cents: number }[] = [
  { id: "p25", credits: 25, cents: 5900 },
  { id: "p100", credits: 100, cents: 19700 },
  { id: "p300", credits: 300, cents: 49700 },
];

/** Sem plano: a empresa do onboarding, o site e os documentos continuam; trabalho novo pede plano. */
export const FREE_COMPANIES = 1;

export const planOf = (id: unknown) => PLANS.find((p) => p.id === id) ?? null;
export const packOf = (id: unknown) => PACKS.find((p) => p.id === id) ?? null;

/**
 * Benefícios dos cards. D35: só aparece o que está implementado e funcionando. Ligar um item aqui exige a função
 * existir de verdade (teste `billing-catalog` confere a lista com o estado do código).
 *   - e-mail da empresa: marco C, ainda não existe;
 *   - domínio próprio: a hospedagem real do domínio não existe (DomainHosting falha fechado);
 *   - prioridade na fila: não há fila compartilhada com prioridade hoje.
 */
export const FEATURE_AVAILABLE = {
  siteNoAr: true,
  documentosMarca: true,
  tarefasRotinas: true,
  emailEmpresa: false,
  dominioProprio: false,
  prioridade: false,
} as const;

export function planFeatures(p: Plan): string[] {
  const out = [
    `${p.companies === 1 ? "1 empresa ativa" : `Até ${p.companies} empresas ativas`}`,
    `${p.credits} créditos por mês`,
  ];
  if (FEATURE_AVAILABLE.siteNoAr) out.push("Site no ar em seu-nome.adremai.site");
  if (FEATURE_AVAILABLE.emailEmpresa) out.push("E-mail da empresa");
  if (FEATURE_AVAILABLE.documentosMarca) out.push("Documentos e marca no painel");
  if (FEATURE_AVAILABLE.tarefasRotinas) out.push("Tarefas e rotinas do seu cofundador");
  if (FEATURE_AVAILABLE.dominioProprio && p.customDomain) out.push("Domínio próprio");
  if (FEATURE_AVAILABLE.prioridade) out.push(p.rank === 1 ? "Prioridade normal" : p.rank === 2 ? "Prioridade alta" : "Prioridade máxima");
  return out;
}

/** Preço de cada ação em créditos (o que o painel mostra antes: "deve custar X créditos"). */
export const ACTION_CREDITS = { tweet: 1, rotina: 1 } as const;

const brlFmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
export const brl = (cents: number) => brlFmt.format(cents / 100).replace(/ /g, " ");
/** Preço sem centavos quando é inteiro (R$ 97), com centavos quando não é (R$ 77,60). */
export const brlShort = (cents: number) => (cents % 100 === 0 ? brl(cents).replace(/,00$/, "") : brl(cents));

export const priceOf = (p: Plan, i: Interval) => (i === "anual" ? p.annualCents : p.monthlyCents);
/** Equivalente mensal do anual (R$ 931,20 → R$ 77,60/mês). */
export const monthlyEquivalent = (p: Plan) => Math.round(p.annualCents / 12);

export const creditsLabel = (n: number) => `${n} ${n === 1 ? "crédito" : "créditos"}`;
