// Terminal de atividade (D38): o que o cofundador está fazendo, em linhas curtas no topo da tela,
// fora da conversa. Só texto real (mensagens de atividade do banco ou contagens do portfólio).

export type TerminalLine = { id: string; text: string };

/** Primeira frase, sem o aviso de simulação repetido (a simulação vira uma etiqueta). */
export function terminalText(body: string): { text: string; simulated: boolean } {
  const simulated = /^\[Simulação\]/.test(body) || /É uma simulação e não vale como entrega real\.?/.test(body);
  const text = body.replace(/^\[Simulação\]\s*/, "").replace(/\s*É uma simulação e não vale como entrega real\.?/, "").split("\n")[0].trim();
  return { text, simulated };
}

export function ActivityTerminal({ lines, busy = false, simulated = false, label = "Atividade do seu cofundador", ambient }: {
  lines: TerminalLine[]; busy?: boolean; simulated?: boolean; label?: string;
  /** Frase de espera (terminal-ambient.ts): explica a etapa, não é evento. Mais apagada e fora do anúncio ao leitor de tela. */
  ambient?: string;
}) {
  const shown = lines.slice(ambient ? -4 : -5);
  const rows = shown.length + (ambient ? 1 : 0);
  return (
    <section aria-label={label} className="relative bg-[#121310] text-[#f5f3e9]">
      <ol aria-live="polite" className="mx-auto min-h-[6.25rem] px-5 py-2.5 font-mono text-[13px] leading-[1.45]">
        {Array.from({ length: Math.max(0, 5 - rows) }, (_, i) => <li key={`pad-${i}`} aria-hidden className="text-[#6b655a]">&gt;</li>)}
        {shown.map((l, i) => (
          <li key={l.id} className="truncate">
            <span aria-hidden className="text-[#a5a499]">&gt; </span>{l.text}
            {busy && !ambient && i === shown.length - 1 && <span aria-hidden className="ml-1 inline-block h-[1em] w-[0.55em] translate-y-[2px] animate-pulse bg-[#f5f3e9]" />}
          </li>
        ))}
        {ambient && (
          <li aria-hidden className="truncate text-[#a5a499]">
            <span className="text-[#6b655a]">· </span>{ambient}
            {busy && <span className="ml-1 inline-block h-[1em] w-[0.55em] translate-y-[2px] animate-pulse bg-[#a5a499]" />}
          </li>
        )}
      </ol>
      {simulated && <p className="absolute top-2 right-4 font-mono text-[11px] tracking-wide text-[#c9a227] uppercase">simulação</p>}
    </section>
  );
}
