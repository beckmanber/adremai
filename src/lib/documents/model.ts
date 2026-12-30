// Modelo único de documento (D30, ADR 0012): blocos que alimentam o leitor do workspace (os
// documentos da empresa não têm PDF, D40; o PDF dos termos usa os mesmos blocos). Conteúdo é
// sempre texto: nada aqui vira HTML executável.
// Funções puras; sem banco, rede ou ambiente.

import { docKindLabel, kindView, sourceLinks, type BrandRelated, type BrandView } from "./views";
import { fold } from "../text";

export type Block =
  | { t: "h"; text: string }
  | { t: "p"; text: string }
  | { t: "list"; items: string[] }
  | { t: "fields"; items: { label: string; value: string }[] }
  | { t: "note"; tone: "warn" | "info"; text: string }
  /** Cores da marca (D40): só #rrggbb, conferido na montagem (views.ts). */
  | { t: "swatches"; title?: string; items: { label: string; hex: string; note?: string }[] }
  /** Links de fontes: url vazia quando não for http/https (aparece como texto). */
  | { t: "links"; items: { label: string; url: string }[] };

/** Blocos visuais em texto simples (texto puro e PDF dos termos). */
export function asTextItems(b: Extract<Block, { t: "swatches" | "links" }>): string[] {
  return b.t === "swatches" ? b.items.map((i) => `${b.title ? `${b.title} · ` : ""}${i.label}: ${i.hex}`) : b.items.map((i) => (i.url ? `${i.label}: ${i.url}` : i.label));
}

export type DocModel = {
  title: string;
  /** Tipo do documento para a linha de metadados do leitor ("Guia de design"). */
  kindLabel?: string;
  /** Data de registro (ISO) para a linha de metadados. */
  filedAt?: string;
  company: string;
  /** Linhas curtas de identificação: versão, data, estado. */
  meta: { label: string; value: string }[];
  blocks: Block[];
  /** Nome sugerido do arquivo, sem extensão. */
  fileBase: string;
};

export type DecisionRef = { topic: string; value: string; version: number; by: string; status: string };

const TOPIC: Record<string, string> = {
  ideia: "Ideia", publico: "Público", oferta: "Oferta", nome: "Nome", direcao_visual: "Direção visual", voz: "Voz da marca",
};

const LABEL: Record<string, string> = {
  teste_de_demanda: "Teste de demanda", classificacao: "Classificação", candidatos: "Candidatos", triagem: "Triagem",
  dominio: "Domínio", direcao: "Direção", arquivos: "Arquivos", headline: "Título principal", observacao: "Observação",
  canais: "Canais", meta_ads: "Meta Ads", previa: "Prévia", testes: "Testes", fontes: "Fontes", lacunas: "Lacunas",
  riscos: "Riscos", problema: "Problema", oferta: "Oferta", nome: "Nome", voz: "Voz", risk: "Risco", gaps: "Lacunas",
  disclaimer: "Aviso",
};

const label = (k: string) => LABEL[k] ?? k.replaceAll("_", " ").replace(/^./, (c) => c.toUpperCase());

const clean = (s: string) => s.replace(/^\[Simulação\]\s*/, "").trim();

