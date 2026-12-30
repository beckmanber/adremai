import { describe, expect, it } from "vitest";
import { parseChangeIntent } from "@/lib/app/chat-intent";
import { templateOf } from "@/lib/tasks/catalog";
import { proposeTasks } from "@/lib/app/task-proposals";
import { proposalTitle } from "@/lib/tasks/catalog";

// D38: mudança pela conversa (sem modelo) e fila de tarefas derivada das entregas.

describe("D38: pedido de mudança na conversa", () => {
  it.each([
    ["Muda o nome para Lumen", "nome", "Lumen"],
    ["Não gostei. Troca o nome da empresa para “Fio Norte”.", "nome", "Fio Norte"],
    ["nome: Kestrel", "nome", "Kestrel"],
    ["Acho que o público deveria ser agências de até 20 pessoas", "publico", "agências de até 20 pessoas"],
    ["quero que a voz seja mais direta e sem jargão", "voz", "mais direta e sem jargão"],
    ["altera a identidade visual para tons de verde e preto", "direcao_visual", "tons de verde e preto"],
    ["muda o preço para R$ 49 por mês", "oferta", "R$ 49 por mês"],
    ["troca a ideia por um SaaS de cobrança para agências", "ideia", "um SaaS de cobrança para agências"],
    ["renomeia para Orbita", "nome", "Orbita"],
    ["Renomeie a startup como \"Pulso\"", "nome", "Pulso"],
    ["acho que a empresa deveria se chamar Vetor Labs.", "nome", "Vetor Labs"],
    ["prefiro que o produto se chame Kairo", "nome", "Kairo"],
    ["quero chamar a marca de Faro", "nome", "Faro"],
  ])("%s", (text, topic, value) => {
    expect(parseChangeIntent(text)).toEqual({ topic, value });
  });

  it.each([
    "Gostei muito do site!", "o preço é alto demais", "muda o nome", "troca o nome para outro", "Qual é o próximo passo?",
    "a marca deve ser mais séria", "renomeia", "a empresa vai se chamar outra coisa", "como vamos chamar a empresa?",
  ])("sem tópico e valor claros, nada muda: %s", (text) => {
    expect(parseChangeIntent(text)).toBeNull();
  });
});

describe("D44: propostas de tarefa só com o que o Adremai faz sozinho", () => {
  it("toda proposta tem executor e modelo do catálogo, chave estável e nada que dependa do cliente", () => {
    const a = proposeTasks("Plantão", { real: true, simulated: false });
    expect(a.length).toBeGreaterThanOrEqual(10);
    expect(a.every((p) => ["documento", "tweet", "analise"].includes(p.executor) && templateOf(p.modelo)?.executor === p.executor)).toBe(true);
    expect(a.every((p) => /^[a-z0-9:_-]{3,120}$/.test(p.chave) && p.titulo.length <= 200)).toBe(true);
    expect(a.map((p) => p.titulo)).toContain("Apresentar Plantão no X");
    // Nada de tarefa do cliente: sem "conversar com", "divulgar em grupos", "marcar como concluída".
    expect(a.some((p) => /conversar com|divulgar|grupos|ligar para|marque/i.test(`${p.titulo} ${p.detalhe}`))).toBe(false);
  });

  it("empresa fictícia não recebe tweet nem análise (não há executor real para elas)", () => {
    // Sem nome escolhido: "sua empresa", nunca o nome provisório (fundador, 16/11/2026).
    const semNome = proposeTasks(null, { real: true, simulated: false }).map((p) => p.titulo);
    expect(semNome).toContain("Escrever o pitch de um minuto da sua empresa");
    expect(semNome).toContain("Apresentar sua empresa no X");
    // Título recalculado com o nome vigente (proposta criada antes do nome ou antes de uma troca).
    expect(proposalTitle("pitch", "Escrever o pitch de um minuto de B2 · Onboarding 1 (dado)", "Travessia")).toBe("Escrever o pitch de um minuto de Travessia");
    expect(proposalTitle("modelo_inexistente", "Título gravado", "Travessia")).toBe("Título gravado");
    const sim = proposeTasks("Demo", { real: false, simulated: true });
    expect(sim.every((p) => p.executor === "documento" && p.simulada)).toBe(true);
  });
});
