// Economias do onboarding (ordem do fundador): cortar custo sem trocar o padrão de qualidade. Cada
// economia liga e desliga por variável de ambiente, sem mudar código, e "0" volta ao comportamento e
// à versão anteriores do agente.
//
// Fase 1 (27/11/2026, ADR 0033), ligadas por padrão:
// - CREATION_ECONOMIA=0                         desliga TODAS (inclusive as da fase 2)
// - CREATION_ECONOMIA_PESQUISA_COMUM=0          pesquisador_mercado volta a 0.2.1 (sempre 2 rodadas, sem as fontes do estrategista)
// - CREATION_ECONOMIA_RETENTATIVA_PARCIAL=0     redator volta a 0.3.1 (nova tentativa refaz as 3 partes)
// - CREATION_ECONOMIA_CORRECAO_PONTUAL=0        diretor_site volta a 0.2.6 (nova tentativa refaz o site inteiro)
//
// Fase 2 (28/11/2026, ADR 0036), ligadas por padrão desde a aprovação do fundador no teste real de 28/11:
// - CREATION_ECONOMIA_REQUISITOS=0              a síntese deixa de receber a lista dos critérios do código
// - CREATION_ECONOMIA_HAIKU=0 | lista           síntese no Haiku 5.5 em criador_nomes, designer_marca, redator e na crítica
//                                               visual ("critica"); ausente ou "1" = todos; "0" = nenhum; lista separada por vírgula
// - CREATION_ECONOMIA_ESFORCO_MEDIO=0 | lista   esforço médio na síntese; ausente ou "1" = os seis agentes; "0" = nenhum
//
// Os critérios determinísticos são os mesmos em todos os modos: nenhuma economia aceita saída que o
// modo anterior reprovaria.

export const HAIKU_TARGETS = ["criador_nomes", "designer_marca", "redator", "critica"] as const;
export type HaikuTarget = (typeof HAIKU_TARGETS)[number];
export const EFFORT_TARGETS = ["estrategista", "pesquisador_mercado", "criador_nomes", "designer_marca", "redator", "diretor_site"] as const;
export type EffortTarget = (typeof EFFORT_TARGETS)[number];

export type CreationEconomy = {
  /** O pesquisador de mercado parte das fontes do estrategista e pesquisa só o que falta; a 2ª rodada só se a 1ª não alcançar o mínimo. */
  pesquisaComum: boolean;
  /** Síntese em partes: a nova tentativa refaz só as partes com critério reprovado. */
  retentativaParcial: boolean;
  /** Reprovação por critério: primeiro uma correção por edições exatas; se não passar, refaz tudo como antes. */
  correcaoPontual: boolean;
  /** A síntese recebe os critérios obrigatórios do código (mínimos e formatos), para não reprovar à toa. */
  requisitos: boolean;
  /** Sínteses (sem pesquisa) no Haiku 5.5; a pesquisa continua no Sonnet. */
  haiku: readonly HaikuTarget[];
  /** Agentes com esforço médio na síntese (a pesquisa já é média). */
  esforcoMedio: readonly EffortTarget[];
};

function list<T extends string>(raw: string | undefined, all: readonly T[]): T[] {
  const v = raw?.trim();
  if (v === "0") return [];
  if (!v || v === "1") return [...all];
  const want = new Set(v.split(",").map((x) => x.trim()));
  return all.filter((x) => want.has(x));
}

/** Lê as chaves de um objeto de variáveis; quem lê o ambiente do processo é src/lib/config.ts (os agentes nunca leem). */
export function creationEconomy(env: Record<string, string | undefined>): CreationEconomy {
  const all = env.CREATION_ECONOMIA !== "0";
  const on = (k: string) => all && env[k] !== "0";
  return {
    pesquisaComum: on("CREATION_ECONOMIA_PESQUISA_COMUM"),
    retentativaParcial: on("CREATION_ECONOMIA_RETENTATIVA_PARCIAL"),
    correcaoPontual: on("CREATION_ECONOMIA_CORRECAO_PONTUAL"),
    requisitos: on("CREATION_ECONOMIA_REQUISITOS"),
    haiku: all ? list(env.CREATION_ECONOMIA_HAIKU, HAIKU_TARGETS) : [],
    esforcoMedio: all ? list(env.CREATION_ECONOMIA_ESFORCO_MEDIO, EFFORT_TARGETS) : [],
  };
}

/** Versão com as economias da fase 2 como marcação (semver build): "0.2.1+req.haiku.em". Sem nenhuma: a versão de antes. */
export function economyVersion(base: string, tags: (string | false)[]): string {
  const t = tags.filter((x): x is string => Boolean(x));
  return t.length ? `${base}+${t.join(".")}` : base;
}
