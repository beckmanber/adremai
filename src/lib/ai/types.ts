import type { TokenUsage } from "../billing/tariffs";
import type { ToolProposal } from "../policies/tool-calls";

export type ModelRef = { provider: string; model: string };

export type ModelRequest = {
  /** Chave estável do passo: compõe a idempotência da reserva. */
  stepKey: string;
  purpose: string;
  model: ModelRef;
  system: string;
  prompt: string;
  maxOutputTokens: number;
  inputTokensEstimate: number;
  /** JSON Schema imposto pelo fornecedor (saída estruturada nativa), quando suportado. */
  outputSchema?: Record<string, unknown>;
  /** "off": sem raciocínio interno (custo e limite previsíveis); "adaptive": o modelo decide. Omitido: padrão do modelo. */
  thinking?: "off" | "adaptive";
  effort?: "low" | "medium" | "high";
  /** Pesquisa na web pelas ferramentas do FORNECEDOR (busca e leitura de páginas). Incompatível com outputSchema. */
  research?: WebResearch;
  /** Retomada de um turno pausado (pause_turn): conteúdo do assistente devolvido EXATAMENTE como veio. */
  continuation?: unknown[];
  /** Imagens do pedido (crítica visual do site, D41): capturas geradas pelo nosso renderizador, nunca de terceiros. */
  images?: { mediaType: "image/png" | "image/jpeg" | "image/webp"; data: string }[];
};

/**
 * Pesquisa na web executada pelo fornecedor (Anthropic), não pelo nosso código: não há HTTP
 * nosso nem executor de ferramentas. Limites por chamada; a verba é reservada pelo pior caso.
 */
export type WebResearch = {
  maxSearches: number;
  /** 0 = sem leitura de páginas. */
  maxFetches: number;
  /** Teto de tokens de cada página lida (o fornecedor corta acima disso). */
  fetchMaxContentTokens: number;
  blockedDomains?: string[];
};

/** Fonte devolvida pela ferramenta do fornecedor (nunca escrita pelo modelo). */
export type WebHit = {
  url: string; title: string | null; pageAge: string | null; retrievedAt: string | null; via: "busca" | "leitura";
  /** Página lida: frases do próprio texto que contêm números (evidência mesmo quando a resposta não cita). */
  excerpts?: string[];
};

/** Trecho do texto final com as URLs que o fornecedor anexou como citação. */
export type CitedSegment = { text: string; citations: { url: string | null; title: string | null; citedText: string }[] };

export type ResearchTrace = {
  /** Turno pausado pelo fornecedor: retomar com `continuation`. */
  paused: boolean;
  /** Conteúdo opaco do assistente, só para retomar a pausa. Nunca persistido nem mostrado. */
  assistantContent: unknown[];
  queries: string[];
  fetchedUrls: string[];
  hits: WebHit[];
  segments: CitedSegment[];
  /** Códigos de erro das ferramentas (ex.: max_uses_exceeded, too_many_requests). */
  toolErrors: string[];
  webSearchRequests: number;
  webFetchRequests: number;
};

export type ModelResult = {
  text: string;
  toolCalls: ToolProposal[];
  usage: TokenUsage;
  providerRequestId?: string;
  /** Motivo de parada informado pelo fornecedor ("length" = cortada no limite de saída). */
  finishReason?: string;
  /** Diagnóstico: tokens de raciocínio interno contados na saída (se o fornecedor informar) e tamanho do texto devolvido. */
  reasoningTokens?: number;
  /** Recusa por política do fornecedor (stop_reason "refusal"). */
  refusal?: { category: string | null; explanation: string | null };
  /** Presente quando o pedido tinha `research`. */
  research?: ResearchTrace;
};

export interface ModelProvider {
  readonly id: string;
  /** Provedor real (cobra dinheiro): reserva também no teto global de IA real ('platform_live'). */
  readonly live?: boolean;
  generate(req: ModelRequest, signal?: AbortSignal): Promise<ModelResult>;
  /** Contagem exata da entrada antes da chamada (quando o fornecedor oferece, sem custo). */
  countInputTokens?(req: ModelRequest): Promise<number>;
}
