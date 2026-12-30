/** Minúsculas e sem acento, para comparar textos em português ("Não" → "nao"). */
export const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Só letras e números, sem acento ("Lumora Pay!" → "lumorapay"). */
export const compact = (s: string) => fold(s).replace(/[^a-z0-9]/g, "");
