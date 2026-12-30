import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CAROUSEL_COVERS, carouselCoverFor } from "@/lib/content/brand";
import { scriptToSlides, type CarouselSlide } from "@/lib/content/carousel";
import { SAMPLE_SCRIPT } from "@/lib/content/sample";
import { AMANHECER, CAPAS, capaValida, NOITE, PAPEL, planoDeFundos, tamanhoQueCabe } from "../../videos/src/carousel/plan";

// Kit visual v3 (fundador, 07/12/2026): UMA capa editorial na tela 1 + miolo suíço sem gravura.

const passos: CarouselSlide = { kind: "passos", kicker: "x", title: ["a"], steps: [{ title: "a", text: "" }] };
const afirmacao: CarouselSlide = { kind: "afirmacao", kicker: "x", title: ["a"], body: "b" };
const lista: CarouselSlide = { kind: "lista", kicker: "x", title: ["a"], items: [] };
const problema: CarouselSlide = { kind: "problema", kicker: "x", title: ["a"], pills: ["a"] };
const gancho: CarouselSlide = { kind: "gancho", kicker: "x", title: ["a"] };
const fechamento: CarouselSlide = { kind: "fechamento", title: ["a"], cta: "b" };

describe("carrossel v3", () => {
  it("a capa é a única tela com gravura; o miolo é sempre fundo plano", () => {
    const fundos = planoDeFundos([gancho, problema, lista, passos, afirmacao, fechamento]);
    expect(fundos[0]).toBeNull();
    expect(fundos.slice(1).every((f) => f === NOITE || f === PAPEL || f === AMANHECER)).toBe(true);
  });

  it("Amanhecer entra no máximo uma vez e nunca no fechamento", () => {
    const fundos = planoDeFundos([gancho, afirmacao, passos, afirmacao, afirmacao, fechamento]);
    expect(fundos.filter((f) => f === AMANHECER)).toHaveLength(1);
    expect(fundos.at(-1)).toBe(PAPEL);
    expect(planoDeFundos([gancho, afirmacao]).at(-1)).not.toBe(AMANHECER);
  });

  it("vizinhos do miolo não repetem o fundo (exceto o fechamento, sempre Papel)", () => {
    const fundos = planoDeFundos([gancho, lista, problema, lista, passos, passos, fechamento]);
    for (let i = 2; i < fundos.length - 1; i++) expect(fundos[i]).not.toBe(fundos[i - 1]);
  });

  it("o roteiro de exemplo vira slides com plano válido", () => {
    const slides = scriptToSlides(SAMPLE_SCRIPT);
    expect(planoDeFundos(slides)).toHaveLength(slides.length);
  });

  it("o rodízio de capas cobre as sete gravuras e troca a cada dia", () => {
    const dias = Array.from({ length: CAROUSEL_COVERS }, (_, i) => carouselCoverFor(new Date(Date.UTC(2026, 11, 7 + i)).toISOString()));
    expect(new Set(dias).size).toBe(CAROUSEL_COVERS);
    expect(dias.every((n) => n >= 1 && n <= CAROUSEL_COVERS && CAPAS[n])).toBe(true);
    expect(carouselCoverFor("data inválida")).toBe(1);
    expect(capaValida(99)).toBe(7);
  });

  it("cada capa do rodízio existe no bundle", () => {
    for (let n = 1; n <= CAROUSEL_COVERS; n++) expect(existsSync(`videos/public/carrossel/capa-0${n}.jpg`)).toBe(true);
    expect(existsSync("videos/public/carrossel/grao-claro.png") && existsSync("videos/public/carrossel/grao-escuro.png")).toBe(true);
    expect(existsSync("videos/public/fonts/fraunces-400-opsz100.ttf")).toBe(true);
  });

  it("o título reduz para caber, sem passar do máximo do layout", () => {
    expect(tamanhoQueCabe(["curto"], 936, 96)).toBe(96);
    expect(tamanhoQueCabe(["uma linha bem comprida que não cabe no corpo máximo"], 936, 96)).toBeLessThan(96);
  });
});
