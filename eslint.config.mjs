import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Build temporário do `trigger dev`.
    ".trigger/**",
    // Landing estática de adremai.com (HTML/JS próprios, fora do app Next).
    "landing/**",
    // Skills de agentes de terceiros (Remotion): exemplos, não código do Adremai.
    ".agents/**",
    ".claude/skills/**",
    // Cópias de trabalho (git worktree) para deploy limpo: código de outro commit.
    ".claude/worktrees/**",
    // Bundle e renders do Remotion (gerados; fonte em videos/src).
    "videos/build/**",
    "videos/out/**",
  ]),
]);

export default eslintConfig;
