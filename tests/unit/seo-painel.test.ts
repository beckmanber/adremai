import { writeFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Tela do painel de SEO com dados de EXEMPLO (nunca reais): confere que renderiza e que, sem Search Console,
// nenhuma seção mostra número. Com SEO_PAINEL_HTML=<arquivo>, grava o HTML para a inspeção visual.
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }) }));
const { Painel } = await import("@/app/operacao/seo/painel");

const agora = new Date("2026-12-14T15:00:00Z");
const totais = (c: number, i: number, p: number) => ({ cliques: c, impressoes: i, ctr: i ? c / i : 0, posicao: p });
const exemplo = {
  ultimo: {
    id: "2", periodo: "semanal", gerado_em: agora, criticos: 0, dados: {
      auditoria: { urls: 16, problemas: [{ nivel: "aviso", onde: "/journal/x", oque: "EXEMPLO: título com 73 caracteres" }], redirecionamentos: [] },
      gsc: {
        janela: ["2026-12-04", "2026-12-10"], anterior: ["2026-11-27", "2026-12-03"],
        total: totais(42, 1800, 14.2), totalAnterior: totais(30, 1500, 15.1), marca: totais(30, 200, 1.4), semMarca: totais(12, 1600, 16.0), ia: { ...totais(1, 90, 0), posicao: null },
        topConsultas: [{ consulta: "exemplo cofundador de ia", cliques: 8, impressoes: 300, posicao: 7.2 }],
        topPaginas: [{ pagina: "/", cliques: 25, impressoes: 400, posicao: 3.1 }, { pagina: "/journal/exemplo", cliques: 6, impressoes: 500, posicao: 9.4 }],
        paginasAnterior: [{ pagina: "/journal/exemplo", cliques: 3, impressoes: 350, posicao: 11 }],
        oportunidades: [{ consulta: "exemplo validar ideia", impressoes: 120, posicao: 8.8 }], novas: [{ consulta: "exemplo consulta nova", impressoes: 35 }],
      },
      psi: [{ url: "https://adremai.com/", nota: 96 }], recomendacoes: [], conversoes: null,
    },
  },
  historico: [] as never[],
  acoes: [{ id: "1", criada_em: agora, tipo: "recomendacao", chave: "titulo:/journal/exemplo", alvo: "/journal/exemplo", descricao: "Reescrever título e descrição: EXEMPLO", status: "aberta",
    linha_base: null, avaliar_em: null, resultado: null, nota: null, atualizada_em: agora, atualizada_por: "monitor" }],
  pautas: [
    { id: "10", slug: "exemplo-em-revisao", titulo: "EXEMPLO: texto aguardando revisão", palavra_chave: "exemplo", publico: "Founder", justificativa: "Exemplo.", beneficio: "Exemplo.",
      categoria: "validar", origem: "redacao", status: "em_revisao", previsto_para: "2026-12-17", rascunho: "---\ntitulo: x\n---\n\nParágrafo de **exemplo**.\n\n## Seção\n\n- item",
      rascunho_hash: "a".repeat(64), aprovado_hash: null, comentario: null, dados: {}, criada_em: agora, atualizada_em: agora, atualizada_por: "s" },
    { id: "11", slug: "exemplo-sugerida", titulo: "EXEMPLO: pauta sugerida", palavra_chave: "exemplo", publico: "Founder", justificativa: "Exemplo.", beneficio: "Exemplo.",
      categoria: "ia", origem: "monitor", status: "sugerida", previsto_para: "2026-12-22", rascunho: null, rascunho_hash: null, aprovado_hash: null, comentario: null, dados: {},
      criada_em: agora, atualizada_em: agora, atualizada_por: "s" },
  ],
};

describe("painel de SEO", () => {
  it("renderiza todas as seções com dados de exemplo", () => {
    const html = renderToStaticMarkup(createElement(Painel, exemplo as never));
    for (const t of ["Aguardando sua revisão", "O que fazer agora", "Visão geral", "Evolução", "Oportunidades de crescimento", "Artigos do Journal",
      "Conversões", "Problemas técnicos", "Calendário editorial", "Sugestões de pauta", "Histórico de ações"]) expect(html).toContain(t);
    expect(html).toContain("Aprovar para publicar");
    expect(html).not.toContain("<script");
    if (process.env.SEO_PAINEL_HTML) writeFileSync(process.env.SEO_PAINEL_HTML, html);
  });

  it("sem Search Console e sem tabelas, avisa em vez de mostrar números", () => {
    const html = renderToStaticMarkup(createElement(Painel, { ultimo: null, historico: [], acoes: [], pautas: [], semTabela: true }));
    expect(html).toContain("falta aplicar a migração 050");
    expect(html).not.toContain("<table");
    const sem = renderToStaticMarkup(createElement(Painel, { ...exemplo, ultimo: { ...exemplo.ultimo, dados: { ...exemplo.ultimo.dados, gsc: { indisponivel: "GSC_CREDENCIAIS não configurada" } } } } as never));
    expect(sem).toContain("Sem dados do Search Console");
    expect(sem).not.toContain("Consultas</h2>");
  });
});
