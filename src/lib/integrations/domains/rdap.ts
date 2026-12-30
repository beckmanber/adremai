// Situação de registro de domínio via RDAP do registro (.com: Verisign).
// Resultado é sobre REGISTRO, não sobre disponibilidade comercial: preço,
// premium e compra exigem confirmação no registrador logo antes da compra autorizada.
export type DomainRegistrationStatus = "registrado" | "sem_registro_no_rdap" | "consulta_falhou";

export type DomainCheck = {
  domain: string;
  status: DomainRegistrationStatus;
  source: string;
  checkedAt: string;
  httpStatus?: number;
  note: string;
};

const RDAP_BASE: Record<string, string> = {
  com: "https://rdap.verisign.com/com/v1",
  net: "https://rdap.verisign.com/net/v1",
};

const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

export async function checkDomainRdap(domain: string, fetchImpl: typeof fetch = fetch): Promise<DomainCheck> {
  const d = domain.trim().toLowerCase();
  const parts = d.split(".");
  const tld = parts.at(-1) ?? "";
  const base = RDAP_BASE[tld];
  const checkedAt = new Date().toISOString();
  if (parts.length !== 2 || !LABEL.test(parts[0]) || !base) {
    return { domain: d, status: "consulta_falhou", source: "validação local", checkedAt, note: "domínio ou TLD não suportado por este adaptador" };
  }
  const source = `${base}/domain/${d}`;
  try {
    const res = await fetchImpl(source, { headers: { accept: "application/rdap+json" }, redirect: "error", signal: AbortSignal.timeout(10_000) });
    if (res.status === 200) return { domain: d, status: "registrado", source, checkedAt, httpStatus: 200, note: "registro existente no RDAP do registro" };
    if (res.status === 404) {
      return {
        domain: d, status: "sem_registro_no_rdap", source, checkedAt, httpStatus: 404,
        note: "nenhum registro encontrado nesta consulta; disponibilidade e preço precisam ser confirmados no registrador antes da compra",
      };
    }
    return { domain: d, status: "consulta_falhou", source, checkedAt, httpStatus: res.status, note: `resposta inesperada ${res.status}` };
  } catch (e) {
    return { domain: d, status: "consulta_falhou", source, checkedAt, note: `erro de rede: ${e instanceof Error ? e.message : String(e)}` };
  }
}
