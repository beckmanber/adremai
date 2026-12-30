// Senha do titular com scrypt e sessões opacas (hash no banco).
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { sha256, token } from "./http.mjs";

const PARAMS = { N: 16384, r: 8, p: 1 };
export const SESSION_HOURS = 8;

export function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64, PARAMS);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export function verifyPassword(password, stored) {
  const [alg, salt, key] = String(stored).split("$");
  if (alg !== "scrypt") return false;
  const expected = Buffer.from(key, "base64");
  const actual = scryptSync(password, Buffer.from(salt, "base64"), expected.length, PARAMS);
  return timingSafeEqual(actual, expected);
}

export function createSession(db, now) {
  const t = token();
  db.prepare("insert into sessions (token_hash, expires_at) values (?, ?)").run(sha256(t), now + SESSION_HOURS * 3600_000);
  return t;
}

export function validSession(db, t, now) {
  if (!t) return false;
  const row = db.prepare("select expires_at from sessions where token_hash = ?").get(sha256(t));
  return !!row && row.expires_at > now;
}

export function endSession(db, t) {
  if (t) db.prepare("delete from sessions where token_hash = ?").run(sha256(t));
}
