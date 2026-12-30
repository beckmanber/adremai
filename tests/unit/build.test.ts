import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { assess, contentClaims } from "@/lib/compliance/rules";
import { computeCommit } from "@/lib/build/git";
import { simulatedSpec } from "@/lib/build/interpret";
import { artifactHash, buildPackage, manifest, readTemplate, siteConfig, validatePackage } from "@/lib/build/package";
import { BuildSpecSchema, detectGaps, restrictedTopics, specHash, type BuildSpec } from "@/lib/build/spec";

const padaria = () => simulatedSpec("Padaria de fermentação natural no bairro. Pães de longa fermentação. Entrega aos sábados.", { name: "Miolo" });
const oficina = () => simulatedSpec("Oficina de consertos de roupas com coleta. Barras e ajustes em 48 horas.", { name: "Fio e Linha" });

describe("spec e capacidades (J1-01, J1-02, CMP-04)", () => {
  it("spec simulado é válido e cobre as capacidades do T1", () => {
    const s = padaria();
    expect(BuildSpecSchema.safeParse(s).success).toBe(true);
    expect(detectGaps("Padaria de fermentação natural", s)).toEqual([]);
  });

  it("pedido de SaaS com pagamento e login de clientes vira lacuna explícita (sem landing no lugar)", () => {
    const desc = "Quero uma plataforma de assinatura mensal com pagamento por Pix e área do cliente onde os clientes façam login.";
    const gaps = detectGaps(desc, simulatedSpec(desc, { name: "Clube" }));
    expect(gaps.map((g) => g.capability).sort()).toEqual(["contas_clientes", "pagamentos"]);
    expect(gaps.every((g) => g.proposal.length > 10)).toBe(true);
  });

  it("requisito marcado pelo modelo com capacidade não suportada também vira lacuna", () => {
    const s = padaria();
    s.requirements.push({ id: "RF-10", title: "Agenda de retiradas", description: "Reserva de horário", capability: "agendamento", essential: true });
    expect(detectGaps("", s).map((g) => g.capability)).toEqual(["agendamento"]);
  });

  it("dados sensíveis, público infantil e outra jurisdição são lacunas e bloqueios", () => {
    const s: BuildSpec = { ...padaria(), sensitiveData: true, jurisdiction: "US", audience: { description: "crianças", includesMinors: true } };
    expect(detectGaps("", s).map((g) => g.capability).sort()).toEqual(["dados_sensiveis", "outra_jurisdicao", "publico_infantil"]);
    const a = assess(s);
    expect(a.blockers.map((b) => b.id).sort()).toEqual(["ECA-DIGITAL", "JUR-OUTRA", "LGPD-SENSIVEL"]);
  });

  it("lacuna de público infantil ou dado sensível no pedido bloqueia mesmo com spec 'limpo' (ECA Digital, LGPD art. 11)", () => {
    const desc = "Site para uma escola infantil receber matrículas de crianças e laudos médicos.";
    const s = simulatedSpec(desc, { name: "Escolinha" });
    const caps = detectGaps(desc, s).map((g) => g.capability);
    expect(caps).toEqual(expect.arrayContaining(["publico_infantil", "dados_sensiveis"]));
    expect(assess(s, caps).blockers.map((b) => b.id).sort()).toEqual(["ECA-DIGITAL", "LGPD-SENSIVEL"]);
    expect(assess(s).blockers).toEqual([]);
  });

  it("'diagnóstico' só é dado sensível em contexto de saúde (falso positivo do onboarding real de 11/12/2026)", () => {
    expect(restrictedTopics("Diagnóstico de prontidão para médias empresas emitirem duplicatas escriturais.")).toEqual([]);
    expect(restrictedTopics("Plataforma que guarda o diagnóstico médico de cada paciente.")).toEqual(["dados_sensiveis"]);
    expect(restrictedTopics("App de diagnóstico clínico por foto.")).toEqual(["dados_sensiveis"]);
    expect(restrictedTopics("Agenda com laudos e exames dos pacientes.")).toEqual(["dados_sensiveis"]);
  });

  it("schema recusa formulário sem e-mail obrigatório e chave reservada", () => {
    const s = padaria();
    s.form.fields = s.form.fields.filter((f) => f.type !== "email");
    expect(BuildSpecSchema.safeParse(s).success).toBe(false);
    const r = padaria();
    r.form.fields.push({ key: "website", label: "x", type: "text", required: false, purpose: "x" });
    expect(BuildSpecSchema.safeParse(r).success).toBe(false);
  });

  it("dois briefings diferentes geram specs e hashes diferentes (J1-14)", () => {
    expect(specHash(padaria())).not.toBe(specHash(oficina()));
    expect(specHash(padaria())).toBe(specHash(padaria()));
  });
});

