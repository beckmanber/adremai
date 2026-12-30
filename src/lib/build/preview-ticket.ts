import { createHmac, timingSafeEqual } from "node:crypto";

// Tickets da prévia privada (J1-07): assinados com chave derivada de um segredo do
// servidor, curtos e de uso exclusivo da origem isolada da prévia. Mesmo formato
// verificado por scripts/preview-proxy.mjs.

// Em produção o segredo é próprio (PREVIEW_TICKET_SECRET, 32+ caracteres): reaproveitar a chave do
// Supabase ou a URL do banco misturaria finalidades e faria a rotação de uma derrubar a outra.
// Fora de produção, o fallback mantém o ambiente local funcionando sem configuração extra.
export function previewKey(env: Record<string, string | undefined> = process.env): Buffer {
  const own = env.PREVIEW_TICKET_SECRET;
  if (env.NODE_ENV === "production" && (!own || own.length < 32)) throw new Error("PREVIEW_TICKET_SECRET ausente ou curto (mínimo 32 caracteres) em produção");
  const root = own || env.SUPABASE_SECRET_KEY || env.DATABASE_URL;
  if (!root) throw new Error("segredo do servidor ausente para assinar prévias");
  return createHmac("sha256", root).update("adremai-preview-ticket-v1").digest();
}

export type Ticket = { pid: string; uid: string; exp: number };

export function signTicket(t: Ticket, key = previewKey()): string {
  const body = Buffer.from(JSON.stringify(t)).toString("base64url");
  return `${body}.${createHmac("sha256", key).update(body).digest("base64url")}`;
}

export function verifyTicket(token: string, key = previewKey(), now = Date.now()): Ticket | null {
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", key).update(body).digest();
  const got = Buffer.from(sig, "base64url");
  if (got.length !== expected.length || !timingSafeEqual(got, expected)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Ticket;
    return typeof t.exp === "number" && t.exp > now && typeof t.pid === "string" && typeof t.uid === "string" ? t : null;
  } catch {
    return null;
  }
}

export const PREVIEW_ORIGIN = process.env.PREVIEW_ORIGIN ?? "http://127.0.0.1:3100";
