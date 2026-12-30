import type { Block, DocModel } from "../documents/model";
import type { LegalEntity } from "./entity";

// Termos do Adremai (D31, docs/compliance/r13-transferencia-internacional-ia.md). Textos fiéis ao
// funcionamento REAL do produto: quando uma função muda o tratamento de dados, o texto muda e a
// versão sobe (o aceite registrado guarda a versão). Fontes: LGPD (Lei 13.709/2018, compilada),
// Res. CD/ANPD 2/2022 e 19/2024, Marco Civil (Lei 12.965/2014), CDC, Termos Comerciais e DPA da
// Anthropic (consultados em 27/10/2026; ver docs/compliance/fontes-e-pesquisas.md).

export type LegalSlug = "termos" | "privacidade" | "uso-aceitavel" | "tratamento-de-dados";

export type LegalDoc = { slug: LegalSlug; title: string; short: string; version: string; updated: string; blocks: (e: LegalEntity) => Block[] };

const h = (text: string): Block => ({ t: "h", text });
const p = (text: string): Block => ({ t: "p", text });
const list = (...items: string[]): Block => ({ t: "list", items });

const UPDATED = "27 de outubro de 2026";

const termos: LegalDoc = {
  slug: "termos", title: "Termos de Uso", short: "Termos", version: "1.1", updated: "20 de novembro de 2026",
  blocks: (e) => [
    p(`Estes Termos regem o uso do Adremai, serviço de cofundador de IA oferecido por ${e.identification} ("Adremai", "nós"). Ao criar uma conta ou começar uma empresa no Adremai, você concorda com estes Termos e declara ter lido a Política de Privacidade.`),
    h("1. O serviço"),
    p("O Adremai usa agentes de inteligência artificial para pesquisar, planejar e produzir materiais e software para a sua empresa: estratégia, nome, identidade, textos, documentos, sites e produtos, além de rotinas de operação. O trabalho acontece dentro do escopo, do orçamento e das autorizações que você define."),
    p("Funções marcadas como \"em desenvolvimento\" ou \"simulado\" ainda não produzem resultado real. Elas não contam como entrega."),
    h("2. Conta"),
    list(
      "O serviço é destinado a maiores de 18 anos que atuam em nome próprio ou de uma empresa.",
      "Você é responsável pela segurança do seu acesso e pelas ações feitas na sua conta, inclusive pelas pessoas que você convidar.",
      "Informe dados verdadeiros. Podemos suspender contas usadas para fraude, abuso ou criação automatizada em massa.",
    ),
    h("3. Conteúdo gerado por IA"),
    list(
      "Resultados de IA podem conter erros, imprecisões ou omissões. Afirmações factuais nos resultados não devem ser tomadas como verdadeiras sem verificação.",
      "Revise o que for publicado, enviado ou usado em decisões. O Adremai indica hipóteses, lacunas e fontes, mas a decisão final é sua.",
      "Pesquisa de nome, marca ou domínio é triagem preliminar: não garante disponibilidade nem direito de uso, e não substitui busca ou registro em órgão competente (como o INPI).",
      "Documentos jurídicos gerados (como políticas e termos para a sua empresa) são rascunhos e precisam de revisão por profissional habilitado antes de valer.",
      "O Adremai não presta consultoria jurídica, contábil ou financeira e não promete resultado, faturamento ou lucro.",
    ),
    h("4. Propriedade"),
    list(
      "O que você envia continua seu. Os resultados produzidos para a sua empresa (textos, identidade, documentos e código) pertencem a você, observadas as licenças de componentes de terceiros e de código aberto usados.",
      "Você nos concede licença limitada para tratar o seu conteúdo só para prestar o serviço.",
      "Nunca usamos o seu conteúdo para treinar modelos de IA, nem autorizamos nossos fornecedores a fazê-lo.",
      "A plataforma Adremai (software, marca e interface) é nossa.",
    ),
    h("5. Autorizações e efeitos externos"),
    p("Publicar um site, conectar uma conta, enviar e-mails, postar em redes, comprar ou ativar mídia paga só acontece com a sua autorização específica para aquela ação, com destino, conteúdo e limite de gasto definidos. Uma autorização recorrente, quando existir, pode ser revogada a qualquer momento."),
    h("6. Uso aceitável"),
    p("O uso do Adremai está sujeito à Política de Uso Aceitável. O descumprimento pode levar à remoção de conteúdo, à suspensão de publicações ou ao encerramento da conta."),
    h("7. Planos, limites e pagamento"),
    list(
      "A experiência inicial é gratuita, dentro dos limites mostrados no serviço. Os limites existem para prevenir abuso e podem ser ajustados com aviso.",
      "No plano gratuito, o site da sua empresa fica no ar enquanto você usa o Adremai. Se você passar 6 dias sem entrar, avisamos por e-mail; se não entrar nos 3 dias seguintes, o site sai do ar. Nada é apagado: você pode reativá-lo quando voltar.",
      "Planos pagos, quando oferecidos, terão preço, limites e condições apresentados antes da contratação. Nada é cobrado sem a sua confirmação expressa.",
      "Quando a lei garantir, você pode desistir da contratação em até 7 dias, com reembolso (art. 49 do Código de Defesa do Consumidor).",
    ),
    h("8. Disponibilidade e alterações"),
    p("Trabalhamos para manter o serviço disponível e seguro, mas ele pode passar por interrupções, manutenção e mudanças. Se alterarmos estes Termos de forma relevante, avisaremos com antecedência razoável no serviço. Continuar usando o Adremai depois da vigência significa aceitar a nova versão."),
    h("9. Responsabilidade"),
    p("Nos limites permitidos pela lei, não respondemos por decisões tomadas com base em resultados não revisados, por indisponibilidade de serviços de terceiros, nem por lucros cessantes. Nada nestes Termos afasta direitos que a lei garante ao consumidor."),
    h("10. Encerramento"),
    p("Você pode encerrar a conta quando quiser. Podemos encerrar ou suspender contas que violem estes Termos. No encerramento, você pode solicitar a exportação dos seus documentos, e os dados são tratados conforme a Política de Privacidade."),
    h("11. Lei e foro"),
    p("Estes Termos seguem a lei brasileira. Fica eleito o foro do domicílio do usuário, quando consumidor. Nos demais casos, o foro da sede do Adremai."),
    h("12. Contato"),
    p(`Dúvidas sobre estes Termos: ${e.contact}.`),
  ],
};

