// Tarefas que o Adremai faz 100% sozinho (fundador, 09/11/2026): nada que dependa do cliente, nada que o cliente
// marque como concluída. Cada modelo tem um executor real e termina com evidência no banco:
//   documento: o redator de entregas escreve e a entrega aparece em Documentos;
//   tweet:     um tweet sobre a empresa na conta oficial do Adremai (worker do X);
//   analise:   o analista de contexto (liberado, D32) analisa o posicionamento.
// Publicar, enviar, gastar ou conectar conta NÃO é tarefa: continua pedindo autorização própria.

export type Executor = "documento" | "tweet" | "analise";

export type TaskTemplate = {
  id: string;
  executor: Executor;
  categoria: string;
  /** Título com o nome vigente da empresa; sem nome escolhido ainda, "sua empresa" (nunca o nome provisório). */
  titulo: (nome: string | null) => string;
  /** O que o Adremai vai fazer, em uma ou duas frases (aparece no pop-up da tarefa). */
  detalhe: string;
  /** Pedido ao redator (só executor "documento"): o que entregar, em quantas seções. */
  pedido?: string;
  secoes?: { min: number; max: number };
  /** Preço em créditos (ADR 0039): documento curto 1, documento longo e análise 2, tweet 1. */
  creditos: 1 | 2;
};

const de = (n: string | null) => (n ? `de ${n}` : "da sua empresa");

