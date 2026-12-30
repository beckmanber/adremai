"use client";

import { useCallback, useEffect, useState } from "react";
import type { DomainDns, SiteDomain } from "@/lib/app/site-domain";
import { Button } from "../ui";
import { api } from "./api";
import { DomainGuide } from "./domain-guide";
import { Overlay } from "./overlay";

// Endereço do site (redesign de 25/11/2026). Tudo que muda passa pelo servidor (/domain), que confere titular,
// plano e hospedagem. O endereço principal só muda quando a hospedagem confirma propriedade, DNS e HTTPS.

function CopyValue({ value, label }: { value: string; label: string }) {
  const [feedback, setFeedback] = useState("");
  async function copy() {
    try { await navigator.clipboard.writeText(value); setFeedback("Copiado"); }
    catch { setFeedback("Selecione o texto para copiar"); }
  }
  return <div className="dns-value"><code>{value}</code><button type="button" aria-label={`Copiar ${label}: ${value}`} onClick={copy}>{feedback || "Copiar"}</button></div>;
}

function DnsInstructions({ dns }: { dns: DomainDns }) {
  return <section aria-label="Configurar DNS" className="dns-instructions">
    <h3>Configure o DNS no seu provedor</h3>
    <p>Abra o painel que gerencia o DNS de <b>{dns.zone}</b>. Em Registros DNS, crie cada registro abaixo. O nome é relativo à zona: se o painel pedir o nome completo, acrescente {dns.zone} ao nome (ou use {dns.zone} no lugar de @). Não apague registros de e-mail nem outros que já existam.</p>
    {dns.mode === "teste" && <p className="dns-demo">Valores de teste: esta hospedagem de teste não publica nada. Na integração definitiva, aparecem aqui os registros que a hospedagem pedir para este endereço.</p>}
    {dns.records.map((record) => <section className="dns-record" key={record.type + record.name}>
      <header><b>{record.type}</b> {record.purpose}</header><dl>
        <dt>Nome / host</dt><dd><CopyValue label="nome" value={record.name} /></dd>
        <dt>Valor / destino</dt><dd><CopyValue label="valor" value={record.value} /></dd>
        <dt>TTL</dt><dd>{record.ttl}</dd></dl></section>)}
    <p>Depois de salvar no provedor, volte aqui e clique em Verificar DNS. A mudança pode levar de alguns minutos a algumas horas para aparecer.</p>
  </section>;
}

function Checks({ s }: { s: NonNullable<SiteDomain["pendingStatus"]> }) {
  const item = (ok: boolean, label: string) => <li><span aria-hidden>{ok ? "✓" : "…"}</span> {label}: {ok ? "confirmado" : "pendente"}</li>;
  return <ul className="domain-checks" aria-label="Verificação do domínio">
    {item(s.ownership, "Propriedade")}{item(s.dns, "Apontamento DNS")}{item(s.tls, "Certificado HTTPS")}
  </ul>;
}

