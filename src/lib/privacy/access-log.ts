import { isIP } from "node:net";
import type pg from "pg";

// R17 (Marco Civil art. 15; Decreto 8.771/2016 art. 15-A): data e hora de uso, IP e, quando houver, a porta lógica de
// origem, de quem está logado. O IP só vem de cabeçalho que a hospedagem sobrescreve (anti-falsificação): na Vercel,
// `x-real-ip`/`x-vercel-forwarded-for` (docs "Request headers"). Fora dela, só com um cabeçalho confiável configurado;
// sem isso não registra, em vez de gravar um IP que o próprio cliente escolheu. A Vercel não informa a porta de origem
// (lacuna registrada na ADR 0027); um proxy que a informe é configurado por ACCESS_LOG_PORT_HEADER.

export type ClientAddress = { ip: string; port: number | null };

type Env = Record<string, string | undefined>;

export function clientAddress(headers: Headers, env: Env = process.env): ClientAddress | null {
  const trusted = env.ACCESS_LOG_TRUSTED_IP_HEADER?.trim().toLowerCase();
  let raw: string | null = null;
  if (trusted) raw = headers.get(trusted);
  else if (env.VERCEL === "1") raw = headers.get("x-real-ip") ?? headers.get("x-vercel-forwarded-for");
  // Lista "cliente, proxy, ...": o primeiro é o cliente (a hospedagem já sobrescreveu o cabeçalho).
  const ip = raw?.split(",")[0]?.trim() ?? "";
  if (!ip || !isIP(ip)) return null;
  const portHeader = env.ACCESS_LOG_PORT_HEADER?.trim().toLowerCase();
  const p = portHeader ? Number(headers.get(portHeader)) : NaN;
  return { ip, port: Number.isInteger(p) && p >= 1 && p <= 65535 ? p : null };
}

/**
 * Grava (no máximo um por usuário, IP, porta e minuto). Nunca derruba a requisição: o pool é obtido aqui dentro,
 * porque montar a conexão também pode falhar (ex.: configuração de TLS ausente).
 */
export async function recordAccess(pool: () => pg.Pool, userId: string, addr: ClientAddress): Promise<void> {
  try {
    await pool().query("select public.record_access($1, $2, $3)", [userId, addr.ip, addr.port]);
  } catch (e) {
    console.error("[registro-de-acesso]", e instanceof Error ? e.message : "erro");
  }
}
