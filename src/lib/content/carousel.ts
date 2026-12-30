import { PILLARS } from "./brand";
import type { ReelScript, Scene } from "./script";

// Carrossel do Instagram (D42, 05/11/2026): o mesmo roteiro dos Reels (mesmo contrato, critérios, evidências e
// anti-repetição), em que cada cena vira um slide 4:5. Função pura; o desenho fica em videos/src/carousel.

export type CarouselSlide =
  | { kind: "gancho"; kicker: string; title: string[]; accent?: string; body?: string }
  | { kind: "problema"; kicker: string; title: string[]; pills: string[]; body?: string }
  | { kind: "afirmacao"; kicker: string; title: string[]; accent?: string; body: string; tag?: string }
  | { kind: "passos"; kicker: string; title: string[]; steps: { title: string; text: string }[] }
  | { kind: "lista"; kicker: string; title: string[]; items: { title: string; text: string }[] }
  | { kind: "fechamento"; title: string[]; cta: string };

/** Quebra um texto em linhas de até `max` caracteres, sem cortar palavras. */
function wrap(text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  for (const w of text.trim().split(/\s+/)) {
    if (line && (line + " " + w).length > max) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

/** Botão do último slide: a chamada da legenda, curta. */
const ctaOf = (s: ReelScript) => {
  const c = s.legenda.chamada.replace(/\.$/, "");
  return c.length <= 34 ? c : c.split(/[,:]/)[0].slice(0, 34);
};

function slideOf(c: Scene, s: ReelScript): CarouselSlide {
  const pillar = PILLARS.find((p) => p.id === s.pilar)?.title ?? "";
  switch (c.tipo) {
    case "gancho":
      return { kind: "gancho", kicker: c.rotulo ?? pillar.split(" ").slice(0, 3).join(" "), title: c.linhas, accent: c.enfase };
    case "afirmacao":
      return { kind: "afirmacao", kicker: c.rotulo, title: c.linhas, accent: c.enfase, body: c.apoio ?? "" };
    case "lista":
      return { kind: "lista", kicker: "", title: wrap(c.titulo, 22), items: c.itens.map((i) => ({ title: i.rotulo, text: i.detalhe ?? "" })) };
    case "contraste":
      return { kind: "lista", kicker: "", title: wrap(c.titulo, 22), items: [{ title: c.antes.rotulo, text: c.antes.texto }, { title: c.depois.rotulo, text: c.depois.texto }] };
    case "conversa":
      return { kind: "lista", kicker: "Na conversa", title: ["Como fica", "na prática"], items: c.mensagens.map((m) => ({ title: m.de === "fundador" ? "Founder" : "Adremai", text: m.texto })) };
    case "documento":
      return { kind: "lista", kicker: c.rotulo, title: wrap(c.titulo, 22), items: c.linhas.map((l) => ({ title: l.chave, text: l.valor })) };
    case "passos":
      return { kind: "passos", kicker: "Passo a passo", title: wrap(c.titulo, 22), steps: c.passos.map((p) => ({ title: p, text: "" })) };
    case "destaque":
      return { kind: "afirmacao", kicker: "Para guardar", title: wrap(c.citacao, 22), body: c.autoria ?? "" };
    case "escolha":
      return {
        kind: "problema", kicker: "A escolha", title: wrap(c.titulo, 22), pills: c.opcoes,
        body: `Fica com: ${c.opcoes[c.escolhida]}.${c.motivo ? ` ${c.motivo}` : ""}`,
      };
    case "experimento":
      return {
        kind: "passos", kicker: "Teste", title: wrap(c.hipotese, 24),
        steps: [...c.passos.map((p) => ({ title: p, text: "" })), { title: c.resultado.rotulo, text: c.resultado.texto }],
      };
    case "fechamento":
      return { kind: "fechamento", title: wrap(c.linha, 28), cta: ctaOf(s) };
  }
}

/** Roteiro → slides (um por cena). */
export function scriptToSlides(s: ReelScript): CarouselSlide[] {
  return s.cenas.map((c) => slideOf(c, s));
}
