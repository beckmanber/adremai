import type { Block } from "../../documents/model";
import type { EstrategiaT } from "./contracts/estrategia";
import type { TextosT } from "./contracts/textos";

// Roadmap por RESULTADOS (D36), montado pelo código a partir das entregas aceitas, sem chamada de
// modelo: cada resultado tem tarefas e um critério verificável. O estado dos critérios que o sistema
// consegue medir (site construído e testado, prévia aberta) é calculado do banco na hora de mostrar;
// os demais ficam "a fazer" até haver evidência. Nada aqui é dado como feito sem verificação.

export type Check = "build_aprovado" | "previa_ativa" | "publicado" | "manual";
export type RoadmapTask = { id: string; titulo: string; detalhe: string; verificacao: Check; autorizacao?: string };
export type RoadmapResult = { id: string; resultado: string; por_que: string; criterio: string; verificacao: Check; tarefas: RoadmapTask[] };
export type Roadmap = { versao: 1; resultados: RoadmapResult[] };

export function composeRoadmap(e: EstrategiaT, t: TextosT | undefined, pending: string[]): Roadmap {
  const exp = e.experimento_inicial;
  return {
    versao: 1,
    resultados: [
      {
        id: "R1", resultado: "Primeira página funcionando em prévia privada",
        por_que: "Ter algo concreto para mostrar e testar com o público antes de publicar.",
        criterio: "Site construído na sandbox, aprovado nos testes funcionais e de conformidade, e prévia privada aberta.",
        verificacao: "previa_ativa",
        tarefas: [
          { id: "R1.1", titulo: "Construir o site na sandbox", detalhe: "A partir do escopo montado das entregas aceitas.", verificacao: "build_aprovado" },
          { id: "R1.2", titulo: "Passar nos testes funcionais e de conformidade", detalhe: "Formulário, painel, direitos do titular, políticas e acessibilidade.", verificacao: "build_aprovado" },
          { id: "R1.3", titulo: "Abrir a prévia privada", detalhe: "Acesso só seu, por tempo limitado.", verificacao: "previa_ativa" },
        ],
      },
      {
        id: "R2", resultado: "Validar a demanda com o experimento inicial",
        por_que: e.tese.por_que_agora,
        criterio: `${exp.metrica}: meta proposta ${exp.meta_proposta} em ${exp.prazo_dias} dias.`,
        verificacao: "manual",
        tarefas: [
          { id: "R2.1", titulo: "Publicar a página no subdomínio", detalhe: "Com a sua autorização de publicação.", verificacao: "publicado", autorizacao: "publicação" },
          ...(t?.aquisicao.canais ?? []).slice(0, 3).map((c, i) => ({ id: `R2.${i + 2}`, titulo: `Divulgar em ${c.canal}`, detalhe: c.primeira_acao, verificacao: "manual" as const })),
          { id: `R2.${(t?.aquisicao.canais.slice(0, 3).length ?? 0) + 2}`, titulo: `Medir: ${exp.metrica}`, detalhe: exp.descricao, verificacao: "manual" },
        ],
      },
      {
        id: "R3", resultado: "Confirmar ou derrubar as hipóteses principais",
        por_que: "A tese depende delas; cada uma tem um teste barato.",
        criterio: "Cada hipótese com resultado registrado (confirmada, derrubada ou inconclusiva).",
        verificacao: "manual",
        tarefas: e.hipoteses.slice(0, 4).map((h, i) => ({ id: `R3.${i + 1}`, titulo: h.hipotese, detalhe: `${h.como_validar} Sucesso: ${h.criterio_de_sucesso}`, verificacao: "manual" as const })),
      },
      {
        id: "R4", resultado: "Pronto para publicar com segurança",
        por_que: "Publicar exige identificação, marca e canais verificados.",
        criterio: "Pendências de publicação resolvidas e autorização de publicação dada.",
        verificacao: "publicado",
        tarefas: pending.slice(0, 6).map((p, i) => ({ id: `R4.${i + 1}`, titulo: p, detalhe: "", verificacao: "manual" as const })),
      },
    ],
  };
}

export type Live = { buildApproved: boolean; previewActive: boolean; published: boolean };
const done = (c: Check, l: Live) => (c === "build_aprovado" ? l.buildApproved : c === "previa_ativa" ? l.previewActive : c === "publicado" ? l.published : false);

/** Estado verificado agora: feito só com evidência do sistema; o resto fica a fazer. */
export function roadmapStatus(r: Roadmap, l: Live) {
  return r.resultados.map((x) => ({ ...x, feito: done(x.verificacao, l), tarefas: x.tarefas.map((t) => ({ ...t, feito: done(t.verificacao, l) })) }));
}

const PRIORITY: Record<string, number> = { R1: 1, R2: 2, R3: 3, R4: 2 };

/** Tarefas para a fila real: quem precisa agir e com que prioridade. Nenhuma nasce concluída. */
export function roadmapTasks(r: Roadmap) {
  return r.resultados.flatMap((x) => x.tarefas.map((t) => ({
    id: t.id, titulo: t.titulo, detalhe: t.detalhe, resultado: x.resultado, verificacao: t.verificacao, autorizacao: t.autorizacao ?? null,
    requer_fundador: !!t.autorizacao || x.id === "R4", prioridade: PRIORITY[x.id] ?? 2,
  }))).slice(0, 30);
}

export function roadmapBlocks(r: Roadmap): Block[] {
  return [
    { t: "note", tone: "info", text: "Resultados com tarefas e critério verificável. O que o sistema consegue medir (construção, testes, prévia, publicação) é marcado como feito só com evidência; o resto depende do seu registro." },
    ...r.resultados.flatMap((x): Block[] => [
      { t: "h", text: `${x.id}. ${x.resultado}` },
      { t: "fields", items: [{ label: "Por quê", value: x.por_que }, { label: "Critério", value: x.criterio }] },
      { t: "list", items: x.tarefas.map((t) => `${t.id} ${t.titulo}${t.detalhe ? `: ${t.detalhe}` : ""}${t.autorizacao ? ` (exige autorização de ${t.autorizacao})` : ""}`) },
    ]),
  ];
}
