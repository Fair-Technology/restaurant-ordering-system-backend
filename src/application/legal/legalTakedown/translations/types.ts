/**
 * Every piece of wording in the legal-overdue emails, for one language.
 * Control flow stays in `legalTakedownEmail.ts`; only the words live here.
 */
export interface LegalTakedownTexts {
  /** BCP-47 tag for `Intl` date formatting. */
  intlLocale: string;
  /** The document's name as the owner knows it, by `LegalTakedownDocument`. */
  documentNames: { dpa: string; privacy_notice: string; platform_terms: string };
  appeared: { subject(shopName: string, document: string): string; body(document: string, deadline: string): string };
  /** `days` is 14 or 3. */
  reminder: { subject(shopName: string, document: string, days: number): string; body(document: string, deadline: string, days: number): string };
  takedown: { subject(shopName: string): string; body(documents: string, date: string): string };
  joiner: string; // between document names: "A and B"
  openLegalPage: string;
}