export function DomainPanel({ companyId, owner, published = false }: { companyId: string; owner: boolean; published?: boolean }) {
  const path = `/api/companies/${companyId}/domain`;
  const [domain, setDomain] = useState<SiteDomain | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [host, setHost] = useState("");
  const [zone, setZone] = useState("");
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [remove, setRemove] = useState(false);
  const load = useCallback(async () => {
    const r = await api<SiteDomain>(path);
    if (r.ok) { setDomain(r.data); setError(""); } else setError(r.message);
  }, [path]);
  useEffect(() => {
    let live = true;
    void api<SiteDomain>(path).then((r) => { if (!live) return; if (r.ok) { setDomain(r.data); setError(""); } else setError(r.message); });
    return () => { live = false; };
  }, [path]);
  async function change(action: string) {
    if (!domain || busy) return;
    setBusy(true);
    const r = await api<SiteDomain>(path, action === "add" ? { action, host, zone, revision: domain.revision } : { action, revision: domain.revision }, "PATCH");
    if (r.ok) { setDomain(r.data); setChecked(action === "check" && !!r.data.pending); setHost(""); setZone(""); setRemove(false); setError(""); }
    else { if (r.status === 409) await load(); setError(r.message); }
    setBusy(false);
  }
  const address = domain?.active ?? domain?.standard;
  const title = domain?.active || domain?.pending ? "Gerenciar domínio" : "Adicionar domínio próprio";
  const kind = !domain ? "" : domain.active ? "Domínio próprio" : domain.standard
    ? `Subdomínio Adremai · ${published ? "no ar" : domain.baseConfigured ? "reservado; entra no ar quando o site for publicado" : "reservado; o domínio dos sites ainda não está no ar"}` : "";
  const ps = domain?.pendingStatus;
  return <section className="site-domain" aria-label="Endereço do site">
    <div className="domain-row"><div><small>Endereço do site</small>
      <strong>{!domain ? (error ? "Indisponível" : "Carregando…") : address ?? "Reservado quando o nome da empresa estiver definido"}</strong>
      {kind && <small>{kind}</small>}</div>
      {domain?.standard && owner && <Button variant="secondary" onClick={() => { setRemove(false); setChecked(false); setHost(""); setZone(""); setError(""); setOpen(true); void load(); }}>{title}</Button>}
    </div>
    <DomainGuide />
    {domain?.pending && <p role="status">Aguardando verificação de {domain.pending}. O endereço atual continua valendo.</p>}
    {domain && domain.removing.length > 0 && <p role="status">Desconectando {domain.removing.join(", ")} na hospedagem. O nome fica reservado até a confirmação.</p>}
    {error && !open && <p role="alert">{error} <button type="button" onClick={load}>Tentar novamente</button></p>}
    {open && domain && <Overlay title={title} variant="modal" onClose={() => { if (!busy) setOpen(false); }}>
      <div className="domain-form"><div><small>Endereço atual</small><strong>{address}</strong></div>
        <DomainGuide />
        {!domain.paid ? <p>Seu plano inclui {domain.standard}. Domínio próprio está disponível nos planos pagos.</p>
          : !domain.available && !domain.pending ? <p>A conexão de domínio próprio ainda não está disponível: a hospedagem dos sites está em integração. Seu site continua em {domain.standard}.</p>
          : null}
        {domain.pending ? <><div><small>Aguardando verificação</small><strong>{domain.pending}</strong></div>
          {ps && !ps.registered && <p role="alert">A hospedagem ainda não confirmou o registro deste domínio. Cancele a conexão e adicione de novo.</p>}
          {ps?.registered && <Checks s={ps} />}
          {ps?.error && <p role="alert">{ps.error}</p>}
          {domain.dns && <DnsInstructions dns={domain.dns} />}
          {checked && <p role="status">Ainda falta {[!ps?.ownership && "a propriedade", !ps?.dns && "o apontamento", !ps?.tls && "o certificado"].filter(Boolean).join(", ")}. Confira os registros no provedor e verifique de novo mais tarde.</p>}
          <div className="dns-actions">
            {ps?.registered && <Button disabled={busy || !domain.available} onClick={() => change("check")}>{busy ? "Aguarde…" : "Verificar DNS"}</Button>}
            {domain.dns?.mode === "teste" && <Button variant="secondary" disabled={busy} onClick={() => change("simulate")}>Simular conexão confirmada (teste)</Button>}
            <Button variant="secondary" disabled={busy} onClick={() => change("cancel")}>Cancelar conexão</Button>
          </div>
        </> : domain.paid && domain.available && <form onSubmit={(e) => { e.preventDefault(); void change("add"); }}>
          <label htmlFor="custom-host">{domain.active ? "Novo domínio" : "Seu domínio"}</label>
          <input id="custom-host" autoCapitalize="none" autoComplete="off" spellCheck={false} required maxLength={253} value={host} onChange={(e) => setHost(e.target.value)} placeholder="www.suaempresa.com.br" />
          <label htmlFor="dns-zone">Zona DNS no provedor</label>
          <input id="dns-zone" autoCapitalize="none" autoComplete="off" spellCheck={false} maxLength={253} value={zone} onChange={(e) => setZone(e.target.value)} placeholder={host.trim().replace(/^www\./i, "") || "suaempresa.com.br"} />
          <small>Use o nome da zona que aparece no painel do provedor. Para loja.suaempresa.com.br, por exemplo, a zona costuma ser suaempresa.com.br.</small>
          <p>O endereço atual continua no ar até a confirmação do novo domínio.</p>
          <Button disabled={busy || !host.trim()}>{busy ? "Aguarde…" : "Ver registros DNS"}</Button>
        </form>}
        {domain.active && !domain.pending && <div>{remove
          ? <><p>Remover {domain.active} e voltar para {domain.standard}?</p><Button variant="danger" disabled={busy} onClick={() => change("remove")}>Confirmar remoção</Button> <Button variant="secondary" onClick={() => setRemove(false)}>Cancelar</Button></>
          : <Button variant="secondary" onClick={() => setRemove(true)}>Remover domínio próprio</Button>}</div>}
        {error && <p role="alert">{error}</p>}
      </div>
    </Overlay>}
  </section>;
}
