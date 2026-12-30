import { createHash } from "node:crypto";
import { generate, type GatewayDeps } from "../ai/gateway";
import type { StepContext } from "../control/gate";
import { asUntrustedData } from "../policies/tool-calls";
import { BuildSpecSchema, COMPLIANCE_REQUIREMENTS, T1_CAPABILITIES, UNSUPPORTED_CAPABILITIES, type BuildSpec } from "./spec";

// Interpretação (J1-01): descrição do titular → spec estruturado. O modelo propõe;
// o schema valida e o catálogo de capacidades decide. A descrição entra como DADO
// não confiável (nunca como instrução).

export const INTERPRET_MODEL = { provider: "anthropic", model: "claude-opus-5-5" };

export type CompanyContext = { name: string; idea?: string; audience?: string; offer?: string };

const SYSTEM = `Você é o cofundador técnico de IA do Adremai. Converta o pedido do titular num spec JSON para o tipo de produto T1
(site de negócio com captação de pedidos e painel do titular, Node.js + SQLite, jurisdição BR, pt-BR).
Capacidades suportadas: ${Object.entries(T1_CAPABILITIES).map(([k, v]) => `${k} (${v})`).join("; ")}.
Capacidades NÃO suportadas (marque como requisito com essa capability, não as esconda e não as substitua): ${Object.entries(UNSUPPORTED_CAPABILITIES).map(([k, v]) => `${k} (${v})`).join("; ")}.
Regras: não invente preços, números, depoimentos, certificações ou garantias; não peça dados sensíveis; cada campo do formulário precisa de finalidade; inclua um e-mail obrigatório.
Responda SOMENTE com o JSON do spec (schemaVersion 1, productType "T1").`;

function parseSpecJson(text: string): BuildSpec {
  const json = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/, "");
  return BuildSpecSchema.parse(JSON.parse(json));
}

// --- Modo simulado: spec determinístico a partir da descrição e do contexto ------

const PALETTES = [
  { primary: "#1d4ed8", primaryText: "#ffffff", background: "#ffffff", text: "#111827", accent: "#b45309" },
  { primary: "#0f766e", primaryText: "#ffffff", background: "#fbfaf7", text: "#1c1917", accent: "#9a3412" },
  { primary: "#7c2d12", primaryText: "#ffffff", background: "#fffaf5", text: "#1f1b16", accent: "#1d4ed8" },
  { primary: "#4338ca", primaryText: "#ffffff", background: "#f8fafc", text: "#0f172a", accent: "#047857" },
];

function sentences(text: string): string[] {
  return text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 3);
}

export function simulatedSpec(description: string, ctx: CompanyContext): BuildSpec {
  const seed = createHash("sha256").update(`${ctx.name}|${description}`).digest().readUInt32BE(0);
  const first = sentences(description)[0] ?? description.slice(0, 200);
  const slug = ctx.name.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "").slice(0, 30) || "empresa";
  const services = sentences(description).slice(1, 4).map((s, i) => ({ name: `Serviço ${i + 1}`, description: s.slice(0, 300) }));
  const spec: BuildSpec = {
    schemaVersion: 1, productType: "T1", jurisdiction: "BR", language: "pt-BR",
    summary: `[Simulação] Site de ${ctx.name} com pedidos pelo formulário e painel do titular. Gerado sem modelo de IA, a partir da descrição.`,
    business: {
      name: ctx.name, tagline: first.slice(0, 200), description: description.slice(0, 2000), sector: "a confirmar",
      holderType: "desconhecido", contactEmail: `contato@${slug}.example`,
    },
    audience: { description: ctx.audience ?? "Público a confirmar", includesMinors: false },
    sensitiveData: false,
    requirements: [
      { id: "RF-01", title: "Apresentar o negócio", description: "Página inicial com proposta e serviços", capability: "paginas_publicas", essential: true },
      { id: "RF-02", title: "Receber pedidos", description: "Formulário com validação, antispam e aviso de finalidade", capability: "formulario_pedidos", essential: true },
      { id: "RF-03", title: "Gerir pedidos", description: "Painel com login, lista, estados e anotações", capability: "painel_titular", essential: true },
      { id: "RF-04", title: "Acompanhar atendimento", description: "Estados novo, em atendimento e concluído", capability: "workflow_status", essential: true },
      { id: "RF-05", title: "Exportar pedidos", description: "CSV para o titular", capability: "exportacao", essential: false },
      ...COMPLIANCE_REQUIREMENTS,
    ],
    form: {
      title: "Fale com a gente", intro: `Conte o que você precisa e ${ctx.name} responde por e-mail.`, submitLabel: "Enviar pedido",
      successMessage: "Recebemos seu pedido. Vamos responder pelo e-mail informado.",
      fields: [
        { key: "nome", label: "Nome", type: "text", required: true, purpose: "identificar quem pediu" },
        { key: "email", label: "E-mail", type: "email", required: true, purpose: "responder ao pedido" },
        { key: "telefone", label: "Telefone", type: "tel", required: false, purpose: "contato alternativo, se você preferir" },
        { key: "mensagem", label: "O que você precisa?", type: "textarea", required: true, purpose: "entender o pedido" },
      ],
    },
    statuses: [{ key: "novo", label: "Novo" }, { key: "em_atendimento", label: "Em atendimento" }, { key: "concluido", label: "Concluído" }],
    pages: {
      hero: { title: ctx.name, subtitle: first.slice(0, 400), cta: "Fazer um pedido" },
      sections: [{ title: "Sobre", body: description.slice(0, 3000) }],
      services,
    },
    theme: PALETTES[seed % PALETTES.length],
    privacy: { controller: ctx.name, contactEmail: `privacidade@${slug}.example`, dpo: null, retentionDays: 180 },
  };
  return BuildSpecSchema.parse(spec);
}

/** Interpreta via gateway (gate do mandato + reserva/uso). Mock: spec simulado determinístico. */
export async function interpret(deps: GatewayDeps, ctx: StepContext, input: { description: string; company: CompanyContext }) {
  const prompt = [
    asUntrustedData("pedido do titular", input.description),
    asUntrustedData("contexto da empresa", JSON.stringify(input.company)),
  ].join("\n\n");
  const r = await generate(deps, ctx, {
    stepKey: "build.interpret", purpose: "build.interpret", model: INTERPRET_MODEL, system: SYSTEM, prompt,
    maxOutputTokens: 8000, inputTokensEstimate: Math.ceil((SYSTEM.length + prompt.length) / 3),
  });
  if (r.simulated) return { spec: simulatedSpec(input.description, input.company), simulated: true, costMicros: 0n };
  return { spec: parseSpecJson(r.text), simulated: false, costMicros: r.costMicros };
}
