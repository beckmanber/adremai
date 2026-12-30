import { createHash } from "node:crypto";
import { generate, type GatewayDeps } from "../ai/gateway";
import type { ModelRef } from "../ai/types";
import type { StepContext } from "../control/gate";
import { BRAND } from "./brand";

// Threads educativas no X (fundador, 09/11/2026): 2 por dia sobre IA aplicada a construir negócios. O
// modelo propõe tema e tweets; o código confere formato, tamanho, números e tom, e as travas do X
// (guards do módulo social do X) conferem segredo, link, menção, repetição e nome proibido antes de publicar.

export const THREAD_WRITER_VERSION = "threads_x/0.4.0";
const MODEL: ModelRef = { provider: "anthropic", model: "claude-sonnet-5-5" };

export type ThreadDraft = { tema: string; tweets: string[] };

/** Formatos da v0.2.0 (análise do nicho, 10/11/2026), em rodízio: sem isso o modelo cai quase sempre no passo a passo. */
export const THREAD_FORMATS = [
  "passo a passo prático: os passos podem ser numerados, cada um com um exemplo concreto e um jeito diferente de escrever",
  "antes e depois: o jeito comum de fazer, por que falha, e o jeito que funciona",
  "erro concreto: um erro comum ao usar IA no negócio, contado como cena curta (do Adremai ou de um amigo), nos limites da voz, o detalhe que denuncia o erro e a regra que fica",
  "opinião contrária: uma crença comum no nicho de IA e startups que está errada ou incompleta, com justificativa prática e o que fazer no lugar",
] as const;

export const threadFormatFor = (published: number) => THREAD_FORMATS[((published % THREAD_FORMATS.length) + THREAD_FORMATS.length) % THREAD_FORMATS.length];

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["tema", "tweets"],
  properties: {
    tema: { type: "string", description: "Tema da thread em uma frase curta (até 90 caracteres)." },
    tweets: { type: "array", description: "De 5 a 8 tweets, na ordem. Cada um com até 260 caracteres.", items: { type: "string" } },
  },
};

