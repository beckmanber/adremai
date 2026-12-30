// Gera landing/dist/privacidade.html a partir da Política de Privacidade da plataforma
// (src/lib/legal/documents.ts), para o texto público ser sempre o mesmo da plataforma.
// Uso (na raiz do repositório): node landing/scripts/gerar-privacidade.mjs
// Lê a identificação do controlador do .env.local (ADREMAI_LEGAL_*, ADREMAI_PRIVACY_EMAIL) sem imprimi-la.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEGAL_DOCS } from '../../src/lib/legal/documents.ts';
import { legalEntity } from '../../src/lib/legal/entity.ts';

const raiz = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const env = {};
for (const linha of readFileSync(resolve(raiz, '.env.local'), 'utf8').split('\n')) {
  const m = linha.match(/^(ADREMAI_LEGAL_[A-Z_]+|ADREMAI_PRIVACY_EMAIL)=(.*)$/);
  if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}
const entidade = legalEntity(env);
if (!entidade.complete) {
  console.error('Identificação do controlador incompleta:', entidade.missing.join(', '));
  process.exit(1);
}

const esc = t => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const doc = LEGAL_DOCS.privacidade;
const corpo = doc.blocks(entidade).map(b => {
  switch (b.t) {
    case 'h': return `<h2>${esc(b.text)}</h2>`;
    case 'p': return `<p>${esc(b.text)}</p>`;
    case 'list': return `<ul>${b.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`;
    case 'fields': return `<dl>${b.items.map(i => `<dt>${esc(i.label)}</dt><dd>${esc(i.value)}</dd>`).join('')}</dl>`;
    case 'note': return `<p>${esc(b.text)}</p>`;
    default: throw new Error(`bloco sem renderização: ${b.t}`);
  }
}).join('\n');

const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#141310"><link rel="icon" href="/symbol.svg"><link rel="canonical" href="https://adremai.com/privacidade"><title>${esc(doc.title)} · Adremai</title><meta name="description" content="Como o Adremai trata dados pessoais, em linguagem direta e conforme a LGPD (Lei 13.709/2018)."><meta property="og:type" content="website"><meta property="og:site_name" content="Adremai"><meta property="og:locale" content="pt_BR"><meta property="og:url" content="https://adremai.com/privacidade"><meta property="og:title" content="Política de Privacidade · Adremai"><meta property="og:description" content="Como o Adremai trata dados pessoais, em linguagem direta e conforme a LGPD (Lei 13.709/2018)."><meta property="og:image" content="https://adremai.com/og.png"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta name="twitter:card" content="summary_large_image"><link rel="stylesheet" href="/lista.css"></head><body class="politica-page"><main class="politica">
<a class="voltar" href="/">← Voltar ao Adremai</a>
<small>ADREMAI</small>
<h1>${esc(doc.title)}</h1>
<p class="meta">Versão ${esc(doc.version)} · Atualizada em ${esc(doc.updated)}</p>
${corpo}
</main></body></html>
`;
writeFileSync(resolve(raiz, 'landing/dist/privacidade.html'), html);
console.log(`privacidade.html gerado (versão ${doc.version}).`);