const privacidade: LegalDoc = {
  slug: "privacidade", title: "Política de Privacidade", short: "Privacidade", version: "1.5", updated: "20 de novembro de 2026",
  blocks: (e) => [
    p(`Esta Política explica como o Adremai trata dados pessoais, em linguagem direta e conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018, LGPD). Controlador: ${e.identification}. Canal de privacidade: ${e.contact}.`),
    h("1. Quais dados tratamos"),
    { t: "fields", items: [
      { label: "Conta", value: "e-mail e credencial de acesso (senha guardada só em forma cifrada pelo provedor de autenticação) ou identificação recebida do login com Google, quando disponível." },
      { label: "Conteúdo que você fornece", value: "ideias, descrições, mensagens, decisões, materiais de referência e informações da sua empresa." },
      { label: "Resultados", value: "documentos, análises, textos, identidade e código produzidos para a sua empresa." },
      { label: "Registros técnicos", value: "data e hora das ações, eventos de segurança e de auditoria, consumo e custos das execuções." },
      { label: "Último uso", value: "data e hora da última vez que você usou o Adremai conectado, sem endereço IP nem páginas visitadas." },
      { label: "Registros de acesso", value: "enquanto você está conectado: data e hora de uso, endereço IP e, quando a hospedagem informar, a porta de origem. Não registramos visitantes não conectados." },
      { label: "Lista de pré-lançamento", value: "e-mail, datas da inscrição e da confirmação e a versão dos textos que você viu ao se inscrever e ao confirmar. Na inscrição, a Cloudflare verifica se quem envia é uma pessoa ou um robô (Turnstile), usando sinais técnicos do navegador, como endereço IP e tipo de navegador. O Adremai não guarda esses sinais." },
    ] },
    p("Não pedimos dados sensíveis. Evite colocar dados pessoais de outras pessoas no conteúdo. Se colocar, você é responsável por ter base legal para isso (veja o item 7)."),
    h("2. Para que usamos"),
    list(
      "Prestar o serviço que você contratou: autenticar, entender a sua empresa, produzir entregas e executar o que você autorizar (base: execução de contrato, LGPD art. 7º, V).",
      "Segurança, prevenção de fraude e abuso, auditoria das autorizações e cumprimento de obrigações legais (bases: obrigação legal e legítimo interesse, art. 7º, II e IX).",
      "Comunicações sobre a sua conta e o serviço, como o aviso de que o site do plano gratuito vai sair do ar por falta de uso (base: execução de contrato). A data do último uso serve só para isso.",
      "Lista de pré-lançamento: enviar o aviso de lançamento e novidades ocasionais do Adremai a quem se inscreveu e confirmou pelo link enviado por e-mail (base: consentimento, art. 7º, I). Você retira o consentimento quando quiser, pelo link de sair presente em todo e-mail ou pelo canal de privacidade. A verificação contra robôs na inscrição serve à segurança do formulário (base: legítimo interesse, art. 7º, IX).",
    ),
    p("Não vendemos dados pessoais, não fazemos publicidade com eles e não os usamos para treinar modelos de IA."),
    h("3. Inteligência artificial"),
    p("Para produzir as entregas, trechos do conteúdo da sua empresa são enviados a provedores de modelos de IA que atuam como nossos operadores. Enviamos só o necessário para cada tarefa. O e-mail e a senha da sua conta nunca são enviados aos modelos."),
    p("O provedor atual é a Anthropic. Pelo contrato e pelo acordo de tratamento de dados que firmamos com ela, a Anthropic trata os dados apenas para prestar o serviço, conforme nossas instruções, e é proibida de usá-los para treinar modelos. Entradas e saídas são apagadas em até 30 dias. A exceção é conteúdo sinalizado por violação de políticas de uso, que pode ser retido por até 2 anos."),
    p("Para pesquisar mercado, concorrentes, nomes e tendências, o seu cofundador usa a busca na web e a leitura de páginas oferecidas pela própria Anthropic, que executa as consultas com fornecedores de busca listados como seus suboperadores. As consultas são montadas a partir da ideia e do setor da sua empresa e não podem conter e-mail, nome de pessoas, telefone ou documento: se alguma contiver, a entrega é reprovada e o caso fica registrado. Os sites consultados recebem o acesso como de qualquer visitante, sem dados da sua conta."),
    h("4. Com quem compartilhamos"),
    { t: "fields", items: [
      { label: "Supabase", value: "banco de dados e autenticação (Estados Unidos)." },
      { label: "Anthropic", value: "modelos de IA (Estados Unidos e outros países onde opera)." },
      { label: "E2B", value: "ambientes isolados para construir e testar o software da sua empresa (Estados Unidos)." },
      { label: "Cloudflare", value: "hospedagem do site adremai.com, guarda da lista de pré-lançamento e verificação contra robôs no formulário da lista (Estados Unidos). Na verificação, a Cloudflare também usa os sinais técnicos para melhorar a própria detecção de robôs, como controladora desse uso." },
      { label: "Resend", value: "envio dos e-mails da lista de pré-lançamento, com a lista de contatos usada nesses envios, e dos avisos sobre a sua conta e o serviço, com o seu e-mail e o nome das suas empresas (Estados Unidos)." },
    ] },
    p("Quando ativarmos novos fornecedores, esta lista será atualizada antes do uso. Também podemos compartilhar dados quando a lei ou uma ordem de autoridade competente exigir."),
    h("5. Transferência internacional"),
    p("Nossos fornecedores ficam fora do Brasil, principalmente nos Estados Unidos. Por isso, os dados são transferidos para fora do país."),
    p("Essas transferências são necessárias para executar o contrato que você firmou conosco, a seu pedido (LGPD art. 33, IX, combinado com o art. 7º, V). O serviço que você contrata depende desses provedores de IA, armazenamento e execução."),
    p("Na lista de pré-lançamento, o e-mail fica com a Cloudflare e a Resend, nos Estados Unidos, que guardam o endereço e enviam os avisos em nosso nome."),
    p("Exigimos dos fornecedores compromissos contratuais de proteção: tratamento só para o serviço, sigilo, segurança, aviso de incidentes e exclusão ao fim do contrato."),
    p("Finalidade: prestar o serviço. Forma: envio cifrado (TLS). Duração: enquanto a sua conta existir e pelos prazos de retenção abaixo."),
    h("6. Por quanto tempo guardamos"),
    list(
      "Conta, conteúdo e entregas: enquanto a conta existir. Depois do encerramento, a exclusão ocorre em até 30 dias, salvo guarda exigida por lei ou necessária para exercer direitos.",
      "Data do último uso: enquanto a conta existir; é apagada na exclusão da conta.",
      "Registros de acesso (data, hora, IP e porta): 6 meses, sob sigilo e com acesso restrito, como prevê o Marco Civil da Internet (art. 15); depois são apagados. Ficam pelo prazo mesmo que você exclua a conta e só são entregues a terceiros por ordem judicial.",
      "Registros de auditoria e de custos e o aceite destes documentos: guardados só com identificadores internos, sem seu e-mail ou nome, para segurança, prestação de contas e prova da contratação (LGPD art. 16, I).",
      "No provedor de IA: até 30 dias, ou até 2 anos para conteúdo sinalizado por violação de políticas.",
      "Lista de pré-lançamento: enquanto você estiver inscrito. Inscrição não confirmada é apagada em até 7 dias. Ao sair, o e-mail é apagado da lista na hora e da lista de contatos do fornecedor de envio antes do envio seguinte de novidades. O fornecedor de envio pode manter registros técnicos das mensagens já enviadas pelos prazos do contrato dele.",
    ),
    p("Você pode excluir a conta a qualquer momento em Configurações, aba Perfil. O acesso acaba na hora, em todos os dispositivos. Em seguida apagamos as suas empresas, conversas, documentos, sites em prévia, tarefas, rotinas, o seu login e o seu perfil, além dos tweets sobre as suas empresas publicados na conta do Adremai no X. Tudo termina em até 30 dias. Ficam apenas os registros do item anterior, pelos prazos indicados. A exclusão não pode ser desfeita."),
    h("7. Dados de terceiros nos produtos da sua empresa"),
    p("Quando os sites e produtos que o Adremai cria para você tratam dados dos seus clientes (por exemplo, um formulário de contato), você é o controlador desses dados e o Adremai atua como operador, conforme o Acordo de Tratamento de Dados. Cabe a você informar seus clientes e ter base legal. O Adremai ajuda gerando rascunhos de política e controles de consentimento, que precisam da sua revisão."),
    h("8. Cookies"),
    p("Usamos apenas cookies estritamente necessários para manter você conectado e proteger a sessão. Não usamos cookies de publicidade nem de rastreamento. Por isso não há banner de consentimento."),
    p("No site adremai.com, a verificação contra robôs da Cloudflare só é carregada quando você usa o formulário da lista de pré-lançamento e serve apenas para essa verificação."),
    h("9. Segurança"),
    p("Usamos tráfego cifrado, controle de acesso por conta e por empresa no banco de dados, isolamento entre clientes, ambientes isolados sem credenciais para código gerado, registros de auditoria e nenhum segredo da plataforma no navegador ou nos modelos. Nenhum sistema é infalível. Incidentes relevantes serão comunicados a você e à ANPD, nos termos da lei."),
    h("10. Seus direitos"),
    p(`Você pode pedir, pelo canal ${e.contact}: confirmação e acesso aos dados, correção, anonimização, bloqueio ou eliminação de dados desnecessários, portabilidade, informação sobre compartilhamentos, eliminação e revogação do que depender de consentimento, e revisão de decisões automatizadas (LGPD arts. 18 e 20). Também é possível reclamar à ANPD.`),
    p("Como agente de tratamento de pequeno porte, o Adremai mantém este canal de comunicação no lugar de um encarregado formalmente indicado (Resolução CD/ANPD 2/2022, art. 11). Respondemos nos prazos legais."),
    h("11. Crianças e adolescentes"),
    p("O Adremai não é destinado a menores de 18 anos e não coleta conscientemente seus dados."),
    h("12. Alterações"),
    p("Atualizaremos esta Política quando o tratamento mudar. A versão e a data ficam no topo, e mudanças relevantes são avisadas no serviço."),
  ],
};

