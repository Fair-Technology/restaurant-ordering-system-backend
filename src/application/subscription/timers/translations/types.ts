/**
 * Every piece of wording in the payment-grace warning email, for one language.
 * Control flow stays in `paymentGraceEmail.ts`; only the words live here.
 */
export interface PaymentGraceTexts {
  /** BCP-47 tag for `Intl` date formatting. */
  intlLocale: string;
  lastReminderPrefix: string;
  limitSuffix(limit: number): string;
  subject(lastReminder: string, shopName: string, date: string): string;
  body(date: string, defaultPlanName: string, limit: string): string;
  updatePayment: string;
}
