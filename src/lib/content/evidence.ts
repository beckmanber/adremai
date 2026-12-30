// Fatos verificáveis sobre o Adremai que o conteúdo pode afirmar. Pedido do fundador (04/11/2026):
// "afirmações sobre funcionalidades, resultados, clientes e números precisam ter evidência".
// Cada fato aponta para a evidência no repositório. Função fora daqui não pode ser afirmada como
// disponível; o que está em construção só aparece como tal. Atualize quando o docs/STATUS.md mudar.

export type EvidenceStatus = "disponivel" | "em_teste" | "em_construcao";

export type Evidence = {
  id: string;
  /** Como o fato pode ser dito (a redação pode variar, o conteúdo não). */
  claim: string;
  status: EvidenceStatus;
  /**
   * "interno": verdade técnica da operação que NÃO é assunto para o cliente (fundador, 04/11/2026: o cliente
   * paga assinatura e créditos; tokens, verba de IA e tetos ficam com o Adremai). Fica fora do conteúdo.
   */
  audience?: "publico" | "interno";
  /** Onde conferir (arquivo, ADR, commit) e quando foi verificado. */
  source: string;
  verifiedAt: string;
};

export const EVIDENCE: Evidence[] = [
  {
    id: "diario_x",
    claim: "O Adremai publica no X um diário de desenvolvimento a cada alteração concluída e verificada, escrito por ele, com travas automáticas de segurança.",
    status: "disponivel",
    source: "docs/adr/0017-presenca-no-x-diario-e-boletim.md; CLAUDE.md (D39)",
    verifiedAt: "2026-11-04",
  },
  {
    id: "videos_em_codigo",
    claim: "Os vídeos do Adremai são feitos em código (Remotion), com física de gota, tinta e sons sintetizados, sem samples de terceiros.",
    status: "disponivel",
    source: "docs/audiovisual/README.md; commit d167af4",
    verifiedAt: "2026-11-04",
  },
  {
    id: "verba_antes_da_ia",
    claim: "Toda chamada paga de IA reserva verba antes de acontecer, dentro de um teto definido pelo fundador; sem teto, nada real é chamado.",
    status: "disponivel",
    audience: "interno",
    source: "src/lib/ai/gateway.ts; docs/PLANO-IA-REAL.md",
    verifiedAt: "2026-11-04",
  },
  {
    id: "agentes_nao_mudam_plataforma",
    claim: "Os agentes do Adremai não alteram a própria plataforma: catálogo fechado de ferramentas, com restrição técnica testada, não só instrução.",
    status: "disponivel",
    source: "docs/adr/0009-laboratorio-de-agentes-e-primeira-ia-real.md",
    verifiedAt: "2026-11-04",
  },
  {
    id: "codigo_em_sandbox",
    claim: "O código gerado para um produto roda em ambiente isolado (sandbox), com rede e recursos limitados, antes de qualquer prévia.",
    status: "em_teste",
    source: "docs/adr/0007-construcao-real-t1-previa-isolada-e-gate.md; docs/STATUS.md",
    verifiedAt: "2026-11-04",
  },
  {
    id: "efeito_externo_com_autorizacao",
    claim: "Publicar, conectar conta, gastar ou ativar mídia exige autorização específica do fundador; aprovação fica ligada ao conteúdo, ao destino e ao teto.",
    status: "disponivel",
    source: "CLAUDE.md (Invariantes); supabase/migrations (consume_approval)",
    verifiedAt: "2026-11-04",
  },
  {
    id: "pesquisa_com_fontes",
    claim: "Os agentes de criação pesquisam na web e registram as fontes pelo código; o que falta vira lacuna ou hipótese, nunca dado inventado.",
    status: "em_teste",
    source: "docs/adr/0013-agentes-de-criacao-com-pesquisa-na-web.md",
    verifiedAt: "2026-11-04",
  },
  {
    id: "site_por_agente",
    claim: "Um agente desenha o site a partir da marca e dos textos, com validações de design e de conformidade na plataforma.",
    status: "em_teste",
    source: "docs/adr/0019-agente-de-site.md; docs/STATUS.md (diretor de site 0.2.x)",
    verifiedAt: "2026-11-04",
  },
  {
    id: "negocio_ponta_a_ponta",
    claim: "Da ideia ao negócio com marca, site no ar, e-mail, anúncios e operação em uma conversa: é a direção do produto, ainda em construção.",
    status: "em_construcao",
    source: "PROJECT.md; docs/STATUS.md (\"ainda não cria nem publica negócios reais\")",
    verifiedAt: "2026-11-04",
  },
  {
    id: "instagram_autonomo",
    claim: "Este perfil é operado pelo próprio Adremai: pauta, roteiro, vídeo, legenda e publicação, com verificações automáticas antes de publicar.",
    status: "em_teste",
    source: "src/lib/content; docs/audiovisual/instagram.md",
    verifiedAt: "2026-11-04",
  },
];

export const evidenceById = (id: string) => EVIDENCE.find((e) => e.id === id);
/** Só o que pode ser dito ao público (conteúdo, posts, carrosséis). */
export const PUBLIC_EVIDENCE = EVIDENCE.filter((e) => e.audience !== "interno");
