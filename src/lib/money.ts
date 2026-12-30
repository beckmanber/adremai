// Dinheiro em micros (1/1.000.000 da moeda) como bigint: sem ponto flutuante.
export type Micros = bigint;

const DECIMAL = /^(\d+)(?:\.(\d{1,6}))?$/;

export function toMicros(decimal: string): Micros {
  const m = DECIMAL.exec(decimal);
  if (!m) throw new Error(`valor decimal inválido: ${decimal}`);
  return BigInt(m[1]) * 1_000_000n + BigInt((m[2] ?? "").padEnd(6, "0"));
}

export function formatMicros(v: Micros, fractionDigits = 2): string {
  const neg = v < 0n;
  const abs = neg ? -v : v;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").slice(0, fractionDigits);
  return `${neg ? "-" : ""}${whole}${fractionDigits ? "." + frac : ""}`;
}

/** Arredonda para cima: estimativas de reserva devem ser conservadoras. */
export function ceilDiv(a: bigint, b: bigint): bigint {
  return (a + b - 1n) / b;
}

/**
 * Converte micros para a unidade mínima que uma API exige (ex.: centavos).
 * `offset` é quantas unidades mínimas cabem em 1 unidade da moeda (100 para BRL/USD).
 * O offset real por moeda/endpoint deve vir da documentação do fornecedor e ser
 * validado no spike — não presumir 100 para todas as moedas (AC32).
 * Recusa valores que não são representáveis exatamente, em vez de arredondar gasto.
 */
export function microsToMinorUnits(v: Micros, offset: number): bigint {
  if (!Number.isInteger(offset) || offset <= 0 || 1_000_000 % offset !== 0) throw new Error(`offset inválido: ${offset}`);
  const per = 1_000_000n / BigInt(offset);
  if (v % per !== 0n) throw new Error("valor não representável na unidade mínima da moeda");
  return v / per;
}

export function minorUnitsToMicros(v: bigint, offset: number): Micros {
  if (!Number.isInteger(offset) || offset <= 0 || 1_000_000 % offset !== 0) throw new Error(`offset inválido: ${offset}`);
  return v * (1_000_000n / BigInt(offset));
}
