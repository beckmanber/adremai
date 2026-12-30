// Acesso antecipado (fundador, 10/12/2026): por enquanto a plataforma é só para quem está na lista.
// `ADREMAI_ACCESS_ALLOWLIST` = e-mails separados por vírgula. `ADREMAI_ACCESS=aberto` abre para todos.
// Em produção, sem lista e sem `aberto`, ninguém entra (falha fechada). Em desenvolvimento e testes, sem
// configuração, fica aberto como antes. A verificação vale no servidor (getActor) e no proxy; nunca só na tela.

export type AccessDecision = "liberado" | "fora_da_lista";

function list(env: NodeJS.ProcessEnv): string[] | null {
  const raw = env.ADREMAI_ACCESS_ALLOWLIST?.trim();
  if (!raw) return null;
  return raw.split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
}

export function accessFor(email: string | null | undefined, env: NodeJS.ProcessEnv = process.env): AccessDecision {
  if (env.ADREMAI_ACCESS?.trim().toLowerCase() === "aberto") return "liberado";
  const allowed = list(env);
  if (!allowed) return env.NODE_ENV === "production" ? "fora_da_lista" : "liberado";
  const e = typeof email === "string" ? email.trim().toLowerCase() : "";
  return e && allowed.includes(e) ? "liberado" : "fora_da_lista";
}
