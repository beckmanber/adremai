// Guia "Como conectar seu domínio" (aba Site e janela do domínio). Os nomes de botões e campos são os da tela
// (site-domain.tsx). Ao integrar a hospedagem definitiva, confira cada passo com um domínio raiz e um subdomínio.
export const domainGuide = {
  title: "Como conectar seu domínio",
  introduction: "Domínio próprio está nos planos pagos. Você vai precisar de acesso ao painel onde o DNS do seu domínio é administrado (o registrador ou outro provedor de DNS). Enquanto a conexão não termina, seu site continua no endereço atual.",
  steps: [
    { title: "Escolha o endereço", body: "Clique em Adicionar domínio próprio (ou em Gerenciar domínio, para trocar) e digite em Seu domínio o endereço que seus clientes vão usar, como www.suaempresa.com.br ou suaempresa.com.br." },
    { title: "Informe a zona DNS", body: "Em Zona DNS no provedor, digite o nome da zona que aparece no painel de DNS, como suaempresa.com.br. Se o DNS fica em outra empresa que não a do registro do domínio, use o painel dela. Clique em Ver registros DNS." },
    { title: "Crie os registros no provedor", body: "Para cada registro mostrado, crie no provedor um registro com o mesmo tipo, nome, valor e TTL. Use Copiar em cada campo. O nome é relativo à zona: @ é a própria zona. Não apague registros de e-mail nem outros que já existam. Salve no provedor." },
    { title: "Verifique a conexão", body: "Volte ao Adremai e clique em Verificar DNS. A tela mostra Propriedade, Apontamento DNS e Certificado HTTPS. O DNS pode levar de minutos a horas para propagar; se algo ficar pendente, confira os registros e verifique de novo mais tarde." },
    { title: "Pronto", body: "Quando os três itens forem confirmados, o novo domínio aparece em Endereço do site e passa a ser o endereço principal. Para voltar ao endereço padrão, abra Gerenciar domínio e clique em Remover domínio próprio." },
  ],
};
