// Carrega e valida a configuração gerada pela Adremai. Conteúdo vindo de modelos é
// sempre tratado como texto (escapado na renderização), nunca como HTML ou código.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { loadDesign } from "./design.mjs";

const HEX = /^#[0-9a-fA-F]{6}$/;
const FIELD_TYPES = new Set(["text", "email", "tel", "textarea", "select", "date"]);
const KEY = /^[a-z][a-z0-9_]{0,39}$/;

function fail(msg) {
  throw new Error(`config inválida: ${msg}`);
}
const str = (v, path, max = 2000, optional = false) => {
  if (v == null && optional) return null;
  if (typeof v !== "string" || !v.trim() || v.length > max) fail(`${path} deve ser texto (1–${max})`);
  return v;
};

// Contraste WCAG (acessibilidade, LBI art. 63): texto sobre fundo precisa de 4,5:1.
export function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

export function validateConfig(c) {
  if (c?.schemaVersion !== 1) fail("schemaVersion deve ser 1");
  const b = c.business ?? fail("business ausente");
  str(b.name, "business.name", 120);
  str(b.tagline, "business.tagline", 200);
  str(b.description, "business.description", 2000);
  str(b.contactEmail, "business.contactEmail", 200);
  if (!["PJ", "PF", "desconhecido"].includes(b.holderType)) fail("business.holderType inválido");
  for (const k of ["legalName", "document", "address"]) str(b[k], `business.${k}`, 300, true);

  // Marca (opcional): símbolo SVG já validado e reescrito pelo Adremai; aqui, defesa em profundidade.
  if (c.brand != null) {
    const br = c.brand;
    if (br.logoSvg != null) {
      str(br.logoSvg, "brand.logoSvg", 12000);
      if (!/^<svg[\s>]/.test(br.logoSvg) || !/<\/svg>$|\/>$/.test(br.logoSvg) || /<(script|style|image|foreignObject|use|a)\b|\son\w+=|href|javascript:|url\((?!#)/i.test(br.logoSvg)) {
        fail("brand.logoSvg não permitido");
      }
    }
    for (const k of ["headingFont", "bodyFont"]) {
      if (br[k] != null && (typeof br[k] !== "string" || !/^[\w\s",.-]{1,120}$/.test(br[k]))) fail(`brand.${k} inválido`);
    }
  }

  const p = c.pages ?? fail("pages ausente");
  str(p.hero?.title, "pages.hero.title", 160);
  str(p.hero?.subtitle, "pages.hero.subtitle", 400);
  str(p.hero?.cta, "pages.hero.cta", 60);
  if (!Array.isArray(p.sections) || p.sections.length > 8) fail("pages.sections inválido");
  p.sections.forEach((s, i) => { str(s.title, `pages.sections[${i}].title`, 120); str(s.body, `pages.sections[${i}].body`, 3000); });
  if (!Array.isArray(p.services) || p.services.length > 12) fail("pages.services inválido");
  p.services.forEach((s, i) => { str(s.name, `pages.services[${i}].name`, 120); str(s.description, `pages.services[${i}].description`, 800); });

  const f = c.form ?? fail("form ausente");
  for (const k of ["title", "intro", "purposeNotice", "submitLabel", "successMessage"]) str(f[k], `form.${k}`, 1000);
  if (!Array.isArray(f.fields) || f.fields.length < 1 || f.fields.length > 12) fail("form.fields deve ter 1–12 campos");
  const keys = new Set();
  f.fields.forEach((x, i) => {
    if (!KEY.test(x.key) || keys.has(x.key)) fail(`form.fields[${i}].key inválida ou repetida`);
    keys.add(x.key);
    if (["website", "csrf"].includes(x.key)) fail(`form.fields[${i}].key reservada`);
    str(x.label, `form.fields[${i}].label`, 120);
    if (!FIELD_TYPES.has(x.type)) fail(`form.fields[${i}].type inválido`);
    if (typeof x.required !== "boolean") fail(`form.fields[${i}].required deve ser booleano`);
    if (x.type === "select" && (!Array.isArray(x.options) || x.options.length < 1)) fail(`form.fields[${i}].options obrigatório`);
  });
  if (!f.fields.some((x) => x.type === "email" && x.required)) fail("form precisa de um e-mail obrigatório para responder e atender direitos");

  if (!Array.isArray(c.statuses) || c.statuses.length < 2) fail("statuses deve ter ao menos 2 estados");
  c.statuses.forEach((s, i) => { if (!KEY.test(s.key)) fail(`statuses[${i}].key inválida`); str(s.label, `statuses[${i}].label`, 60); });

  const t = c.theme ?? fail("theme ausente");
  for (const k of ["primary", "primaryText", "background", "text", "accent"]) if (!HEX.test(t[k] ?? "")) fail(`theme.${k} deve ser #rrggbb`);
  if (contrast(t.text, t.background) < 4.5) fail("theme: contraste texto/fundo abaixo de 4,5:1");
  if (contrast(t.primaryText, t.primary) < 4.5) fail("theme: contraste do botão abaixo de 4,5:1");

  const pr = c.privacy ?? fail("privacy ausente");
  str(pr.controller, "privacy.controller", 300);
  str(pr.contactEmail, "privacy.contactEmail", 200);
  if (!Number.isInteger(pr.retentionDays) || pr.retentionDays < 1 || pr.retentionDays > 3650) fail("privacy.retentionDays inválido");
  if (pr.accessLogRetentionDays != null && (!Number.isInteger(pr.accessLogRetentionDays) || pr.accessLogRetentionDays < 1)) fail("privacy.accessLogRetentionDays inválido");

  const an = c.analytics ?? fail("analytics ausente");
  if (typeof an.enabled !== "boolean") fail("analytics.enabled deve ser booleano");
  if (an.enabled && !/^https:\/\/[a-z0-9.-]+\/[\w./-]*$/i.test(an.scriptUrl ?? "")) fail("analytics.scriptUrl deve ser https");
  str(c.legalDraftNotice, "legalDraftNotice", 600);
  return c;
}

export function validateMatrix(rows) {
  if (!Array.isArray(rows) || rows.length === 0) fail("matriz de dados vazia");
  const required = ["categoria", "campos", "finalidade", "base_legal", "origem", "controlador", "operadores", "compartilhamentos",
    "transferencia_internacional", "retencao", "seguranca", "direitos", "riscos"];
  rows.forEach((r, i) => required.forEach((k) => { if (r[k] == null || r[k] === "") fail(`matriz[${i}].${k} ausente`); }));
  return rows;
}

export function loadConfig(dir) {
  const read = (f) => JSON.parse(readFileSync(join(dir, "config", f), "utf8"));
  const site = validateConfig(read("site.json"));
  // Design próprio (opcional): validado de novo aqui; inválido derruba a inicialização (nunca renderiza sem validar).
  const designPath = join(dir, "config", "design.json");
  const design = existsSync(designPath)
    ? loadDesign(read("design.json"), (file) => readFileSync(join(dir, "config", "assets", file), "utf8"), site.business.contactEmail) : null;
  return { site, matrix: validateMatrix(read("data-matrix.json")), design };
}
