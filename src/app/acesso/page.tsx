import type { Metadata } from "next";
import Link from "next/link";
import { LegalLinks } from "@/components/legal-blocks";
import { Wordmark } from "@/components/ui";

// Acesso antecipado (src/lib/auth/access.ts): a conta entrou, mas ainda não está liberada. Nada da plataforma aparece.
export const metadata: Metadata = { title: "Acesso antecipado · Adremai" };

export default function AcessoPage() {
  return (
    <main className="login-shell mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center px-5 py-10">
      <Link href="/" aria-label="Adremai, início"><Wordmark className="mb-8 text-2xl" /></Link>
      <h1 className="font-display text-3xl leading-tight font-semibold">Seu cofundador ainda está em <em className="text-ember">acesso antecipado.</em></h1>
      <p className="mt-3 text-ink-soft">Esta conta ainda não foi liberada. Quando abrirmos para todos, você entra por aqui mesmo, com o mesmo e-mail.</p>
      <form action="/auth/sair" method="post" className="mt-8">
        <button className="inline-flex min-h-11 items-center rounded border border-line-strong bg-paper-raised px-4 font-mono text-[13px] tracking-wide uppercase hover:bg-paper-sunken">Sair e usar outra conta</button>
      </form>
      <LegalLinks className="mt-10 justify-center" />
    </main>
  );
}
