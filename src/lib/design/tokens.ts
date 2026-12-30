import type { MarcaReadT } from "../agents/creation/contracts/marca";
import type { DesignV1 } from "./contract";

// Tokens do design montados pelo CÓDIGO a partir da marca aceita (D41): o agente de site só usa
// var(--cor-<papel>), var(--fonte-titulo|texto), var(--raio) e var(--espaco-N); não escolhe cor nem
// fonte. Papéis ausentes na marca ficam de fora (o validador recusa CSS que use variável inexistente).

const ROLE_NAME: Record<string, string> = {
  fundo: "fundo", texto: "texto", primaria: "primaria", secundaria: "secundaria", destaque: "destaque", superficie: "superficie", texto_suave: "suave", borda: "borda",
};

export function tokensFromBrand(m: MarcaReadT): DesignV1["tokens"] {
  const cores: Record<string, string> = {};
  for (const c of m.paleta) {
    const name = ROLE_NAME[c.papel];
    if (name && !cores[name]) cores[name] = c.hex.toLowerCase();
  }
  if (m.tema_escuro) {
    for (const [k, v] of Object.entries(m.tema_escuro)) cores[`escuro-${k}`] = v.toLowerCase();
  }
  return {
    cores,
    fonte_titulo: m.tipografia.titulos,
    fonte_texto: m.tipografia.texto,
    raio_px: m.forma?.raio_px ?? 6,
    espacamento: m.espacamento?.passos ?? [4, 8, 12, 16, 24, 32, 48, 64],
  };
}

/** Lista legível das variáveis disponíveis (vai no pedido ao agente). */
export function tokensDoc(t: DesignV1["tokens"]): string {
  return [
    ...Object.entries(t.cores).map(([k, v]) => `--cor-${k}: ${v}`),
    `--fonte-titulo: ${t.fonte_titulo}`, `--fonte-texto: ${t.fonte_texto}`, `--raio: ${t.raio_px}px`,
    ...t.espacamento.map((px, i) => `--espaco-${i + 1}: ${px}px`),
  ].join("\n");
}
