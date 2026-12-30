// Rótulos da interface (pt-BR). Estados compreensíveis, sem porcentagem inventada (§5).

export const PHASES = ["discovery", "research", "naming", "branding", "copy", "building", "reviewing"] as const;

export const PHASE_LABEL: Record<string, string> = {
  discovery: "Direção", research: "Pesquisa", naming: "Nome", branding: "Identidade",
  copy: "Voz e textos", building: "Produto", reviewing: "Revisão", deploying: "Publicação", ads: "Anúncios", operating: "Operação",
};

export const PHASE_DOING: Record<string, string> = {
  discovery: "definindo a direção", research: "pesquisando", naming: "criando nomes", branding: "criando a identidade",
  copy: "escrevendo textos", building: "construindo o produto", reviewing: "validando o pacote",
};

export const RUN_STATE_LABEL: Record<string, string> = {
  draft: "rascunho", queued: "na fila", running: "em andamento", awaiting_approval: "aguardando sua decisão",
  succeeded: "concluída", failed: "falhou", paused: "pausada", budget_blocked: "sem saldo",
  cancel_requested: "cancelando", cancelled: "cancelada",
};

export const TOPIC_LABEL: Record<string, string> = {
  ideia: "Ideia", publico: "Público", oferta: "Oferta", nome: "Nome", direcao_visual: "Direção visual", voz: "Voz",
};

export const TOPIC_HINT: Record<string, string> = {
  ideia: "O negócio em uma ou duas frases.",
  publico: "Para quem é, com o máximo de especificidade.",
  oferta: "O que você vende, em que formato e por quanto (se já souber).",
  nome: "O nome que deve ser usado daqui em diante.",
  direcao_visual: "Sensação, referências e o que evitar.",
  voz: "Como a marca fala: tom, vocabulário, termos a evitar.",
};

export const KIND_LABEL: Record<string, string> = {
  estrategia: "Estratégia", pesquisa: "Pesquisa de mercado", nome: "Nome e triagem", marca: "Identidade visual",
  voz_textos: "Voz e textos do site", produto: "Escopo do site", roadmap: "Roadmap", lancamento: "Lançamento", aquisicao: "Aquisição",
  perfil: "Perfil da empresa", missao: "Missão", design: "Design do site",
};
