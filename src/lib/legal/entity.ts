// Identificação do controlador (LGPD art. 9º, III e IV). Vem do ambiente (.env.local, fora do
// Git) para não fixar dados pessoais no código. Campo ausente aparece como "[… a informar]" e é
// pendência de publicação (R15): nunca inventamos razão social, CNPJ ou CPF.
//
// Pessoa física (ADREMAI_LEGAL_KIND=pf): os termos mostram o nome e o canal de contato; o CPF fica
// só no ambiente e não é exibido (a LGPD exige identificação e contato, não o número). Antes de
// vender online, o Decreto 7.962/2013 (art. 2º) exige CPF/CNPJ e endereço visíveis: `salesReady`.

export type LegalEntity = {
  name: string; contact: string; identification: string;
  /** Identificação e contato presentes (LGPD). */
  complete: boolean;
  /** Pronto para comércio eletrônico (documento e endereço exibidos). */
  salesReady: boolean;
  missing: string[];
};

export function legalEntity(env: Record<string, string | undefined> = process.env): LegalEntity {
  const pf = env.ADREMAI_LEGAL_KIND?.trim() === "pf";
  const name = env.ADREMAI_LEGAL_NAME?.trim();
  const document = env.ADREMAI_LEGAL_DOCUMENT?.trim();
  const address = env.ADREMAI_LEGAL_ADDRESS?.trim();
  const contact = env.ADREMAI_PRIVACY_EMAIL?.trim();
  const missing = [!name && "name", !contact && "contact", !pf && !document && "document", !pf && !address && "address"].filter(Boolean) as string[];
  const shownName = name || "[razão social a informar]";
  const identification = pf
    ? `${shownName}, pessoa física responsável pelo Adremai`
    : `${shownName} (${document || "[CNPJ a informar]"}), ${address || "[endereço a informar]"}`;
  return {
    name: shownName, contact: contact || "[e-mail de privacidade a informar]", identification,
    complete: missing.length === 0,
    salesReady: missing.length === 0 && !pf,
    missing,
  };
}