export const TEMPLATES: TaskTemplate[] = [
  { id: "faq", creditos: 1, executor: "documento", categoria: "Site", titulo: (n) => `Escrever as perguntas frequentes ${de(n)}`,
    detalhe: "As oito perguntas que todo cliente faz antes de comprar, com respostas curtas prontas para o site e para o atendimento.",
    pedido: "Escreva as perguntas frequentes: oito perguntas que um cliente em potencial faz antes de comprar, cada uma com resposta curta e direta. Cada pergunta é uma seção (título = a pergunta).",
    secoes: { min: 6, max: 10 } },
  { id: "emails_boas_vindas", creditos: 1, executor: "documento", categoria: "E-mail", titulo: () => "Escrever a sequência de e-mails de boas-vindas",
    detalhe: "Três e-mails para quem acabou de se cadastrar: boas-vindas, primeiro passo e o que esperar. Com assunto e texto.",
    pedido: "Escreva uma sequência de três e-mails de boas-vindas para quem acabou de se cadastrar. Cada e-mail é uma seção: título = 'E-mail N: assunto', texto = corpo completo, sem links.",
    secoes: { min: 3, max: 3 } },
  { id: "posts_linkedin", creditos: 1, executor: "documento", categoria: "Marketing", titulo: (n) => `Escrever 5 posts de LinkedIn sobre o problema que ${n ?? "sua empresa"} resolve`,
    detalhe: "Cinco posts prontos para o LinkedIn do fundador, cada um com um ângulo diferente do problema e do público.",
    pedido: "Escreva cinco posts de LinkedIn para o fundador publicar, cada um com um ângulo diferente sobre o problema que a empresa resolve. Cada post é uma seção (título = o ângulo).",
    secoes: { min: 5, max: 5 } },
  { id: "pitch", creditos: 1, executor: "documento", categoria: "Vendas", titulo: (n) => `Escrever o pitch de um minuto ${de(n)}`,
    detalhe: "Problema, para quem, solução, por que agora e o pedido, em um texto que se fala em um minuto, com uma versão de uma frase.",
    pedido: "Escreva o pitch de um minuto: seções 'Em uma frase', 'Problema', 'Para quem', 'Solução', 'Por que agora' e 'O pedido'.",
    secoes: { min: 5, max: 7 } },
  { id: "roteiro_demo", creditos: 1, executor: "documento", categoria: "Vendas", titulo: () => "Escrever o roteiro da demonstração do produto",
    detalhe: "O passo a passo de uma demonstração de quinze minutos: abertura, dor, demonstração em três momentos e fechamento.",
    pedido: "Escreva o roteiro de uma demonstração de quinze minutos do produto: abertura, a dor do cliente, três momentos da demonstração e o fechamento com o próximo passo. Cada momento é uma seção.",
    secoes: { min: 5, max: 8 } },
  { id: "objecoes", creditos: 1, executor: "documento", categoria: "Vendas", titulo: () => "Responder às objeções mais prováveis de compra",
    detalhe: "As seis objeções que o público deve levantar, cada uma com uma resposta honesta, sem prometer o que o produto não faz.",
    pedido: "Liste as seis objeções de compra mais prováveis deste público e responda cada uma com honestidade, sem prometer o que o produto não faz. Cada objeção é uma seção (título = a objeção).",
    secoes: { min: 5, max: 7 } },
  { id: "entrevista", creditos: 1, executor: "documento", categoria: "Pesquisa", titulo: () => "Preparar o roteiro de entrevista com clientes em potencial",
    detalhe: "Perguntas abertas para validar o problema sem induzir a resposta, com o que observar em cada bloco.",
    pedido: "Prepare um roteiro de entrevista de descoberta com clientes em potencial: blocos de abertura, contexto, o problema hoje, tentativas anteriores e encerramento, com perguntas abertas que não induzam a resposta. Cada bloco é uma seção.",
    secoes: { min: 4, max: 6 } },
  { id: "onboarding", creditos: 1, executor: "documento", categoria: "Produto", titulo: () => "Escrever o guia de primeiros passos do cliente",
    detalhe: "O que o cliente faz nos primeiros dias para chegar ao primeiro resultado, em passos curtos.",
    pedido: "Escreva o guia de primeiros passos do cliente: do cadastro ao primeiro resultado, em passos curtos e concretos. Cada passo é uma seção.",
    secoes: { min: 4, max: 7 } },
  { id: "conteudo_30", creditos: 2, executor: "documento", categoria: "Marketing", titulo: () => "Planejar o conteúdo dos próximos 30 dias",
    detalhe: "Quatro semanas de temas para redes sociais e blog, cada uma com objetivo, temas e formato.",
    pedido: "Planeje o conteúdo dos próximos 30 dias: quatro semanas, cada uma com objetivo, três temas e o formato de cada tema. Cada semana é uma seção.",
    secoes: { min: 4, max: 4 } },
  { id: "tweet", creditos: 1, executor: "tweet", categoria: "X", titulo: (n) => `Apresentar ${n ?? "sua empresa"} no X`,
    detalhe: "O Adremai escreve e publica um tweet sobre a empresa na conta oficial dele no X.",
  },
  { id: "analise", creditos: 2, executor: "analise", categoria: "Estratégia", titulo: () => "Analisar o posicionamento e propor a estratégia de crescimento",
    detalhe: "O Adremai lê tudo o que a empresa tem, separa fato de hipótese, aponta o que falta saber e propõe uma estratégia testável.",
  },
];

export const templateOf = (id: unknown) => TEMPLATES.find((t) => t.id === id);

/** O que a pessoa recebe ao fim, por executor (pop-up da tarefa). */
export const DELIVERY: Record<Executor, string> = {
  documento: "Uma entrega escrita em Documentos.",
  tweet: "Um tweet publicado na conta oficial do Adremai no X.",
  analise: "Uma análise em Documentos.",
};

/**
 * Título da proposta calculado do modelo e do nome VIGENTE (fundador, 16/11/2026): a proposta criada antes do
 * nome, ou antes de uma troca de nome, não fica com o nome antigo nem na tela nem no pedido ao redator.
 */
export function proposalTitle(modelo: unknown, stored: string, nome: string | null): string {
  const tpl = typeof modelo === "string" ? TEMPLATES.find((t) => t.id === modelo) : undefined;
  return tpl ? tpl.titulo(nome).slice(0, 200) : stored;
}
