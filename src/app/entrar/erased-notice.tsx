"use client";

import { useSearchParams } from "next/navigation";

// Aviso depois de excluir a conta (R16): o acesso já acabou; o expurgo termina em até 30 dias.
export function ErasedNotice() {
  if (useSearchParams().get("conta") !== "excluida") return null;
  return (
    <p role="status" className="mb-6 border border-line bg-paper-sunken p-3 text-sm">
      Sua conta foi excluída. O acesso já acabou e a remoção dos dados termina em até 30 dias.
    </p>
  );
}
