import type { CompanyState } from "./state";
import { failedAttempts, MAX_AUTO_RETRIES } from "../pipeline/plan";

// Tela de criação (fundador, 28/11/2026): enquanto o Adremai cria a empresa, a pessoa fica nela; o painel
// só abre com a criação concluída. Função pura sobre o mesmo estado do servidor (computeNext, runs, site):
// nada de cronômetro nem progresso inventado.

type Purpose = "pipeline" | "build";

export const ONBOARDING_STEPS = [
  { key: "estrategia", label: "Estratégia", phase: "discovery", purpose: "pipeline", done: "Direção do negócio definida" },
  { key: "pesquisa", label: "Pesquisa", phase: "research", purpose: "pipeline", doing: "Montando o dossiê de mercado com fontes", done: "Pesquisa de mercado concluída" },
  { key: "nome", label: "Nome", phase: "naming", purpose: "pipeline", doing: "Criando nomes e buscando conflitos", done: "Nome da marca escolhido" },
  { key: "identidade", label: "Identidade", phase: "branding", purpose: "pipeline", doing: "Criando a identidade visual", done: "Identidade visual criada" },
  { key: "textos", label: "Textos", phase: "copy", purpose: "pipeline", doing: "Escrevendo a voz, os textos do site e o plano para os primeiros clientes", done: "Textos e plano para os primeiros clientes prontos" },
  { key: "desenho", label: "Desenho do site", phase: "building", purpose: "pipeline", doing: "Desenhando o site a partir da marca", done: "Site desenhado" },
  { key: "construcao", label: "Construção e testes", phase: "building", purpose: "build", doing: "Construindo o site e rodando os testes", done: "Site construído e aprovado nos testes" },
  { key: "publicacao", label: "Publicação", phase: "reviewing", purpose: "pipeline", doing: "Montando perfil, missão e roadmap e colocando o site no ar", done: "Perfil, missão e roadmap prontos" },
] as const satisfies readonly { key: string; label: string; phase: string; purpose: Purpose; doing?: string; done: string }[];

const DISCOVERY_DOING = { dado: "Concebendo a ideia e definindo a direção do negócio", outro: "Pesquisando o mercado e definindo a direção do negócio" };

export type OnboardingAction = { label: string; busyLabel: string; path: string; body: unknown };
export type OnboardingStop = { kind: "falhou" | "pausado" | "instabilidade"; text: string; action: OnboardingAction | null };
export type OnboardingView = {
  done: boolean;
  /** Índice da etapa atual (todas as anteriores estão feitas); com done, igual ao total. */
  current: number;
  total: number;
  stepLabel: string;
  /** Linhas do terminal: concluídas e a atual. */
  history: string[];
  line: string;
  stop: OnboardingStop | null;
};

type Input = Pick<CompanyState, "company" | "runs" | "next" | "site" | "demo">;

/** Avaliação isolada do laboratório (fictícia sem onboarding de demonstração): fora da tela de criação. */
export const exemptFromOnboarding = (s: Pick<CompanyState, "company" | "demo">) => s.company.dataClass === "sintetica" && !s.demo;

const succeeded = (s: Input, phase: string, purpose: Purpose) => s.runs.some((r) => r.phase === phase && r.purpose === purpose && r.state === "succeeded");

/**
 * Criação concluída: a última etapa (perfil, missão, roadmap e publicação) terminou e o site foi construído
 * e aprovado nos testes, alguma vez. "Alguma vez" evita trancar o painel quando algo é refeito depois.
 */
export function onboardingDone(s: Input): boolean {
  return exemptFromOnboarding(s) || (succeeded(s, "reviewing", "pipeline") && succeeded(s, "building", "build"));
}

const stepIndex = (phase: string, purpose: string | undefined) =>
  ONBOARDING_STEPS.findIndex((x) => x.phase === phase && x.purpose === (purpose === "build" ? "build" : "pipeline"));

const STOPPED_BY_US = "Seu cofundador parou por uma instabilidade nossa. Seu progresso está salvo e ele continua de onde parou.";

