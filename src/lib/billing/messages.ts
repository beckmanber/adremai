// Mensagens do paywall (HTTP 402). Compartilhadas entre o mapa de erros do servidor e o painel, que mostra o
// caminho para /planos quando uma delas aparece. Nunca falam de tokens, IA ou custo.
export const PAYWALL_MESSAGES = {
  sem_creditos: "Seus créditos acabaram. Compre um pacote ou mude de plano para seu cofundador continuar.",
  plano_necessario: "Isso faz parte dos planos. Escolha um plano para seu cofundador continuar trabalhando.",
  pagamento_pendente: "Não conseguimos cobrar sua assinatura. Atualize o pagamento para o trabalho voltar; seu site continua no ar.",
  limite_empresas_plano: "Seu plano chegou ao limite de empresas ativas. Mude de plano ou arquive uma empresa.",
} as const;

const ALL = new Set<string>(Object.values(PAYWALL_MESSAGES));
export const isPaywallMessage = (m: string | null | undefined) => !!m && ALL.has(m);