/** Valor curto em uma linha (para campos e itens de lista). */
function inline(v: unknown, depth = 0): string {
  if (v === null || v === undefined || v === "") return "—";
  if (typeof v === "string") return clean(v).replaceAll("_", " ");
  if (typeof v === "number" || typeof v === "boolean") return v === true ? "sim" : v === false ? "não" : String(v);
  if (Array.isArray(v)) return v.length === 0 ? "nenhum" : v.map((x) => inline(x, depth + 1)).join("; ");
  if (depth > 3) return JSON.stringify(v);
  return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${label(k)}: ${inline(x, depth + 1)}`).join(" · ");
}

/** Conteúdo JSON → blocos: cada chave de primeiro nível vira uma seção. */
export function contentBlocks(content: unknown): Block[] {
  if (content === null || content === undefined) return [];
  if (typeof content !== "object" || Array.isArray(content)) return valueBlocks(content);
  const out: Block[] = [];
  for (const [k, v] of Object.entries(content as Record<string, unknown>)) {
    out.push({ t: "h", text: label(k) }, ...valueBlocks(v));
  }
  return out;
}

function valueBlocks(v: unknown): Block[] {
  if (v === null || v === undefined || v === "") return [{ t: "p", text: "Não definido." }];
  if (typeof v === "string") return clean(v).split(/\n{2,}/).filter(Boolean).map((text) => ({ t: "p", text }));
  if (typeof v !== "object") return [{ t: "p", text: inline(v) }];
  if (Array.isArray(v)) return v.length === 0 ? [{ t: "p", text: "Nenhum item." }] : [{ t: "list", items: v.map((x) => inline(x)) }];
  const entries = Object.entries(v as Record<string, unknown>);
  return entries.length === 0 ? [{ t: "p", text: "Não definido." }] : [{ t: "fields", items: entries.map(([k, x]) => ({ label: label(k), value: inline(x) })) }];
}

const date = (iso: string) => new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" });

const slug = (s: string) => fold(s).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60) || "documento";

export type ArtifactInput = {
  id: string; kind: string; version: number; title: string; summary: string; content: unknown; status: string;
  simulated: boolean; createdAt: string; obsoleteReason: unknown;
  /** D47: visão da entrega "marca" (Identidade de marca ou Manual da marca) e as entregas que a compõem. */
  view?: BrandView; related?: BrandRelated;
};

/** Blocos gravados pelo servidor junto com a entrega (agentes de criação, D33): só tipos e textos conhecidos. */
function storedBlocks(v: unknown): Block[] | null {
  if (!Array.isArray(v) || v.length === 0) return null;
  const out: Block[] = [];
  const str = (x: unknown) => (typeof x === "string" ? x : null);
  for (const b of v as Record<string, unknown>[]) {
    if (!b || typeof b !== "object") return null;
    if ((b.t === "h" || b.t === "p") && str(b.text) !== null) out.push({ t: b.t, text: clean(b.text as string) });
    else if (b.t === "list" && Array.isArray(b.items) && b.items.every((x) => typeof x === "string")) out.push({ t: "list", items: (b.items as string[]).map(clean) });
    else if (b.t === "fields" && Array.isArray(b.items) && b.items.every((x) => x && typeof x.label === "string" && typeof x.value === "string")) {
      out.push({ t: "fields", items: (b.items as { label: string; value: string }[]).map((x) => ({ label: x.label, value: clean(x.value) })) });
    } else if (b.t === "note" && (b.tone === "warn" || b.tone === "info") && str(b.text) !== null) out.push({ t: "note", tone: b.tone, text: clean(b.text as string) });
    else return null;
  }
  return out;
}

type Process = { pesquisa?: { buscas?: number; leituras?: number; consultas?: number }; qualidade?: { id: string; ok: boolean; obrigatorio: boolean }[]; fontes?: unknown[] };

/** "Como foi feito": pesquisa e critérios automáticos da entrega, quando houver. */
function processBlocks(c: Process): Block[] {
  const items: { label: string; value: string }[] = [];
  if (c.pesquisa) items.push({ label: "Pesquisa", value: `${c.pesquisa.buscas ?? 0} busca(s) na web, ${c.pesquisa.leituras ?? 0} página(s) lida(s), ${Array.isArray(c.fontes) ? c.fontes.length : 0} fonte(s) registradas` });
  if (Array.isArray(c.qualidade) && c.qualidade.length) {
    const hard = c.qualidade.filter((g) => g.obrigatorio);
    items.push({ label: "Critérios automáticos", value: `${hard.filter((g) => g.ok).length} de ${hard.length} obrigatórios aprovados` });
    const soft = c.qualidade.filter((g) => !g.obrigatorio && !g.ok).map((g) => label(g.id));
    if (soft.length) items.push({ label: "Pontos de atenção", value: soft.join("; ") });
  }
  return items.length ? [{ t: "h", text: "Como foi feito" }, { t: "fields", items }] : [];
}

/** Blocos gravados: a lista "Fontes consultadas" vira links verificados quando a entrega traz o registro de fontes. */
function withSourceLinks(stored: Block[], kind: string, content: unknown): Block[] {
  const i = stored.findIndex((b) => b.t === "h" && b.text === "Fontes consultadas");
  const links = i >= 0 && stored[i + 1]?.t === "list" ? sourceLinks(kind, content) : null;
  return links ? [...stored.slice(0, i + 1), links, ...stored.slice(i + 2)] : stored;
}

/** Entrega versionada → documento. Decisões que a embasam aparecem dentro dele (D30: sem módulo "Decisões"). */
export function artifactModel(a: ArtifactInput, company: string, decisions: DecisionRef[]): DocModel {
  const blocks: Block[] = [];
  if (a.simulated) blocks.push({ t: "note", tone: "warn", text: "Conteúdo simulado: produzido sem IA nem pesquisa real, só para demonstrar o fluxo. Não conta como entrega." });
  if (a.status === "obsoleto") blocks.push({ t: "note", tone: "warn", text: `Versão desatualizada, mantida como histórico.${a.obsoleteReason ? ` Motivo: ${inline(a.obsoleteReason)}.` : ""}` });
  const content = (a.content && typeof a.content === "object" ? a.content : {}) as Record<string, unknown>;
  const shown = a.kind === "marca" && a.view ? a.view : a.kind;
  const view = kindView(shown, content, a.related);
  const stored = view ? null : storedBlocks(content.documento);
  if (view) {
    blocks.push(...view, ...processBlocks(content as Process));
  } else if (stored) {
    const summary = clean(a.summary);
    const hasSummary = stored[0]?.t === "h" && stored[0].text === "Resumo";
    if (!hasSummary && summary) blocks.push({ t: "h", text: "Resumo" }, { t: "p", text: summary });
    blocks.push(...withSourceLinks(stored, a.kind, content), ...processBlocks(content as Process));
  } else {
    const summary = clean(a.summary);
    if (summary) blocks.push({ t: "h", text: "Resumo" }, { t: "p", text: summary });
    blocks.push(...contentBlocks(a.content));
  }
  if (decisions.length > 0) {
    blocks.push({ t: "h", text: "Decisões que embasam este documento" }, {
      t: "fields",
      items: decisions.map((d) => ({
        label: TOPIC[d.topic] ?? label(d.topic),
        value: `${d.value} (versão ${d.version}, ${d.by === "fundador" ? "decidido por você" : "escolha interna do seu cofundador"}${d.status === "vigente" ? "" : ", substituída"})`,
      })),
    });
  }
  return {
    title: docKindLabel(shown) || a.title, company, kindLabel: docKindLabel(shown), filedAt: a.createdAt,
    meta: [
      { label: "Versão", value: String(a.version) },
      { label: "Criado em", value: date(a.createdAt) },
      { label: "Estado", value: a.status === "obsoleto" ? "desatualizado" : a.simulated ? "simulado" : "vigente" },
    ],
    blocks,
    fileBase: `${slug(company)}-${slug(a.title)}-v${a.version}`,
  };
}

/** Texto puro do documento (exportação .txt e leitura acessível). */
export function modelText(m: DocModel): string {
  const lines = [m.title, m.company, m.meta.map((x) => `${x.label}: ${x.value}`).join(" · "), ""];
  for (const b of m.blocks) {
    if (b.t === "h") lines.push("", b.text.toUpperCase());
    else if (b.t === "p") lines.push(b.text);
    else if (b.t === "note") lines.push(`[${b.tone === "warn" ? "Atenção" : "Nota"}] ${b.text}`);
    else if (b.t === "list") lines.push(...b.items.map((i) => `• ${i}`));
    else if (b.t === "swatches" || b.t === "links") lines.push(...asTextItems(b).map((i) => `• ${i}`));
    else lines.push(...b.items.map((i) => `${i.label}: ${i.value}`));
  }
  return lines.join("\n") + "\n";
}
