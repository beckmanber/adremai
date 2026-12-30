"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui";
import { supabaseBrowser } from "@/lib/supabase/browser";

type Mode = "entrar" | "criar" | "link";

const GOOGLE = process.env.NEXT_PUBLIC_AUTH_GOOGLE === "1";
// Cadastro sem confirmação de e-mail: só em desenvolvimento; a rota do servidor também confere.
const DEV_SIGNUP = process.env.NODE_ENV !== "production" && process.env.NEXT_PUBLIC_DEV_SIGNUP === "1";

const ERRORS: Record<string, string> = {
  "Invalid login credentials": "E-mail ou senha incorretos.",
  "Email not confirmed": "Confirme o seu e-mail pelo link que enviamos antes de entrar.",
  "User already registered": "Já existe uma conta com esse e-mail. Entre com a sua senha.",
};

export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [mode, setMode] = useState<Mode>(params.get("modo") === "criar" ? "criar" : "entrar");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(params.get("erro") === "link" ? "O link expirou ou já foi usado. Peça outro." : null);
  const [info, setInfo] = useState<string | null>(null);

  // Google (D45): só aparece com o provedor ligado no Supabase (NEXT_PUBLIC_AUTH_GOOGLE=1).
  async function google() {
    setBusy(true);
    setError(null);
    const { error } = await supabaseBrowser().auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}/auth/callback` } });
    if (error) {
      setError("Não foi possível abrir o Google. Tente de novo ou use o e-mail.");
      setBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const supabase = supabaseBrowser();
    const redirect = `${window.location.origin}/auth/callback`;
    try {
      if (mode === "entrar") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace("/");
        router.refresh();
      } else if (mode === "criar" && DEV_SIGNUP) {
        // Só no app local (ADREMAI_DEV_SIGNUP=1 no servidor): conta já confirmada, sem e-mail.
        const res = await fetch("/api/dev/cadastro", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
        if (!res.ok) throw new Error(((await res.json().catch(() => null)) as { message?: string } | null)?.message ?? "");
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace("/");
        router.refresh();
      } else if (mode === "criar") {
        const { data, error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: redirect } });
        if (error) throw error;
        if (data.session) {
          router.replace("/");
          router.refresh();
        } else setInfo("Enviamos um link de confirmação para o seu e-mail. Abra-o neste navegador para entrar.");
      } else {
        const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: redirect, shouldCreateUser: false } });
        if (error) throw error;
        setInfo("Se houver uma conta com esse e-mail, você receberá um link de acesso em instantes.");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      setError(ERRORS[msg] ?? (msg.toLowerCase().includes("rate") ? "Muitas tentativas. Aguarde alguns minutos." : "Não foi possível concluir. Tente de novo."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-8 space-y-4 rounded-2xl border border-line bg-paper-raised p-5 shadow-sm">
      {GOOGLE && (
        <>
          <Button type="button" variant="secondary" disabled={busy} onClick={google} className="w-full">Continuar com Google</Button>
          <p className="text-xs text-muted">Ao continuar com o Google, você concorda com os <a className="underline hover:text-ink" href="/legal/termos" target="_blank">Termos de Uso</a> e
            declara ter lido a <a className="underline hover:text-ink" href="/legal/privacidade" target="_blank">Política de Privacidade</a>.</p>
          <p className="flex items-center gap-3 font-mono text-[11px] tracking-widest text-muted uppercase before:h-px before:flex-1 before:bg-line after:h-px after:flex-1 after:bg-line">ou com e-mail</p>
        </>
      )}
      <div role="tablist" aria-label="Forma de acesso" className="grid grid-cols-3 gap-1 rounded-lg bg-paper-sunken p-1 text-sm">
        {([["entrar", "Entrar"], ["criar", "Criar conta"], ["link", "Link por e-mail"]] as const).map(([m, label]) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} onClick={() => { setMode(m); setError(null); setInfo(null); }}
            className={`min-h-9 rounded-md px-2 font-medium ${mode === m ? "bg-paper-raised text-ink shadow-sm" : "text-muted hover:text-ink"}`}>
            {label}
          </button>
        ))}
      </div>
      <label className="block">
        <span className="text-sm font-medium">E-mail</span>
        <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)}
          className="mt-1 block min-h-11 w-full rounded-lg border border-line-strong bg-paper-raised px-3 text-base" />
      </label>
      {mode !== "link" && (
        <label className="block">
          <span className="text-sm font-medium">Senha</span>
          <input type="password" required minLength={mode === "criar" ? (DEV_SIGNUP ? 6 : 8) : 1} autoComplete={mode === "criar" ? "new-password" : "current-password"}
            value={password} onChange={(e) => setPassword(e.target.value)}
            className="mt-1 block min-h-11 w-full rounded-lg border border-line-strong bg-paper-raised px-3 text-base" />
          {mode === "criar" && <span className="mt-1 block text-xs text-muted">Mínimo de 8 caracteres.</span>}
        </label>
      )}
      {error && <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger">{error}</p>}
      {info && <p role="status" className="rounded-lg bg-sage-tint px-3 py-2 text-sm text-sage">{info}</p>}
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? "Aguarde…" : mode === "entrar" ? "Entrar" : mode === "criar" ? "Criar conta" : "Enviar link"}
      </Button>
      {mode === "criar" && (
        <p className="text-xs text-muted">Ao criar a conta, você concorda com os <a className="underline hover:text-ink" href="/legal/termos" target="_blank">Termos de Uso</a> e
          declara ter lido a <a className="underline hover:text-ink" href="/legal/privacidade" target="_blank">Política de Privacidade</a>.</p>
      )}
    </form>
  );
}
