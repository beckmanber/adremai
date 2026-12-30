"use client";

import { useRouter } from "next/navigation";
import { ErrorWithPlans } from "@/components/plans/paywall-note";
import { useState, type FormEvent } from "react";
import { Button } from "./ui";

type Mode = "guiado" | "dado" | "existente";

export function StartPanel() {
  const router = useRouter();
  const [open, setOpen] = useState<Mode | null>(null);
  const [idea, setIdea] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<Mode | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function create(mode: Mode, e?: FormEvent) {
    e?.preventDefault();
    setBusy(mode);
    setError(null);
    try {
      const res = await fetch("/api/companies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        // Autoriza no início (D36): pesquisa, criação e construção até a prévia privada, sem nova pergunta.
        body: JSON.stringify(mode === "dado" ? { mode, start: true } : { mode, idea, start: true, ...(name.trim() ? { name } : {}) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.issues?.[0]?.message ?? body.message);
      // Os três caminhos ficam na tela de criação até tudo pronto; o painel abre de lá.
      router.push(`/empresas/${body.companyId}/criando`);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Não foi possível começar. Tente de novo.");
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="comecar" className="grid gap-4 md:grid-cols-2">
      <h2 id="comecar" className="sr-only">Começar um negócio</h2>

      <div className="flex flex-col rounded-2xl border border-line bg-paper-raised p-5 shadow-sm">
        <p className="text-xs font-semibold tracking-wide text-ember uppercase">Tenho uma ideia</p>
        <h3 className="mt-2 font-display text-2xl leading-snug font-semibold">Vamos desenvolver a sua ideia</h3>
        <p className="mt-2 text-sm text-ink-soft">Pode ser vaga. Eu pesquiso, dou nome, crio a marca, os textos e o produto, e você decide o que importa.</p>
        {open === "guiado" || open === "existente" ? (
          <form onSubmit={(e) => create(open, e)} className="mt-4 space-y-3">
            <label className="block">
              <span className="text-sm font-medium">{open === "existente" ? "Conte sobre a sua empresa" : "Qual é a ideia?"}</span>
              <textarea required minLength={10} maxLength={2000} rows={4} value={idea} onChange={(e) => setIdea(e.target.value)}
                placeholder={open === "existente" ? "O que vende, para quem, o que já existe (site, produto, marca, redes)…" : "Ex.: um SaaS que automatiza a cobrança de agências digitais"}
                className="mt-1 block w-full rounded-lg border border-line-strong bg-paper-raised p-3 text-base" />
            </label>
            <label className="block">
              <span className="text-sm font-medium">Nome <span className="font-normal text-muted">(opcional, se já tiver)</span></span>
              <input maxLength={120} value={name} onChange={(e) => setName(e.target.value)}
                className="mt-1 block min-h-11 w-full rounded-lg border border-line-strong bg-paper-raised px-3 text-base" />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={busy !== null}>{busy ? "Começando…" : "Começar"}</Button>
              <Button type="button" variant="ghost" onClick={() => setOpen(null)}>Voltar</Button>
            </div>
          </form>
        ) : (
          <div className="mt-auto flex flex-wrap gap-2 pt-5">
            <Button onClick={() => setOpen("guiado")}>Descrever minha ideia</Button>
            <Button variant="secondary" onClick={() => setOpen("existente")}>Já tenho uma empresa</Button>
          </div>
        )}
      </div>

      <div className="flex flex-col rounded-2xl border border-ember/30 bg-ember-tint/50 p-5 shadow-sm">
        <p className="text-xs font-semibold tracking-wide text-ember uppercase">Não tenho ideia</p>
        <h3 className="mt-2 font-display text-2xl leading-snug font-semibold">Crie uma ideia para mim</h3>
        <p className="mt-2 text-sm text-ink-soft">
          Eu concebo um negócio, pesquiso e monto o pacote completo até a prévia. Você não precisa escolher IAs nem inventar nada.
        </p>
        <div className="mt-auto pt-5">
          <Button onClick={() => create("dado")} disabled={busy !== null} className="bg-ember hover:bg-ember-strong">
            <DiceIcon /> {busy === "dado" ? "Criando…" : "Jogar o dado"}
          </Button>
        </div>
      </div>

      {error && <ErrorWithPlans message={error} className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger md:col-span-2" />}
      <p className="text-sm text-ink-soft md:col-span-2">
        Ao começar, você autoriza seu cofundador a pesquisar, criar a marca e os textos e construir o site até uma prévia privada, dentro do teto de custo.
        Nada é publicado, enviado, comprado ou conectado sem uma nova autorização sua.
      </p>
      <p className="text-xs text-muted md:col-span-2">
        Ao começar, você concorda com os <a className="underline hover:text-ink" href="/legal/termos" target="_blank">Termos de Uso</a> e
        a <a className="underline hover:text-ink" href="/legal/uso-aceitavel" target="_blank">Política de Uso Aceitável</a>, e declara ter lido
        a <a className="underline hover:text-ink" href="/legal/privacidade" target="_blank">Política de Privacidade</a>.
      </p>
    </section>
  );
}

function DiceIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3.5" y="3.5" width="17" height="17" rx="4" />
      <circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}