const usoAceitavel: LegalDoc = {
  slug: "uso-aceitavel", title: "Política de Uso Aceitável", short: "Uso aceitável", version: "1.0", updated: UPDATED,
  blocks: (e) => [
    p("O Adremai cria e publica sites, documentos e comunicações em nome da sua empresa. Para proteger você, outros clientes e o público, não é permitido usar o serviço para:"),
    list(
      "atividades ilegais, fraude, golpes, phishing ou falsificação de identidade, marca ou organização;",
      "conteúdo que viole direitos de terceiros, como direitos autorais, marcas, imagem ou privacidade;",
      "spam, envio em massa não solicitado, compra de listas de contatos ou contato sem respeitar o descadastro;",
      "malware, ataques, mineração de criptomoedas ou tentativa de burlar limites, isolamento ou controles de segurança;",
      "conteúdo de exploração ou abuso de crianças e adolescentes, discurso de ódio, incitação à violência ou assédio;",
      "produtos ou ofertas proibidos por lei ou que exijam licença que você não tem;",
      "criação automatizada ou em massa de contas e empresas para obter recursos gratuitos;",
      "qualquer uso proibido pelas políticas de uso dos provedores de IA que usamos.",
    ),
    h("Como aplicamos"),
    p("Podemos revisar e moderar conteúdo antes de publicar, recusar publicações, retirar do ar sites e endereços, suspender rotinas e encerrar contas que violem esta Política. Sempre que possível, explicamos o motivo."),
    p(`Para denunciar um site ou mensagem criado com o Adremai: ${e.contact}.`),
  ],
};

