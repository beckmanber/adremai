import { createHash } from "node:crypto";
import type { Files } from "./package";

// Commit git calculado sem executar git (objetos blob/tree/commit no formato do git).
// O mesmo conteúdo, autor, data e mensagem produzem o mesmo SHA que `git commit`
// produziria: o pacote pode ser publicado num repositório mantendo o SHA aprovado.

const sha1 = (data: Buffer) => createHash("sha1").update(data).digest();
const object = (type: string, body: Buffer) => sha1(Buffer.concat([Buffer.from(`${type} ${body.length}\0`), body]));

type Tree = { [name: string]: Tree | Buffer };

function treeHash(node: Tree): Buffer {
  // Ordem do git: por nome, com diretórios comparados como "nome/".
  const entries = Object.keys(node).map((name) => ({ name, sub: node[name] }))
    .sort((a, b) => {
      const ka = a.sub instanceof Buffer ? a.name : `${a.name}/`;
      const kb = b.sub instanceof Buffer ? b.name : `${b.name}/`;
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
  const parts = entries.map(({ name, sub }) => sub instanceof Buffer
    ? Buffer.concat([Buffer.from(`100644 ${name}\0`), sub])
    : Buffer.concat([Buffer.from(`40000 ${name}\0`), treeHash(sub as Tree)]));
  return object("tree", Buffer.concat(parts));
}

export type CommitInput = { files: Files; parent?: string | null; message: string; author: { name: string; email: string }; timestamp: number };

export function computeCommit(c: CommitInput): { commitSha: string; treeSha: string } {
  const root: Tree = {};
  for (const [path, content] of Object.entries(c.files)) {
    const parts = path.split("/");
    let node = root;
    for (const dir of parts.slice(0, -1)) node = (node[dir] ??= {}) as Tree;
    node[parts.at(-1)!] = object("blob", Buffer.from(content, "utf8"));
  }
  const tree = treeHash(root).toString("hex");
  const who = `${c.author.name} <${c.author.email}> ${Math.floor(c.timestamp / 1000)} +0000`;
  const body = [`tree ${tree}`, ...(c.parent ? [`parent ${c.parent}`] : []), `author ${who}`, `committer ${who}`, "", c.message, ""].join("\n");
  return { commitSha: object("commit", Buffer.from(body, "utf8")).toString("hex"), treeSha: tree };
}
