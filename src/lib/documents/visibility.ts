// Entregas internas (pedido do fundador, 16/11/2026): existem no banco, no fluxo e na área de operação,
// mas o cliente não vê nem abre. O "Design do site" é o plano técnico do diretor de site (seções, HTML e
// CSS restritos); o resultado para o cliente é o próprio site.
// D47 (fundador, 27/11/2026): o cliente não é programador e recebe só o que um designer de marca entregaria.
// Saem também o escopo do site e o registro da construção (commit, arquivos), o documento do nome (o chat
// explica se ele perguntar) e os textos do site (editáveis na aba Site). Missão e voz passam a compor a
// Identidade de marca e o Manual da marca, montados da entrega "marca".
const INTERNAL_ONLY_KINDS: readonly string[] = ["design", "produto", "nome", "voz_textos", "missao"];

export const clientVisibleKind = (kind: string): boolean => !INTERNAL_ONLY_KINDS.includes(kind);
