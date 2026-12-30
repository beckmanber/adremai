"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui";

// Botões do painel de SEO. Cada clique é uma decisão registrada no servidor (rota de operador); nada aqui publica.

type Opcao = { decisao: string; rotulo: string; variante?: "primary" | "secondary" | "ghost" | "danger"; pedeTexto?: boolean };

export function Decisoes({ tipo, id, hash, opcoes }: { tipo: "pauta" | "acao"; id: string; hash?: string | null; opcoes: Opcao[] }) {
  const router = useRouter();
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [aberta, setAberta] = useState<Opcao | null>(null);

  async function enviar(o: Opcao) {
    if (o.pedeTexto && !aberta) return setAberta(o);
    if (o.pedeTexto && !texto.trim()) return setErro("Escreva o que precisa mudar.");
    setOcupado(true);
    setErro(null);
    const corpo = tipo === "pauta"
      ? { tipo, id, decisao: o.decisao, ...(texto.trim() ? { comentario: texto.trim() } : {}), ...(o.decisao === "aprovar_texto" && hash ? { hash } : {}) }
      : { tipo, id, decisao: o.decisao, ...(texto.trim() ? { nota: texto.trim() } : {}) };
    const res = await fetch("/api/operacao/seo", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
    setOcupado(false);
    if (res.status === 409) return setErro("O item mudou desde que a página abriu (texto novo ou outra decisão). Recarregue e confira.");
    if (!res.ok) return setErro("Não foi possível registrar. Tente de novo.");
    setAberta(null);
    setTexto("");
    router.refresh();
  }

  return (
    <div className="mt-2">
      <div className="flex flex-wrap gap-2">
        {opcoes.map((o) => (
          <Button key={o.decisao} type="button" variant={o.variante ?? "secondary"} disabled={ocupado} onClick={() => enviar(o)}
            className="min-h-9 px-3 text-xs">{aberta?.decisao === o.decisao ? "Enviar" : o.rotulo}</Button>
        ))}
      </div>
      {aberta && (
        <label className="mt-2 block text-xs">
          <span className="text-muted">{aberta.rotulo}: o que precisa mudar</span>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} maxLength={4000} rows={3}
            className="mt-1 w-full border border-line bg-paper-raised p-2 text-sm" />
        </label>
      )}
      {erro && <p role="alert" className="mt-1 text-xs text-danger">{erro}</p>}
    </div>
  );
}
