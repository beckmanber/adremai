import type { Block } from "./model";

// Visões por tipo de documento (D40): montadas do conteúdo estruturado da entrega (`content.saida`)
// para o leitor do workspace. Funções puras, sem dependência dos contratos dos agentes (rodam no
// navegador). Conferem a forma do que leem: se a saída não tiver o formato esperado, devolvem null e
// o leitor usa os blocos gravados com a entrega. Cor só #rrggbb; link só http/https.

export const safeHex = (v: unknown): string | null => (typeof v === "string" && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : null);

export function safeUrl(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 2000) return null;
  try {
    const u = new URL(v);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : null;
  } catch {
    return null;
  }
}

/** Ordem fixa na lista: o que explica a empresa primeiro, o detalhe depois. */
const DOC_ORDER = ["roadmap", "perfil", "identidade", "marca", "manual", "missao", "design", "pesquisa", "estrategia", "nome", "voz_textos", "produto", "aquisicao", "lancamento"];
export const docOrder = (kind: string) => { const i = DOC_ORDER.indexOf(kind); return i < 0 ? DOC_ORDER.length : i; };

const TYPE_LABEL: Record<string, string> = {
  roadmap: "Roadmap", perfil: "Perfil da empresa", missao: "Missão", marca: "Guia de design", pesquisa: "Pesquisa de mercado",
  identidade: "Identidade de marca", manual: "Manual da marca",
  estrategia: "Estratégia", nome: "Nome", voz_textos: "Voz e textos", design: "Design do site", produto: "Escopo do site", aquisicao: "Aquisição", lancamento: "Lançamento",
};

/** Tipo do documento, que é também o título que o cliente lê: sem o nome da empresa (fundador, 27/11/2026). */
export const docKindLabel = (kind: string) => TYPE_LABEL[kind] ?? kind;

