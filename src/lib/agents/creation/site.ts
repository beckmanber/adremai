import { BuildSpecSchema, COMPLIANCE_REQUIREMENTS, type BuildSpec } from "../../build/spec";
import { fontStack, sanitizeSvg, textOn } from "./brand";
import type { EstrategiaT } from "./contracts/estrategia";
import type { DesignV1 } from "../../design/contract";
import type { MarcaT } from "./contracts/marca";
import type { TextosT } from "./contracts/textos";
import { compact } from "../../text";

// Escopo do site T1 MONTADO PELO CÓDIGO a partir das entregas aceitas (D33): tese, identidade e
// textos viram o spec de construção, sem nova chamada de modelo. O que o T1 não faz vira lacuna
// visível no fluxo de construção (detectGaps), nunca uma promessa no site.

export type SiteInputs = { name: string; estrategia: EstrategiaT; marca: MarcaT; textos: TextosT; simulated: boolean; design?: DesignV1 };

const slugOf = (s: string) => compact(s).slice(0, 30) || "empresa";

type Field = BuildSpec["form"]["fields"][number];
const FIELDS: Record<TextosT["site"]["formulario"]["tipo"], Field[]> = {
  lista_de_espera: [
    { key: "nome", label: "Nome", type: "text", required: true, purpose: "saber com quem estamos falando" },
    { key: "email", label: "E-mail", type: "email", required: true, purpose: "avisar quando abrir e responder" },
    { key: "empresa", label: "Empresa", type: "text", required: false, purpose: "entender o perfil de quem se interessa" },
    { key: "interesse", label: "O que você espera resolver?", type: "textarea", required: false, purpose: "priorizar o que construir primeiro" },
  ],
  pedido_de_demonstracao: [
    { key: "nome", label: "Nome", type: "text", required: true, purpose: "saber com quem estamos falando" },
    { key: "email", label: "E-mail de trabalho", type: "email", required: true, purpose: "combinar a demonstração" },
    { key: "empresa", label: "Empresa", type: "text", required: true, purpose: "preparar a demonstração para o seu caso" },
    { key: "mensagem", label: "O que você quer ver?", type: "textarea", required: false, purpose: "preparar a demonstração para o seu caso" },
  ],
  contato: [
    { key: "nome", label: "Nome", type: "text", required: true, purpose: "saber com quem estamos falando" },
    { key: "email", label: "E-mail", type: "email", required: true, purpose: "responder à sua mensagem" },
    { key: "mensagem", label: "Mensagem", type: "textarea", required: true, purpose: "entender o que você precisa" },
  ],
};

export function composeSiteSpec(i: SiteInputs): { spec: BuildSpec; pending: string[] } {
  const role = (r: string) => i.marca.paleta.find((c) => c.papel === r)?.hex;
  const primary = role("primaria") ?? "#1d4ed8";
  const svg = sanitizeSvg(i.marca.simbolo.svg);
  const slug = slugOf(i.name);
  const tese = i.estrategia.tese;
  const t = i.textos.site;
  const faq = t.faq.map((f) => `${f.pergunta}\n${f.resposta}`).join("\n\n").slice(0, 3000);
  const pending = [
    "E-mail de contato do site: provisório até o e-mail da empresa ser criado.",
    ...(i.design ? [] : [`Fontes ${i.marca.tipografia.titulos} e ${i.marca.tipografia.texto} ainda não empacotadas no site: até lá, a fonte do sistema da mesma família.`]),
    "Identificação do titular (nome ou razão social, documento e endereço) a informar antes de publicar.",
  ];
  const spec: BuildSpec = {
    schemaVersion: 1, productType: "T1", jurisdiction: "BR", language: "pt-BR",
    summary: `${i.simulated ? "[Simulação] " : ""}Site de lançamento de ${i.name} com ${t.formulario.tipo.replaceAll("_", " ")} e painel do titular, montado das entregas aceitas.`.slice(0, 1200),
    business: {
      name: i.name.slice(0, 120), tagline: t.hero.subtitulo.slice(0, 200), description: `${tese.proposta_de_valor} ${tese.diferencial}`.slice(0, 2000),
      sector: tese.ideia.slice(0, 120), holderType: "desconhecido", contactEmail: `contato@${slug}.example`,
    },
    audience: { description: tese.publico_alvo.slice(0, 500), includesMinors: false },
    sensitiveData: false,
    requirements: [
      { id: "RF-01", title: "Apresentar a startup", description: "Página inicial com promessa, benefícios, seções e perguntas frequentes", capability: "paginas_publicas", essential: true },
      { id: "RF-02", title: "Captar interessados", description: `Formulário de ${t.formulario.tipo.replaceAll("_", " ")} com validação, antispam e aviso de finalidade`, capability: "formulario_pedidos", essential: true },
      { id: "RF-03", title: "Gerir contatos", description: "Painel com login, lista, detalhe e anotações", capability: "painel_titular", essential: true },
      { id: "RF-04", title: "Acompanhar contatos", description: "Estados novo, em conversa e concluído", capability: "workflow_status", essential: true },
      { id: "RF-05", title: "Exportar contatos", description: "CSV para o titular", capability: "exportacao", essential: false },
      ...COMPLIANCE_REQUIREMENTS,
    ],
    form: { title: t.formulario.titulo, intro: t.formulario.intro, submitLabel: t.formulario.botao, successMessage: t.formulario.sucesso, fields: FIELDS[t.formulario.tipo] },
    statuses: [{ key: "novo", label: "Novo" }, { key: "em_conversa", label: "Em conversa" }, { key: "concluido", label: "Concluído" }],
    pages: {
      hero: { title: t.hero.titulo, subtitle: t.hero.subtitulo, cta: t.hero.cta },
      sections: [...t.secoes.map((s) => ({ title: s.titulo, body: s.corpo })), ...(faq ? [{ title: "Perguntas frequentes", body: faq }] : [])].slice(0, 8),
      services: t.beneficios.map((b) => ({ name: b.nome, description: b.descricao })),
    },
    theme: { primary, primaryText: textOn(primary).color, background: role("fundo") ?? "#ffffff", text: role("texto") ?? "#111111", accent: role("destaque") ?? primary },
    ...(svg.ok ? { brand: { logoSvg: svg.svg, headingFont: fontStack(i.marca.tipografia.titulos), bodyFont: fontStack(i.marca.tipografia.texto) } } : {}),
    ...(i.design ? { design: i.design } : {}),
    privacy: { controller: `${i.name} (titular a identificar)`, contactEmail: `privacidade@${slug}.example`, dpo: null, retentionDays: 180 },
  };
  return { spec: BuildSpecSchema.parse(spec), pending };
}