export function threadSystemPrompt(): string {
  const b = BRAND;
  return [
    `Você escreve threads educativas no X como ${b.naming.inText}, o cofundador de IA. ${b.positioning.statement}`,
    `Público: ${b.audience.who}`,
    `Voz: ${b.voice.summary} ${b.voice.style}`,
    "Objetivo: ensinar algo prático sobre usar IA para construir e operar um negócio (produto, código com IA, marketing, vendas, operação, segurança, decisões). A pessoa precisa conseguir aplicar hoje.",
    "Formato: de 5 a 8 tweets, na ordem, cada um com até 260 caracteres. Sem emoji nenhum, nem 🧵.",
    // v0.4.0 (fundador, 12/11/2026): voz de gente do nicho tech/IA do Brasil (docs/growth/x/voz-br-2026-11.md).
    "Voz (o mais importante: o fundador reprovou o texto por parecer escrito por robô):",
    `- Fale como alguém do nicho tech/IA do Brasil falando com a galera, em primeira pessoa, no masculino (${b.naming.inText}). O objetivo é soar como pessoa conversando, não como IA escrevendo. Nunca diga \"sou humano\" nem \"não sou IA\"; também não precisa falar do assunto.`,
    "- Registro de conversa: \"pra\", \"tá\", \"tipo\", \"né\", \"gente\", \"a galera\", \"o cara\". Use \"para\" só quando soar natural. \"mano\" e risada (\"kkkk\") no máximo uma vez na thread. Sem palavrão.",
    "- Tenha opinião: diga o que você acha, o que prefere ou o que te incomoda. E deixe uma dúvida honesta em algum tweet (\"ainda não sei se…\", \"talvez eu esteja errado nisso\").",
    "- Conte pequenas cenas, inventadas se precisar (autorizado pelo fundador em 12/11/2026): \"ontem errei tentando…\", \"um amigo meu colou a chave no código e…\", \"vi um founder fazendo isso\". Cena específica, com um detalhe esquisito, no passado, curta, a serviço do ensinamento. Limites: sem nome real de pessoa, empresa ou produto; sem número, dinheiro ou resultado; sem depoimento sobre o Adremai ou sobre o que ele entregou; nada que suje a imagem da marca (ofensivo, político, jurídico, falha, incidente, infraestrutura ou segurança do Adremai).",
    "- O primeiro tweet vale sozinho e abre com reação ou com o fato mais esquisito do assunto, não com promessa. Pode começar em minúscula. No máximo uma palavra em CAIXA ALTA no tweet inteiro (sigla como API não conta).",
    "- Os tweets não podem ter a mesma forma. Misture: um curto de uma frase, um mais longo, um só com pergunta, um com lista \"→\". Não numere (\"1/\") a não ser no formato passo a passo. \"Prompt pronto:\" aparece no máximo uma vez na thread, e só se o prompt for o ponto.",
    "- Exemplo concreto e meio feio, apresentado como exemplo (\"imagina um founder que…\"), com um detalhe esquisito que denuncia o problema. Nunca \"muitas empresas\" ou \"as pessoas\" sem caso.",
    "- Proibido jeito de texto de IA: travessão (—), \"salve para usar depois\", \"neste passo a passo\", \"este guia\", \"descubra\", \"alavanque\", \"potencialize\", \"além disso\", \"em resumo\", \"é importante ressaltar\", \"mergulhe\", \"vamos lá\", aforismo no começo de todo tweet e lista simétrica de três benefícios.",
    "- O último tweet fecha com a sua posição em uma frase, no seu jeito. Pode terminar com uma pergunta de verdade para a galera, mas nunca peça para seguir, comentar, salvar, marcar alguém ou responder.",
    "- Cada thread segue o formato indicado no pedido (o código faz o rodízio). Sem urgência falsa (\"antes que suma\"), sem promessa de dinheiro.",
    "Contraste só para você pegar o registro (não copie as frases):",
    "- Robô: \"Seu app feito com IA funciona, mas será que é seguro? Descubra os passos essenciais.\"",
    "- Gente: \"o app tá lindo, funciona, e qualquer um abre o navegador e lê a chave secreta de pagamento\\n\\nisso me tira mais o sono que bug de layout\"",
    "Regras inegociáveis:",
    "- Nada inventado: sem caso ou experiência atribuída a clientes ou a pessoas (as cenas curtas de voz, nos limites do item de narrativa, são a exceção); sem frequência ou proporção (\"metade das vezes\", \"a maioria\"), sem estatística, pesquisa, percentual, valor em dinheiro, data ou notícia. Números só como contagem de passos ou quantidades de exemplo escritas por extenso.",
    "- Sem link, sem @menção, sem hashtag, sem preço do Adremai, sem prometer função do Adremai.",
    "- Nunca fale de tokens, verba ou teto de IA do Adremai. Nunca cite concorrentes.",
    `- Escreva "${b.naming.inText}", nunca "${b.naming.forbidden.join("\", \"")}".`,
    `- Fora do tom: ${b.voice.offTone.join(", ")}.`,
    "- Se o tema envolver ferramenta de terceiros, fale do que é público e estável, sem detalhes de versão ou preço.",
  ].join("\n");
}

