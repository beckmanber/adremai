import { IgError, type ContainerStatus, type IgMedia, type IgMediaComments, type InstagramPort, type CarouselContainerInput, type ReelContainerInput, type StoryContainerInput, type TokenInfo } from "./types";

// Adaptador real da Instagram API, versão configurável (META_GRAPH_VERSION), com os dois logins da Meta:
// - "facebook" (graph.facebook.com): token de Página ou de usuário do sistema; publica no id da conta profissional
//   (instagram_business_account da Página); validade pelo debug_token (exige o token do app).
// - "instagram" (graph.instagram.com): token de usuário do Instagram gerado pelo painel do app ou pelo login do
//   Instagram; vale 60 dias e é renovado por refresh_access_token (depois de 24 h de vida).
// Segredos (tokens, segredo do app) são removidos de toda mensagem de erro.

export type IgLogin = "facebook" | "instagram";
const HOSTS: Record<IgLogin, string> = { facebook: "https://graph.facebook.com", instagram: "https://graph.instagram.com" };
const DEFAULT_GRAPH_VERSION = "v26.0";

type FetchLike = typeof fetch;

export type MetaGraphOptions = {
  version?: string;
  fetch?: FetchLike;
  timeoutMs?: number;
  /** Token do app ("id|segredo"), só para o debug_token (login do Facebook). */
  appToken?: string;
  /** Padrão: "facebook". */
  login?: IgLogin;
  /** Expiração conhecida do token (login do Instagram: a Meta só informa na renovação). */
  tokenExpiresAt?: Date | null;
};

export class MetaGraph implements InstagramPort {
  readonly transport = "graph" as const;
  private readonly secrets: string[];
  constructor(
    private token: string,
    private readonly igUserId: string,
    private readonly opts: MetaGraphOptions = {},
  ) {
    this.secrets = [token];
  }

  get login(): IgLogin {
    return this.opts.login ?? "facebook";
  }

  private url(path: string, params: Record<string, string> = {}, versioned = true) {
    const u = new URL(`${HOSTS[this.login]}/${versioned ? `${this.opts.version ?? DEFAULT_GRAPH_VERSION}/` : ""}${path}`);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    return u;
  }

  /** Mensagem segura: sem tokens nem segredo do app, mesmo se o servidor ecoar a URL. */
  private safe(s: string) {
    let out = s;
    for (const t of this.secrets) out = out.split(t).join("[token]");
    if (this.opts.appToken) for (const part of [this.opts.appToken, ...this.opts.appToken.split("|")]) if (part.length > 6) out = out.split(part).join("[segredo]");
    return out.slice(0, 400);
  }

