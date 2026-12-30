// Frases de espera do terminal (pedido do fundador, 03/11/2026): enquanto uma etapa roda, o terminal
// alterna frases curtas que explicam o que ESTA etapa faz e tranquilizam quem espera. Regra (D38):
// nada de resultado inventado. As frases descrevem o tipo de trabalho da etapa e regras verdadeiras do
// sistema; nunca dizem que algo foi encontrado, terminado ou aprovado (isso só vem do banco, nas linhas
// de atividade). Em simulação, só as frases gerais: lá não há pesquisa nem construção de verdade.

const BY_PHASE: Record<string, string[]> = {
  discovery: [
    "Procurando na web quem já resolve esse problema e quanto cobra.",
    "Separando o que é fato com fonte do que ainda é hipótese.",
    "Testando a ideia contra o mercado antes de me apaixonar por ela.",
    "Montando a tese: para quem, que dor, por que agora.",
    "Pensando no experimento mais barato que prova ou derruba a ideia.",
    "Fonte sem data não vira fato. Regra da casa.",
  ],
  research: [
    "Lendo sites de concorrentes, preços públicos e sinais de demanda.",
    "Anotando onde esse público já procura solução hoje.",
    "Conferindo regras do setor em fonte oficial, quando existem.",
    "Número que eu citar precisa estar no trecho da fonte. Senão, sai.",
    "Juntando tendências com data, para nada envelhecer sem aviso.",
  ],
  naming: [
    "Gerando nomes e descartando os que parecem ter dono.",
    "Buscando conflitos de nome na web. Isso não substitui o INPI.",
    "Tem que soar bem em português e caber num domínio.",
    "Domínio livre e marca registrável são verificações diferentes.",
  ],
  branding: [
    "Escolhendo fontes livres que combinem com o tom do negócio.",
    "Conferindo o contraste das cores para leitura confortável.",
    "Desenhando um símbolo simples o bastante para caber num ícone.",
    "Escrevendo as regras do que a marca nunca faz.",
    "Fugindo de gradiente roxo e de robô sorridente. De nada.",
  ],
  copy: [
    "Escrevendo como o seu cliente fala, não como um folheto.",
    "Cortando promessa que eu não consigo provar.",
    "Definindo a voz: o que a marca diz e o que ela nunca diria.",
    "Planejando os primeiros canais para achar clientes, sem gastar verba.",
  ],
  building: [
    "Desenhando a primeira tela: o que é, para quem e qual o próximo passo.",
    "Aplicando a identidade em todas as páginas, inclusive privacidade e termos.",
    "Procurando clichês de site feito por IA. Achou, troquei.",
    "Pensando no celular desde o começo, não no fim.",
    "O formulário mostra para que serve cada dado antes do envio.",
    "Montando e testando o site numa área isolada.",
  ],
  reviewing: [
    "Conferindo se cada entrega passou nos critérios.",
    "A prévia só abre depois de responder de verdade.",
    "Montando o roadmap só com o que dá para comprovar.",
  ],
};

const GENERAL = [
  "Pode fechar a aba: eu continuo e salvo cada etapa.",
  "Qualidade antes de velocidade: algumas etapas levam alguns minutos.",
  "Nada é publicado nem gasto fora do que você autorizou.",
  "Cada entrega passa por critérios automáticos antes de aparecer aqui.",
  "Se algo der errado, eu paro e aviso. Sem fingir que deu certo.",
];

/** Tempo da etapa em palavras (dado real: desde que a etapa entrou na fila). */
export function elapsedText(startedAt: string, now: number): string {
  const min = Math.max(0, Math.floor((now - new Date(startedAt).getTime()) / 60_000));
  return min < 1 ? "Etapa começou agora há pouco." : `Etapa em andamento há ${min} ${min === 1 ? "minuto" : "minutos"}.`;
}

/**
 * Frase da vez: alterna as frases da etapa com as gerais e, a cada quatro trocas, o tempo da etapa.
 * Determinística pelo número da troca (sem sorteio: o mesmo instante mostra a mesma frase).
 */
export function ambientLine(p: { phase: string | null; tick: number; simulated: boolean; startedAt: string | null; now: number }): string {
  if (p.startedAt && p.tick % 4 === 3) return elapsedText(p.startedAt, p.now);
  const slot = p.tick - Math.floor(p.tick / 4); // trocas que não foram o tempo da etapa
  const own = !p.simulated && p.phase ? BY_PHASE[p.phase] ?? [] : [];
  if (!own.length) return GENERAL[slot % GENERAL.length];
  // Duas frases da etapa, uma geral.
  return slot % 3 === 2 ? GENERAL[Math.floor(slot / 3) % GENERAL.length] : own[(slot - Math.floor(slot / 3)) % own.length];
}

export const AMBIENT_PHASES = Object.keys(BY_PHASE);
