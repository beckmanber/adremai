#!/usr/bin/env node
// Espelha a lista de pré-lançamento (D1 remoto, fonte da verdade) nos contatos do Resend,
// usados nos envios de novidades (broadcasts). Rode ANTES de cada envio de novidades.
// Roda no computador do fundador com o login do Resend CLI: o acesso completo nunca vai para o Worker.
//
// Uso (na pasta landing): node scripts/sincronizar-contatos.mjs [--aplicar]
//   sem --aplicar, só mostra o que faria.
//
// Regras, nesta ordem:
// 1. Quem saiu pelo link de descadastro do Resend (unsubscribed) é apagado da lista e do Resend.
// 2. Contato do Resend que não está confirmado na lista (saiu pelo nosso link ou nunca confirmou) é apagado.
// 3. Confirmado na lista que ainda não está no Resend é criado no segmento da lista.
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SEGMENTO = 'cecb83ba-afa8-4564-9f7a-e7e60c09df2c'; // "Lista de pré-lançamento"
const aplicar = process.argv.includes('--aplicar');
const pasta = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const rodar = (cmd, args) => execFileSync(cmd, args, { cwd: pasta, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const resend = (...args) => JSON.parse(rodar('npx', ['-y', 'resend-cli@latest', ...args, '--json']));
// O wrangler não aceita parâmetros em --command; valores entram só como literal hexadecimal (sem injeção).
const d1 = sql => JSON.parse(rodar('npx', ['-y', 'wrangler@4', 'd1', 'execute', 'adremai-lista', '--remote', '--json', '--command', sql]))[0].results;

function contatosResend() {
  const todos = [];
  let depois;
  for (;;) {
    const pagina = resend('contacts', 'list', '--limit', '100', ...(depois ? ['--after', depois] : []));
    todos.push(...pagina.data);
    if (!pagina.has_more || !pagina.data.length) return todos;
    depois = pagina.data.at(-1).id;
  }
}

// Endereço que começa com "-" seria lido como opção pelo resend-cli (injeção de argumento).
// O Worker já recusa esses endereços desde 20/11/2026; aqui fica a segunda trava.
const enderecoSeguro = e => /^[a-z0-9!#$%&'*+/=?^_`{|}~][a-z0-9!#$%&'*+/=?^_`{|}~.-]*@[a-z0-9.-]+$/.test(e);
const confirmados = new Set(d1("SELECT email FROM inscricoes WHERE estado = 'confirmado'").map(l => l.email.toLowerCase()));
for (const e of [...confirmados]) {
  if (!enderecoSeguro(e)) { console.warn('endereço fora do padrão ignorado (confira no D1):', JSON.stringify(e)); confirmados.delete(e); }
}
const contatos = contatosResend();
const saidos = contatos.filter(c => c.unsubscribed);
const sobrando = contatos.filter(c => !c.unsubscribed && !confirmados.has(c.email.toLowerCase()));
const noResend = new Set(contatos.map(c => c.email.toLowerCase()));
const faltando = [...confirmados].filter(e => !noResend.has(e));

console.log(`Lista: ${confirmados.size} confirmados. Resend: ${contatos.length} contatos.`);
console.log(`Saíram pelo Resend: ${saidos.length}. Sobrando no Resend: ${sobrando.length}. Faltando no Resend: ${faltando.length}.`);
if (!aplicar) {
  console.log('Simulação. Para aplicar: node scripts/sincronizar-contatos.mjs --aplicar');
  process.exit(0);
}

let falhas = 0;
const tentar = (rotulo, fn) => { try { fn(); } catch (e) { falhas++; console.error(rotulo, String(e.stderr || e.message).slice(0, 200)); } };
for (const c of saidos) {
  tentar('falha ao apagar da lista:', () => d1(`DELETE FROM inscricoes WHERE email = CAST(X'${Buffer.from(c.email.toLowerCase(), 'utf8').toString('hex')}' AS TEXT)`));
  tentar('falha ao apagar contato:', () => resend('contacts', 'delete', c.id, '--yes'));
}
for (const c of sobrando) tentar('falha ao apagar contato:', () => resend('contacts', 'delete', c.id, '--yes'));
for (const email of faltando) tentar('falha ao criar contato:', () => resend('contacts', 'create', '--email', email, '--segment-id', SEGMENTO));
console.log(falhas ? `Terminou com ${falhas} falha(s).` : 'Sincronizado.');
process.exit(falhas ? 1 : 0);
