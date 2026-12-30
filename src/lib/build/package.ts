import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Assessment } from "../compliance/rules";
import { validateDesign, type DesignAsset } from "../design/contract";
import { fontAssets } from "../design/fonts";
import type { BuildSpec } from "./spec";

// Pacote de código (J1-04): runtime versionado do template T1 + configuração e
// conteúdo derivados do spec. Conteúdo de modelo entra apenas em config/*.json e
// é sempre escapado pelo runtime.

export type Files = Record<string, string>;

const TEMPLATE_DIR = join(process.cwd(), "templates", "t1");
const EXCLUDE = [/^test\/fixture\//, /^data\//, /^node_modules\//, /^config\//];

export function readTemplate(dir = TEMPLATE_DIR): Files {
  const out: Files = {};
  (function walk(d: string) {
    for (const name of readdirSync(d).sort()) {
      const p = join(d, name);
      const rel = relative(dir, p).split("\\").join("/");
      if (name === ".DS_Store" || EXCLUDE.some((re) => re.test(rel + (statSync(p).isDirectory() ? "/" : "")))) continue;
      if (statSync(p).isDirectory()) walk(p);
      else out[rel] = readFileSync(p, "utf8");
    }
  })(dir);
  return out;
}

export const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

function templateHash(template: Files): string {
  return sha256(Object.keys(template).sort().map((k) => `${k}\0${sha256(template[k])}`).join("\n"));
}

export function siteConfig(spec: BuildSpec, opts: { simulatedContent: boolean }) {
  const b = spec.business;
  return {
    schemaVersion: 1,
    business: { name: b.name, tagline: b.tagline, description: b.description, contactEmail: b.contactEmail, holderType: b.holderType,
      ...(b.legalName ? { legalName: b.legalName } : {}), ...(b.document ? { document: b.document } : {}), ...(b.address ? { address: b.address } : {}) },
    pages: spec.pages,
    form: {
      title: spec.form.title, intro: spec.form.intro, submitLabel: spec.form.submitLabel, successMessage: spec.form.successMessage,
      purposeNotice: `Usamos estes dados somente para: ${[...new Set(spec.form.fields.map((f) => f.purpose))].join("; ")}.`,
      fields: spec.form.fields.map(({ key, label, type, required, options }) => ({ key, label, type, required, ...(options ? { options } : {}) })),
    },
    statuses: spec.statuses,
    theme: spec.theme,
    ...(spec.brand ? { brand: spec.brand } : {}),
    privacy: { controller: spec.privacy.controller, contactEmail: spec.privacy.contactEmail, dpo: spec.privacy.dpo,
      retentionDays: spec.privacy.retentionDays, accessLogRetentionDays: b.holderType === "PJ" ? 183 : 30 },
    analytics: { enabled: false, scriptUrl: null },
    legalDraftNotice: "documento gerado automaticamente pelo Adremai a partir do funcionamento real do site; é um rascunho e precisa de revisão jurídica antes de valer como versão final.",
    generatedBy: { generator: "adremai-t1", simulatedContent: opts.simulatedContent },
  };
}

export function buildPackage(spec: BuildSpec, assessment: Assessment, opts: { simulatedContent: boolean; template?: Files }): Files {
  const template = opts.template ?? readTemplate();
  const meta = {
    productType: "T1", templateHash: templateHash(template), rulesVersion: assessment.rulesVersion, assessmentHash: assessment.hash,
    simulatedContent: opts.simulatedContent,
    requirements: spec.requirements.map(({ id, title, capability, essential }) => ({ id, title, capability, essential })),
  };
  return {
    ...template,
    ...designFiles(spec),
    "config/site.json": JSON.stringify(siteConfig(spec, opts), null, 2) + "\n",
    "config/data-matrix.json": JSON.stringify(assessment.dataMatrix, null, 2) + "\n",
    "config/compliance.json": JSON.stringify({ rulesVersion: assessment.rulesVersion, requirements: assessment.requirements,
      pending: assessment.pending, blockers: assessment.blockers }, null, 2) + "\n",
    "ADREMAI.json": JSON.stringify(meta, null, 2) + "\n",
  };
}

/**
 * Design próprio (D41): config/design.json com os assets (as duas fontes da marca, em base64, e as
 * licenças OFL). Revalidado aqui com a mesma regra da plataforma: inválido não entra no pacote.
 */
function designFiles(spec: BuildSpec): Files {
  const d = spec.design;
  if (!d) return {};
  const issues = validateDesign({ ...d, assets: [] }, { email: spec.business.contactEmail,
    brandFonts: { titulo: d.tokens.fonte_titulo, texto: d.tokens.fonte_texto }, palette: d.tokens.cores });
  if (issues.length) throw new Error(`design inválido no pacote: ${issues.slice(0, 3).map((i) => `${i.path}: ${i.problem}`).join("; ")}`);
  const out: Files = {};
  const assets: DesignAsset[] = [];
  for (const family of [...new Set([d.tokens.fonte_titulo, d.tokens.fonte_texto])]) {
    const f = fontAssets(family);
    for (const x of f.files) {
      out[`config/assets/${x.id}.b64`] = x.b64;
      assets.push({ id: x.id, kind: "font", file: `${x.id}.b64`, mediaType: "font/woff2", family, weight: x.weight, style: x.style });
    }
    out[`config/licencas/${family.toLowerCase().replace(/\s+/g, "-")}-OFL.txt`] = f.license;
  }
  // Imagens geradas ainda não entram no pacote (geração real pendente de autorização): o design chega sem elas.
  if (d.assets.some((a) => a.kind === "image")) throw new Error("design inválido no pacote: imagens ainda não suportadas");
  out["config/design.json"] = JSON.stringify({ ...d, assets }, null, 2) + "\n";
  return out;
}

// --- Validação do pacote (J1-04, CMP-09) ------------------------------------

const PATH = /^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.-]+)*$/;
const EXT = /\.(mjs|js|json|css|md|txt|svg|b64)$/;
const MAX_FILE = 256 * 1024;
/** Assets do design (fontes e imagens em base64): só em config/assets/. */
const MAX_ASSET_FILE = 512 * 1024;
const MAX_TOTAL = 4 * 1024 * 1024;
/** Dependências npm permitidas por tipo de produto. T1 não usa nenhuma. */
const ALLOWED_DEPENDENCIES: Record<string, string[]> = { T1: [] };
const ALLOWED_SCRIPTS: Record<string, string> = { start: "node server.mjs", test: 'node --test --test-timeout=30000 "test/*.test.mjs"', verify: "node scripts/verify.mjs" };
const SECRET = [/sb_secret_[A-Za-z0-9_-]{10,}/, /postgres(ql)?:\/\/[^"'\s]+:[^"'\s]+@/, /e2b_[a-z0-9]{20,}/i, /tr_(dev|prod)_[A-Za-z0-9]{10,}/,
  /sk-(ant-)?[A-Za-z0-9_-]{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\b(ghp|github_pat)_[A-Za-z0-9_]{20,}/, /AKIA[0-9A-Z]{16}/];

export type PackageIssue = { path: string; problem: string };

export function validatePackage(files: Files, opts: { productType: "T1"; template?: Files; extraSecrets?: string[] }): PackageIssue[] {
  const issues: PackageIssue[] = [];
  const template = opts.template ?? readTemplate();
  let total = 0;
  for (const [path, content] of Object.entries(files)) {
    if (!PATH.test(path) || path.split("/").some((s) => s === ".." || s === ".") || path.startsWith("node_modules/")) issues.push({ path, problem: "caminho inválido" });
    if (!EXT.test(path)) issues.push({ path, problem: "extensão não permitida" });
    const size = Buffer.byteLength(content);
    total += size;
    const isAsset = /^config\/assets\/[a-z0-9-]{1,60}\.b64$/.test(path);
    if (path.endsWith(".b64") && !isAsset) issues.push({ path, problem: "base64 só em config/assets/" });
    if (isAsset && !/^[A-Za-z0-9+/]+={0,2}$/.test(content)) issues.push({ path, problem: "asset não é base64" });
    if (size > (isAsset ? MAX_ASSET_FILE : MAX_FILE)) issues.push({ path, problem: `arquivo acima de ${isAsset ? MAX_ASSET_FILE : MAX_FILE} bytes` });
    for (const re of SECRET) if (re.test(content)) issues.push({ path, problem: `possível segredo (${re.source.slice(0, 20)}…)` });
    for (const s of opts.extraSecrets ?? []) if (s.length >= 12 && content.includes(s)) issues.push({ path, problem: "contém um segredo da plataforma" });
    // Fora de config/ e ADREMAI.json, o pacote é o runtime versionado: idêntico ao template.
    if (!path.startsWith("config/") && path !== "ADREMAI.json") {
      if (!(path in template)) issues.push({ path, problem: "arquivo fora do template homologado" });
      else if (template[path] !== content) issues.push({ path, problem: "arquivo do runtime alterado (só config/ pode variar no T1)" });
    }
  }
  for (const path of Object.keys(template)) if (!(path in files)) issues.push({ path, problem: "arquivo do runtime ausente" });
  if (total > MAX_TOTAL) issues.push({ path: "*", problem: `pacote acima de ${MAX_TOTAL} bytes` });
  try {
    const pkg = JSON.parse(files["package.json"] ?? "{}");
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies };
    for (const d of Object.keys(deps)) if (!ALLOWED_DEPENDENCIES[opts.productType].includes(d)) issues.push({ path: "package.json", problem: `dependência não permitida: ${d}` });
    for (const [name, cmd] of Object.entries(pkg.scripts ?? {})) {
      if (ALLOWED_SCRIPTS[name] !== cmd) issues.push({ path: "package.json", problem: `script não permitido: ${name}` });
    }
  } catch {
    issues.push({ path: "package.json", problem: "JSON inválido" });
  }
  for (const f of ["config/site.json", "config/data-matrix.json"]) {
    try {
      JSON.parse(files[f] ?? "");
    } catch {
      issues.push({ path: f, problem: "JSON ausente ou inválido" });
    }
  }
  return issues;
}

export function manifest(files: Files) {
  return Object.keys(files).sort().map((path) => ({ path, sha256: sha256(files[path]), size: Buffer.byteLength(files[path]) }));
}

/** Hash do artefato: sha256 do manifesto canônico (caminho + sha256 de cada arquivo). */
export function artifactHash(files: Files): string {
  return sha256(manifest(files).map((m) => `${m.path}\0${m.sha256}`).join("\n"));
}
