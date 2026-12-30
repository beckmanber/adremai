// Cifra do token do Instagram (AES-256-GCM, node:crypto). Única implementação, usada pelo CLI de
// operação (scripts/instagram.mjs) e pelo worker (src/lib/integrations/instagram/account.ts).
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/** Chave de 32 bytes em base64 (IG_TOKEN_KEY), só no ambiente do servidor/worker. */
export function tokenKey(env = process.env) {
  const raw = env.IG_TOKEN_KEY;
  if (!raw) throw new Error("IG_TOKEN_KEY ausente: sem a chave, o token do Instagram não pode ser lido nem gravado");
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("IG_TOKEN_KEY precisa ter 32 bytes em base64 (gere com: openssl rand -base64 32)");
  return key;
}

/** @param {string} token @param {Buffer} key */
export function encryptToken(token, key) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return { cipher: data.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

/** @param {{ cipher: string, iv: string, tag: string }} sealed @param {Buffer} key */
export function decryptToken(sealed, key) {
  const d = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"));
  d.setAuthTag(Buffer.from(sealed.tag, "base64"));
  return Buffer.concat([d.update(Buffer.from(sealed.cipher, "base64")), d.final()]).toString("utf8");
}
