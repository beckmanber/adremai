import { createHash } from "node:crypto";
import { contrast, fontStack, sanitizeSvg, textOn } from "./brand";
import type { Angle } from "./contract";
import { DARK_ROLES, type MarcaReadT } from "./contracts/marca";

// Arquivos da marca gerados DO CONTEÚDO aceito (sem armazenamento próprio): símbolo SVG
// reescrito pelo analisador, cores e fontes em CSS e o guia em JSON. Funções puras.

export type BrandFile = { name: string; type: string; body: string };

export function brandFiles(m: MarcaReadT, companyName: string): BrandFile[] {
  const svg = sanitizeSvg(m.simbolo.svg);
  const vars = m.paleta.map((c) => `  --cor-${c.papel.replaceAll("_", "-")}: ${c.hex.toLowerCase()};`);
  const primary = m.paleta.find((c) => c.papel === "primaria")?.hex;
  const css = [
    `/* ${companyName}: tokens da identidade visual (gerado pelo Adremai) */`, ":root {", ...vars,
    ...(primary ? [`  --cor-texto-sobre-primaria: ${textOn(primary).color};`] : []),
    `  --fonte-titulo: ${fontStack(m.tipografia.titulos)};`, `  --fonte-texto: ${fontStack(m.tipografia.texto)};`,
    ...(m.forma ? [`  --raio: ${m.forma.raio_px}px;`] : []),
    ...(m.espacamento ? m.espacamento.passos.map((px, i) => `  --espaco-${i + 1}: ${px}px;`) : []), "}", "",
    // Tema escuro (0.3.0): as mesmas variáveis, trocadas quando o sistema do visitante pede o modo escuro.
    ...(m.tema_escuro ? ["@media (prefers-color-scheme: dark) {", "  :root {",
      ...DARK_ROLES.map((k) => `    --cor-${k}: ${m.tema_escuro![k].toLowerCase()};`),
      `    --cor-texto-sobre-primaria: ${textOn(m.tema_escuro.primaria).color};`, "  }", "}", ""] : []),
  ].join("\n");
  const text = m.paleta.find((c) => c.papel === "texto")?.hex;
  const bg = m.paleta.find((c) => c.papel === "fundo")?.hex;
  const guide = {
    marca: companyName, conceito: m.conceito, personalidade: m.personalidade,
    paleta: m.paleta.map((c) => ({ nome: c.nome, hex: c.hex.toLowerCase(), papel: c.papel, uso: c.uso })),
    contraste: { texto_sobre_fundo: text && bg ? contrast(text, bg) : null, texto_sobre_primaria: primary ? textOn(primary).ratio : null },
    tipografia: m.tipografia, simbolo: { descricao: m.simbolo.descricao, significado: m.simbolo.significado, arquivo: svg.ok ? "simbolo.svg" : null },
    como_usar: m.aplicacoes, o_que_evitar: m.restricoes,
    ...(m.como_aplicar ? { como_aplicar: m.como_aplicar } : {}),
    ...(m.tema_escuro ? { tema_escuro: m.tema_escuro, contraste_escuro: { texto_sobre_fundo: contrast(m.tema_escuro.texto, m.tema_escuro.fundo) } } : {}),
    ...(m.forma ? { forma: m.forma } : {}),
    ...(m.espacamento ? { espacamento: m.espacamento } : {}), ...(m.nunca ? { nunca: m.nunca } : {}),
  };
  const files: BrandFile[] = [
    { name: "tokens.css", type: "text/css; charset=utf-8", body: css },
    { name: "marca.json", type: "application/json; charset=utf-8", body: JSON.stringify(guide, null, 2) + "\n" },
  ];
  if (svg.ok) files.unshift({ name: "simbolo.svg", type: "image/svg+xml", body: svg.svg + "\n" });
  return files;
}

// --- Botão dado: ângulo sorteado pelo código (variedade entre empresas) -----------------------

const SETORES = [
  "finanças para pequenas empresas", "gestão de pessoas e RH", "jurídico e contratos", "logística e entregas", "construção civil",
  "agronegócio", "varejo e e-commerce", "educação profissional de adultos", "energia e sustentabilidade", "imobiliário",
  "ferramentas para desenvolvedores", "segurança da informação para PMEs", "atendimento ao cliente", "turismo e hospitalidade",
  "indústria e manutenção", "marketing e vendas B2B", "eventos e entretenimento", "contabilidade e impostos", "compras e suprimentos",
  "economia criativa e criadores de conteúdo",
];
const CLIENTES = ["pequenas e médias empresas", "profissionais autônomos e MEIs", "empresas de médio porte", "consumidores finais", "times de tecnologia"];
const MODELOS = ["assinatura (SaaS)", "cobrança por uso", "comissão por transação", "freemium com plano pago"];

/** Determinístico por empresa: o mesmo dado jogado na mesma empresa dá o mesmo ângulo. */
export function diceAngle(companyId: string): Angle {
  const h = createHash("sha256").update(`dado:${companyId}`).digest();
  return { setor: SETORES[h.readUInt16BE(0) % SETORES.length], cliente: CLIENTES[h.readUInt16BE(2) % CLIENTES.length], modelo: MODELOS[h.readUInt16BE(4) % MODELOS.length] };
}
