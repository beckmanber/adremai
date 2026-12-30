import { IgError, type ContainerStatus, type IgMedia, type IgMediaComments, type InstagramPort, type CarouselContainerInput, type ReelContainerInput, type StoryContainerInput, type TokenInfo } from "./types";

/**
 * Instagram simulado para testes: permite injetar token inválido, erro de processamento, contêiner
 * expirado, cota esgotada e o caso crítico, timeout DEPOIS de publicar (a mídia existe, a resposta se perdeu).
 */
export class MockInstagram implements InstagramPort {
  readonly transport = "mock" as const;
  containers = new Map<string, { input: ReelContainerInput; status: ContainerStatus; polls: number }>();
  published: IgMedia[] = [];
  publishCalls = 0;
  createCalls = 0;
  fail: {
    auth?: boolean;
    processing?: "ERROR" | "EXPIRED";
    /** Publica de verdade e depois "perde" a resposta. */
    timeoutAfterPublish?: boolean;
    /** Falha de rede ANTES de chegar na Meta (nada publicado). */
    timeoutBeforePublish?: boolean;
    rateLimit?: boolean;
    /** Quantas consultas de status até FINISHED. */
    pollsUntilReady?: number;
  } = {};
  private seq = 0;
  /** Relógio da "Meta" (testes usam o mesmo relógio da operação). */
  constructor(private readonly clock: () => Date = () => new Date()) {}

  private guard() {
    if (this.fail.auth) throw new IgError("auth", "190 OAuthException Invalid OAuth access token", 190);
  }

  async me() {
    this.guard();
    return { userId: "17840000000000001", username: "adremai" };
  }

  async createReelContainer(input: ReelContainerInput) {
    this.guard();
    if (input.aiGenerated !== true) throw new IgError("rejected", "Reel sem o selo de conteúdo gerado por IA");
    this.createCalls++;
    const id = `cont_${++this.seq}`;
    this.containers.set(id, { input, status: "IN_PROGRESS", polls: 0 });
    return { containerId: id };
  }

  async createCarouselContainer(input: CarouselContainerInput) {
    this.guard();
    if (input.aiGenerated !== true) throw new IgError("rejected", "Carrossel sem o selo de conteúdo gerado por IA");
    this.createCalls++;
    const id = `cont_${++this.seq}`;
    this.containers.set(id, { input: { videoUrl: input.imageUrls.join(","), caption: input.caption, shareToFeed: true, carousel: true, aiGenerated: true } as unknown as ReelContainerInput, status: "IN_PROGRESS", polls: 0 });
    return { containerId: id };
  }

  async createStoryContainer(input: StoryContainerInput) {
    this.guard();
    if (input.aiGenerated !== true) throw new IgError("rejected", "Story sem o selo de conteúdo gerado por IA");
    this.createCalls++;
    const id = `cont_${++this.seq}`;
    this.containers.set(id, { input: { videoUrl: input.imageUrl, caption: "", shareToFeed: false, story: true, aiGenerated: true } as unknown as ReelContainerInput, status: "IN_PROGRESS", polls: 0 });
    return { containerId: id };
  }

  async containerStatus(id: string) {
    this.guard();
    const c = this.containers.get(id);
    if (!c) throw new IgError("rejected", "contêiner inexistente", 100);
    if (c.status === "IN_PROGRESS") {
      c.polls++;
      if (this.fail.processing) c.status = this.fail.processing;
      else if (c.polls >= (this.fail.pollsUntilReady ?? 1)) c.status = "FINISHED";
    }
    return { status: c.status, detail: c.status === "ERROR" ? "ERROR: vídeo fora da especificação" : null };
  }

  async publish(id: string) {
    this.guard();
    this.publishCalls++;
    if (this.fail.rateLimit) throw new IgError("rate_limit", "limite de publicação", 4);
    if (this.fail.timeoutBeforePublish) {
      this.fail.timeoutBeforePublish = false;
      throw new IgError("unknown_effect", "sem resposta da Meta: timeout");
    }
    const c = this.containers.get(id);
    if (!c || c.status !== "FINISHED") throw new IgError("rejected", `contêiner não está pronto: ${c?.status ?? "inexistente"}`, 9007);
    c.status = "PUBLISHED";
    const carousel = (c.input as { carousel?: boolean }).carousel === true;
    const media: IgMedia = { id: `media_${++this.seq}`, timestamp: this.clock().toISOString(), permalink: `https://www.instagram.com/${carousel ? "p" : "reel"}/SIM${this.seq}/`, mediaType: carousel ? "CAROUSEL_ALBUM" : "VIDEO", productType: carousel ? "FEED" : "REELS", caption: c.input.caption };
    this.published.unshift(media);
    if (this.fail.timeoutAfterPublish) {
      this.fail.timeoutAfterPublish = false;
      throw new IgError("unknown_effect", "sem resposta da Meta: timeout");
    }
    return { mediaId: media.id };
  }

  async media(id: string) {
    this.guard();
    const m = this.published.find((x) => x.id === id);
    if (!m) throw new IgError("rejected", "mídia inexistente", 100);
    return m;
  }

  async recentMedia(limit: number) {
    this.guard();
    return this.published.slice(0, limit);
  }

  /** Comentários por post; `replyFail` simula erro claro ou resposta perdida (efeito desconhecido). */
  comments: IgMediaComments[] = [];
  replyCalls = 0;
  replyFail?: "rejected" | "unknown_effect" | "unknown_effect_after";
  async recentComments(mediaLimit: number) {
    this.guard();
    return structuredClone(this.comments.slice(0, mediaLimit));
  }

  async replyToComment(commentId: string, message: string) {
    this.guard();
    this.replyCalls++;
    if (this.replyFail === "rejected" || this.replyFail === "unknown_effect") throw new IgError(this.replyFail, "resposta recusada");
    const c = this.comments.flatMap((m) => m.comments).find((x) => x.id === commentId);
    if (!c) throw new IgError("rejected", "comentário inexistente", 100);
    const id = `reply_${++this.seq}`;
    c.replies.push({ id, username: "adremai" });
    this.lastReply = message;
    if (this.replyFail === "unknown_effect_after") throw new IgError("unknown_effect", "sem resposta da Meta: timeout");
    return { id };
  }
  lastReply = "";

  followers = 5;
  async accountCounts() {
    this.guard();
    return { followers: this.followers, media: this.published.length };
  }

  async publishingLimit() {
    this.guard();
    return { used: this.published.length, total: 100 };
  }

  token: TokenInfo = { valid: true, expiresAt: null, dataAccessExpiresAt: null, scopes: ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"], type: "PAGE" };
  async checkToken() {
    this.guard();
    return this.token;
  }

  /** Login do Instagram: renovação (refreshFail simula erro passageiro). */
  refreshCalls = 0;
  refreshFail?: "auth" | "transient";
  async refreshToken() {
    this.guard();
    this.refreshCalls++;
    if (this.refreshFail) throw new IgError(this.refreshFail, this.refreshFail === "auth" ? "190 token expirado" : "sem resposta da Meta");
    const expiresAt = new Date(this.clock().getTime() + 60 * 86_400_000);
    this.token = { ...this.token, expiresAt };
    return { token: `IGAAnovo${this.refreshCalls}`, expiresAt };
  }

}