export function onboardingView(s: Input, siteHost?: string | null): OnboardingView {
  const total = ONBOARDING_STEPS.length;
  const doing = (i: number) => {
    const st = ONBOARDING_STEPS[i];
    return "doing" in st ? st.doing : DISCOVERY_DOING[s.company.entryMode === "dado" ? "dado" : "outro"];
  };
  // "Site no ar" só com publicação real confirmada (deployment publicado); sem ela, nada de sucesso inventado.
  const doneText = (i: number) => (ONBOARDING_STEPS[i].key === "publicacao" && siteHost ? `Site no ar em ${siteHost}` : ONBOARDING_STEPS[i].done);
  const view = (current: number, line: string, stop: OnboardingStop | null = null, done = false): OnboardingView => ({
    done, current, total, line, stop,
    stepLabel: done ? `${total} de ${total} etapas` : `Etapa ${current + 1} de ${total} · ${ONBOARDING_STEPS[current].label}`,
    history: Array.from({ length: current }, (_, i) => doneText(i)),
  });

  if (onboardingDone(s)) return view(total, "Sua empresa está pronta.", null, true);

  const n = s.next;
  const last = s.runs[0] as Input["runs"][number] | undefined;
  // Etapa de referência quando a execução não diz qual é (pausa, espera): a do último trabalho registrado.
  const lastIdx = last ? Math.max(0, stepIndex(last.phase, last.purpose)) : 0;

  if (n.kind === "execucao_ativa") {
    const run = s.runs.find((r) => r.id === n.runId);
    const i = Math.max(0, stepIndex(n.phase, run?.purpose));
    if (n.state === "running" || n.state === "cancel_requested") return view(i, `${doing(i)}…`);
    if (n.state === "queued" || n.state === "draft") return view(i, `Preparando a etapa de ${ONBOARDING_STEPS[i].label.toLowerCase()}…`);
    if (n.state === "paused") return view(i, "Criação pausada.", { kind: "pausado", text: "A criação está pausada. Seu progresso está salvo.", action: resume });
    return view(i, "Criação parada.", { kind: "instabilidade", text: STOPPED_BY_US, action: null });
  }
  if (n.kind === "em_espera") return view(lastIdx, "Criação pausada.", { kind: "pausado", text: "A criação está pausada. Seu progresso está salvo.", action: resume });
  if (n.kind === "executar") {
    if (last && ["failed", "cancelled"].includes(last.state)) {
      const i = lastIdx;
      // Etapa do fluxo com novas tentativas automáticas sobrando: para o cliente, o trabalho continua
      // (fundador, 11/12/2026: nada de "não terminou" nem botão para recomeçar no onboarding).
      if (last.purpose !== "build" && last.state === "failed" && failedAttempts(s.runs, last.phase) <= MAX_AUTO_RETRIES) return view(i, `${doing(i)}…`);
      if (last.purpose !== "build") return view(i, "Criação parada.", { kind: "instabilidade", text: STOPPED_BY_US, action: null });
      return view(i, "Uma etapa não terminou.", { kind: "falhou", text: `A etapa de ${ONBOARDING_STEPS[i].label.toLowerCase()} não terminou. Seu progresso está salvo.`, action: rebuild });
    }
    const i = Math.max(0, stepIndex(n.phase, "pipeline"));
    return view(i, `Preparando a etapa de ${ONBOARDING_STEPS[i].label.toLowerCase()}…`);
  }
  if (n.kind === "concluido") {
    // Tudo entregue, mas a construção do site não foi aprovada nos testes: o painel não abre faltando o site.
    const i = ONBOARDING_STEPS.findIndex((x) => x.key === "construcao");
    if (s.site.stage === "construindo") return view(i, `${doing(i)}…`);
    return view(i, "O site não passou nos testes.", { kind: "falhou", text: "O site ainda não passou nos testes. Seu progresso está salvo.", action: rebuild });
  }
  // sem_mandato, fora_do_mandato, aguardando_decisao: não acontecem no começo autorizado (D36, decisões delegadas).
  return view(lastIdx, "Criação parada.", { kind: "instabilidade", text: STOPPED_BY_US, action: null });
}

const resume: OnboardingAction = { label: "Continuar", busyLabel: "Continuando…", path: "control", body: { action: "resume" } };
const rebuild: OnboardingAction = { label: "Tentar de novo", busyLabel: "Retomando…", path: "build/rebuild", body: { confirm: true } };