  private async call<T>(method: "GET" | "POST", path: string, params: Record<string, string>, opts: { effect?: boolean; token?: string; versioned?: boolean } = {}): Promise<T> {
    const doFetch = this.opts.fetch ?? fetch;
    const token = opts.token ?? this.token;
    const u = this.url(path, method === "GET" ? { ...params, access_token: token } : {}, opts.versioned ?? true);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.opts.timeoutMs ?? 30_000);
    let res: Response;
    try {
      res = await doFetch(u, method === "GET"
        ? { method, signal: ctrl.signal }
        : { method, signal: ctrl.signal, headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ ...params, access_token: token }) });
    } catch (e) {
      // Sem resposta: num POST com efeito (publicar), não dá para saber se aconteceu.
      const msg = this.safe(String((e as Error)?.message ?? e));
      throw new IgError(opts.effect ? "unknown_effect" : "transient", `sem resposta da Meta: ${msg}`);
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let body: Record<string, unknown> = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch {
      body = {};
    }
    if (!res.ok || body.error) {
      const err = (body.error ?? {}) as { message?: string; code?: number; error_subcode?: number; type?: string };
      const code = err.code;
      const msg = this.safe(`${res.status} ${err.type ?? ""} ${err.message ?? text.slice(0, 200)}`.trim());
      // 190 = token inválido/expirado; 10 e 200 = permissão ausente (reconectar com as permissões certas).
      if (code === 190 || code === 10 || (code !== undefined && code >= 200 && code < 300) || res.status === 401) throw new IgError("auth", msg, code, err.error_subcode);
      if (code === 4 || code === 17 || code === 32 || code === 613 || res.status === 429) throw new IgError("rate_limit", msg, code, err.error_subcode);
      if (res.status >= 500) throw new IgError(opts.effect ? "unknown_effect" : "transient", msg, code, err.error_subcode);
      throw new IgError("rejected", msg, code, err.error_subcode);
    }
    return body as T;
  }

  async me() {
    if (this.login === "instagram") {
      // No login do Instagram, `user_id` é o id da conta profissional (o `id` é o id do usuário no app).
      const r = await this.call<{ user_id: string | number; username: string }>("GET", "me", { fields: "user_id,username" });
      return { userId: String(r.user_id), username: r.username };
    }
    const r = await this.call<{ id: string; username: string }>("GET", this.igUserId, { fields: "id,username" });
    return { userId: String(r.id), username: r.username };
  }

  async createReelContainer(input: ReelContainerInput) {
    // Selo de IA obrigatório (falha fechada): sem ele, nem cria o contêiner. Parâmetro oficial
    // `is_ai_generated` do POST /<IG_ID>/media (docs/compliance/fontes-e-pesquisas.md, 10/11/2026).
    if (input.aiGenerated !== true) throw new IgError("rejected", "Reel sem o selo de conteúdo gerado por IA");
    const params: Record<string, string> = { media_type: "REELS", video_url: input.videoUrl, caption: input.caption, share_to_feed: String(input.shareToFeed), is_ai_generated: "true" };
    if (input.coverUrl) params.cover_url = input.coverUrl;
    // Contêiner sem publicação não tem efeito público (expira em 24 h): repetir a criação é seguro.
    const r = await this.call<{ id: string }>("POST", `${this.igUserId}/media`, params);
    return { containerId: String(r.id) };
  }

  async createCarouselContainer(input: CarouselContainerInput) {
    // Selo de IA obrigatório também no carrossel (falha fechada, antes de qualquer chamada). Vai só no contêiner
    // pai: a referência da Meta diz "Not available for carousel children" (IG12 em docs/compliance).
    if (input.aiGenerated !== true) throw new IgError("rejected", "Carrossel sem o selo de conteúdo gerado por IA");
    if (input.imageUrls.length < 2 || input.imageUrls.length > 20) throw new IgError("rejected", `carrossel precisa de 2 a 20 imagens (${input.imageUrls.length})`);
    const children: string[] = [];
    for (const url of input.imageUrls) children.push(String((await this.call<{ id: string }>("POST", `${this.igUserId}/media`, { image_url: url, is_carousel_item: "true" })).id));
    // Imagens processam em segundos; espera curta por item antes de montar o pai.
    for (const id of children) {
      for (let k = 0; k < 20; k++) {
        const st = await this.containerStatus(id);
        if (st.status === "FINISHED") break;
        if (st.status === "ERROR" || st.status === "EXPIRED") throw new IgError("rejected", `imagem do carrossel: ${st.status} ${st.detail ?? ""}`);
        await new Promise((r) => setTimeout(r, this.opts.timeoutMs === 1 ? 0 : 3000));
      }
    }
    const r = await this.call<{ id: string }>("POST", `${this.igUserId}/media`, { media_type: "CAROUSEL", children: children.join(","), caption: input.caption, is_ai_generated: "true" });
    return { containerId: String(r.id) };
  }

  async createStoryContainer(input: StoryContainerInput) {
    // Selo de IA obrigatório (falha fechada). A referência IG12 não lista exceção para stories, mas também não
    // os cita no parâmetro: se a Meta recusar, o erro sobe e nada é publicado sem selo.
    if (input.aiGenerated !== true) throw new IgError("rejected", "Story sem o selo de conteúdo gerado por IA");
    const r = await this.call<{ id: string }>("POST", `${this.igUserId}/media`, { media_type: "STORIES", image_url: input.imageUrl, is_ai_generated: "true" });
    return { containerId: String(r.id) };
  }

  async containerStatus(containerId: string) {
    const r = await this.call<{ status_code: ContainerStatus; status?: string }>("GET", containerId, { fields: "status_code,status" });
    return { status: r.status_code, detail: r.status ?? null };
  }

  async publish(containerId: string) {
    const r = await this.call<{ id: string }>("POST", `${this.igUserId}/media_publish`, { creation_id: containerId }, { effect: true });
    return { mediaId: String(r.id) };
  }

  private static toMedia(m: { id: string; timestamp?: string; permalink?: string; media_type?: string; media_product_type?: string; caption?: string }): IgMedia {
    return { id: String(m.id), timestamp: m.timestamp ?? null, permalink: m.permalink ?? null, mediaType: m.media_type ?? null, productType: m.media_product_type ?? null, caption: m.caption ?? null };
  }

  async media(mediaId: string): Promise<IgMedia> {
    return MetaGraph.toMedia(await this.call("GET", mediaId, { fields: "id,timestamp,permalink,media_type,media_product_type,caption" }));
  }

  async recentMedia(limit: number) {
    const r = await this.call<{ data: Parameters<typeof MetaGraph.toMedia>[0][] }>("GET", `${this.igUserId}/media`, { fields: "id,timestamp,permalink,media_type,media_product_type,caption", limit: String(limit) });
    return (r.data ?? []).map(MetaGraph.toMedia);
  }

  async recentComments(mediaLimit: number): Promise<IgMediaComments[]> {
    type Raw = { id: string; text?: string; username?: string; timestamp?: string; replies?: { data?: { id: string; username?: string }[] } };
    const r = await this.call<{ data?: { id: string; caption?: string; comments_count?: number }[] }>("GET", `${this.igUserId}/media`,
      { fields: "id,caption,comments_count", limit: String(mediaLimit) });
    const out: IgMediaComments[] = [];
    for (const m of (r.data ?? []).filter((x) => Number(x.comments_count ?? 0) > 0)) {
      const c = await this.call<{ data?: Raw[] }>("GET", `${m.id}/comments`, { fields: "id,text,username,timestamp,replies{id,username}", limit: "50" });
      out.push({ mediaId: String(m.id), caption: m.caption ?? null, comments: (c.data ?? []).map((x) => ({
        id: String(x.id), text: x.text ?? "", username: x.username ?? "", timestamp: x.timestamp ?? null,
        replies: (x.replies?.data ?? []).map((y) => ({ id: String(y.id), username: y.username ?? "" })),
      })) });
    }
    return out;
  }

  async replyToComment(commentId: string, message: string) {
    const r = await this.call<{ id: string }>("POST", `${commentId}/replies`, { message }, { effect: true });
    return { id: String(r.id) };
  }

  async accountCounts() {
    const r = await this.call<{ followers_count?: number; media_count?: number }>("GET", this.login === "instagram" ? "me" : this.igUserId, { fields: "followers_count,media_count" });
    return { followers: Number(r.followers_count ?? 0), media: Number(r.media_count ?? 0) };
  }

  async publishingLimit() {
    const r = await this.call<{ data: { quota_usage?: number; config?: { quota_total?: number } }[] }>("GET", `${this.igUserId}/content_publishing_limit`, { fields: "quota_usage,config" });
    const d = r.data?.[0] ?? {};
    return { used: d.quota_usage ?? 0, total: d.config?.quota_total ?? null };
  }

  async checkToken(): Promise<TokenInfo> {
    if (this.login === "instagram") {
      // Sem debug_token para tokens do Instagram: a conta responder com o mesmo id é a prova de validade.
      const me = await this.me();
      if (me.userId !== this.igUserId) throw new IgError("auth", "o token pertence a outra conta do Instagram");
      return { valid: true, expiresAt: this.opts.tokenExpiresAt ?? null, dataAccessExpiresAt: null, scopes: [], type: "INSTAGRAM" };
    }
    if (!this.opts.appToken) throw new IgError("rejected", "token do app ausente (META_APP_ID e META_APP_SECRET no servidor)");
    const r = await this.call<{ data: { is_valid?: boolean; expires_at?: number; data_access_expires_at?: number; scopes?: string[]; type?: string } }>(
      "GET", "debug_token", { input_token: this.token }, { token: this.opts.appToken });
    return debugTokenInfo(r.data);
  }

  /** Renova o token do Instagram (60 dias a partir de agora). Só para o login do Instagram. */
  async refreshToken(): Promise<{ token: string; expiresAt: Date }> {
    if (this.login !== "instagram") throw new IgError("rejected", "renovação só existe no login do Instagram");
    const r = await this.call<{ access_token: string; expires_in: number }>("GET", "refresh_access_token", { grant_type: "ig_refresh_token" }, { versioned: false });
    if (!r.access_token || !(r.expires_in > 0)) throw new IgError("transient", "renovação sem token na resposta");
    this.token = r.access_token;
    this.secrets.push(r.access_token);
    return { token: r.access_token, expiresAt: new Date(Date.now() + r.expires_in * 1000) };
  }
}

/** Converte a resposta do debug_token (0 = sem expiração). */
export function debugTokenInfo(d: { is_valid?: boolean; expires_at?: number; data_access_expires_at?: number; scopes?: string[]; type?: string } | undefined): TokenInfo {
  const at = (s?: number) => (s && s > 0 ? new Date(s * 1000) : null);
  return { valid: d?.is_valid === true, expiresAt: at(d?.expires_at), dataAccessExpiresAt: at(d?.data_access_expires_at), scopes: d?.scopes ?? [], type: d?.type ?? null };
}

export const PUBLISH_SCOPES = ["instagram_basic", "instagram_content_publish", "pages_show_list", "pages_read_engagement"] as const;
