// Banco embutido (node:sqlite). Um arquivo por instalação; nenhuma credencial externa.
import { DatabaseSync } from "node:sqlite";

export function openDb(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    pragma journal_mode = wal;
    pragma foreign_keys = on;
    create table if not exists requests (
      id text primary key, created_at integer not null, updated_at integer not null,
      status text not null, email text not null, fields text not null, notes text not null default '',
      retention_until integer not null);
    create index if not exists requests_email on requests (email);
    create table if not exists rights_requests (
      id text primary key, created_at integer not null, kind text not null, email text not null,
      details text not null default '', status text not null default 'aberto', handled_at integer, outcome text);
    create table if not exists access_log (
      ts integer not null, ip text not null, method text not null, path text not null, status integer not null);
    create index if not exists access_log_ts on access_log (ts);
    create table if not exists owner (id integer primary key check (id = 1), email text not null, pass text not null, created_at integer not null);
    create table if not exists sessions (token_hash text primary key, expires_at integer not null);
    create table if not exists consent_log (
      id text primary key, ts integer not null, choice text not null, policy_version text not null);
  `);
  return db;
}