const tratamento: LegalDoc = {
  slug: "tratamento-de-dados", title: "Acordo de Tratamento de Dados", short: "Tratamento de dados", version: "1.0", updated: UPDATED,
  blocks: (e) => [
    p(`Este Acordo integra os Termos de Uso e se aplica quando o Adremai (${e.name}) trata, por sua conta, dados pessoais de terceiros nos sites, produtos e operações da sua empresa, como contatos recebidos por formulário. Nesses casos, você é o controlador e o Adremai é o operador (LGPD art. 5º, VI e VII, e art. 39).`),
    h("1. Instruções"),
    p("Tratamos esses dados só para executar as funções do seu produto e as operações que você autorizar, conforme as suas instruções registradas no serviço. Se uma instrução nos parecer contrária à lei, avisaremos você."),
    h("2. Sigilo e segurança"),
    p("Quem tem acesso a esses dados está sujeito a sigilo. Aplicamos as medidas descritas na Política de Privacidade: isolamento entre clientes, controle de acesso, criptografia em trânsito e ambientes de execução sem credenciais da plataforma."),
    h("3. Suboperadores"),
    p("Você autoriza o uso dos fornecedores listados na Política de Privacidade, que estão sujeitos a obrigações de proteção equivalentes. Avisaremos sobre novos fornecedores antes de usá-los."),
    h("4. Transferência internacional"),
    p("Os fornecedores podem tratar os dados fora do Brasil. Como controlador, cabe a você definir a base para a transferência dos dados dos seus clientes e informá-los. O Adremai fornece as informações necessárias e rascunhos de política para isso."),
    h("5. Direitos dos titulares e incidentes"),
    p("Ajudamos você a atender pedidos dos titulares com as ferramentas do serviço. Comunicaremos incidentes de segurança que afetem esses dados sem demora injustificada, com as informações disponíveis."),
    h("6. Fim do tratamento"),
    p("Ao encerrar o produto ou a conta, você pode exportar os dados. Depois, eles são eliminados em até 30 dias, salvo guarda exigida por lei."),
    h("7. Suas responsabilidades"),
    p("Você garante ter base legal para os dados que o seu produto coleta, publicar política de privacidade fiel ao funcionamento real e atender aos seus clientes. Os rascunhos jurídicos gerados pelo Adremai precisam da sua revisão e, quando necessário, de profissional habilitado."),
  ],
};

export const LEGAL_DOCS: Record<LegalSlug, LegalDoc> = { termos, privacidade, "uso-aceitavel": usoAceitavel, "tratamento-de-dados": tratamento };
export const LEGAL_ORDER: LegalSlug[] = ["termos", "privacidade", "uso-aceitavel", "tratamento-de-dados"];

/** Documento pelo slug da URL; só chaves próprias ("constructor" ou "__proto__" não são documentos). */
export const legalDoc = (slug: string): LegalDoc | null => (Object.hasOwn(LEGAL_DOCS, slug) ? LEGAL_DOCS[slug as LegalSlug] : null);

/** Versões aceitas ao começar uma empresa: Termos (com Uso Aceitável e Tratamento de Dados) e ciência da Privacidade. */
export const ACCEPTANCE_SET = LEGAL_ORDER.map((s) => ({ document: s, version: LEGAL_DOCS[s].version }));

export function legalModel(d: LegalDoc, e: LegalEntity): DocModel {
  return {
    title: d.title, company: "Adremai",
    meta: [{ label: "Versão", value: d.version }, { label: "Atualizado em", value: d.updated }],
    blocks: d.blocks(e),
    fileBase: `adremai-${d.slug}-v${d.version}`,
  };
}
