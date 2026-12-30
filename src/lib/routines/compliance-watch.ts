import { createHash } from "node:crypto";
import type pg from "pg";
import { withTransaction } from "../server/db";

// Monitoramento de fontes oficiais (PROJECT.md §22, R-09). Busca páginas oficiais de uma
// lista fechada, normaliza o texto e compara hashes. Mudança vira "possível mudança" para
// revisão humana: a rotina nunca conclui que a lei mudou nem altera termos sozinha.
// O conteúdo baixado é DADO não confiável (nunca instrução).

const OFFICIAL_HOSTS = new Set(["www.planalto.gov.br", "www.gov.br", "www.in.gov.br", "docs.x.com", "help.x.com"]);

export type FetchResult = { ok: true; status: number; text: string } | { ok: false; status: number | null; error: string };
export interface SourceFetcher {
  readonly real: boolean;
  /** Consulta desligada: usa só o cache global, sem registrar falsas indisponibilidades. */
  readonly disabled?: boolean;
  fetch(url: string): Promise<FetchResult>;
}

/** HTML → texto comparável: sem scripts, estilos, tags, entidades e espaços variáveis. */
function normalize(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|p|div|li|tr|h[1-6])\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#\d+;/g, " ")
    .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l.length > 2).join("\n");
}

const hashText = (t: string) => createHash("sha256").update(t).digest("hex");

/** Linhas que entraram ou saíram (até `limit`), para o fundador ver o que mudou. */
export function diffLines(before: string, after: string, limit = 20) {
  const a = new Set(before.split("\n"));
  const b = new Set(after.split("\n"));
  const added = [...b].filter((l) => !a.has(l)).slice(0, limit).map((l) => ({ tipo: "entrou", texto: l.slice(0, 300) }));
  const removed = [...a].filter((l) => !b.has(l)).slice(0, limit).map((l) => ({ tipo: "saiu", texto: l.slice(0, 300) }));
  return [...added, ...removed].slice(0, limit);
}

export class HttpSourceFetcher implements SourceFetcher {
  readonly real = true;
  async fetch(url: string): Promise<FetchResult> {
    const u = new URL(url);
    if (u.protocol !== "https:" || !OFFICIAL_HOSTS.has(u.hostname)) return { ok: false, status: null, error: "host fora da lista oficial" };
    try {
      const r = await fetch(u, { redirect: "follow", signal: AbortSignal.timeout(20_000), // Formato padrão de robô que se identifica: o firewall do Planalto recusa user-agents fora dele.
        headers: { "user-agent": "Mozilla/5.0 (compatible; AdremaiComplianceMonitor/1; consulta periodica)" } });
      if (!OFFICIAL_HOSTS.has(new URL(r.url).hostname)) return { ok: false, status: r.status, error: "redirecionado para fora da lista oficial" };
      if (!r.ok) return { ok: false, status: r.status, error: `HTTP ${r.status}` };
      const buf = Buffer.from(await r.arrayBuffer());
      if (buf.length > 5_000_000) return { ok: false, status: r.status, error: "conteúdo grande demais" };
      // Planalto publica em windows-1252; o decodificador evita falsos positivos de codificação.
      const charset = /charset=([\w-]+)/i.exec(r.headers.get("content-type") ?? "")?.[1]?.toLowerCase() ?? "utf-8";
      const text = new TextDecoder(charset === "iso-8859-1" || charset === "windows-1252" ? "windows-1252" : "utf-8").decode(buf);
      return { ok: true, status: r.status, text };
    } catch (e) {
      // Só o código do erro de rede (ECONNRESET, ETIMEDOUT…), nunca conteúdo da página.
      const code = (e as { cause?: { code?: string } })?.cause?.code;
      return { ok: false, status: null, error: code ?? (e instanceof Error ? e.name : "erro") };
    }
  }
}

