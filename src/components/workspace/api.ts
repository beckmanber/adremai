"use client";

export type ApiResult<T = unknown> = { ok: true; data: T } | { ok: false; message: string; status: number };

export async function api<T = unknown>(path: string, body?: unknown, method: "POST" | "PATCH" = "POST"): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, body === undefined
      ? { cache: "no-store" }
      : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) return { ok: false, message: "Sua sessão expirou. Entre de novo.", status: 401 };
    if (!res.ok) return { ok: false, message: data.issues?.[0]?.message ?? data.message ?? "Não foi possível concluir.", status: res.status };
    return { ok: true, data: data as T };
  } catch {
    return { ok: false, message: "Sem conexão. Verifique a internet e tente de novo.", status: 0 };
  }
}
