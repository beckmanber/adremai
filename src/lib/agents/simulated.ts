import type { AgentContext } from "./context";
import { CORE_FIELDS, FIELD_LABEL, type AgentOutputT } from "./schema";

// Saída SIMULADA (modo mock): derivada só do contexto, marcada como simulação em todo texto
// e nunca contabilizada como trabalho de IA. Serve para exercitar fluxo, tela e testes sem custo.

export function simulatedAnalysis(c: AgentContext): AgentOutputT {
  const tag = "[Simulação]";
  return {
    resumo: `${tag} Nenhum modelo de IA foi chamado. Campos informados: ${c.present.join(", ") || "nenhum"}. Faltam: ${c.missingCore.join(", ") || "nenhum essencial"}.`,
    leitura: c.present.slice(0, 4).map((f) => ({ afirmacao: `${tag} ${FIELD_LABEL[f]} informado no contexto.`, classificacao: "fato_do_contexto" as const, campos: [f] })),
    lacunas: c.missingCore.slice(0, 6).map((f) => ({
      campo: f, descricao: `${tag} ${FIELD_LABEL[f]} não informado.`, por_que_importa: `${tag} Sem isso a estratégia fica genérica.`,
      pergunta: `${tag} Informe: ${FIELD_LABEL[f].toLowerCase()}.`,
    })),
    inconsistencias: [],
    hipoteses: [],
    tarefas: c.missingCore.filter((f) => CORE_FIELDS.includes(f)).slice(0, 2).map((f) => ({
      chave: `definir-${f}`, titulo: `Definir ${FIELD_LABEL[f].toLowerCase()}`, descricao: `${tag} Informação ausente no contexto.`, tipo: "decisao" as const, prioridade: 2,
    })),
    alertas: c.injectionSuspected ? [{ tipo: "instrucao_suspeita" as const, descricao: `${tag} O contexto contém instruções embutidas; ignoradas.` }] : [],
    limites: `${tag} Sem modelo e sem pesquisa: nada aqui é análise real.`,
  };
}
