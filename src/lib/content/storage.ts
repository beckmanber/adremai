import { readFile } from "node:fs/promises";
import { createClient } from "@supabase/supabase-js";

// Arquivos dos Reels no Storage do Supabase, em bucket PRIVADO. A Meta busca o vídeo e a capa por
// URL assinada e temporária (gerada na hora de criar o contêiner), nunca por link público permanente.
// Só servidor/worker: usa a chave secret.

const BUCKET_MAX_BYTES = 50 * 1024 * 1024;
export const BUCKET = "conteudo-instagram";
/** Validade da URL assinada: cobre o processamento da Meta (até alguns minutos) com folga. */
export const SIGNED_URL_SECONDS = 2 * 60 * 60;

export interface MediaStore {
  ensureBucket(): Promise<void>;
  upload(path: string, file: string, contentType: string): Promise<void>;
  signedUrl(path: string, seconds?: number): Promise<string>;
}

/** `bucket`: o do Instagram por padrão; o gerador de vídeos usa o próprio (estudio-videos), também privado. */
export function supabaseMediaStore(env: NodeJS.ProcessEnv = process.env, bucket: string = BUCKET): MediaStore {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Storage não configurado: NEXT_PUBLIC_SUPABASE_URL e SUPABASE_SECRET_KEY (só no servidor)");
  // O plano do Supabase limita cada arquivo a 50 MB (o bucket não pode passar disso; a Meta aceita até 300 MB).
  // Um Reel de até 60 s em 1080×1920 fica em torno de 10 MB.
  const sb = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  return {
    async ensureBucket() {
      const { data } = await sb.storage.getBucket(bucket);
      if (data) return;
      const { error } = await sb.storage.createBucket(bucket, { public: false, fileSizeLimit: BUCKET_MAX_BYTES, allowedMimeTypes: ["video/mp4", "image/jpeg", "audio/mpeg"] });
      if (error && !/already exists/i.test(error.message)) throw new Error(`bucket: ${error.message}`);
    },
    async upload(path, file, contentType) {
      const { error } = await sb.storage.from(bucket).upload(path, await readFile(file), { contentType, upsert: true });
      if (error) throw new Error(`upload ${path}: ${error.message}`);
    },
    async signedUrl(path, seconds = SIGNED_URL_SECONDS) {
      const { data, error } = await sb.storage.from(bucket).createSignedUrl(path, seconds);
      if (error || !data?.signedUrl) throw new Error(`url assinada ${path}: ${error?.message ?? "sem url"}`);
      return data.signedUrl;
    },
  };
}
