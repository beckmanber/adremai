import pg from "pg";

// Acesso às funções de controle do banco (supabase/migrations). Somente servidor:
// usa credencial administrativa e nunca deve ser importado por código de cliente.
const CONTROL_FUNCTIONS = new Set([
  "create_workspace", "create_company", "create_plan", "approve_plan", "grant_mandate", "revoke_mandate",
  "enqueue_run", "claim_run", "save_checkpoint", "authorize_step", "finish_run", "request_run_control",
  "reserve_budget", "settle_reservation", "release_reservation", "mark_reservation_unknown",
  "record_simulated_usage", "request_approval", "decide_approval", "consume_approval", "authorize_release",
  "begin_external_effect", "complete_external_effect",
  // M2: autoridade derivada da run (lease válido), nunca do texto do modelo.
  "post_agent_message", "record_artifact", "record_delegated_decision",
  // F1: construção real (autoridade derivada da run com lease).
  "record_build_spec", "start_build", "record_build_iteration", "record_build_files", "finish_build", "record_preview",
  // F3: rotinas (autoridade derivada da run da rotina com lease; ferramentas pelo mandato da rotina).
  "start_routine_run", "sync_tasks", "record_compliance_finding", "close_unavailable_findings",
  // A1: agentes (autoridade da run com lease; só empresa sintética; uma chamada de modelo por execução).
  // De propósito NÃO há aqui função de mandato, verba, rotina, contexto ou configuração para o caminho do agente.
  "reserve_budget_live", "start_agent_run", "begin_routine_agent_step", "agent_begin_model_call", "record_agent_result", "record_agent_research", "budget_headroom", "propose_agent_tasks",
  // D33: agentes de criação (passo dentro da fase, posse renovada em passo longo, reserva já encerrada não se repete).
  "begin_pipeline_agent_step", "renew_run_lease", "reservation_state",
  // D36: construção e prévia automáticas, só com 'build.auto' no mandato de criação concedido pelo titular.
  "auto_accept_build_spec", "auto_request_preview",
  // D46: o site vai ao ar no fim do onboarding (mesmo mandato 'build.auto'; aprovação vinculada a hash e destino).
  "auto_publish_site",
  // Editor do site: a construção pedida pela edição do titular é publicada ao passar nos testes.
  "auto_publish_build",
  // D37: tarefas do roadmap na fila (autoridade da run de criação com lease).
  "sync_roadmap_tasks",
]);

export interface ControlDb {
  rpc<T>(fn: string, args: unknown[]): Promise<T>;
}

export class PgControlDb implements ControlDb {
  constructor(private readonly pool: pg.Pool) {}

  async rpc<T>(fn: string, args: unknown[]): Promise<T> {
    if (!CONTROL_FUNCTIONS.has(fn)) throw new Error(`função de controle desconhecida: ${fn}`);
    const params = args.map((_, i) => `$${i + 1}`).join(", ");
    const { rows } = await this.pool.query(`select public.${fn}(${params}) as r`, args);
    return rows[0].r as T;
  }
}
