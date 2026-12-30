/** Micros de dólar (1/1.000.000) em texto pt-BR, ex.: "US$ 0,0123". */
export const usd = (micros: string | number, maxDigits = 4) =>
  (Number(micros) / 1_000_000).toLocaleString("pt-BR", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: maxDigits });

/** Data e hora curtas em pt-BR, no fuso de São Paulo; sem data, o texto de vazio. */
export const dateTime = (d: Date | string | null | undefined, empty = "—") =>
  d ? new Date(d).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" }) : empty;
