// Documentos jurídicos derivados da matriz de dados (nada declarado fora dela).
// São RASCUNHOS até revisão profissional: o aviso aparece em todos.
import { escape as e } from "./http.mjs";

export const POLICY_VERSION = "1";

const draft = (site) => `<p class="aviso-rascunho" role="note"><strong>Rascunho:</strong> ${e(site.legalDraftNotice)}</p>`;

export function privacyHtml(site, matrix) {
  const b = site.business;
  const p = site.privacy;
  const rows = matrix.map((r) => `
    <section class="tratamento">
      <h3>${e(r.categoria)}</h3>
      <dl>
        <dt>Dados</dt><dd>${e(r.campos)}</dd>
        <dt>Finalidade</dt><dd>${e(r.finalidade)}</dd>
        <dt>Base legal</dt><dd>${e(r.base_legal)}</dd>
        <dt>Origem</dt><dd>${e(r.origem)}</dd>
        <dt>Quem trata</dt><dd>${e(r.controlador)}; operadores: ${e(r.operadores)}</dd>
        <dt>Compartilhamento</dt><dd>${e(r.compartilhamentos)}</dd>
        <dt>Transferência internacional</dt><dd>${e(r.transferencia_internacional)}</dd>
        <dt>Por quanto tempo</dt><dd>${e(r.retencao)}</dd>
        <dt>Segurança</dt><dd>${e(r.seguranca)}</dd>
      </dl>
    </section>`).join("");
  return `
    <h1>Política de privacidade</h1>
    ${draft(site)}
    <p>Versão ${POLICY_VERSION}. Esta política descreve somente os tratamentos que este site realmente faz.</p>
    <h2>Quem é o controlador</h2>
    <p>${e(p.controller)}${b.document ? ` (${e(b.document)})` : ""}. Contato sobre privacidade: <a href="mailto:${e(p.contactEmail)}">${e(p.contactEmail)}</a>.</p>
    ${p.dpo ? `<p>Encarregado pelo tratamento de dados: ${e(p.dpo.name)}, <a href="mailto:${e(p.dpo.email)}">${e(p.dpo.email)}</a>.</p>` : `<p>Encarregado pelo tratamento de dados: canal de privacidade acima.</p>`}
    <h2>O que tratamos e por quê</h2>
    ${rows}
    <h2>Seus direitos</h2>
    <p>Você pode pedir confirmação, acesso, correção, anonimização, bloqueio ou eliminação, portabilidade, informação sobre compartilhamento e revogação de consentimento (LGPD, art. 18). Faça o pedido em <a href="/seus-dados">Seus dados</a> ou pelo e-mail de privacidade.</p>
    <h2>Cookies</h2>
    <p>Veja a <a href="/cookies">política de cookies</a>.</p>`;
}

export function cookiesHtml(site) {
  const analytics = site.analytics.enabled
    ? `<tr><td>consentimento</td><td>Guardar sua escolha sobre cookies</td><td>Necessário</td><td>12 meses</td></tr>
       <tr><td>Analytics (${e(new URL(site.analytics.scriptUrl).host)})</td><td>Medir visitas, somente se você aceitar</td><td>Consentimento, desligado por padrão</td><td>Conforme o fornecedor</td></tr>`
    : "";
  return `
    <h1>Política de cookies</h1>
    ${draft(site)}
    <table>
      <caption>Cookies e tecnologias usadas neste site</caption>
      <thead><tr><th scope="col">Nome</th><th scope="col">Finalidade</th><th scope="col">Tipo e base</th><th scope="col">Duração</th></tr></thead>
      <tbody>
        <tr><td>sessao</td><td>Manter o titular da empresa conectado ao painel (só em /painel)</td><td>Estritamente necessário, legítimo interesse</td><td>Até 8 horas</td></tr>
        ${analytics}
      </tbody>
    </table>
    ${site.analytics.enabled
      ? `<p>Você pode mudar sua escolha a qualquer momento em <a href="/privacidade/preferencias">preferências de cookies</a>.</p>`
      : `<p>Este site não usa cookies de publicidade nem de medição.</p>`}
    <p>Você também pode bloquear cookies nas configurações do navegador; isso pode impedir o acesso ao painel.</p>`;
}

export function termsHtml(site) {
  const b = site.business;
  return `
    <h1>Termos de uso</h1>
    ${draft(site)}
    <p>Este site é mantido por ${e(b.legalName ?? b.name)}${b.document ? ` (${e(b.document)})` : ""}${b.address ? `, ${e(b.address)}` : ""}.</p>
    <p>O formulário de contato serve para pedidos e dúvidas sobre os serviços apresentados. Não envie dados sensíveis (saúde, religião, biometria e similares) nem dados de crianças.</p>
    <p>As informações dos serviços não constituem oferta vinculante de preço ou prazo, salvo quando confirmadas pelo atendimento.</p>
    <p>Contato: <a href="mailto:${e(b.contactEmail)}">${e(b.contactEmail)}</a>.</p>`;
}

export function accessibilityHtml(site) {
  return `
    <h1>Acessibilidade</h1>
    <p>Este site foi construído para seguir as diretrizes internacionais de acessibilidade (WCAG): estrutura semântica, rótulos em todos os campos, navegação por teclado, foco visível e contraste mínimo de 4,5:1.</p>
    <p>Encontrou uma barreira? Escreva para <a href="mailto:${e(site.business.contactEmail)}">${e(site.business.contactEmail)}</a>.</p>`;
}
