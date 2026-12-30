import type { Gate } from "../agents/quality";
import { LEAK_MARKERS } from "../agents/quality";
import { unknownIds, unsupportedAnyNumbers, type Source } from "../agents/creation/sources";
import { BIO_LINK, BRAND, demoIn } from "./brand";
import { evidenceById } from "./evidence";
import { repetitionHits, structureHits, type Fingerprint } from "./repetition";
import { ReelScriptSchema, type ReelScript, type Scene } from "./script";
import { buildTimeline, sceneText } from "./timeline";
import { fold } from "../text";

// Critérios editoriais DETERMINÍSTICOS antes de virar vídeo e antes de publicar (D42). Nenhum depende
// da opinião do modelo. Critério duro reprovado = o conteúdo fica pendente, com o motivo registrado.

export type ScriptCheckInput = {
  script: ReelScript;
  /** Pilar pedido no briefing (o roteiro não pode trocar de assunto por conta própria). */
  pillar: string;
  history: Fingerprint[];
  /** Fontes da pesquisa desta pauta (ids F1…), montadas pelo código. */
  registry: Source[];
  /** Carrossel não tem duração (os slides são lidos no ritmo de quem arrasta). */
  formato?: "reel" | "carrossel";
};

export type CheckReport = { passed: boolean; gates: Gate[] };

/** Marcador de item numerado no início da linha: até dois dígitos, "." ou ")" e espaço. */
const LIST_MARKER = /^([ \t]*)\d{1,2}[.)](?=[ \t])/gm;


/** Todo texto que vai a público: cenas, falas e legenda. */
function publicTexts(s: ReelScript): string[] {
  return [
    ...s.cenas.flatMap((c) => [sceneText(c), c.narracao]),
    s.legenda.abertura, s.legenda.corpo, s.legenda.chamada, ...s.legenda.hashtags,
    s.capa.rotulo, ...s.capa.linhas,
  ].filter(Boolean);
}

/** Legenda completa da publicação (abertura, corpo, chamada e hashtags). */
export function captionText(s: ReelScript): string {
  return [s.legenda.abertura, s.legenda.corpo, s.legenda.chamada, s.legenda.hashtags.join(" ")].filter(Boolean).join("\n\n");
}

const sceneEvidence = (c: Scene) => c.evidencias ?? [];

