import { describe, expect, it } from "vitest";
import { formatMicros, microsToMinorUnits, minorUnitsToMicros, toMicros } from "@/lib/money";
import { sandboxCreateOptions, SandboxPolicyError } from "@/lib/integrations/sandbox/e2b";

describe("dinheiro e conversões de unidade (AC32)", () => {
  it("ida e volta sem fator 100 perdido", () => {
    const v = toMicros("50.00");
    const cents = microsToMinorUnits(v, 100);
    expect(cents).toBe(5000n);
    expect(minorUnitsToMicros(cents, 100)).toBe(v);
    expect(formatMicros(v)).toBe("50.00");
  });

  it("valor não representável é recusado, não arredondado", () => {
    expect(() => microsToMinorUnits(toMicros("0.001"), 100)).toThrow();
    expect(() => toMicros("1,50")).toThrow();
  });
});

describe("política de sandbox E2B", () => {
  const base = { tenantId: "t", runId: "r", timeoutMs: 600_000 };

  it("nega toda saída por padrão", () => {
    expect(sandboxCreateOptions({ ...base, allowOut: [] })).toMatchObject({
      allowInternetAccess: false, network: { denyOut: ["0.0.0.0/0"] },
    });
  });

  it("allowlist explícita bloqueia o resto", () => {
    expect(sandboxCreateOptions({ ...base, allowOut: ["registry.npmjs.org"] }).network)
      .toEqual({ allowOut: ["registry.npmjs.org"], denyOut: ["0.0.0.0/0"] });
  });

  it("segredos, destinos privados e curingas amplos são recusados", () => {
    expect(() => sandboxCreateOptions({ ...base, allowOut: [], env: { OPENAI_API_KEY: "x" } })).toThrow(SandboxPolicyError);
    expect(() => sandboxCreateOptions({ ...base, allowOut: [], env: { FOO: "sk-abc123" } })).toThrow(SandboxPolicyError);
    expect(() => sandboxCreateOptions({ ...base, allowOut: ["169.254.169.254"] })).toThrow(SandboxPolicyError);
    expect(() => sandboxCreateOptions({ ...base, allowOut: ["*.com"] })).toThrow(SandboxPolicyError);
    expect(() => sandboxCreateOptions({ ...base, timeoutMs: 0, allowOut: [] })).toThrow(SandboxPolicyError);
  });
});
