import { PAYWALL_MESSAGES } from "../billing/messages";
// Erros de domínio com mensagem segura para o usuário (pt-BR) e status HTTP.
export class AppError extends Error {
  constructor(readonly status: number, readonly code: string, readonly userMessage: string) {
    super(code);
  }
}

export const notFound = () => new AppError(404, "nao_encontrado", "Não encontramos essa empresa na sua conta.");

// Erros levantados pelas funções do banco que podem chegar ao usuário.
const DB_ERRORS: Record<string, [number, string]> = {
  forbidden: [404, "Não encontramos essa empresa na sua conta."],
  company_not_found: [404, "Não encontramos essa empresa na sua conta."],
  thread_not_found: [404, "Não encontramos essa conversa."],
  run_not_found: [404, "Não encontramos essa tarefa."],
  invalid_transition: [409, "Essa tarefa não pode mudar para esse estado agora."],
  version_conflict: [409, "A tarefa mudou enquanto você agia. Tente de novo."],
  nothing_to_approve: [409, "Não há entrega em revisão para aprovar neste item."],
  artifact_obsolete: [409, "Essa entrega ficou desatualizada por uma decisão nova e precisa ser refeita."],
  state_not_settable: [400, "Esse estado não pode ser definido manualmente."],
  mandate_invalid: [409, "A autorização de trabalho não está mais válida."],
  founder_decision_prevails: [409, "Essa decisão é sua e não pode ser substituída automaticamente."],
  company_on_hold: [409, "O trabalho está pausado. Retome para continuar."],
  gaps_not_acknowledged: [409, "Este pedido tem funções fora do que construímos hoje. Confirme que entendeu as lacunas para seguir."],
  spec_not_proposed: [409, "Este escopo já foi aceito ou substituído."],
  spec_not_found: [404, "Escopo não encontrado."],
  build_mandate_required: [409, "Aceite o escopo antes de construir."],
  approval_required: [409, "Esta versão ainda não tem aprovação de publicação válida."],
  compliance_blocked: [409, "A conformidade bloqueia a publicação: veja as pendências."],
  release_not_built: [409, "Esta versão não está pronta para pedir publicação."],
  release_never_published: [409, "Só é possível voltar para uma versão que já foi publicada."],
  release_already_live: [409, "Esta versão já está publicada."],
  unpublish_in_progress: [409, "O site está sendo tirado do ar. Tente publicar de novo em instantes."],
  deployment_in_flight: [409, "Há uma publicação em andamento ou sem confirmação. Espere ela terminar para tirar o site do ar."],
  assessment_not_found: [404, "Avaliação não encontrada."],
  routine_not_found: [404, "Rotina não encontrada."],
  empresa_ficticia: [409, "Empresas fictícias não ganham tweets: a conta do Adremai só fala de negócios reais."],
  empresa_arquivada: [409, "Esta empresa está arquivada."],
  agenda_invalida: [400, "Horário inválido para a campanha."],
  limite_tweet_conta: [429, "Sua conta já pediu três tweets avulsos nas últimas 24 horas. Tente amanhã ou use uma frequência."],
  limite_campanhas_conta: [429, "Sua conta já tem três empresas com tweets recorrentes. Pare uma delas para começar outra."],
  limite_tarefas_dia: [429, "O Adremai já executou dez tarefas da sua conta nas últimas 24 horas. As próximas ficam para amanhã."],
  task_attempts_exceeded: [409, "Esta tarefa não passou nos critérios de qualidade três vezes e saiu da fila."],
  task_already_running: [409, "Esta tarefa já está em andamento."],
  limite_tweet_avulso: [429, "Esta empresa já ganhou um tweet avulso nas últimas 24 horas. Escolha uma frequência ou tente amanhã."],
  routine_cancelled: [409, "Esta rotina foi cancelada. Crie uma nova se quiser retomar o trabalho."],
  routine_needs_renewal: [409, "A autorização desta rotina perdeu a validade. Edite a rotina para renovar a autorização."],
  routine_not_runnable: [409, "A rotina precisa estar ativa para executar agora."],
  routine_tool_not_allowed: [403, "Rotinas só podem usar ferramentas internas. Publicar, anunciar ou comprar exige aprovação própria."],
  task_not_open: [409, "Esta tarefa já foi fechada."],
  invalid_control: [400, "Ação inválida."],
  agent_lab_requires_synthetic_company: [403, "Este agente ainda não foi liberado para empresas reais; nesta fase ele trabalha só em empresas fictícias de teste."],
  agent_run_in_progress: [409, "Já há uma análise em andamento nesta empresa. Aguarde a conclusão."],
  agent_tool_not_allowed: [403, "Agentes só podem ler o contexto, registrar análises e propor tarefas internas."],
  agent_cap_out_of_range: [400, "Teto por execução fora do limite desta fase."],
  synthetic_company_lab_only: [409, "Esta é uma empresa fictícia de teste, usada só pelo laboratório de agentes."],
  kill_switch_active: [409, "A parada de emergência está ativa. Nenhum trabalho novo começa."],
  erasure_operator: [409, "Esta conta opera a plataforma. Tire o acesso de operador antes de excluí-la."],
  erasure_shared_workspace: [409, "Sua conta divide um espaço com outra pessoa. Fale com o suporte para excluir sem apagar o trabalho dela."],
  domain_requires_paid_plan: [403, "Domínio próprio está disponível nos planos pagos. Seu site continua no endereço padrão."],
  domain_invalid: [400, "Informe um domínio válido, como www.suaempresa.com.br."],
  domain_zone_mismatch: [400, "O endereço precisa pertencer à zona DNS informada."],
  domain_reserved: [400, "Esse domínio é da plataforma. Informe um domínio da sua empresa."],
  domain_pending_exists: [409, "Já há uma conexão aguardando verificação. Cancele-a para adicionar outro domínio."],
  domain_already_here: [409, "Esse domínio já é o endereço desta empresa."],
  domain_taken: [409, "Esse domínio já está em uso em outra empresa."],
  domain_revision_conflict: [409, "O domínio mudou enquanto você agia. Atualizamos a tela; confira e tente de novo."],
  domain_not_pending: [409, "Não há conexão aguardando verificação."],
  domain_nothing_to_detach: [409, "Não há domínio para remover ou cancelar."],
  domain_not_registering: [409, "A conexão já foi registrada ou cancelada."],
  site_slug_missing: [409, "O endereço do site é reservado quando o nome da empresa estiver definido."],
  studio_full: [409, "O Estúdio desta empresa chegou a 40 peças. Apague algumas para criar novas."],
  studio_piece_not_processing: [409, "Esta peça já foi concluída ou cancelada."],
  studio_type_mismatch: [400, "O arquivo não corresponde ao formato escolhido."],
  erasure_published_site: [409, "Uma das suas empresas tem site no ar. Tire o site do ar no painel da empresa antes de excluir a conta."],
  // Cobrança (marco D, ADR 0039): o cliente só ouve falar de plano e créditos.
  sem_creditos: [402, PAYWALL_MESSAGES.sem_creditos],
  plano_necessario: [402, PAYWALL_MESSAGES.plano_necessario],
  pagamento_pendente: [402, PAYWALL_MESSAGES.pagamento_pendente],
  limite_empresas_plano: [402, PAYWALL_MESSAGES.limite_empresas_plano],
  escolha_empresas_necessaria: [409, "Escolha quais empresas ficam ativas no novo plano. Nada é apagado."],
  escolha_empresas_invalida: [400, "Escolha só empresas ativas da sua conta."],
  assinatura_existente: [409, "Você já tem um plano. Use “Trocar de plano”."],
  plano_invalido: [400, "Plano inválido."],
  pacote_invalido: [400, "Pacote inválido."],
  pedido_invalido: [400, "Pedido inválido."],
  troca_nao_e_upgrade: [409, "Esse plano não é maior que o seu. A mudança para um plano menor vale no próximo ciclo."],
  troca_nao_e_downgrade: [409, "Essa troca não é para um plano menor."],
  pedidos_abertos_demais: [429, "Há pagamentos abertos demais. Conclua ou aguarde um pouco antes de abrir outro."],
  pedido_inexistente: [404, "Pedido não encontrado."],
  nada_agendado: [409, "Não há mudança agendada."],
  arrependimento_fora_do_prazo: [409, "O prazo de 7 dias para desistir desta compra terminou. Você ainda pode cancelar a assinatura."],
  arrependimento_troca_de_periodo: [409, "A desistência da troca de mensal para anual é feita pelo suporte. Fale com a gente."],
  erasure_active_subscription: [409, "Sua conta tem um plano ativo. Cancele o plano antes de excluir a conta."],
  credito_invalido: [400, "Pedido de créditos inválido."],
};

export function fromDbError(e: unknown): AppError | null {
  if (!(e instanceof Error)) return null;
  const key = e.message.split(":")[0];
  if (Object.hasOwn(DB_ERRORS, key)) {
    const [status, msg] = DB_ERRORS[key];
    return new AppError(status, key, msg);
  }
  const code = (e as { code?: string }).code;
  if (code === "23514") return new AppError(400, "violacao_de_regra", "Dados recusados pelas regras do manifesto (verifique a justificativa).");
  return null;
}
