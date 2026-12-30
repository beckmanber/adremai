// Envio de e-mail da plataforma (avisos de serviço). Real só com RESEND_API_KEY no servidor/worker; sem ela, o
// envio é SIMULADO e marcado como tal (quem usa o resultado decide se simulado vale: aviso de inatividade não vale).
// A chave nunca vai para o navegador, para modelos nem para logs.

export type Email = { to: string; subject: string; html: string; text: string; idempotencyKey: string };
// unknown: sem resposta (timeout ou rede). O e-mail pode ter saído: repetir com a MESMA chave, nunca com outra.
export type SendResult = { ok: true; simulated: boolean; id: string } | { ok: false; simulated: boolean; error: string; unknown?: boolean };

export interface Mailer {
  readonly simulated: boolean;
  send(e: Email): Promise<SendResult>;
}

const EMAIL_RE = /^[^\s@<>"]{1,64}@[^\s@<>"]{1,255}$/;

export class SimulatedMailer implements Mailer {
  readonly simulated = true;
  readonly sent: Email[] = [];
  async send(e: Email): Promise<SendResult> {
    if (!EMAIL_RE.test(e.to)) return { ok: false, simulated: true, error: "destinatario_invalido" };
    this.sent.push(e);
    return { ok: true, simulated: true, id: `simulado-${e.idempotencyKey}` };
  }
}

export class ResendMailer implements Mailer {
  readonly simulated = false;
  constructor(private readonly key: string, private readonly from: string, private readonly fetchFn: typeof fetch = fetch) {}
  async send(e: Email): Promise<SendResult> {
    if (!EMAIL_RE.test(e.to)) return { ok: false, simulated: false, error: "destinatario_invalido" };
    try {
      // Idempotency-Key: repetir o mesmo aviso (queda entre o envio e o registro) não manda outro e-mail.
      const res = await this.fetchFn("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${this.key}`, "Content-Type": "application/json", "Idempotency-Key": e.idempotencyKey },
        body: JSON.stringify({ from: this.from, to: [e.to], subject: e.subject, html: e.html, text: e.text }),
        signal: AbortSignal.timeout(15_000),
      });
      const body = (await res.json().catch(() => ({}))) as { id?: unknown; name?: unknown };
      if (res.ok && typeof body.id === "string") return { ok: true, simulated: false, id: body.id };
      // Só o código do erro: a resposta pode ecoar o destinatário.
      // 5xx: o provedor pode ter aceitado antes de falhar; tratar como desconhecido.
      return { ok: false, simulated: false, unknown: res.status >= 500, error: `resend_${res.status}${typeof body.name === "string" ? `_${body.name.slice(0, 60)}` : ""}` };
    } catch (err) {
      return { ok: false, simulated: false, unknown: true, error: (err as Error).name === "TimeoutError" ? "timeout" : "falha_de_rede" };
    }
  }
}

/** Mailer do ambiente: real com RESEND_API_KEY, senão simulado. */
export function mailerFromEnv(env: NodeJS.ProcessEnv = process.env): Mailer {
  const key = env.RESEND_API_KEY?.trim();
  if (!key) return new SimulatedMailer();
  return new ResendMailer(key, env.EMAIL_FROM?.trim() || "Adremai <ola@mail.adremai.com>");
}
