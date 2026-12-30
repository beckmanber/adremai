import Anthropic from "@anthropic-ai/sdk";
import { ClassifiedError } from "../retry";
import type { CitedSegment, ModelProvider, ModelRequest, ModelResult, ResearchTrace, WebHit } from "./types";

// Adaptador real da Anthropic com o SDK oficial (@anthropic-ai/sdk), para controlar o que o
// Vercel AI SDK não expõe com precisão: saída estruturada nativa (output_config.format),
// raciocínio interno (thinking) e esforço (effort), motivo de parada e recusa. Retries do SDK
// desligados: a política fica em retry.ts, reservando verba a cada tentativa.
// Fallback de recusa para outro modelo NÃO é ligado: a reserva é calculada pela tarifa do modelo
// pedido, e um modelo de fallback poderia custar mais que o reservado.

type ThinkingParam = Anthropic.Messages.ThinkingConfigParam;

/** Como desligar o raciocínio em cada modelo (a API recusa a forma errada com 400). */
export function thinkingFor(model: string, mode: ModelRequest["thinking"]): ThinkingParam | undefined {
  if (mode === undefined) return undefined;
  if (mode === "adaptive") return { type: "adaptive" };
  if (model === "claude-sonnet-5-5") return { type: "between_tools" };
  // Opus 5.5 e Fable não aceitam desligar: fica adaptativo (controlado pelo esforço).
  if (model.startsWith("claude-opus-5") || model.startsWith("claude-fable")) return { type: "adaptive" };
  return { type: "disabled" };
}

const STOP: Record<string, string> = { end_turn: "stop", max_tokens: "length", refusal: "refusal", stop_sequence: "stop", model_context_window_exceeded: "length", pause_turn: "pause_turn" };

/**
 * Ferramentas de pesquisa do FORNECEDOR (rodam na Anthropic; não executamos nada). Versões com
 * filtragem dinâmica (o modelo filtra os resultados antes de lê-los). Resultados localizados no
 * Brasil. Leitura de páginas só de URLs já vistas na conversa (regra do fornecedor), com citações.
 */
function researchTools(r: NonNullable<ModelRequest["research"]>): Anthropic.Messages.ToolUnion[] {
  const blocked = r.blockedDomains?.length ? { blocked_domains: r.blockedDomains } : {};
  const tools: Anthropic.Messages.ToolUnion[] = [{
    type: "web_search_20260318", name: "web_search", max_uses: r.maxSearches,
    user_location: { type: "approximate", country: "BR", timezone: "America/Sao_Paulo" }, ...blocked,
  }];
  if (r.maxFetches > 0) {
    tools.push({ type: "web_fetch_20260318", name: "web_fetch", max_uses: r.maxFetches, max_content_tokens: r.fetchMaxContentTokens,
      citations: { enabled: true }, ...blocked });
  }
  return tools;
}

/** Tempo máximo de uma chamada (pesquisa com várias buscas e leituras leva minutos). */
const STREAM_TIMEOUT_MS = 30 * 60_000;

export class AnthropicProvider implements ModelProvider {
  readonly id = "anthropic";
  readonly live = true;
  constructor(private readonly client: Anthropic) {}

  static fromKey(apiKey: string, workspaceId?: string) {
    // Chave sem workspace exige o cabeçalho anthropic-workspace-id (ID não é segredo).
    return new AnthropicProvider(new Anthropic({ apiKey, maxRetries: 0, defaultHeaders: workspaceId ? { "anthropic-workspace-id": workspaceId } : undefined }));
  }

  /** Corpo do pedido: o MESMO na chamada paga e na contagem gratuita de tokens (verificação prévia). */
  static buildRequest(req: ModelRequest) {
    // Citações (sempre ligadas na busca) e saída estruturada não convivem: a API recusa com 400.
    if (req.research && req.outputSchema) throw new Error("pesquisa_e_saida_estruturada_sao_incompativeis");
    const thinking = thinkingFor(req.model.model, req.thinking);
    const outputConfig: Anthropic.Messages.OutputConfig = {};
    if (req.effort) outputConfig.effort = req.effort;
    if (req.outputSchema) outputConfig.format = { type: "json_schema", schema: req.outputSchema };
    // Capturas da crítica visual vêm antes do texto, como blocos de imagem (base64, nunca URL).
    const content: Anthropic.Messages.MessageParam["content"] = req.images?.length
      ? [...req.images.map((img) => ({ type: "image" as const, source: { type: "base64" as const, media_type: img.mediaType, data: img.data } })), { type: "text" as const, text: req.prompt }]
      : req.prompt;
    const messages: Anthropic.Messages.MessageParam[] = [{ role: "user", content }];
    // Retomada de pausa: o conteúdo volta exatamente como veio (inclui encrypted_content das buscas).
    if (req.continuation?.length) messages.push({ role: "assistant", content: req.continuation as Anthropic.Messages.ContentBlockParam[] });
    return {
      model: req.model.model,
      system: req.system,
      messages,
      // Pesquisa: o laço do fornecedor relê o contexto a cada busca. Sem cache, tudo é cobrado como entrada
      // nova (medido em 28/10/2026: 762 mil tokens numa rodada, US$ 1,71). Com cache automático, cada busca
      // grava o resultado e as iterações seguintes leem do cache (0,05× no Sonnet 5.5).
      ...(req.research ? { tools: researchTools(req.research), cache_control: { type: "ephemeral" as const } } : {}),
      ...(thinking ? { thinking } : {}),
      ...(Object.keys(outputConfig).length ? { output_config: outputConfig } : {}),
    };
  }

