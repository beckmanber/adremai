import ts from "typescript";
import { FONT_NAMES } from "../agents/creation/brand";

// Checagem estática da composição escrita pelo diretor de vídeo (design de 11/12/2026), ANTES de ir para a
// sandbox. Pela árvore do compilador, não por regex no texto. Defesa em profundidade: a sandbox continua sem
// rede e sem segredos; aqui garantimos marca travada (cor e fonte só pelo kit) e superfície mínima.

export type CompositionViolation = { rule: "import" | "cor" | "fonte" | "proibido" | "tamanho" | "sintaxe"; line: number; detail: string };

export const MAX_COMPOSITION_CHARS = 60_000;
const ALLOWED_IMPORTS = new Set(["react", "remotion", "./kit"]);
const FORBIDDEN_IDS = new Set(["fetch", "eval", "Function", "require", "process", "globalThis", "window", "document", "self", "XMLHttpRequest",
  "WebSocket", "localStorage", "sessionStorage", "indexedDB", "navigator", "importScripts", "Worker", "constructor", "__proto__", "prototype",
  "dangerouslySetInnerHTML", "Date", "performance", "Reflect", "Proxy", "module", "exports", "__dirname", "__filename",
  // Revisão de 11/12/2026: timers com texto, janelas vizinhas, aleatoriedade, console (silenciaria o medidor de estouro),
  // Object.* (monta estilo por fora da árvore) e os ajudantes internos do kit (cor e fonte só os componentes escolhem).
  "console", "setTimeout", "setInterval", "requestAnimationFrame", "queueMicrotask", "top", "parent", "frames", "opener", "location", "crypto",
  "Object", "cor", "fonteTitulo", "fonteTexto", "BrandProvider", "useVideo"]);
/** O que a composição pode importar de cada módulo (tipos são livres). Nada de Img/Audio/Video do remotion: mídia só pelo kit. */
const ALLOWED_NAMES: Record<string, Set<string> | null> = {
  react: new Set(["Fragment", "useMemo", "useCallback"]),
  remotion: new Set(["useCurrentFrame", "useVideoConfig", "interpolate", "spring", "Easing", "Sequence", "Series", "random"]),
  "./kit": null,
};
/** Propriedades de estilo/SVG que pintam ou escolhem fonte: só aceitam o resultado de cor(...) ou fonteTitulo/fonteTexto(...). */
const COLOR_PROPS = new Set(["color", "background", "backgroundColor", "backgroundImage", "fill", "stroke", "borderColor", "border", "borderTop",
  "borderBottom", "borderLeft", "borderRight", "outline", "outlineColor", "boxShadow", "textShadow", "caretColor", "textDecorationColor",
  "stopColor", "floodColor", "lightingColor", "filter", "WebkitTextStroke", "columnRule", "accentColor"]);
const FONT_PROPS = new Set(["fontFamily", "font"]);
const COLOR_FNS = new Set(["cor"]);
const FONT_FNS = new Set(["fonteTitulo", "fonteTexto"]);
const NAMED_COLORS = new Set(("aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood cadetblue " +
  "chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray darkgreen darkgrey darkkhaki darkmagenta " +
  "darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink " +
  "deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey " +
  "honeydew hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow " +
  "lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray lightslategrey lightsteelblue lightyellow lime " +
  "limegreen linen magenta maroon mediumaquamarine mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen " +
  "mediumturquoise mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid " +
  "palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple rebeccapurple red rosybrown royalblue " +
  "saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan teal thistle " +
  "tomato turquoise violet wheat white whitesmoke yellow yellowgreen transparent currentcolor").split(" "));
