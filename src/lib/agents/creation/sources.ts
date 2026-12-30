import type { ResearchTrace } from "../../ai/types";

// Registro de fontes MONTADO PELO CÓDIGO a partir do que a ferramenta de busca do fornecedor
// devolveu (URLs, títulos, datas e trechos citados). O modelo nunca escreve uma fonte: ele só
// cita ids deste registro, e o código confere que cada id existe e que cada número afirmado
// aparece num trecho da fonte citada. URL inventada não tem como entrar.

export type Source = {
  id: string;
  url: string;
  domain: string;
  title: string | null;
  /** Data informada pelo buscador para a página (texto livre do fornecedor). */
  pageAge: string | null;
  retrievedAt: string | null;
  via: "busca" | "leitura";
  /** Trechos que o fornecedor anexou como citação e frases do texto que os citaram. */
  evidence: string[];
  simulated?: boolean;
};

const MAX_EVIDENCE = 8;
const MAX_SOURCES = 60;

/** URL comparável: sem fragmento, sem barra final, host em minúsculas. */
function normalizeUrl(u: string): string | null {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:" && x.protocol !== "http:") return null;
    x.hash = "";
    x.host = x.host.toLowerCase();
    return x.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

const domainOf = (u: string) => new URL(u).hostname.replace(/^www\./, "");

/**
 * Junta as fontes de várias chamadas de pesquisa num registro com ids `${prefix}${n}` na ordem
 * da primeira aparição. Fontes herdadas (de entregas anteriores) mantêm os próprios ids.
 */
export function buildRegistry(prefix: string, traces: ResearchTrace[], inherited: Source[] = [], simulated = false): Source[] {
  const byUrl = new Map<string, Source>();
  const own: Source[] = [];
  for (const s of inherited) byUrl.set(normalizeUrl(s.url) ?? s.url, s);
  const add = (url: string, title: string | null, pageAge: string | null, retrievedAt: string | null, via: Source["via"]) => {
    const key = normalizeUrl(url);
    if (!key) return null;
    const found = byUrl.get(key);
    if (found) {
      if (!found.title && title) found.title = title;
      if (!found.pageAge && pageAge) found.pageAge = pageAge;
      return found;
    }
    if (own.length >= MAX_SOURCES) return null;
    const s: Source = { id: `${prefix}${own.length + 1}`, url: key, domain: domainOf(key), title, pageAge, retrievedAt, via, evidence: [], ...(simulated ? { simulated } : {}) };
    own.push(s);
    byUrl.set(key, s);
    return s;
  };
  for (const t of traces) {
    for (const h of t.hits) {
      const s = add(h.url, h.title, h.pageAge, h.retrievedAt, h.via);
      // Página lida: as frases com números entram como trecho da própria fonte.
      if (s && own.includes(s)) for (const e of h.excerpts ?? []) if (!s.evidence.includes(e) && s.evidence.length < MAX_EVIDENCE) s.evidence.push(e);
    }
    for (const seg of t.segments) {
      for (const c of seg.citations) {
        if (!c.url) continue;
        const s = add(c.url, c.title, null, null, "busca");
        if (!s || !own.includes(s)) continue;
        for (const e of [c.citedText, seg.text]) {
          const text = e.replace(/\s+/g, " ").trim().slice(0, 400);
          if (text && !s.evidence.includes(text) && s.evidence.length < MAX_EVIDENCE) s.evidence.push(text);
        }
      }
    }
  }
  return own;
}

/** Notas da pesquisa com marcadores [id] depois de cada trecho citado (entrada da síntese). */
export function renderNotes(traces: ResearchTrace[], registry: Source[]): string {
  const idOf = new Map(registry.map((s) => [s.url, s.id]));
  return traces.map((t, i) => {
    const body = t.segments.map((seg) => {
      const ids = [...new Set(seg.citations.map((c) => (c.url ? idOf.get(normalizeUrl(c.url) ?? "") : undefined)).filter(Boolean))];
      return ids.length ? `${seg.text.trimEnd()} [${ids.join(", ")}]` : seg.text;
    }).join("").trim();
    return `Rodada ${i + 1} de pesquisa:\n${body || "(sem texto)"}`;
  }).join("\n\n");
}

/** Registro em linhas curtas para o prompt da síntese. */
export function renderRegistry(registry: Source[]): string {
  if (registry.length === 0) return "nenhuma fonte";
  return registry.map((s) => {
    const ev = s.evidence.slice(0, 3).map((e) => `“${e.slice(0, 200)}”`).join(" ");
    return `${s.id} | ${s.domain} | ${s.title ?? "sem título"} | data: ${s.pageAge ?? s.retrievedAt ?? "não informada"}${ev ? ` | trechos: ${ev}` : ""}`;
  }).join("\n");
}

/** Ids citados que não existem no registro (fonte inventada). */
export function unknownIds(ids: Iterable<string>, registry: Source[]): string[] {
  const known = new Set(registry.map((s) => s.id));
  return [...new Set(ids)].filter((id) => !known.has(id));
}

const digits = (s: string) => s.replace(/\D/g, "");
// Números que precisam de fonte quando afirmados como fato pesquisado: dinheiro, percentual e escala.
const CHECKED_NUMBER = /(?:R\$|US\$|\$|€)\s?\d[\d.,]*(?:\s?(?:mil|milh(?:ão|ões|oes)|bilh(?:ão|ões|oes)|bi|mi|k))?|\d[\d.,]*\s?(?:%|por cento|mil\b|milh(?:ão|ões|oes)\b|bilh(?:ão|ões|oes)\b|bi\b)/gi;

const SCALE_NUMBER = /\d[\d.,]*\s?(?:mil\b|milh(?:ão|ões|oes)\b|bilh(?:ão|ões|oes)\b|bi\b|mi\b)/gi;

/**
 * Números (dinheiro, percentual, escala) de uma afirmação que não aparecem em nenhum trecho das
 * fontes citadas. Compara só os dígitos ("R$ 1.200" = "1200"): formato diferente passa, valor diferente não.
 */
export function unsupportedNumbers(text: string, ids: string[], registry: Source[], extraSupport: string[] = [], opts: { scaleOnly?: boolean } = {}): string[] {
  const support = [...registry.filter((s) => ids.includes(s.id)).flatMap((s) => s.evidence), ...extraSupport];
  const supportDigits = new Set(support.flatMap((e) => [...e.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => digits(m[0]))));
  const out: string[] = [];
  for (const m of text.matchAll(opts.scaleOnly ? SCALE_NUMBER : CHECKED_NUMBER)) {
    const n = m[0].match(/\d[\d.,]*\d|\d/);
    if (n && !supportDigits.has(digits(n[0]))) out.push(m[0].trim());
  }
  return out;
}

/** Todos os números do texto (não só dinheiro e escala) precisam aparecer nos trechos das fontes citadas. */
export function unsupportedAnyNumbers(text: string, ids: string[], registry: Source[]): string[] {
  const support = registry.filter((s) => ids.includes(s.id)).flatMap((s) => s.evidence);
  const supportDigits = new Set(support.flatMap((e) => [...e.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => digits(m[0]))));
  return [...text.matchAll(/\d[\d.,]*\d|\d/g)].map((m) => m[0]).filter((n) => !supportDigits.has(digits(n)));
}

export const distinctDomains = (registry: Source[]) => new Set(registry.map((s) => s.domain)).size;