/** Falha (rede, bloqueio, 5xx) é tentada de novo em 1 h; sucesso respeita o intervalo da fonte. */
const intervalMs = (hours: number, ok: boolean | null) => (ok === false ? Math.min(hours, 1) : hours) * 3600_000;

export type SourceState = { id: string; title: string; url: string; latestHash: string | null; latestOk: boolean | null; checkedAt: Date | null };

/**
 * Atualiza as fontes vencidas (cache global da plataforma: uma consulta por fonte e
 * intervalo, compartilhada por todas as empresas). Devolve o estado mais recente de cada fonte.
 */
export async function refreshSources(pool: pg.Pool, fetcher: SourceFetcher, now = new Date(), only?: string[]): Promise<SourceState[]> {
  const { rows } = await pool.query(
    `select s.id, s.title, s.url, s.check_interval_hours, c.content_hash, c.ok, c.checked_at
     from public.compliance_sources s
     left join lateral (select * from public.compliance_source_checks k where k.source_id = s.id order by k.checked_at desc limit 1) c on true
     where s.active and ($1::text[] is null or s.id = any($1)) order by s.id`, [only ?? null]);
  const out: SourceState[] = [];
  for (const s of rows) {
    const state = (latestHash: string | null, latestOk: boolean | null, checkedAt: Date | null): SourceState =>
      ({ id: s.id, title: s.title, url: s.url, latestHash, latestOk, checkedAt });
    const due = !fetcher.disabled && (!s.checked_at || now.getTime() - new Date(s.checked_at).getTime() >= intervalMs(s.check_interval_hours, s.ok));
    if (!due) {
      out.push(state(s.content_hash, s.ok, s.checked_at));
      continue;
    }
    // Trava por fonte: duas rotinas simultâneas não consultam a mesma fonte duas vezes.
    out.push(await withTransaction(pool, async (c) => {
      const { rows: [lock] } = await c.query("select pg_try_advisory_xact_lock(hashtext($1)) as got", [`compliance:${s.id}`]);
      if (!lock.got) return state(s.content_hash, s.ok, s.checked_at);
      // Reconfere dentro da trava: outra rotina pode ter acabado de consultar.
      const { rows: [fresh] } = await c.query(
        "select content_hash, ok, checked_at from public.compliance_source_checks where source_id = $1 order by checked_at desc limit 1", [s.id]);
      if (fresh && now.getTime() - new Date(fresh.checked_at).getTime() < intervalMs(s.check_interval_hours, fresh.ok)) {
        return state(fresh.content_hash, fresh.ok, fresh.checked_at);
      }
      const r = await fetcher.fetch(s.url);
      const text = r.ok ? normalize(r.text) : null;
      const hash = text ? hashText(text) : null;
      await c.query("select public.record_source_check($1, $2, $3, $4, $5, $6)", [s.id, r.ok, r.status, hash, r.ok ? null : r.error, text]);
      return state(hash, r.ok, now);
    }));
  }
  return out;
}

/** Padrão fora do worker configurado: nenhuma consulta externa (ADREMAI_COMPLIANCE_FETCH=http liga). */
export class DisabledSourceFetcher implements SourceFetcher {
  readonly real = false;
  readonly disabled = true;
  async fetch(): Promise<FetchResult> {
    return { ok: false, status: null, error: "consulta desligada" };
  }
}

/** Fetcher simulado para testes: conteúdo por URL, alterável entre consultas. */
export class MockSourceFetcher implements SourceFetcher {
  readonly real = false;
  readonly calls: string[] = [];
  constructor(public pages: Record<string, string | { status: number }> = {}) {}
  async fetch(url: string): Promise<FetchResult> {
    this.calls.push(url);
    const p = this.pages[url];
    if (p === undefined) return { ok: false, status: 404, error: "HTTP 404" };
    if (typeof p !== "string") return { ok: false, status: p.status, error: `HTTP ${p.status}` };
    return { ok: true, status: 200, text: p };
  }
}
