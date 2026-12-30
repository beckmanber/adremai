import type pg from "pg";
// Renderizador do PRÓPRIO template T1 (código do repositório, não do pacote gravado no banco): a prévia
// editável sai igual ao site, e nenhum código vindo do banco é executado no painel.
import { loadDesign, renderNodes, siteCss } from "../../../templates/t1/lib/design.mjs";
import { validateConfig } from "../../../templates/t1/lib/config.mjs";
import { contactForm, designSlots, layout } from "../../../templates/t1/lib/views.mjs";
import type { DesignV1, MarkupNode } from "../design/contract";
import type { Scope } from "../app/service";
import { EDITOR_CSS, fieldText, hasRunChildren } from "./editor";

// Prévia EDITÁVEL do site (fundador, 27/11/2026: "clicando em um texto, escreve o que quiser e depois
// aperta em salvar"). O site publicado está em outra origem (adremai.site), cujo DOM o painel não pode nem
// deve tocar; por isso o painel monta a mesma página no próprio domínio, a partir do escopo em vigor (o
// design que o editor altera) e dos assets da construção aprovada desse escopo. Cada texto editável leva
// data-field com o caminho na árvore e cada seção data-section com o id: o painel lê o que mudou e envia ao
// editor, que valida e publica uma versão nova. A página não tem script nem rede: CSS, fontes e imagens vêm
// embutidos, e a resposta sai com CSP sem script e sandbox (só a mesma origem, para o painel editar).

type T1Design = { spec: DesignV1; assets: Map<string, { id: string; kind: string; mediaType: string; data: Buffer }> };

/**
 * Marca a árvore com as mesmas chaves que o editor do servidor usa: data-node em todo elemento das seções
 * (seção = id; demais = caminho seção.índice...), data-field nos textos editáveis e data-section nas seções. Texto
 * com trechos em negrito ou itálico é um campo só: os trechos dentro dele não levam chave.
 */
export function annotate(home: MarkupNode[]): MarkupNode[] {
  const walk = (nodes: MarkupNode[] | undefined, base: string): MarkupNode[] | undefined => nodes?.map((n, i) => {
    if ("slot" in n) return n;
    const path = `${base}.${i}`;
    const editable = fieldText(n) !== null;
    return { ...n, attrs: { ...(n.attrs ?? {}), "data-node": path, ...(editable ? { "data-field": path } : {}) }, children: hasRunChildren(n) ? n.children : walk(n.children, path) };
  });
  return home.map((n) => {
    if ("slot" in n || !n.id) return n;
    const own = fieldText(n) !== null;
    return { ...n, attrs: { ...(n.attrs ?? {}), "data-node": n.id, "data-section": n.id, ...(own ? { "data-field": n.id } : {}) }, children: hasRunChildren(n) ? n.children : walk(n.children, n.id) };
  });
}

export type EditablePreview = { html: string; baseSpecId: string } | { unavailable: string };

export async function editablePreview(pool: pg.Pool, s: Scope): Promise<EditablePreview> {
  const { rows: [spec] } = await pool.query<{ id: string; spec: { design?: DesignV1 } }>(
    "select id, spec from public.build_specs where tenant_id = $1 and company_id = $2 and status = 'aceito'", [s.tenantId, s.companyId]);
  if (!spec) return { unavailable: "O site ainda não foi construído." };
  if (!spec.spec?.design) return { unavailable: "Este site usa o tema padrão e ainda não tem textos editáveis." };
  // Assets e configuração da construção aprovada DESTE escopo (enquanto a versão nova constrói, não há).
  const { rows: [b] } = await pool.query<{ id: string }>(
    "select id from public.builds where tenant_id = $1 and company_id = $2 and spec_id = $3 and status = 'aprovado_nos_testes' order by version desc limit 1",
    [s.tenantId, s.companyId, spec.id]);
  if (!b) return { unavailable: "Uma nova versão do site está sendo construída. Você poderá editar quando ela terminar." };
  const { rows: files } = await pool.query<{ path: string; content: string }>(
    `select path, content from public.build_files where tenant_id = $1 and build_id = $2
      and (path in ('config/site.json', 'config/design.json', 'public/app.css') or path like 'config/assets/%')`, [s.tenantId, b.id]);
  const file = (p: string) => files.find((f) => f.path === p)?.content;
  const siteRaw = file("config/site.json");
  const appCss = file("public/app.css") ?? "";
  if (!siteRaw) return { unavailable: "Não encontrei a configuração do site publicado." };
  const site = JSON.parse(siteRaw);
  validateConfig(site);
  // Mesma validação do runtime do site (estrutura, CSS, assets); falha aqui = prévia indisponível, nunca HTML cru.
  // As fontes da marca entram no pacote (buildPackage), não no escopo: a árvore vem do escopo em vigor (a que o
  // editor altera) e a lista de assets, do pacote construído desse mesmo escopo.
  const packaged = JSON.parse(file("config/design.json") ?? "{}") as { assets?: DesignV1["assets"] };
  const d = loadDesign({ ...spec.spec.design, assets: packaged.assets ?? spec.spec.design.assets }, (name: string) => {
    const c = file(`config/assets/${name}`);
    if (c === undefined) throw new Error(`asset ausente: ${name}`);
    return c.trim();
  }, site.business?.contactEmail ?? null) as T1Design;

  const dataUri = (id: string) => {
    const a = d.assets.get(id);
    return a ? `data:${a.mediaType};base64,${a.data.toString("base64")}` : "";
  };
  const css = `${siteCss(d)}\n${d.spec.css.includes(EDITOR_CSS.split("\n")[0]) ? "" : EDITOR_CSS}`.replace(/url\(\/assets\/([a-z0-9-]+)\)/g, (_: string, id: string) => `url(${dataUri(id)})`);
  const t = site.theme;
  const br = site.brand ?? {};
  const theme = `:root{--primaria:${t.primary};--primaria-texto:${t.primaryText};--fundo:${t.background};--texto:${t.text};--acento:${t.accent};${br.headingFont ? `--fonte-titulo:${br.headingFont};` : ""}${br.bodyFont ? `--fonte-texto:${br.bodyFont};` : ""}}`;
  const formClass = d.spec.page.form_class ?? "";
  const body = renderNodes(annotate(d.spec.home), designSlots(site, { form: contactForm(site, { formClass }) }))
    .replace(/src="\/assets\/([a-z0-9-]+)"/g, (_: string, id: string) => `src="${dataUri(id)}"`);
  const html = (layout(site, { title: "", body, design: d as never, kind: "home" }) as string)
    .replace('<link rel="stylesheet" href="/app.css">', `<style>${appCss.replaceAll("</style", "")}</style>`)
    .replace('<link rel="stylesheet" href="/theme.css">', `<style>${theme.replaceAll("</style", "")}</style>`)
    .replace('<link rel="stylesheet" href="/site.css">', `<style>${css.replaceAll("</style", "")}</style>`)
    .replace("<body ", `<body data-edition="${spec.id}" data-prose="${d.spec.page.prose_class}" `);
  return { html, baseSpecId: spec.id };
}