  /** Contagem exata de tokens de entrada (endpoint gratuito); também confirma que a API aceita os parâmetros. */
  async countInputTokens(req: ModelRequest): Promise<number> {
    try {
      return (await this.client.messages.countTokens(AnthropicProvider.buildRequest(req), { maxRetries: 0 })).input_tokens;
    } catch (e) {
      throw classifyAnthropicError(e);
    }
  }

  async generate(req: ModelRequest, signal?: AbortSignal): Promise<ModelResult> {
    let r: Anthropic.Messages.Message;
    try {
      // Streaming em toda chamada: pesquisa e síntese longas passavam do limite do SDK sem streaming
      // ("Request timed out." após cerca de 5 min, medido em 28/10/2026) e perdiam a resposta já cobrada.
      r = await this.client.messages.stream({ ...AnthropicProvider.buildRequest(req), max_tokens: req.maxOutputTokens },
        { signal, maxRetries: 0, timeout: STREAM_TIMEOUT_MS }).finalMessage();
    } catch (e) {
      throw classifyAnthropicError(e);
    }
    const text = r.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const u = r.usage;
    const cached = u.cache_read_input_tokens ?? 0;
    const writes = u.cache_creation_input_tokens ?? 0;
    const searches = u.server_tool_use?.web_search_requests ?? 0;
    return {
      text,
      toolCalls: [],
      usage: { inputTokens: u.input_tokens + cached + writes, cachedInputTokens: cached, outputTokens: u.output_tokens,
        ...(writes ? { cacheWriteInputTokens: writes } : {}), ...(searches ? { webSearches: searches } : {}) },
      ...(req.research ? { research: readResearch(r) } : {}),
      providerRequestId: r.id,
      finishReason: r.stop_reason ? STOP[r.stop_reason] ?? r.stop_reason : undefined,
      reasoningTokens: u.output_tokens_details?.thinking_tokens,
      refusal: r.stop_reason === "refusal" ? { category: r.stop_details?.category ?? null, explanation: r.stop_details?.explanation ?? null } : undefined,
    };
  }
}

/** Frases de uma página lida que contêm números (até 8, 400 caracteres cada): o dado como está na fonte. */
export function numericExcerpts(text: string, max = 8): string[] {
  return text.replace(/\s+/g, " ").split(/(?<=[.!?;])\s+/)
    .map((x) => x.trim())
    .filter((x) => /\d/.test(x) && x.length >= 20)
    .slice(0, max)
    .map((x) => x.slice(0, 400));
}

/** Lê o que as ferramentas do fornecedor devolveram: buscas, páginas, citações e erros. */
export function readResearch(r: Pick<Anthropic.Messages.Message, "content" | "stop_reason" | "usage">): ResearchTrace {
  const hits: WebHit[] = [];
  const queries: string[] = [];
  const fetchedUrls: string[] = [];
  const segments: CitedSegment[] = [];
  const toolErrors: string[] = [];
  const fetchedTitles = new Map<string, string>();
  for (const b of r.content) {
    if (b.type === "server_tool_use") {
      const input = (b.input ?? {}) as { query?: unknown; url?: unknown };
      if (b.name === "web_search" && typeof input.query === "string") queries.push(input.query);
      if (b.name === "web_fetch" && typeof input.url === "string") fetchedUrls.push(input.url);
    } else if (b.type === "web_search_tool_result") {
      if (Array.isArray(b.content)) {
        for (const x of b.content) hits.push({ url: x.url, title: x.title ?? null, pageAge: x.page_age ?? null, retrievedAt: null, via: "busca" });
      } else {
        toolErrors.push(`web_search:${b.content.error_code}`);
      }
    } else if (b.type === "web_fetch_tool_result") {
      const c = b.content;
      if (c.type === "web_fetch_result") {
        const title = c.content?.title ?? null;
        if (title) fetchedTitles.set(title, c.url);
        const src = c.content?.source as { type?: string; data?: string } | undefined;
        const excerpts = src?.type === "text" && typeof src.data === "string" ? numericExcerpts(src.data) : [];
        hits.push({ url: c.url, title, pageAge: null, retrievedAt: c.retrieved_at ?? null, via: "leitura", ...(excerpts.length ? { excerpts } : {}) });
      } else {
        toolErrors.push(`web_fetch:${c.error_code}`);
      }
    } else if (b.type === "text") {
      const citations = (b.citations ?? []).flatMap((c) => {
        if (c.type === "web_search_result_location") return [{ url: c.url, title: c.title, citedText: c.cited_text }];
        // Citação de página lida: o fornecedor dá o título do documento; a URL vem do resultado da leitura.
        if (c.type === "char_location" || c.type === "page_location" || c.type === "content_block_location") {
          const title = c.document_title ?? null;
          return [{ url: title ? fetchedTitles.get(title) ?? null : null, title, citedText: c.cited_text }];
        }
        return [];
      });
      segments.push({ text: b.text, citations });
    }
  }
  return {
    paused: r.stop_reason === "pause_turn",
    assistantContent: r.stop_reason === "pause_turn" ? (r.content as unknown[]) : [],
    queries, fetchedUrls, hits, segments, toolErrors,
    webSearchRequests: r.usage.server_tool_use?.web_search_requests ?? 0,
    webFetchRequests: r.usage.server_tool_use?.web_fetch_requests ?? 0,
  };
}

/** Só é "transiente" ou "recusado" o que o fornecedor respondeu sem processar; o resto é efeito desconhecido. */
export function classifyAnthropicError(e: unknown): ClassifiedError {
  if (e instanceof Anthropic.APIError && typeof e.status === "number") {
    if (e.status === 429 || e.status === 503 || e.status === 529) return new ClassifiedError(e.message, "transient", e);
    if (e.status >= 400 && e.status < 500) return new ClassifiedError(e.message, "rejected", e);
  }
  return new ClassifiedError(e instanceof Error ? e.message : String(e), "unknown_effect", e);
}
