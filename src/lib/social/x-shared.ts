// Constantes dos tweets sobre a empresa (sem dependência de servidor: usadas também pela interface).

/** Conta oficial do Adremai no X (fundador, 09/11/2026). */
export const X_HANDLE = "@adremaiofficial";
export const X_CONSENT_VERSION = "x-negocio/1.0";
export const X_CONSENT_TEXT = `O Adremai vai escrever e publicar, na conta ${X_HANDLE}, tweets sobre o seu negócio a partir do nome, da ideia, do público e da proposta registrados aqui. ` +
  "O tweet é público. Não inclui dados pessoais, números, preços nem links. Você pode parar quando quiser; o que já saiu continua no X.";

export const FREQUENCIES = ["uma_vez", "diaria", "dias_uteis", "semanal"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const FREQUENCY_LABEL: Record<Frequency, [string, string]> = {
  uma_vez: ["Uma vez", "um tweet agora"], diaria: ["Todo dia", "~30 tweets/mês"], dias_uteis: ["Dias úteis", "~22 tweets/mês"], semanal: ["Toda semana", "~4 tweets/mês"],
};
export const DEFAULT_HOUR = 12;
