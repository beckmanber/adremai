import type { Block } from "../../documents/model";
import type { EstrategiaT } from "./contracts/estrategia";
import type { TextosT } from "./contracts/textos";

// Perfil da empresa e Missão (D40), montados pelo código a partir das entregas aceitas, sem chamada
// de modelo (como o Roadmap). Nada é acrescentado: só o que a estratégia e os textos já dizem.
// O destino só aparece com publicação verificada; sem ela, fica vazio (nunca um endereço inventado).

export type PerfilT = { o_que_e: string; objetivo: string; para_quem: string; ofertas: string[]; voz: string[]; destino: string | null };
export type MissaoT = { missao: string; o_que_construimos: string; para_onde_vamos: string };

export function composePerfil(e: EstrategiaT, t: TextosT | undefined, destino: string | null): PerfilT {
  return {
    o_que_e: `${e.tese.ideia.replace(/\.?$/, ".")} ${e.tese.proposta_de_valor}`.trim(),
    objetivo: e.experimento_inicial.descricao,
    para_quem: e.tese.publico_alvo,
    ofertas: t?.mensagens.pilares ?? [],
    voz: (t?.voz.atributos ?? []).map((a) => a.atributo),
    destino,
  };
}

/** Só com redator 0.3.0+ (textos com missão); antes disso não há missão a mostrar. */
export function composeMissao(t: TextosT | undefined): MissaoT | null {
  const m = (t as Partial<TextosT> | undefined)?.missao;
  return m?.missao ? { missao: m.missao, o_que_construimos: m.o_que_construimos, para_onde_vamos: m.para_onde_vamos } : null;
}

export function perfilBlocks(p: PerfilT): Block[] {
  return [
    { t: "h", text: "O que a empresa é" }, { t: "p", text: p.o_que_e },
    { t: "h", text: "Objetivo atual" }, { t: "p", text: p.objetivo },
    { t: "h", text: "Para quem" }, { t: "p", text: p.para_quem },
    ...(p.ofertas.length ? [{ t: "h", text: "Ofertas" } as Block, { t: "list", items: p.ofertas } as Block] : []),
    ...(p.voz.length ? [{ t: "h", text: "Voz" } as Block, { t: "p", text: `${p.voz.join(", ")}.` } as Block] : []),
  ];
}

export function missaoBlocks(m: MissaoT): Block[] {
  return [
    { t: "h", text: "Missão" }, { t: "p", text: m.missao },
    { t: "h", text: "O que estamos construindo" }, { t: "p", text: m.o_que_construimos },
    { t: "h", text: "Para onde vamos" }, { t: "p", text: m.para_onde_vamos },
  ];
}
