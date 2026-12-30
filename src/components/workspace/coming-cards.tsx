"use client";

import { Section, ToolBtn } from "./kit";

// Meta Ads (fundador, 09/11/2026): fica no painel antes de funcionar, "depois eu integro". O botão aparece
// desativado e diz isso; nada aqui simula conexão, campanha, verba ou métrica. Mídia virou o Estúdio (studio.tsx).

const SOON = "Em breve";

export function MetaAdsCard() {
  return (
    <Section title="Meta Ads" id="meta">
      <p className="text-sm text-muted">Anúncios no Facebook e no Instagram, com verba e período aprovados por você.</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <ToolBtn disabled title={SOON}>Conectar conta de anúncios</ToolBtn>
        <span className="text-xs text-muted">{SOON}</span>
      </div>
    </Section>
  );
}
