import type { ComponentProps, ReactNode } from "react";

// Primitivas visuais da interface provisória.

type Tone = "neutral" | "ember" | "sage" | "ochre" | "slate" | "danger";
const TONE: Record<Tone, string> = {
  neutral: "bg-paper-sunken text-ink-soft",
  ember: "bg-ember-tint text-ember-strong",
  sage: "bg-sage-tint text-sage",
  ochre: "bg-ochre-tint text-ochre",
  slate: "bg-slate-tint text-slate",
  danger: "bg-danger-tint text-danger",
};

export function Chip({ tone = "neutral", children, className = "" }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${TONE[tone]} ${className}`}>
      {children}
    </span>
  );
}

export function Button({ variant = "primary", className = "", ...props }: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  const v = {
    primary: "brand-primary disabled:opacity-50",
    secondary: "border border-line-strong bg-paper-raised text-ink hover:bg-paper-sunken disabled:text-muted",
    ghost: "text-ink-soft hover:bg-paper-sunken disabled:text-muted",
    danger: "border border-danger/40 bg-paper-raised text-danger hover:bg-danger-tint",
  }[variant];
  return (
    <button
      {...props}
      className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:cursor-not-allowed sm:min-h-9 ${v} ${className}`}
    />
  );
}

export function SimulatedTag() {
  return <Chip tone="ochre">simulado</Chip>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-2">
      <span aria-hidden className="size-3 animate-spin rounded-full border-2 border-ember border-t-transparent" />
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`brand-wordmark font-display text-xl font-medium text-ink ${className}`}>
      adremai<span className="text-ember">.</span>
    </span>
  );
}
