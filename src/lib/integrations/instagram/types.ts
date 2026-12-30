// Porta do Instagram (D42): Instagram API da conta profissional da PRÓPRIA marca, por um dos dois logins da Meta:
// Facebook (graph.facebook.com, token de Página/usuário do sistema, Página ligada) ou Instagram
// (graph.instagram.com, token de 60 dias renovável).
// Documentação conferida em 04/11/2026 (docs/compliance/fontes-e-pesquisas.md). O token nunca passa pelo
// modelo nem aparece em log: só o adaptador do servidor o recebe.

export type ContainerStatus = "IN_PROGRESS" | "FINISHED" | "PUBLISHED" | "ERROR" | "EXPIRED";

export type IgProfile = { userId: string; username: string };
/** Comentário de um post, com as respostas já feitas (para saber se a marca já respondeu). */
export type IgComment = { id: string; text: string; username: string; timestamp: string | null; replies: { id: string; username: string }[] };
export type IgMediaComments = { mediaId: string; caption: string | null; comments: IgComment[] };

export type IgMedia = { id: string; timestamp: string | null; permalink: string | null; mediaType: string | null; productType: string | null; caption: string | null };

/** Situação do token segundo o debug_token da Meta. `expiresAt` null = não expira. */
export type TokenInfo = { valid: boolean; expiresAt: Date | null; dataAccessExpiresAt: Date | null; scopes: string[]; type: string | null };

export type ReelContainerInput = {
  /** URL pública (assinada, temporária) do MP4 no Storage. */
  videoUrl: string;
  caption: string;
  /** URL pública (assinada) da capa JPEG. */
  coverUrl?: string;
  shareToFeed: boolean;
  /**
   * Selo "Informações de IA" do Reel (`is_ai_generated` no contêiner; não é a legenda). Todo Reel do
   * Adremai é feito com IA (roteiro, voz sintética, render), então o tipo só aceita `true`: não dá para
   * publicar um Reel sem o selo. Só vale na criação do contêiner; a Meta não deixa pôr depois de publicado.
   */
  aiGenerated: true;
};

/** Carrossel: imagens (JPEG por URL pública) e legenda. O selo de IA é obrigatório como no Reel (fundador, 11/11/2026: "AI Label em TODOS"). */
export type CarouselContainerInput = {
  imageUrls: string[];
  caption: string;
  /** Selo "Informações de IA" no contêiner pai (`is_ai_generated`; a Meta não aceita nos filhos). Só `true`. */
  aiGenerated: true;
};

/** Story de imagem (JPEG 9:16 por URL pública). Sem legenda (a Meta não documenta `caption` em stories). Selo de IA obrigatório. */
export type StoryContainerInput = {
  imageUrl: string;
  /** `is_ai_generated` no contêiner. Só `true` ("AI Label em TODOS", fundador, 11/11/2026). */
  aiGenerated: true;
};

export interface InstagramPort {
  readonly transport: "graph" | "mock";
  me(): Promise<IgProfile>;
  createReelContainer(input: ReelContainerInput): Promise<{ containerId: string }>;
  /** Carrossel: cria um contêiner por imagem (JPEG por URL pública), espera cada um e cria o contêiner pai. Sem efeito público. */
  createCarouselContainer(input: CarouselContainerInput): Promise<{ containerId: string }>;
  /** Story de imagem (some em 24 h; destaques só pelo aplicativo). Sem efeito público até o publish. */
  createStoryContainer(input: StoryContainerInput): Promise<{ containerId: string }>;
  containerStatus(containerId: string): Promise<{ status: ContainerStatus; detail: string | null }>;
  publish(containerId: string): Promise<{ mediaId: string }>;
  media(mediaId: string): Promise<IgMedia>;
  /** Mídias mais recentes da conta (reconciliação após timeout no publish). */
  recentMedia(limit: number): Promise<IgMedia[]>;
  /** Seguidores e total de posts da conta (campos do perfil; não exigem permissão de métricas). */
  accountCounts(): Promise<{ followers: number; media: number }>;
  /** Uso da cota de publicação nas últimas 24 h. */
  publishingLimit(): Promise<{ used: number; total: number | null }>;
  /** Comentários dos posts mais recentes (só dos que têm comentário). */
  recentComments(mediaLimit: number): Promise<IgMediaComments[]>;
  /** Responde a um comentário (efeito público). */
  replyToComment(commentId: string, message: string): Promise<{ id: string }>;
  /** Validade do token: debug_token (login do Facebook, exige o token do app) ou a própria conta (login do Instagram). */
  checkToken(): Promise<TokenInfo>;
  /** Login do Instagram: renova o token (válido por mais 60 dias). Ausente no login do Facebook. */
  refreshToken?(): Promise<{ token: string; expiresAt: Date }>;
}

/** Erros classificados: decidem se dá para repetir, se é preciso reconectar ou se o efeito é desconhecido. */
export class IgError extends Error {
  constructor(
    readonly kind: "auth" | "rate_limit" | "rejected" | "transient" | "unknown_effect",
    message: string,
    readonly code?: number,
    readonly subcode?: number,
  ) {
    super(message);
  }
}
