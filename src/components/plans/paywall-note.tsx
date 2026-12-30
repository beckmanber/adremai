import Link from "next/link";
import { isPaywallMessage } from "@/lib/billing/messages";

/** Erro do painel; se for do paywall (402), leva aos planos. */
export function ErrorWithPlans({ message, className = "text-sm text-danger" }: { message: string; className?: string }) {
  return (
    <p role="alert" className={className}>
      {message}
      {isPaywallMessage(message) && <> <Link href="/planos" className="font-semibold text-ink underline underline-offset-2">Ver planos e créditos</Link></>}
    </p>
  );
}
