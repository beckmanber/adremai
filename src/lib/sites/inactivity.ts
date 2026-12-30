import type pg from "pg";
import { unpublishBySystem, type DeployAdapter } from "../build/deploy";
import { escapeHtml } from "../email/html";
import type { Mailer } from "../email/send";
import { callFn } from "../server/db";

// Site gratuito sem uso (fundador, 20/11/2026; migração 041): 6 dias sem usar o Adremai → e-mail avisando que o
// site sai do ar em 3 dias → sem volta, o site é tirado do ar. Só plano gratuito e só site publicado de verdade.

const IDLE_DAYS = 6;
const GRACE_DAYS = 3;

type Company = { tenant_id: string; company_id: string; name: string };

export type InactivityOptions = {
  mailer: Mailer;
  appOrigin: string;
  /** Só testes e desenvolvimento: aceita site e aviso simulados. */
  allowSimulated?: boolean;
  /** Só testes: substitui a hospedagem escolhida pela implantação. */
  hosting?: DeployAdapter;
  now?: Date;
};

const dateBR = (d: Date) => d.toLocaleDateString("pt-BR", { day: "numeric", month: "long", timeZone: "America/Sao_Paulo" });

function inactivityEmail(companies: Company[], appOrigin: string, deactivateOn: Date) {
  const names = companies.map((c) => c.name);
  const list = names.length === 1 ? names[0] : `${names.slice(0, -1).join(", ")} e ${names.at(-1)}`;
  const site = names.length === 1 ? "o site" : "os sites";
  const link = `${appOrigin.replace(/\/$/, "")}/entrar`;
  const when = dateBR(deactivateOn);
  const subject = names.length === 1 ? `O site de ${names[0]} sai do ar em ${GRACE_DAYS} dias` : `Seus sites saem do ar em ${GRACE_DAYS} dias`;
  const text = [
    "Oi,",
    "",
    `Faz ${IDLE_DAYS} dias que você não aparece no Adremai. No plano gratuito, os sites ficam no ar enquanto a empresa está sendo usada, então ${site} de ${list} sai${names.length === 1 ? "" : "em"} do ar em ${when}.`,
    "",
    `Para manter ${names.length === 1 ? "ele" : "eles"} no ar, é só entrar no Adremai até lá: ${link}`,
    "",
    "Se o site já tiver saído do ar, você pode reativá-lo quando voltar.",
    "",
    "Seu cofundador,",
    "Adremai",
  ].join("\n");
  const html = `<!doctype html><html lang="pt-BR"><body style="font-family:Arial,sans-serif;color:#1d1b18;line-height:1.5;max-width:560px">
<p>Oi,</p>
<p>Faz ${IDLE_DAYS} dias que você não aparece no Adremai. No plano gratuito, os sites ficam no ar enquanto a empresa está sendo usada, então ${site} de <strong>${escapeHtml(list)}</strong> sai${names.length === 1 ? "" : "em"} do ar em <strong>${escapeHtml(when)}</strong>.</p>
<p>Para manter ${names.length === 1 ? "ele" : "eles"} no ar, é só entrar no Adremai até lá:</p>
<p><a href="${escapeHtml(link)}" style="color:#c2410c">Entrar no Adremai</a></p>
<p>Se o site já tiver saído do ar, você pode reativá-lo quando voltar.</p>
<p>Seu cofundador,<br>Adremai</p>
</body></html>`;
  return { subject, text, html };
}

/** Um ciclo: envia os avisos devidos e tira do ar os sites dos avisos vencidos. Idempotente; seguro repetir. */
export async function processInactivity(pool: pg.Pool, o: InactivityOptions) {
  const out = { avisos: 0, avisosFalhos: 0, desativados: 0, erros: 0 };
  const allowSim = !!o.allowSimulated;
  if (o.mailer.simulated && !allowSim) return out; // sem provedor real, ninguém é avisado e nada é desativado

  const { rows: due } = await pool.query<{ user_id: string; email: string; companies: Company[] }>(
    "select * from public.inactivity_notices_due(make_interval(days => $1), 100, $2)", [IDLE_DAYS, allowSim]);
  for (const u of due) {
    const id = await callFn<string | null>(pool, "begin_inactivity_notice", [u.user_id, JSON.stringify(u.companies)]);
    if (!id) continue;
    const deactivateOn = new Date((o.now ?? new Date()).getTime() + GRACE_DAYS * 86_400_000);
    const r = await o.mailer.send({ to: u.email, ...inactivityEmail(u.companies, o.appOrigin, deactivateOn), idempotencyKey: `inatividade-${id}` });
    if (!r.ok && r.unknown) { out.erros++; continue; } // fica 'enviando': o próximo ciclo repete com a mesma chave
    await pool.query("select public.finish_inactivity_notice($1, $2, $3, $4, $5, make_interval(days => $6))",
      [id, r.ok, r.simulated, r.ok ? r.id : null, r.ok ? null : r.error, GRACE_DAYS]);
    if (r.ok) out.avisos++; else out.avisosFalhos++;
  }

  const { rows: expired } = await pool.query<{ notice_id: string; user_id: string; companies: Company[] }>(
    "select * from public.inactivity_deactivations_due(50, $1)", [allowSim]);
  for (const n of expired) {
    try {
      for (const c of n.companies) {
        // Empresa apagada depois do aviso: não há o que tirar do ar.
        await unpublishBySystem(pool, c.tenant_id, c.company_id, "inatividade", o.hosting)
          .catch((e: Error) => { if (e.message !== "company_not_found") throw e; });
      }
      await callFn(pool, "finish_inactivity_deactivation", [n.notice_id]);
      out.desativados++;
    } catch {
      out.erros++; // a retirada fica 'retirando' (conta como no ar) e o próximo ciclo repete
    }
  }
  return out;
}