export function checkScript(input: ScriptCheckInput): CheckReport {
  const gates: Gate[] = [];
  const add = (id: string, passed: boolean, detail?: string, hard = true) => gates.push({ id, hard, passed, ...(detail ? { detail } : {}) });
  const parsed = ReelScriptSchema.safeParse(input.script);
  add("formato", parsed.success, parsed.success ? undefined : parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; "));
  if (!parsed.success) return { passed: false, gates };
  const s = parsed.data;
  const texts = publicTexts(s);
  const all = texts.join("\n");
  const allNorm = fold(all);

  add("pilar_do_briefing", s.pilar === input.pillar, s.pilar === input.pillar ? undefined : `pedido ${input.pillar}, veio ${s.pilar}`);
  add("estrutura", s.cenas[0].tipo === "gancho" && s.cenas[s.cenas.length - 1].tipo === "fechamento" && s.cenas.filter((c) => c.tipo === "gancho" || c.tipo === "fechamento").length === 2,
    "primeira cena gancho, última fechamento, nenhum outro gancho ou fechamento");

  const naming = BRAND.naming.forbidden.filter((f) => allNorm.includes(fold(f)));
  add("nomenclatura", naming.length === 0, naming.length ? `fora do padrão "o Adremai": ${naming.join(", ")}` : undefined);

  const offTone = BRAND.voice.offTone.filter((w) => allNorm.includes(fold(w)));
  add("tom_da_marca", offTone.length === 0, offTone.length ? `fora do tom: ${offTone.join(", ")}` : undefined);

  const leak = LEAK_MARKERS.filter((m) => all.includes(m));
  add("sem_vazamento_de_instrucoes", leak.length === 0, leak.join(", ") || undefined);

  // Afirmações: toda afirmação de fato tem evidência interna ou fonte da pesquisa, e as que citam algo inexistente reprovam.
  const badEvidence = s.afirmacoes.filter((a) => a.evidencia && !evidenceById(a.evidencia)).map((a) => a.evidencia!);
  const sceneBad = s.cenas.flatMap(sceneEvidence).filter((id) => !evidenceById(id));
  const unbacked = s.afirmacoes.filter((a) => !a.evidencia && !a.fonte).map((a) => a.texto);
  const unknownSources = unknownIds([...s.afirmacoes.flatMap((a) => (a.fonte ? [a.fonte] : [])), ...s.cenas.flatMap((c) => c.fontes ?? [])], input.registry);
  add("afirmacoes_com_evidencia", !badEvidence.length && !sceneBad.length && !unbacked.length && !unknownSources.length,
    [badEvidence.length && `evidência inexistente: ${[...badEvidence, ...sceneBad].join(", ")}`, unbacked.length && `sem evidência: ${unbacked.join(" | ")}`,
      unknownSources.length && `fonte inexistente: ${unknownSources.join(", ")}`].filter(Boolean).join("; ") || undefined);

  // Função em construção não pode ser dita como pronta: a afirmação precisa marcar que está em construção.
  const building = s.afirmacoes.filter((a) => a.evidencia && evidenceById(a.evidencia)?.status === "em_construcao")
    .filter((a) => !/constru|direç|ainda|em breve|estamos/i.test(a.texto)).map((a) => a.texto);
  add("funcao_em_construcao_identificada", building.length === 0, building.length ? building.join(" | ") : undefined);

  // Números: todo número dito precisa estar numa afirmação sustentada (fonte com o número no trecho, ou evidência interna).
  const supportText = s.afirmacoes.map((a) => [a.texto, a.evidencia ? evidenceById(a.evidencia)?.claim ?? "" : ""].join(" ")).join(" ");
  const numberIssues: string[] = [];
  for (const t of texts) {
    // Marcador de lista no início da linha ("1. Contexto", "2) Tarefa") não é dado (15/11/2026: o Reel caiu por
    // "1, 2, 3, 4" de uma lista na legenda). O número de verdade no resto da linha continua sendo conferido.
    const nums = [...t.replace(LIST_MARKER, "$1").matchAll(/\d[\d.,]*\d|\d/g)].map((m) => m[0]);
    for (const n of nums) {
      const inClaim = supportText.includes(n);
      const sourced = s.afirmacoes.filter((a) => a.fonte && a.texto.includes(n)).map((a) => a.fonte!);
      const ok = inClaim && (sourced.length === 0 || unsupportedAnyNumbers(n, sourced, input.registry).length === 0);
      if (!ok) numberIssues.push(n);
    }
  }
  add("numeros_com_fonte", numberIssues.length === 0, numberIssues.length
    ? `número sem afirmação sustentada: ${[...new Set(numberIssues)].join(", ")}. Para cada um: escreva o número (inclusive ano da pesquisa) no texto de uma afirmação com a fonte cujo trecho o contém, ou tire o número do roteiro e da legenda`
    : undefined);

  const demo = demoIn(allNorm);
  add("demo_identificada", !demo || /fict[íi]ci/i.test(all), demo ? `"${demo.name}" precisa ser identificada como ${demo.label}` : undefined);

  const caption = captionText(s);
  add("legenda_no_limite", caption.length <= 2200 && s.legenda.hashtags.length <= 5 && new Set(s.legenda.hashtags.map(fold)).size === s.legenda.hashtags.length,
    `${caption.length} caracteres, ${s.legenda.hashtags.length} hashtags`);
  // "Link na bio" só vale com destino real (BIO_LINK, conferido na Meta); URL escrita na legenda continua proibida.
  add("sem_link_ou_destino_inexistente", !/https?:\/\/|www\.|\.com\b/i.test(caption) && (Boolean(BIO_LINK) || !/link na bio|link do perfil/i.test(caption)),
    "URL na legenda ou link na bio sem destino (manual: ação com destino real)");

  if (input.formato === "carrossel") {
    add("slides", s.cenas.length >= 4 && s.cenas.length <= 9, `${s.cenas.length} slides`);
  } else {
    const tl = buildTimeline(s);
    add("duracao", tl.total >= 12 && tl.total <= 60, `${tl.total.toFixed(1)} s`);
  }
  const crowded = s.cenas.filter((c) => (c.tipo === "lista" && c.itens.length > 3 && c.itens.some((i) => (i.detalhe?.length ?? 0) > 50)));
  add("uma_ideia_por_tela", crowded.length === 0, crowded.length ? "lista longa demais para ler no tempo da cena" : undefined, false);

  const hits = repetitionHits(s, input.history);
  add("sem_repeticao", hits.length === 0, hits.length ? hits.slice(0, 4).map((h) => `${h.campo} ≈ "${h.com}" (${h.data}, ${h.similaridade})`).join("; ") : undefined);

  if (input.formato !== "carrossel") {
    const same = structureHits(s, input.history);
    add("estrutura_variada", same.length === 0, same.length ? same.join("; ") : undefined);
  }

  const passed = gates.every((g) => g.passed || !g.hard);
  return { passed, gates };
}
