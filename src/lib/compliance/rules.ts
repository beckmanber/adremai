import { createHash } from "node:crypto";
import type { BuildSpec, Capability } from "../build/spec";

// Motor de regras de conformidade (PROJECT.md §22; docs/compliance/requisitos-por-jurisdicao.md).
// Cada regra cita fontes registradas em docs/compliance/fontes-e-pesquisas.md. Fonte NÃO
// VERIFICADA não sustenta requisito "atendido" (CMP-11). Não é parecer jurídico.

const RULES_VERSION = "br-2026-10-26";

const SOURCES = {
  L1: { title: "LGPD (Lei 13.709/2018, compilada)", url: "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709compilado.htm", status: "verificado" },
  L3: { title: "Marco Civil da Internet (Lei 12.965/2014)", url: "https://www.planalto.gov.br/ccivil_03/_ato2011-2014/2014/lei/l12965.htm", status: "verificado" },
  L5: { title: "CDC (Lei 8.078/1990, compilada)", url: "https://www.planalto.gov.br/ccivil_03/leis/l8078compilado.htm", status: "verificado" },
  L7: { title: "LBI art. 63 (Lei 13.146/2015)", url: "https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2015/lei/l13146.htm", status: "verificado" },
  L8: { title: "ECA Digital (Lei 15.211/2025)", url: "https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15211.htm", status: "verificado" },
  A2: { title: "ANPD: comunicação de incidente (Res. 15/2024)", url: "https://www.gov.br/anpd/pt-br/canais_atendimento/agente-de-tratamento/comunicado-de-incidente-de-seguranca-cis", status: "verificado" },
  A3: { title: "Guia ANPD de cookies (out/2022)", url: "https://www.gov.br/anpd/pt-br/centrais-de-conteudo/materiais-educativos-e-publicacoes/guia-orientativo-cookies-e-protecao-de-dados-pessoais.pdf", status: "verificado" },
  A4: { title: "Res. CD/ANPD 18/2024 e 2/2022 (encarregado; pequeno porte)", url: "https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd", status: "nao_verificado" },
  A5: { title: "Res. CD/ANPD 19/2024 (transferência internacional)", url: "https://www.gov.br/anpd/pt-br/acesso-a-informacao/institucional/atos-normativos/regulamentacoes_anpd", status: "parcial" },
} as const;
type SourceId = keyof typeof SOURCES;

export type Severity = "critica" | "alta" | "informativa";
export type ReqStatus = "controle_implementado" | "pendente_titular" | "pendente_profissional" | "bloqueio" | "nao_aplicavel";

export type Requirement = {
  id: string; title: string; sources: SourceId[]; severity: Severity; status: ReqStatus;
  control: string; verifiedBy: string[]; note?: string;
};
export type MatrixRow = Record<
  "categoria" | "campos" | "finalidade" | "base_legal" | "origem" | "controlador" | "operadores" | "compartilhamentos"
  | "transferencia_internacional" | "retencao" | "seguranca" | "direitos" | "riscos", string>;

export type Assessment = {
  rulesVersion: string; jurisdiction: string; requirements: Requirement[]; dataMatrix: MatrixRow[];
  documents: { id: string; title: string; status: "rascunho" }[];
  blockers: { id: string; reason: string }[];
  pending: { id: string; reason: string; owner: "titular" | "profissional"; ackRequired: boolean }[];
  hash: string;
};

// Afirmações que exigem dado do titular (CDC arts. 31 e 37; PROJECT.md §4.1 item 5).
const CLAIMS = /(\d+\s?%|R\$\s?\d|garantia|garantido|n[ºo°]\s?1\b|o melhor|os melhores|l[ií]der|certificad|depoimento|premiad|\d+\s?(anos|clientes|mil))/i;

export function contentClaims(spec: BuildSpec): string[] {
  const texts = [spec.business.tagline, spec.business.description, spec.pages.hero.title, spec.pages.hero.subtitle,
    ...spec.pages.sections.flatMap((s) => [s.title, s.body]), ...spec.pages.services.flatMap((s) => [s.name, s.description])];
  return texts.filter((t) => CLAIMS.test(t)).map((t) => t.slice(0, 120));
}