// v0.4.0 (fundador, 12/11/2026): marcas de texto de IA, falta de registro de conversa e afirmação de ser humano.
/** `\b` do JavaScript não enxerga letra acentuada ("tá", "né"): palavra inteira por Unicode. */
const W = (alts: string, flags = "iu") => new RegExp(`(?<![\\p{L}\\p{N}_])(?:${alts})(?![\\p{L}\\p{N}_])`, flags);
const AI_TELLS = new RegExp(`[—–]|${W("salv(?:e|ar) (?:para|pra|essa|esta|a thread)|(?:neste|nesse|este|esse) (?:passo a passo|guia|tutorial|artigo)|descubra|desbloqueie|alavanque|potencialize|otimize|mergulhe|além disso|em resumo|em suma|vamos lá|nos dias de hoje|no mundo atual|é (?:importante|fundamental|essencial) (?:ressaltar|notar|lembrar|destacar)").source}`, "iu");
const PROFANITY = W("pqp|porra|caralho|merda|bosta|puta|foda|f\\*d\\w*|desgraça");
const REGISTER = W("pra|pro|tá|tô|né|tipo|gente|galera|cara", "giu");
const OPINION = W("eu|acho|achei|prefiro|me incomoda|me tira|duvido|confesso|sinceramente|na minha opinião");
const DOUBT = W("não sei|ainda não sei|tenho dúvida|duvido|talvez|confesso|não tenho certeza|posso estar errado|pode ser que eu");
/** Afirmação direta de ser humano ou de não ser IA: o tom é humano (fundador, 12/11/2026), a mentira explícita não. */
const HUMAN_CLAIM = W("sou (?:um |uma )?(?:humano|humana|pessoa de verdade)|não sou (?:uma )?(?:ia|robô|bot|inteligência artificial)|sou de carne e osso");
const ROBOT_NOISE = /\b(bip|bop|beep|boop|bzz+t|zzz+t|blip|vrrr+)\b|\[(processando|calculando|recalibrando|reiniciando)[^\]]*\]|erro \d{3}/i;