describe("compliance (CMP-03, CMP-11)", () => {
  it("T1 padrão: sem bloqueios; pendências de titular e de profissional explícitas", () => {
    const a = assess(padaria());
    expect(a.blockers).toEqual([]);
    expect(a.pending.map((p) => p.id).sort()).toEqual(["JUR-REVISAO", "LGPD-ENCARREGADO", "LGPD-INCIDENTE", "LGPD-INTL", "MCI-REGISTROS"]);
    expect(a.pending.find((p) => p.id === "LGPD-INTL")!.owner).toBe("profissional");
    expect(a.requirements.find((r) => r.id === "COOKIES")!.status).toBe("controle_implementado");
  });

  it("matriz de dados cobre os campos do formulário com finalidade e base", () => {
    const s = padaria();
    const a = assess(s);
    const contato = a.dataMatrix.find((r) => r.categoria === "Contato do solicitante")!;
    for (const f of s.form.fields) expect(contato.campos).toContain(f.label.toLowerCase());
    expect(a.dataMatrix.every((r) => Object.values(r).every((v) => v.length > 0))).toBe(true);
  });

  it("encarregado informado não vira 'atendido' porque a fonte da regra não foi verificada (CMP-11)", () => {
    const s = padaria();
    s.privacy.dpo = { name: "Ana", email: "dpo@miolo.example" };
    const r = assess(s).requirements.find((x) => x.id === "LGPD-ENCARREGADO")!;
    expect(r.status).toBe("pendente_titular");
    expect(r.note).toMatch(/Fonte não verificada/);
  });

  it("afirmações de preço, garantia ou ranking viram pendência de confirmação (CDC)", () => {
    const s = padaria();
    s.pages.hero.subtitle = "O melhor pão da cidade, com garantia de 100% de satisfação";
    expect(contentClaims(s).length).toBeGreaterThan(0);
    expect(assess(s).pending.some((p) => p.id === "CDC-INFO")).toBe(true);
  });

  it("titular PJ guarda registros de acesso por 6 meses; outro titular, pendência", () => {
    const pj = padaria();
    pj.business.holderType = "PJ";
    expect(assess(pj).requirements.find((r) => r.id === "MCI-REGISTROS")!.status).toBe("controle_implementado");
    expect(siteConfig(pj, { simulatedContent: true }).privacy.accessLogRetentionDays).toBe(183);
  });
});

describe("pacote (J1-04, CMP-09)", () => {
  const spec = padaria();
  const a = assess(spec);
  const files = buildPackage(spec, a, { simulatedContent: true });

  it("pacote válido, sem dependências, com runtime idêntico ao template", () => {
    expect(validatePackage(files, { productType: "T1" })).toEqual([]);
    expect(JSON.parse(files["package.json"]).dependencies).toBeUndefined();
    expect(Object.keys(files)).toContain("config/site.json");
    expect(Object.keys(files).some((p) => p.startsWith("test/fixture/"))).toBe(false);
  });

  it("recusa: alteração do runtime, arquivo extra, dependência, script, caminho e segredo", () => {
    const issue = (patch: Record<string, string | undefined>) => {
      const f = { ...files, ...patch } as Record<string, string>;
      for (const [k, v] of Object.entries(patch)) if (v === undefined) delete f[k];
      return validatePackage(f, { productType: "T1", extraSecrets: ["segredo-da-plataforma-xyz"] }).map((i) => i.problem);
    };
    expect(issue({ "lib/app.mjs": files["lib/app.mjs"] + "\n// injetado" })).toContain("arquivo do runtime alterado (só config/ pode variar no T1)");
    expect(issue({ "lib/extra.mjs": "export {}" })).toContain("arquivo fora do template homologado");
    expect(issue({ "package.json": JSON.stringify({ ...JSON.parse(files["package.json"]), dependencies: { leftpad: "1" } }) }).join()).toMatch(/dependência não permitida/);
    expect(issue({ "package.json": JSON.stringify({ ...JSON.parse(files["package.json"]), scripts: { postinstall: "curl x" } }) }).join()).toMatch(/script não permitido/);
    expect(issue({ "../fora.json": "{}" })).toContain("caminho inválido");
    expect(issue({ "config/site.json": files["config/site.json"].replace("Fale com a gente", "segredo-da-plataforma-xyz") })).toContain("contém um segredo da plataforma");
    expect(issue({ "lib/db.mjs": undefined })).toContain("arquivo do runtime ausente");
  });

  it("hash do artefato muda com qualquer byte e é estável para o mesmo conteúdo", () => {
    const h = artifactHash(files);
    expect(artifactHash({ ...files })).toBe(h);
    expect(artifactHash({ ...files, "config/site.json": files["config/site.json"] + " " })).not.toBe(h);
    expect(manifest(files).every((m) => /^[0-9a-f]{64}$/.test(m.sha256))).toBe(true);
  });
});

