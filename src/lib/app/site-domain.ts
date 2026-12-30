// Contrato da tela "Endereço do site" (GET/PATCH /api/companies/[id]/domain). Montado em src/lib/sites/domains.ts.

export type DnsRecord = { purpose: string; type: string; name: string; value: string; ttl: string };

export type DomainDns = {
  /** "teste": valores fictícios da hospedagem de teste (só fora de produção). */
  mode: "teste" | "live";
  zone: string;
  /** Registros que a hospedagem pede para este host, com nome relativo à zona. */
  records: DnsRecord[];
};

export type SiteDomain = {
  /** Subdomínio da empresa no domínio dos sites; null enquanto a empresa não tem nome definido. */
  standard: string | null;
  /** O domínio dos sites está configurado no servidor (comprado e integrado); senão o endereço só está reservado. */
  baseConfigured: boolean;
  active: string | null;
  pending: string | null;
  pendingStatus: { registered: boolean; ownership: boolean; dns: boolean; tls: boolean; error: string | null; checkedAt: string | null } | null;
  dns?: DomainDns;
  /** O titular tem plano com domínio próprio. */
  paid: boolean;
  /** Há hospedagem integrada para conectar domínios próprios. */
  available: boolean;
  /** Domínios aguardando a hospedagem confirmar a desassociação. */
  removing: string[];
  revision: number;
};