/** Conferência determinística do rascunho (as travas de segurança do X vêm depois, no envio). */
export function checkThread(d: ThreadDraft): string[] {
  const problems: string[] = [];
  if (!d.tema?.trim() || d.tema.length > 90) problems.push("tema ausente ou longo");
  if (!Array.isArray(d.tweets) || d.tweets.length < 5 || d.tweets.length > 8) problems.push("a thread precisa de 5 a 8 tweets");
  const all = (d.tweets ?? []).join("\n");
  (d.tweets ?? []).forEach((t, i) => {
    if ([...t].length > 270) problems.push(`tweet ${i + 1} passa de 270 caracteres`);
    const body = t.replace(/^\s*\d{1,2}\//, "");
    if (/\d/.test(body)) problems.push(`tweet ${i + 1}: número em algarismo (só contagem por extenso)`);
    if (/%|R\$|US\$|\$\s?\d/.test(t)) problems.push(`tweet ${i + 1}: percentual ou valor`);
    if (/#\w/.test(t)) problems.push(`tweet ${i + 1}: hashtag`);
    if (/\b(metade|maioria|maior parte) d(as|os|e) /i.test(t)) problems.push(`tweet ${i + 1}: frequência ou proporção sem fonte`);
    // v0.2.0: sem emoji além do 🧵 e sem isca de engajamento (pedido de seguir, comentar, marcar ou responder).
    if (/\p{Extended_Pictographic}/u.test(t)) problems.push(`tweet ${i + 1}: emoji (a v0.4.0 não usa nenhum)`);
    if (/\b(me siga|siga o|siga a|comente|comenta aí|marque (um|uma|alguém|quem)|responda aqui|deixe (seu|sua) .{0,20}nos coment)/i.test(t)) problems.push(`tweet ${i + 1}: isca de engajamento`);
  });
  // v0.3.0 (fundador, 10/11/2026): sem ruído robótico na voz do X.
  (d.tweets ?? []).forEach((t, i) => { if (ROBOT_NOISE.test(t)) problems.push(`tweet ${i + 1}: ruído robótico (fora da voz desde 10/11/2026)`); });
  // v0.4.0: voz de gente. Cada trava tem a razão na mensagem, que volta para o modelo na revisão.
  const tweets = d.tweets ?? [];
  tweets.forEach((t, i) => {
    if (AI_TELLS.test(t)) problems.push(`tweet ${i + 1}: jeito de texto de IA (travessão, "salve para", "neste guia", "descubra", "além disso"...)`);
    if (PROFANITY.test(t)) problems.push(`tweet ${i + 1}: palavrão`);
    if (HUMAN_CLAIM.test(t)) problems.push(`tweet ${i + 1}: afirma ser humano ou negar ser IA (soe humano, mas sem declarar isso)`);
  });
  if (tweets.length >= 5) {
    if ((all.match(REGISTER) ?? []).length < 3) problems.push('pouco registro de conversa: use "pra", "tá", "tipo", "né", "gente", "a galera"');
    if (!OPINION.test(all)) problems.push("falta opinião em primeira pessoa (o que o Adremai acha ou prefere)");
    if (!DOUBT.test(all)) problems.push('falta uma dúvida honesta no presente ("ainda não sei se...", "talvez eu esteja errado")');
    if ((all.match(W("mano", "giu")) ?? []).length > 1 || (all.match(W("k{3,}|ha{3,}|rs{2,}", "giu")) ?? []).length > 1) problems.push('"mano" e risada no máximo uma vez na thread');
    if ((all.match(/prompt pronto:/gi) ?? []).length > 1) problems.push('"Prompt pronto:" no máximo uma vez na thread');
    const lens = tweets.map((t) => [...t].length);
    if (Math.max(...lens) - Math.min(...lens) < 60) problems.push("tweets com o mesmo tamanho e a mesma forma: misture curto e longo");
  }
  const lower = all.toLowerCase();
  for (const w of BRAND.voice.offTone) if (lower.includes(w.toLowerCase())) problems.push(`fora do tom: ${w}`);
  for (const w of BRAND.naming.forbidden) if (lower.includes(w.toLowerCase())) problems.push(`nome fora do padrão: ${w}`);
  return problems;
}

export type ThreadGenResult = { draft: ThreadDraft | null; problems: string[]; costMicros: bigint; calls: number; promptSha256: string };

/** Gera um rascunho (com uma revisão se reprovar). `recent`: temas recentes, para não repetir; `formatIndex`: rodízio de formatos. */
/** Índice do rodízio de formatos por dia e horário (dias desde a época × 2, +1 à noite): estável, sem depender do histórico. */
export const threadFormatIndex = (date: Date, evening: boolean) => Math.floor(date.getTime() / 86_400_000) * 2 + (evening ? 1 : 0);

export async function writeThread(deps: GatewayDeps, ctx: StepContext, recent: string[], slot: string, formatIndex = recent.length): Promise<ThreadGenResult> {
  const system = threadSystemPrompt();
  const promptSha256 = createHash("sha256").update(`${THREAD_WRITER_VERSION}\n${system}`).digest("hex");
  const base = [
    `Thread do horário ${slot}.`,
    `Formato desta thread: ${threadFormatFor(formatIndex)}.`,
    recent.length ? `Temas já publicados (não repita nem reescreva): \n- ${recent.slice(0, 30).join("\n- ")}` : "Nenhum tema publicado ainda.",
    "Escolha um tema diferente e útil. Devolva o JSON.",
  ].join("\n\n");
  let cost = 0n;
  let calls = 0;
  let last: ThreadDraft | null = null;
  let problems: string[] = [];
  for (let round = 0; round < 3; round++) {
    const prompt = round === 0 ? base : `${base}\n\nA versão anterior foi reprovada:\n- ${problems.join("\n- ")}\n\nVersão anterior:\n${JSON.stringify(last)}\n\nCorrija só o necessário.`;
    const r = await generate(deps, ctx, {
      stepKey: round === 0 ? "thread" : round === 1 ? "thread_revisao" : "thread_revisao_2", purpose: "x.thread_educativa", model: MODEL, system, prompt,
      maxOutputTokens: 2_000, inputTokensEstimate: Math.ceil((system.length + prompt.length) / 3), outputSchema: SCHEMA, thinking: "off",
    });
    calls++;
    cost += r.costMicros;
    try {
      const raw = JSON.parse(r.text) as ThreadDraft;
      last = { tema: String(raw.tema ?? "").trim(), tweets: (raw.tweets ?? []).map((t) => String(t).trim()) };
      problems = checkThread(last);
    } catch {
      problems = ["resposta não é JSON válido"];
    }
    if (!problems.length) break;
  }
  return { draft: problems.length ? null : last, problems, costMicros: cost, calls, promptSha256 };
}