describe("commit git calculado = git real (J1-04)", () => {
  it("mesmo SHA de `git commit` para o pacote, com e sem commit pai", () => {
    const files = buildPackage(padaria(), assess(padaria()), { simulatedContent: true });
    const dir = mkdtempSync(join(tmpdir(), "adremai-git-"));
    try {
      const env = { ...process.env, GIT_AUTHOR_NAME: "Adremai", GIT_AUTHOR_EMAIL: "build@adremai.invalid", GIT_COMMITTER_NAME: "Adremai",
        GIT_COMMITTER_EMAIL: "build@adremai.invalid", GIT_AUTHOR_DATE: "1793000000 +0000", GIT_COMMITTER_DATE: "1793000000 +0000", GIT_CONFIG_NOSYSTEM: "1", HOME: dir };
      const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8" }).trim();
      git("init", "-q");
      git("config", "core.autocrlf", "false");
      git("config", "core.fileMode", "false");
      for (const [p, c] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, p)), { recursive: true });
        writeFileSync(join(dir, p), c);
      }
      git("add", "-A");
      git("commit", "-q", "--no-verify", "--no-gpg-sign", "-m", "build 1");
      const author = { name: "Adremai", email: "build@adremai.invalid" };
      const first = computeCommit({ files, message: "build 1", author, timestamp: 1793000000_000 });
      expect(first.commitSha).toBe(git("rev-parse", "HEAD"));

      const changed = { ...files, "config/site.json": files["config/site.json"].replace("Fale com a gente", "Peça seu pão") };
      writeFileSync(join(dir, "config/site.json"), changed["config/site.json"]);
      git("add", "-A");
      git("commit", "-q", "--no-verify", "--no-gpg-sign", "-m", "build 2");
      const second = computeCommit({ files: changed, parent: first.commitSha, message: "build 2", author, timestamp: 1793000000_000 });
      expect(second.commitSha).toBe(git("rev-parse", "HEAD"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("homologação do runtime T1 com configuração gerada (código da Adremai, não de modelo)", () => {
  it("testes do pacote passam com a configuração produzida pelo gerador", () => {
    const files = buildPackage(oficina(), assess(oficina()), { simulatedContent: true });
    const dir = mkdtempSync(join(tmpdir(), "adremai-t1-"));
    try {
      for (const [p, c] of Object.entries(files)) {
        mkdirSync(dirname(join(dir, p)), { recursive: true });
        writeFileSync(join(dir, p), c);
      }
      // Runtime do template + configuração do gerador determinístico: nenhum código de modelo executa aqui.
      const out = execFileSync(process.execPath, ["--test", "--test-timeout=30000", "test/*.test.mjs"],
        { cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH ?? "" } as unknown as NodeJS.ProcessEnv, timeout: 120_000 });
      expect(out).toMatch(/ℹ fail 0/);
      expect(out).toMatch(/ℹ pass [1-9]/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(Object.keys(readTemplate()).length).toBeGreaterThan(10);
  }, 60_000);
});
