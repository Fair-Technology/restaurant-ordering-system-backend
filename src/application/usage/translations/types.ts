/**
 * Every piece of wording in the order-limit warning email, for one language. `translations/index.ts`
 * indexes one of these per `MenuLanguage`, so a language that lacks a member does not compile.
 * Control flow stays in `orderLimitWarnings.ts`; only the words live here.
 */
export interface OrderLimitTexts {
  stoppedSubject(shopName: string): string;
  percentSubject(shopName: string, level: number): string;
  stoppedSecond: string;
  limitSecond(limit: number): string;
  acceptedCount(count: number, limit: number): string;
  changePlan: string;
}