/**
 * @param gapCapabilities lacunas detectadas no pedido: público infantil, dados sensíveis e outra
 * jurisdição bloqueiam pela natureza do negócio, mesmo que o T1 não colete esses dados.
 */
export function assess(spec: BuildSpec, gapCapabilities: Capability[] = []): Omit<Assessment, "hash"> & { hash: string } {
  const reqs: Requirement[] = [];
  const add = (r: Requirement) => reqs.push(r);
  const gaps = new Set(gapCapabilities);
  const isBR = spec.jurisdiction === "BR" && !gaps.has("outra_jurisdicao");
  const holderCompany = spec.business.holderType === "PJ";
  const controller = spec.privacy.controller;

  if (!isBR) {
    add({ id: "JUR-OUTRA", title: `Jurisdição sem pesquisa jurídica (${spec.jurisdiction}${gaps.has("outra_jurisdicao") ? ", operação fora do Brasil indicada no pedido" : ""})`, sources: [], severity: "critica", status: "bloqueio",
      control: "Gate bloqueia até haver pesquisa registrada", verifiedBy: [] });
  }
  if (spec.sensitiveData || gaps.has("dados_sensiveis")) {
    add({ id: "LGPD-SENSIVEL", title: "Dados pessoais sensíveis fora do tipo T1", sources: ["L1"], severity: "critica", status: "bloqueio",
      control: "Recusa; exige base do art. 11, RIPD e avaliação profissional", verifiedBy: [] });
  }
  if (spec.audience.includesMinors || gaps.has("publico_infantil")) {
    add({ id: "ECA-DIGITAL", title: "Produto direcionado ou de acesso provável por crianças e adolescentes", sources: ["L8", "L1"], severity: "critica",
      status: "bloqueio", control: "Recusa no T1; avaliação profissional (Lei 15.211/2025, vigente desde 17/03/2026)", verifiedBy: [] });
  }

  add({ id: "LGPD-TRANSP", title: "Transparência: finalidade, controlador, contato, compartilhamentos e direitos", sources: ["L1"], severity: "critica",
    status: "controle_implementado", control: "Política gerada da matriz; aviso de finalidade no formulário", verifiedBy: ["C-PRIVACY-MATRIX", "C-PURPOSE"] });
  add({ id: "LGPD-BASE", title: "Base legal registrada por finalidade", sources: ["L1"], severity: "critica", status: "controle_implementado",
    control: "Matriz exige base em cada linha; o app recusa matriz incompleta", verifiedBy: ["config:validateMatrix"],
    note: "Bases propostas pelo Adremai; o controlador confirma" });
  add({ id: "LGPD-MINIM", title: "Minimização: só os campos necessários", sources: ["L1", "L3"], severity: "alta", status: "controle_implementado",
    control: `Formulário com ${spec.form.fields.length} campo(s), cada um com finalidade declarada`, verifiedBy: ["spec:FieldSchema.purpose"] });
  add({ id: "LGPD-DIREITOS", title: "Canal de direitos do titular com eliminação efetiva", sources: ["L1"], severity: "critica", status: "controle_implementado",
    control: "Página Seus dados + painel de atendimento", verifiedBy: ["C-RIGHTS-DELETE"] });
  add({ id: "LGPD-RETENCAO", title: `Retenção de ${spec.privacy.retentionDays} dias com expurgo automático`, sources: ["L1", "L3"], severity: "alta",
    status: "controle_implementado", control: "Expurgo horário e na inicialização", verifiedBy: ["test:expurgo"] });
  add({ id: "LGPD-SEG", title: "Segurança: cabeçalhos, CSRF, origem, limite de taxa, senha scrypt, sessão segura", sources: ["L1"], severity: "critica",
    status: "controle_implementado", control: "Runtime T1", verifiedBy: ["C-HEADERS", "C-CSRF", "C-ORIGIN", "C-RATE-LIMIT", "F-ADMIN-AUTH"] });
  add({ id: "A11Y-LBI", title: "Acessibilidade conforme boas práticas internacionais; símbolo em destaque", sources: ["L7"], severity: "alta",
    status: "controle_implementado", control: "HTML semântico, rótulos, contraste ≥ 4,5:1 validado, página e link de acessibilidade",
    verifiedBy: ["C-LANG", "C-SKIP", "C-A11Y-LINK", "F-FORM"], note: "Auditoria WCAG completa e inspeção visual ainda manuais" });
  add({ id: "COOKIES", title: "Somente cookie estritamente necessário (sessão do painel)", sources: ["A3"], severity: "critica", status: "controle_implementado",
    control: "Sem analytics no T1; política de cookies declara o cookie de sessão; páginas públicas não definem cookies", verifiedBy: ["C-NO-COOKIES"] });
  add({ id: "MCI-REGISTROS", title: holderCompany ? "Registros de acesso guardados por 6 meses (titular PJ)" : "Registros de acesso: titular não declarado como PJ",
    sources: ["L3"], severity: "alta", status: holderCompany ? "controle_implementado" : "pendente_titular",
    control: holderCompany ? "Registro sem query string, retenção de 183 dias" : "Retenção de 30 dias até o titular confirmar a natureza jurídica",
    verifiedBy: ["test:registro-acesso"] });
  add({ id: "LGPD-ENCARREGADO", title: "Encarregado ou dispensa fundamentada", sources: ["L1", "A4"], severity: "alta",
    status: spec.privacy.dpo ? "controle_implementado" : "pendente_titular",
    control: spec.privacy.dpo ? "Encarregado publicado na política" : "Canal de privacidade publicado; indicação de encarregado pendente",
    verifiedBy: ["C-PRIVACY-CONTACT"], note: "Regras de dispensa (Res. 2/2022 e 18/2024) não verificadas" });
  add({ id: "LGPD-INTL", title: "Transferência internacional (prévia na E2B, EUA; hospedagem a definir)", sources: ["L1", "A5"], severity: "alta",
    status: "pendente_profissional", control: "Registrada na matriz; base do art. 33 a definir", verifiedBy: [] });
  add({ id: "LGPD-INCIDENTE", title: "Procedimento de incidente (3 dias úteis) com responsável", sources: ["A2", "L1"], severity: "alta", status: "pendente_titular",
    control: "INCIDENTES.md no pacote; responsável a indicar", verifiedBy: [] });
  const claims = contentClaims(spec);
  add({ id: "CDC-INFO", title: "Textos sem promessas ou provas não comprovadas", sources: ["L5"], severity: "alta",
    status: claims.length ? "pendente_titular" : "controle_implementado",
    control: claims.length ? `Confirmar veracidade de: ${claims.join(" | ")}` : "Nenhuma afirmação de preço, garantia, ranking ou depoimento", verifiedBy: ["contentClaims"] });
  add({ id: "JUR-REVISAO", title: "Documentos jurídicos são rascunhos até revisão profissional", sources: [], severity: "alta", status: "pendente_profissional",
    control: "Aviso de rascunho em todas as páginas jurídicas", verifiedBy: ["C-LEGAL-DRAFT"] });
  add({ id: "IA-TRANSP", title: "Origem do conteúdo gerado registrada (PL 2338/2023 não é lei)", sources: [], severity: "informativa",
    status: "controle_implementado", control: "Spec e build registram modelo e simulação", verifiedBy: [] });

  // Fonte não verificada não sustenta "atendido" (CMP-11).
  for (const r of reqs) {
    if (r.status === "controle_implementado" && r.sources.some((s) => SOURCES[s].status === "nao_verificado")) {
      r.note = `${r.note ? `${r.note}. ` : ""}Fonte não verificada: requisito tratado como pendente`;
      r.status = "pendente_titular";
    }
  }

  const personal = spec.form.fields.map((f) => f.label.toLowerCase()).join(", ");
  const opsPreview = "E2B (execução da prévia, EUA)";
  const opsProd = "Hospedagem de produção a definir";
  const matrix: MatrixRow[] = [
    { categoria: "Contato do solicitante", campos: personal, finalidade: spec.form.fields.map((f) => `${f.label}: ${f.purpose}`).join("; "),
      base_legal: "Procedimentos preliminares de contrato a pedido do titular (LGPD art. 7, V), a confirmar pelo controlador",
      origem: "Informado pelo titular no formulário", controlador: controller, operadores: `${opsPreview}; ${opsProd}`,
      compartilhamentos: "Nenhum", transferencia_internacional: "Sim (EUA, na prévia): base do art. 33 pendente de avaliação",
      retencao: `${spec.privacy.retentionDays} dias após o último atendimento`, seguranca: "HTTPS em produção, acesso ao painel com senha (scrypt), CSRF, limite de taxa",
      direitos: "Página Seus dados e atendimento pelo painel", riscos: "Envio de dado sensível em texto livre: aviso nos termos e minimização" },
    { categoria: "Registros de acesso", campos: "IP, data e hora, método e rota (sem parâmetros)", finalidade: holderCompany
      ? "Cumprir o Marco Civil (art. 15) e manter a segurança" : "Segurança do site",
      base_legal: holderCompany ? "Cumprimento de obrigação legal (LGPD art. 7, II)" : "Legítimo interesse em segurança (LGPD art. 7, IX), a confirmar",
      origem: "Gerado pelo servidor", controlador: controller, operadores: `${opsPreview}; ${opsProd}`, compartilhamentos: "Somente por ordem judicial",
      transferencia_internacional: "Sim (EUA, na prévia): pendente", retencao: holderCompany ? "6 meses" : "30 dias",
      seguranca: "Sigilo e acesso restrito", direitos: "Página Seus dados", riscos: "Retenção excessiva: expurgo automático" },
    { categoria: "Pedidos de direitos do titular", campos: "tipo do pedido, e-mail, detalhes", finalidade: "Atender e comprovar o atendimento (LGPD art. 18)",
      base_legal: "Cumprimento de obrigação legal (LGPD art. 7, II)", origem: "Informado pelo titular", controlador: controller,
      operadores: `${opsPreview}; ${opsProd}`, compartilhamentos: "Nenhum", transferencia_internacional: "Sim (EUA, na prévia): pendente",
      retencao: "Enquanto necessário para comprovar o atendimento (prazo a validar)", seguranca: "Acesso restrito ao painel",
      direitos: "Página Seus dados", riscos: "Guarda além do necessário: prazo a validar com profissional" },
    { categoria: "Credenciais do painel do titular", campos: "e-mail e senha (hash scrypt)", finalidade: "Acesso do titular ao painel",
      base_legal: "Execução de contrato (LGPD art. 7, V)", origem: "Informado pelo titular da empresa", controlador: controller,
      operadores: `${opsPreview}; ${opsProd}`, compartilhamentos: "Nenhum", transferencia_internacional: "Sim (EUA, na prévia): pendente",
      retencao: "Enquanto o acesso existir", seguranca: "Hash scrypt, sessão HttpOnly e SameSite=Strict", direitos: "Pelo titular da empresa", riscos: "Senha fraca: mínimo de 10 caracteres" },
  ];

  const blockers = reqs.filter((r) => r.status === "bloqueio").map((r) => ({ id: r.id, reason: r.title }));
  const pending = reqs.filter((r) => r.status === "pendente_titular" || r.status === "pendente_profissional").map((r) => ({
    id: r.id, reason: `${r.title}${r.note ? ` (${r.note})` : ""}`, owner: r.status === "pendente_profissional" ? "profissional" as const : "titular" as const,
    ackRequired: true,
  }));
  const documents = [
    { id: "politica-privacidade", title: "Política de privacidade", status: "rascunho" as const },
    { id: "politica-cookies", title: "Política de cookies", status: "rascunho" as const },
    { id: "termos-uso", title: "Termos de uso", status: "rascunho" as const },
    { id: "acessibilidade", title: "Declaração de acessibilidade", status: "rascunho" as const },
    { id: "procedimento-incidentes", title: "Procedimento de incidente", status: "rascunho" as const },
  ];
  const body = { rulesVersion: RULES_VERSION, jurisdiction: spec.jurisdiction, requirements: reqs, dataMatrix: matrix, documents, blockers, pending };
  return { ...body, hash: createHash("sha256").update(JSON.stringify(body)).digest("hex") };
}
