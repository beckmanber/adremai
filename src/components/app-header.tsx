import Link from "next/link";
import type { ReactNode } from "react";
import { AppMenu } from "./app-menu";
import { Wordmark } from "./ui";

/** Cabeçalho do produto (D38): título da página em serifa e o menu da conta. "Área interna" só para
 * operadores (verificado no servidor pela página). */
export function AppHeader({ email, children, operator = false, title }: { email: string | null; children?: ReactNode; operator?: boolean; title?: ReactNode }) {
  return (
    <header className="brand-nav sticky top-0 z-20 border-b border-line bg-paper-raised">
      <div className="flex min-h-16 items-center gap-4 px-5 py-2">
        {title && <Link className="word-logo" href="/" aria-label="Portfólio Adremai" />}{title ? <h1 className="min-w-0 truncate font-display text-[28px] leading-tight tracking-tight">{title}</h1>
          : <Link href="/" aria-label="Início"><Wordmark /></Link>}
        <div className="min-w-0 flex-1">{children}</div>
        {email && <span className="hidden font-mono text-xs text-ink-soft md:inline">{email}</span>}
        <AppMenu operator={operator} email={email} />
      </div>
    </header>
  );
}
