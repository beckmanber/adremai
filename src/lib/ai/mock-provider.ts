import { createHash } from "node:crypto";
import type { ModelProvider, ModelRequest, ModelResult, ResearchTrace } from "./types";

// Provedor determinístico para desenvolvimento sem credenciais/teto.
// Resultado é marcado como simulado no ledger e nunca conta como entrega real.
export class MockModelProvider implements ModelProvider {
  readonly id = "mock";
  constructor(private readonly respond: (req: ModelRequest) => Partial<ModelResult> = () => ({})) {}

  async generate(req: ModelRequest): Promise<ModelResult> {
    const out = this.respond(req);
    const research = out.research ?? (req.research ? simulatedResearch(req) : undefined);
    const text = out.text ?? (research ? research.segments.map((s) => s.text).join("") : `[simulado] ${req.purpose}`);
    return {
      text,
      toolCalls: out.toolCalls ?? [],
      usage: out.usage ?? {
        inputTokens: Math.ceil((req.system.length + req.prompt.length) / 4),
        cachedInputTokens: 0,
        outputTokens: Math.ceil(text.length / 4),
        ...(research ? { webSearches: research.webSearchRequests } : {}),
      },
      providerRequestId: out.providerRequestId,
      finishReason: out.finishReason,
      ...(research ? { research } : {}),
    };
  }
}

/**
 * Pesquisa SIMULADA: fontes em domínio reservado (.invalid, RFC 2606), títulos marcados como
 * simulação. Exercita o registro de fontes e os critérios sem rede nem custo; nunca vale como fonte.
 */
export function simulatedResearch(req: Pick<ModelRequest, "research" | "prompt" | "purpose">): ResearchTrace {
  const n = Math.max(1, Math.min(req.research?.maxSearches ?? 1, 6));
  const seed = createHash("sha256").update(`${req.purpose}|${req.prompt}`).digest("hex").slice(0, 8);
  const hits = Array.from({ length: n }, (_, i) => ({
    url: `https://fonte-${i + 1}-${seed}.exemplo.invalid/pagina`, title: `[Simulação] Fonte ${i + 1}`,
    pageAge: "1 de outubro de 2026", retrievedAt: null, via: "busca" as const,
  }));
  return {
    paused: false, assistantContent: [],
    queries: hits.map((_, i) => `[simulação] consulta ${i + 1}`), fetchedUrls: [], hits,
    segments: hits.map((h, i) => ({
      text: `[Simulação] Achado ${i + 1} sem pesquisa real. `,
      citations: [{ url: h.url, title: h.title, citedText: `[Simulação] trecho da fonte ${i + 1}` }],
    })),
    toolErrors: [], webSearchRequests: n, webFetchRequests: 0,
  };
}