/** "hoje", "ontem", "há 4 dias", "há 2 meses". */
export function relTime(iso: string, now = new Date()): string {
  const day = (d: Date) => Math.floor(new Date(d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" })).getTime() / 86_400_000);
  const n = day(now) - day(new Date(iso));
  if (n <= 0) return "hoje";
  if (n === 1) return "ontem";
  if (n < 31) return `há ${n} dias`;
  const m = Math.floor(n / 30);
  return m < 12 ? `há ${m} ${m === 1 ? "mês" : "meses"}` : `há ${Math.floor(m / 12)} ${m < 24 ? "ano" : "anos"}`;
}

/** Data curta em caixa alta para a linha de metadados: "28 OUT 2026". */
export function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric", timeZone: "America/Sao_Paulo" })
    .replace(/\./g, "").replace(/ de /g, " ").toUpperCase();
}

type R = Record<string, unknown>;
const obj = (v: unknown): R | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as R) : null);
// O aviso de simulação fica no topo do documento; a marcação não se repete dentro das frases.
const str = (v: unknown): string => (typeof v === "string" ? v.replace(/\[Simulação\]\s*/gi, "").trim() : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

const FINDING: Record<string, string> = { fato_pesquisado: "pesquisado", fato_do_contexto: "do contexto", inferencia: "inferência", hipotese: "hipótese" };
const finding = (v: unknown): string => {
  const f = obj(v);
  if (!f) return "";
  const a = str(f.afirmacao);
  return a ? `${a}${FINDING[str(f.tipo)] && f.tipo !== "fato_pesquisado" ? ` (${FINDING[str(f.tipo)]})` : ""}` : "";
};
const findings = (v: unknown) => (Array.isArray(v) ? v.map(finding).filter(Boolean) : []);

const section = (title: string, items: string[]): Block[] => (items.length ? [{ t: "h", text: title }, { t: "list", items }] : []);
const para = (title: string, text: string): Block[] => (text ? [{ t: "h", text: title }, { t: "p", text }] : []);

/** Prefixo dos ids de fonte de cada agente no registro (E1, P2, M3...). */
const SOURCE_PREFIX: Record<string, string> = { estrategia: "E", pesquisa: "P", nome: "N", marca: "M", voz_textos: "T", aquisicao: "T", design: "S" };

/** Fontes da própria entrega como links verificados (só http/https). */
export function sourceLinks(kind: string, content: unknown): Block | null {
  const fontes = obj(content)?.fontes;
  const prefix = SOURCE_PREFIX[kind];
  if (!prefix || !Array.isArray(fontes)) return null;
  const items = fontes.map(obj).filter((s): s is R => !!s && str(s.id).startsWith(prefix)).map((s) => {
    const url = safeUrl(s.url);
    const title = str(s.title) || str(s.domain) || str(s.url);
    const label = `${title}${s.domain && str(s.domain) !== title ? ` (${str(s.domain)})` : ""}${s.pageAge ? `, ${str(s.pageAge)}` : ""}${s.simulated ? " — simulada" : ""}`;
    return { label, url: url ?? "" };
  }).filter((x) => x.label);
  return items.length ? { t: "links", items } : null;
}

const ROLE_LABEL: Record<string, string> = {
  fundo: "Fundo", texto: "Texto", primaria: "Primária", secundaria: "Secundária", destaque: "Destaque", superficie: "Superfície",
  texto_suave: "Texto suave", borda: "Borda", neutra: "Neutra",
};
const DARK_ORDER = ["fundo", "texto", "primaria", "neutra", "superficie", "borda"];
const LIGHT_ORDER = ["fundo", "texto", "primaria", "secundaria", "destaque", "superficie", "texto_suave", "borda"];
const CANTOS: Record<string, string> = { retos: "Cantos retos", suaves: "Cantos levemente arredondados", arredondados: "Cantos arredondados" };

/** Dados de outras entregas que compõem os documentos da marca (D47): missão e voz. */
export type BrandRelated = { missao?: unknown; voz?: unknown; mensagens?: unknown } | null | undefined;

function paletteBlocks(s: R): Block[] | null {
  if (!Array.isArray(s.paleta)) return null;
  const light = (s.paleta as unknown[]).map(obj).filter((c): c is R => !!c && !!safeHex(c.hex))
    .sort((a, b) => LIGHT_ORDER.indexOf(str(a.papel)) - LIGHT_ORDER.indexOf(str(b.papel)))
    .map((c) => ({ label: ROLE_LABEL[str(c.papel)] ?? str(c.nome), hex: safeHex(c.hex)!, note: str(c.nome) }));
  if (light.length === 0) return null;
  const dark = obj(s.tema_escuro);
  const darkItems = dark ? DARK_ORDER.filter((k) => safeHex(dark[k])).map((k) => ({ label: ROLE_LABEL[k], hex: safeHex(dark[k])! })) : [];
  return [
    { t: "h", text: "Paleta" },
    { t: "swatches", title: darkItems.length ? "Tema claro" : undefined, items: light },
    ...(darkItems.length ? [{ t: "swatches", title: "Tema escuro", items: darkItems } as Block] : []),
  ];
}

function typeBlocks(s: R): Block[] {
  const ty = obj(s.tipografia)!;
  const b: Block[] = [{ t: "h", text: "Tipografia" }, { t: "fields", items: [
    { label: "Títulos", value: str(ty.titulos) || "—" }, { label: "Texto", value: str(ty.texto) || "—" },
    ...(str(ty.justificativa) ? [{ label: "Por quê", value: str(ty.justificativa) }] : []),
  ] }];
  const forma = obj(s.forma);
  if (forma && typeof forma.raio_px === "number") b.push({ t: "h", text: "Forma" }, { t: "p", text: `${CANTOS[str(forma.cantos)] ?? "Cantos"}, raio de ${forma.raio_px}px. ${str(forma.descricao)}`.trim() });
  return b;
}

/** Identidade de marca (D47): quem a marca é e como ela se apresenta — conceito, missão, personalidade, símbolo, cor e letra. */
function identidadeView(s: R, rel: BrandRelated): Block[] | null {
  const palette = paletteBlocks(s);
  if (!palette || !obj(s.tipografia)) return null;
  const missao = obj(rel?.missao);
  const msg = obj(rel?.mensagens);
  const simbolo = obj(s.simbolo);
  return [
    ...para("Conceito", str(s.conceito)),
    ...(missao ? [...para("Missão", str(missao.missao)), ...para("O que estamos construindo", str(missao.o_que_construimos)), ...para("Para onde vamos", str(missao.para_onde_vamos))] : []),
    ...para("Promessa", str(msg?.promessa)),
    ...section("Personalidade", strs(s.personalidade)),
    ...(simbolo ? para("Símbolo", [str(simbolo.descricao), str(simbolo.significado)].filter(Boolean).join(" ")) : []),
    ...palette,
    ...typeBlocks(s),
    ...section("Como se diferencia da categoria", findings(s.diferenciacao)),
  ];
}

/** Manual da marca (D47): como aplicar a marca no dia a dia — regras visuais, usos, o que nunca fazer e a voz. */
function manualView(s: R, rel: BrandRelated): Block[] | null {
  if (!Array.isArray(s.paleta) || !obj(s.tipografia)) return null;
  const voz = obj(rel?.voz);
  const msg = obj(rel?.mensagens);
  const b: Block[] = [...para("Como aplicar a marca", str(s.como_aplicar) || str(s.conceito))];
  const esp = obj(s.espacamento);
  if (esp && Array.isArray(esp.passos)) b.push({ t: "h", text: "Espaçamento" }, { t: "p", text: `Base de ${Number(esp.base)}px: ${(esp.passos as unknown[]).filter((x) => typeof x === "number").join(", ")}.` });
  b.push(...section("Como usar", strs(s.aplicacoes)), ...section("Nunca", strs(s.nunca)), ...section("O que evitar", strs(s.restricoes)));
  if (voz) {
    const attrs = Array.isArray(voz.atributos) ? (voz.atributos as unknown[]).map(obj).filter((x): x is R => !!x && !!str(x.atributo))
      .map((x) => `${str(x.atributo)}: ${str(x.faz)}${str(x.evita) ? ` Evita: ${str(x.evita)}` : ""}`) : [];
    const ex = Array.isArray(voz.exemplos) ? (voz.exemplos as unknown[]).map(obj).filter((x): x is R => !!x && !!str(x.preferir))
      .map((x) => `Em vez de “${str(x.evitar)}”, “${str(x.preferir)}”`) : [];
    b.push(...section("Voz", attrs), ...section("Exemplos de escrita", ex), ...section("Como o público fala", findings(voz.vocabulario_do_publico)));
  }
  if (msg) b.push(...section("Pilares da mensagem", strs(msg.pilares)));
  if (Array.isArray(s.referencias)) b.push(...section("O que aproveitamos das referências", (s.referencias as unknown[]).map(obj).filter((r): r is R => !!r).map((r) => {
    const q = obj(r.o_que_aproveitar) ?? {};
    return [str(q.tipografia) && `Tipografia: ${str(q.tipografia)}`, str(q.espaco) && `Espaço: ${str(q.espaco)}`, str(q.cor) && `Cor: ${str(q.cor)}`, str(q.heroi) && `Primeira dobra: ${str(q.heroi)}`].filter(Boolean).join(" · ");
  }).filter(Boolean)));
  return b;
}

/** Guia de design (visão única anterior): continua para a área interna e para conteúdo sem as entregas relacionadas. */
function marcaView(s: R, rel?: BrandRelated): Block[] | null {
  const id = identidadeView(s, rel);
  const man = manualView(s, rel);
  return id && man ? [...id, ...man, ...para("Limites", str(s.limites))] : null;
}

function pesquisaView(s: R): Block[] | null {
  if (!str(s.resumo) || !Array.isArray(s.concorrentes)) return null;
  const pos = obj(s.posicionamento);
  const competitors = (s.concorrentes as unknown[]).map(obj).filter((c): c is R => !!c && !!str(c.nome)).map((c) =>
    `${str(c.nome)}: ${str(c.o_que_oferece)}${str(c.preco_observado) ? ` Preço público: ${str(c.preco_observado)}.` : ""}${str(c.brechas) ? ` Brecha: ${str(c.brechas)}` : ""}`);
  const reg = Array.isArray(s.regulacao) ? (s.regulacao as unknown[]).map(obj).filter((r): r is R => !!r).map((r) =>
    `${r.situacao === "verificado" ? "" : "Não verificado: "}${str(r.tema)}: ${str(r.o_que_diz)}${r.precisa_revisao_profissional ? " Depende de avaliação profissional." : ""}`) : [];
  return [
    ...para("Resumo", str(s.resumo)),
    ...section("Sinais de mercado", [...findings(s.sinais_de_demanda), ...findings(s.tendencias)]),
    ...section("Concorrentes", competitors),
    ...(pos ? [{ t: "h", text: "Onde está o espaço" } as Block, { t: "p", text: `${str(pos.espaco_livre)} ${str(pos.por_que)}`.trim() } as Block,
      ...(str(pos.riscos) ? [{ t: "p", text: `Riscos: ${str(pos.riscos)}` } as Block] : [])] : []),
    ...section("Onde este público está", findings(s.canais_observados)),
    ...section("Regulação", reg),
    ...section("Hipóteses para validar", Array.isArray(s.hipoteses) ? (s.hipoteses as unknown[]).map(obj).filter((h): h is R => !!h).map((h) => `${str(h.hipotese)}${str(h.como_validar) ? ` Como validar: ${str(h.como_validar)}` : ""}`) : []),
    // Lacunas ficam nos dados (e na área interna), fora do documento do cliente (fundador, 16/11/2026).
    ...section("Alertas", Array.isArray(s.alertas) ? (s.alertas as unknown[]).map(obj).filter((a): a is R => !!a).map((a) => str(a.descricao)) : []),
    ...para("Limites", str(s.limites)),
  ];
}

function perfilView(s: R): Block[] | null {
  if (!str(s.o_que_e)) return null;
  const destino = safeUrl(s.destino);
  return [
    ...para("O que a empresa é", str(s.o_que_e)),
    ...para("Objetivo atual", str(s.objetivo)),
    ...para("Para quem", str(s.para_quem)),
    ...section("Ofertas", strs(s.ofertas)),
    ...(strs(s.voz).length ? para("Voz", strs(s.voz).map((v, i) => (i === 0 ? v.replace(/^./, (c) => c.toUpperCase()) : v.replace(/^./, (c) => c.toLowerCase()))).join(", ") + ".") : []),
    ...(destino ? [{ t: "h", text: "Destino" } as Block, { t: "links", items: [{ label: destino, url: destino }] } as Block] : []),
  ];
}

function missaoView(s: R): Block[] | null {
  if (!str(s.missao)) return null;
  return [...para("Missão", str(s.missao)), ...para("O que estamos construindo", str(s.o_que_construimos)), ...para("Para onde vamos", str(s.para_onde_vamos))];
}

const VIEWS: Record<string, (s: R, rel?: BrandRelated) => Block[] | null> = {
  marca: marcaView, identidade: identidadeView, manual: manualView, pesquisa: pesquisaView, perfil: perfilView, missao: missaoView,
};

/** Visões da entrega "marca" que o cliente lê (D47). */
export const BRAND_VIEWS = ["identidade", "manual"] as const;
export type BrandView = (typeof BRAND_VIEWS)[number];

/** Blocos da visão do tipo, ou null para usar os blocos gravados com a entrega. */
export function kindView(kind: string, content: unknown, related?: BrandRelated): Block[] | null {
  const saida = obj(obj(content)?.saida);
  const view = VIEWS[kind];
  if (!saida || !view) return null;
  const blocks = view(saida, related);
  if (!blocks) return null;
  // Fontes da pesquisa da marca: no Manual, onde estão as referências; a Identidade fica limpa.
  const links = kind === "identidade" ? null : sourceLinks(kind === "manual" ? "marca" : kind, content);
  return links ? [...blocks, { t: "h", text: "Fontes consultadas" }, links] : blocks;
}
