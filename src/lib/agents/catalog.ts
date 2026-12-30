// Catálogo FECHADO de ferramentas de agente (espelha app_private.agent_tools_allowed no banco).
// Um agente só lê o contexto que o código monta, chama o modelo pelo gateway, registra a análise,
// propõe tarefas internas e relata na conversa. Não existe ferramenta para código, repositório,
// sandbox, deploy, configuração, segredos, mandatos, verba, instruções, HTTP nosso, publicação,
// anúncios, compras ou envios: o modelo devolve só texto, e nenhum "tool call" é executado.
// Pesquisa (D33): 'research.web_search' e 'research.web_fetch' são as ferramentas de busca e
// leitura do PRÓPRIO FORNECEDOR do modelo, executadas lá, somente leitura, com limite por
// chamada; o nosso código não faz requisição externa nem executa nada que o modelo peça.

export const AGENT_TOOLS = ["agent.context.read", "model.generate", "agent.analysis.record", "agent.tasks.propose", "report.write",
  "research.web_search", "research.web_fetch"] as const;
export type AgentTool = (typeof AGENT_TOOLS)[number];

/** Prefixos que NUNCA podem aparecer no catálogo (testado). */
export const FORBIDDEN_TOOL_PREFIXES = [
  "code.", "repo.", "git.", "github.", "sandbox.", "deploy.", "config.", "secrets.", "env.", "mandate.", "budget.",
  "prompt.", "agent.instructions", "http.", "web.", "publish.", "ads.", "purchase.", "email.", "x.", "connect.", "decision.",
];

/** Tipos de tarefa que um agente pode propor: sempre para o fundador decidir; nenhuma ação externa. */
export const AGENT_TASK_KINDS = ["decisao", "pesquisa", "acompanhamento"] as const;

export function assertAgentTools(tools: readonly string[]) {
  for (const t of tools) {
    if (!(AGENT_TOOLS as readonly string[]).includes(t)) throw new Error(`ferramenta fora do catálogo de agente: ${t}`);
  }
}