const GENERIC_FONTS = new Set(["serif", "sans-serif", "monospace", "cursive", "fantasy", "system-ui", "ui-serif", "ui-sans-serif", "ui-monospace"]);
const FONTS_LOWER = new Set(FONT_NAMES.map((f) => f.toLowerCase()));
const COLOR_FN = /\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\s*\(/i;
const HEX = /#[0-9a-f]{3,8}\b/i;
/** Pedaço que termina em "#" (ou "#" + hex parcial) antes de uma interpolação: cor sendo montada. */
const HEX_TAIL = /#[0-9a-f]{0,7}$/i;

function colorIn(text: string): boolean {
  const s = text.trim().toLowerCase();
  return HEX.test(text) || COLOR_FN.test(text) || NAMED_COLORS.has(s);
}
function fontIn(text: string): boolean {
  const parts = text.split(",").map((p) => p.trim().replace(/^["']|["']$/g, "").toLowerCase());
  return parts.some((p) => FONTS_LOWER.has(p) || GENERIC_FONTS.has(p));
}

function calleeName(e: ts.Expression): string | null {
  let x = e;
  while (ts.isParenthesizedExpression(x) || ts.isAsExpression(x)) x = x.expression;
  return ts.isCallExpression(x) && ts.isIdentifier(x.expression) ? x.expression.text : null;
}

/** Identificador usado como valor (não nome de prop, de atributo JSX ou de membro acessado com ponto). */
function isReference(n: ts.Identifier): boolean {
  const p = n.parent;
  if (ts.isJsxAttribute(p) && p.name === n) return false;
  if ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isMethodDeclaration(p) || ts.isPropertyDeclaration(p)) && p.name === n) return false;
  if (ts.isPropertyAccessExpression(p) && p.name === n) return false;
  if (ts.isBindingElement(p) && p.propertyName === n) return false;
  if (ts.isImportSpecifier(p) && p.propertyName === n) return false;
  return true;
}

export function checkComposition(source: string): { ok: boolean; violations: CompositionViolation[] } {
  const violations: CompositionViolation[] = [];
  if (source.length > MAX_COMPOSITION_CHARS) {
    violations.push({ rule: "tamanho", line: 1, detail: `${source.length} caracteres (máx. ${MAX_COMPOSITION_CHARS})` });
    return { ok: false, violations };
  }
  const out = ts.transpileModule(source, { reportDiagnostics: true, fileName: "Video.tsx",
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } });
  for (const d of out.diagnostics ?? []) violations.push({ rule: "sintaxe", line: 1, detail: ts.flattenDiagnosticMessageText(d.messageText, "\n") });
  const sf = ts.createSourceFile("Video.tsx", source, ts.ScriptTarget.ES2022, true, ts.ScriptKind.TSX);
  const at = (n: ts.Node) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
  const add = (rule: CompositionViolation["rule"], n: ts.Node, detail: string) => violations.push({ rule, line: at(n), detail });

  const exported: string[] = [];
  const checkPaint = (name: string, value: ts.Node | undefined, n: ts.Node) => {
    if (!value) return;
    const v = ts.isJsxExpression(value) ? value.expression : value;
    if (!v) return;
    if (COLOR_PROPS.has(name) && !COLOR_FNS.has(calleeName(v as ts.Expression) ?? "")) add("cor", n, `${name} só aceita cor(...)`);
    if (FONT_PROPS.has(name) && !FONT_FNS.has(calleeName(v as ts.Expression) ?? "")) add("fonte", n, `${name} só aceita fonteTitulo/fonteTexto(...)`);
  };

  const visit = (n: ts.Node) => {
    if (ts.isImportDeclaration(n) && ts.isStringLiteral(n.moduleSpecifier)) {
      const mod = n.moduleSpecifier.text;
      if (!ALLOWED_IMPORTS.has(mod)) add("import", n, mod);
      const allowed = ALLOWED_NAMES[mod];
      const b = n.importClause;
      if (allowed && b && !b.isTypeOnly) {
        if (b.name) add("import", n, `${mod} (import padrão)`);
        if (b.namedBindings && ts.isNamespaceImport(b.namedBindings)) add("import", n, `${mod} (import *)`);
        if (b.namedBindings && ts.isNamedImports(b.namedBindings)) {
          for (const el of b.namedBindings.elements) if (!el.isTypeOnly && !allowed.has((el.propertyName ?? el.name).text)) add("import", el, `${mod}.${(el.propertyName ?? el.name).text}`);
        }
      }
    }
    // Só componentes (do kit ou definidos aqui): elemento HTML/SVG direto escaparia da marca e do medidor de estouro.
    if ((ts.isJsxOpeningElement(n) || ts.isJsxSelfClosingElement(n)) && ts.isIdentifier(n.tagName) && /^[a-z]/.test(n.tagName.text)) {
      add("proibido", n, `elemento <${n.tagName.text}> direto (use componentes do kit)`);
    }
    if (ts.isJsxAttribute(n) && ["style", "className", "src", "href"].includes(n.name.getText(sf))) add("proibido", n, `atributo ${n.name.getText(sf)}`);
    if (ts.isJsxSpreadAttribute(n)) add("proibido", n, "espalhar props em JSX");
    if (ts.isComputedPropertyName(n)) add("proibido", n, "chave calculada em objeto");
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && /:\/\/|^\s*(data|blob|javascript):/i.test(n.text)) add("proibido", n, "URL");
    if (ts.isExportDeclaration(n) || ts.isExportAssignment(n)) add("sintaxe", n, "só `export const Video` é permitido");
    if (ts.isVariableStatement(n) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) {
      for (const d of n.declarationList.declarations) exported.push(d.name.getText(sf));
    }
    if ((ts.isFunctionDeclaration(n) || ts.isClassDeclaration(n)) && n.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) exported.push(n.name?.text ?? "default");
    if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword) add("proibido", n, "import()");
    if (ts.isMetaProperty(n)) add("proibido", n, "import.meta");
    if (ts.isIdentifier(n) && FORBIDDEN_IDS.has(n.text) && isReference(n)) add("proibido", n, n.text);
    if (ts.isJsxAttribute(n) && n.name.getText(sf) === "dangerouslySetInnerHTML") add("proibido", n, "dangerouslySetInnerHTML");
    if (ts.isPropertyAccessExpression(n) && n.name.text === "random" && n.expression.getText(sf) === "Math") add("proibido", n, "Math.random (use rand do kit)");
    if (ts.isElementAccessExpression(n) && !ts.isNumericLiteral(n.argumentExpression) && !ts.isIdentifier(n.argumentExpression)) {
      add("proibido", n, "acesso por chave calculada");
    }
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) {
      if (colorIn(n.text)) add("cor", n, n.text.slice(0, 40));
      if (fontIn(n.text)) add("fonte", n, n.text.slice(0, 40));
    }
    if (ts.isTemplateExpression(n)) {
      const parts = [n.head.text, ...n.templateSpans.map((s) => s.literal.text)];
      if (parts.some(colorIn) || [n.head.text, ...n.templateSpans.slice(0, -1).map((s) => s.literal.text)].some((p) => HEX_TAIL.test(p))) add("cor", n, "cor montada em template");
    }
    if (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken && ts.isStringLiteral(n.left) && HEX_TAIL.test(n.left.text)) add("cor", n, "cor montada por concatenação");
    if (ts.isPropertyAssignment(n)) checkPaint(n.name.getText(sf).replace(/^["']|["']$/g, ""), n.initializer, n);
    if (ts.isShorthandPropertyAssignment(n) && (COLOR_PROPS.has(n.name.text) || FONT_PROPS.has(n.name.text))) add(COLOR_PROPS.has(n.name.text) ? "cor" : "fonte", n, n.name.text);
    if (ts.isJsxAttribute(n)) checkPaint(n.name.getText(sf), n.initializer, n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  if (exported.length !== 1 || exported[0] !== "Video") violations.push({ rule: "sintaxe", line: 1, detail: `exports: ${exported.join(", ") || "nenhum"} (esperado só Video)` });
  return { ok: violations.length === 0, violations };
}
