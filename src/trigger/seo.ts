import { logger, schedules } from "@trigger.dev/sdk";
import { executar } from "../../scripts/seo/monitor.mjs";
import { avaliarAcoes, registrarRecomendacoes, saveSeoSnapshot, sugerirPautasDoMonitor, type SeoDados, type SeoRecomendacao } from "@/lib/ops/seo";
import { getPool } from "@/lib/server/db";

// Operação de SEO de adremai.com (docs/seo/automacoes.md). Só LÊ o site público, o Search Console, o PageSpeed e os
// totais do D1. Escreve apenas na área interna: retrato do painel, recomendações abertas, avaliação das ações feitas
// e pautas sugeridas. Nunca altera página, nunca publica artigo, nunca chama modelo de IA (custo zero além da execução).
// Nasce desligado: só roda com SEO_MONITOR=1 (e o worker só sobe com autorização). Sem GSC_CREDENCIAIS, as partes
// que dependem do Search Console ficam de fora sozinhas (o retrato registra "não configurada"); nada é inventado.
// Credenciais ficam como segredo do worker e nunca entram no log.

async function rodar(periodo: "semanal" | "mensal") {
  if (process.env.SEO_MONITOR !== "1") return { status: "desligado", motivo: "SEO_MONITOR != 1" };
  const r = await executar({ periodo });
  const dados = r.dados as SeoDados;
  logger.info("seo: relatório", { periodo, criticos: r.criticos, avisos: r.avisos });
  if (r.criticos) logger.warn("seo: problemas críticos no site público", { criticos: r.criticos });
  const pool = getPool();
  const resumo: Record<string, number | string> = {};
  try {
    await saveSeoSnapshot(pool, periodo, r.criticos, dados);
    const paginas = dados.gsc?.topPaginas ?? [];
    const porPagina = new Map(paginas.map((p) => [p.pagina, p]));
    resumo.recomendacoes_novas = await registrarRecomendacoes(pool, (dados.recomendacoes ?? []) as SeoRecomendacao[], (x) => {
      const p = porPagina.get(x.onde);
      return p ? { cliques: p.cliques, impressoes: p.impressoes, posicao: p.posicao, janela: dados.gsc?.janela ?? null } : null;
    });
    // Avaliação só com dados do Search Console: sem eles não há como medir resultado.
    resumo.acoes_avaliadas = paginas.length ? await avaliarAcoes(pool, paginas) : 0;
    resumo.pautas_sugeridas = await sugerirPautasDoMonitor(pool, r.pautas);
  } catch (e) {
    logger.error("seo: gravação na área interna falhou", { erro: String(e).slice(0, 200) });
    resumo.erro = "gravacao";
  }
  return { status: "ok", periodo, criticos: r.criticos, avisos: r.avisos, ...resumo, relatorio: r.texto };
}

// Segunda, 08:10 de Brasília: semana fechada. Dia 2 de cada mês, 08:20: visão de 28 dias.
export const seoSemanal = schedules.task({
  id: "seo-relatorio-semanal",
  cron: { pattern: "10 8 * * 1", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"] },
  maxDuration: 900,
  run: async () => rodar("semanal"),
});

export const seoMensal = schedules.task({
  id: "seo-relatorio-mensal",
  cron: { pattern: "20 8 2 * *", timezone: "America/Sao_Paulo", environments: ["PRODUCTION"] },
  maxDuration: 900,
  run: async () => rodar("mensal"),
});
