// Esteira editorial do Adremai Journal ↔ painel /operacao/seo (app_private.journal_pautas).
//
//   npm run journal:sincronizar                     envia pautas novas (landing/journal/pautas.json) e rascunhos em revisão;
//                                                   marca como publicadas as pautas cujo artigo já está publicado.
//   npm run journal:sincronizar -- --aplicar <revisor>
//                                                   para cada texto APROVADO no painel cujo arquivo ainda tem o MESMO hash,
//                                                   muda o front matter para publicado (data de hoje, revisor informado).
//                                                   Não faz deploy: publicar no ar continua sendo build + deploy autorizados.
//
// Só o servidor escreve nessas tabelas (DATABASE_URL do .env.local). Exige a migração 050 aplicada.
// Rascunho com hash diferente do aprovado volta para revisão: aprovação vale para o texto lido, não para o arquivo.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { carregarArtigos, carregarConfig } from '../../landing/scripts/journal.mjs';
import { sincronizarPauta } from '../../src/lib/ops/seo.ts';

const RAIZ = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PASTA = join(RAIZ, 'landing', 'journal');
export const hashDe = (texto) => createHash('sha256').update(texto, 'utf8').digest('hex');

/** Troca chaves do front matter (e acrescenta as que faltam) sem mexer no corpo. */
export function definirFrontMatter(fonte, campos) {
  const fim = fonte.indexOf('\n---', 4);
  if (!fonte.startsWith('---') || fim < 0) throw new Error('arquivo sem front matter');
  let fm = fonte.slice(0, fim);
  for (const [k, v] of Object.entries(campos)) {
    const linha = v === null ? '' : `${k}: ${v}\n`;
    const re = new RegExp(`^${k}: .*\\n?`, 'm');
    fm = re.test(fm) ? fm.replace(re, linha) : `${fm}\n${linha.trimEnd()}`;
  }
  return fm.replace(/\n+$/, '') + fonte.slice(fim);
}

async function main() {
  const args = process.argv.slice(2);
  const aplicarEm = args.indexOf('--aplicar');
  const revisor = aplicarEm >= 0 ? args[aplicarEm + 1] : null;
  const config = carregarConfig();
  if (revisor && !(config.revisores || []).some((r) => r.slug === revisor)) throw new Error(`revisor não cadastrado em config.json: ${revisor}`);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL ausente (.env.local)');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 2 });
  try {
    const { pautas } = JSON.parse(readFileSync(join(PASTA, 'pautas.json'), 'utf8'));
    const artigos = carregarArtigos();
    const porSlug = new Map(artigos.map((a) => [a.slug, a]));
    let n = 0;
    for (const p of pautas) {
      const a = porSlug.get(p.slug);
      const fonte = a ? readFileSync(join(PASTA, 'artigos', `${p.slug}.md`), 'utf8') : null;
      await sincronizarPauta(pool, {
        slug: p.slug, titulo: p.titulo, palavra_chave: p.palavra_chave || '', publico: p.publico || '', justificativa: p.justificativa || '',
        beneficio: p.beneficio || '', categoria: p.categoria || '', origem: 'redacao', previsto_para: p.previsto_para || null,
        status: a?.estado === 'publicado' ? 'publicada' : undefined,
        rascunho: a && a.estado !== 'publicado' ? fonte : null, rascunho_hash: a && a.estado !== 'publicado' ? hashDe(fonte) : null,
      });
      n++;
    }
    // Artigos sem pauta no arquivo (os dez primeiros, ou texto criado direto): entram para o painel listar tudo.
    const comPauta = new Set(pautas.map((p) => p.slug));
    for (const a of artigos) {
      if (comPauta.has(a.slug)) continue;
      const fonte = readFileSync(join(PASTA, 'artigos', `${a.slug}.md`), 'utf8');
      const publicado = a.estado === 'publicado';
      await sincronizarPauta(pool, {
        slug: a.slug, titulo: a.titulo, palavra_chave: a.palavra_chave || '', publico: '', justificativa: a.intencao || '', beneficio: '',
        categoria: a.categoria || '', origem: 'redacao', previsto_para: a.publicado_em || a.previsto_para || null,
        status: publicado ? 'publicada' : 'em_revisao', rascunho: publicado ? null : fonte, rascunho_hash: publicado ? null : hashDe(fonte),
      });
      n++;
    }
    console.log(`pautas sincronizadas: ${n}`);

    if (revisor) {
      const { rows } = await pool.query("select slug, aprovado_hash from app_private.journal_pautas where status = 'aprovada' and aprovado_hash is not null");
      const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
      for (const r of rows) {
        const arquivo = join(PASTA, 'artigos', `${r.slug}.md`);
        let fonte;
        try { fonte = readFileSync(arquivo, 'utf8'); } catch { console.log(`- ${r.slug}: aprovado, mas sem arquivo`); continue; }
        if (hashDe(fonte) !== r.aprovado_hash) { console.log(`- ${r.slug}: o arquivo mudou depois da aprovação; volta para revisão`); continue; }
        writeFileSync(arquivo, definirFrontMatter(fonte, { estado: 'publicado', publicado_em: hoje, revisado_por: revisor, previsto_para: null }));
        await pool.query("update app_private.journal_pautas set status = 'publicada', atualizada_em = now(), atualizada_por = 'sincronizacao' where slug = $1", [r.slug]);
        console.log(`+ ${r.slug}: marcado como publicado (${hoje}). Falta build e deploy autorizados.`);
      }
    }
  } catch (e) {
    if (e?.code === '42P01') throw new Error('tabelas da operação editorial ausentes: falta aplicar a migração 050');
    throw e;
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(String(e?.message || e)); process.exit(1); });
}
