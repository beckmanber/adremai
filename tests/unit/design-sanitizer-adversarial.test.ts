import { describe, expect, it } from "vitest";
import { validateCss, validateDesign } from "@/lib/design/contract";
import { parseHtml } from "@/lib/design/html";

// Pentest do sanitizador do site (D41, invariante crítico): saída de IA é dado não confiável.
// Nenhum destes payloads pode passar; afrouxar qualquer um reabre XSS, rastreio ou ocultação de conformidade.

describe("parseHtml recusa HTML perigoso", () => {
  const maus = [
    '<script>alert(1)</script>',
    '<SCRIPT>alert(1)</SCRIPT>',
    '<img src=x onerror="alert(1)">',
    '<div onclick="x()">oi</div>',
    '<!-- comentário --><div>x</div>',
    '<!DOCTYPE html>',
    '<?php echo 1 ?>',
    '<style>body{display:none}</style>',
    '<iframe src="https://evil"></iframe>',
    '<a href="javascript:alert(1)">x</a>',
    '<div class=semaspas>x</div>',
    '<svg><use href="#x"/></svg>',
    '<object data="x"></object>',
    '<div style="position:fixed">x</div>',
    '<a href="https://evil.example">x</a>',
    '<base href="https://evil">',
    '<form action="https://evil"></form>',
    '<div>texto > solto</div>',
    '<div>&unknownentity;</div>',
    '<math><mtext></mtext></math>',
  ];
  for (const src of maus) it(`recusa: ${src.slice(0, 40)}`, () => {
    const r = parseHtml(src);
    // ou o parser recusa, ou a árvore resultante é reprovada pela validação
    if (r.ok) {
      const issues = validateDesign({ version: 1, assets: [], tokens: {}, css: "", chrome: {}, home: r.nodes } as unknown,
        { email: "dono@empresa.com", brandFonts: { titulo: "Fraunces", texto: "Instrument Sans" }, palette: { a: "#121310" } } as never);
      expect(issues.length).toBeGreaterThan(0);
    } else {
      expect(r.ok).toBe(false);
    }
  });
});

describe("validateCss bloqueia construções perigosas", () => {
  for (const css of [
    "a{background:url(https://evil/pixel.gif)}",
    "a{background:url(javascript:alert(1))}",
    "body{behavior:url(x.htc)}",
    "a{width:expression(alert(1))}",
    "@import url(https://evil)",
    "@font-face{font-family:x;src:url(https://evil)}",
    ".consentimento{display:none}",
    "*{-moz-binding:url(x)}",
  ]) it(`bloqueia: ${css.slice(0, 40)}`, () => {
    expect(validateCss(css, { imageIds: new Set(), fontIds: new Set() }).length).toBeGreaterThan(0);
  });
});

describe("validateTree recusa esconder/forjar elementos de conformidade e links/imagens externas", () => {
  const ctx = { email: "dono@empresa.com", brandFonts: { titulo: "Fraunces", texto: "Instrument Sans" }, palette: { a: "#121310" } } as never;
  const base = { version: 1, assets: [], tokens: { fonte_titulo: "Fraunces", fonte_texto: "Instrument Sans", cores: {}, raio_px: 4, espacamento: [4, 8, 12, 16] }, css: "", chrome: {} };
  const casos: Record<string, unknown> = {
    "classe reservada de conformidade": [{ tag: "div", class: "consentimento" }],
    "imagem externa": [{ tag: "img", attrs: { src: "https://evil/pixel.gif", alt: "x" } }],
    "src javascript": [{ tag: "img", attrs: { src: "javascript:alert(1)", alt: "x" } }],
    "link externo": [{ tag: "a", attrs: { href: "https://evil.example" }, text: "x" }],
    "mailto de terceiro": [{ tag: "a", attrs: { href: "mailto:outro@x.com" }, text: "x" }],
    "atributo on*": [{ tag: "div", attrs: { onclick: "x()" } }],
    "chave fora do contrato": [{ tag: "div", dangerouslySetInnerHTML: "x" }],
    "tag proibida": [{ tag: "script", text: "alert(1)" }],
  };
  for (const [nome, home] of Object.entries(casos)) it(`recusa: ${nome}`, () => {
    expect(validateDesign({ ...base, home }, ctx).length).toBeGreaterThan(0);
  });
  it("conteúdo limpo não dispara as regras de segurança (controle positivo)", () => {
    const home = [{ tag: "section", children: [{ tag: "h1", text: "Bem-vindo" }, { tag: "a", attrs: { href: "/contato" }, text: "Fale conosco" }, { tag: "img", attrs: { src: "asset:logo", alt: "Logo" } }] }];
    const base2 = { ...base, assets: [{ id: "logo", kind: "image", alt: "Logo", mediaType: "image/png" }] };
    const issues = validateDesign({ ...base2, home }, ctx);
    // pode faltar estrutura de chrome (stub), mas nada do conteúdo pode ser barrado por motivo de segurança:
    const seguranca = issues.filter((i) => /não permitid|proibid|reservada|javascript|externa|script|onclick|atributo|imagem não/i.test(i.problem) && /^home/.test(i.path));
    expect(seguranca).toEqual([]);
  });
});
