import { FALLBACK_MENU_LANGUAGE, type MenuLanguage } from '../../../../domain/reference/ReferenceLists';
import { de } from './de';
import { en } from './en';
import type { PaymentGraceTexts } from './types';

export type { PaymentGraceTexts } from './types';

/** One entry per supported language: a language missing here does not compile. */
export const PAYMENT_GRACE_TEXTS: Record<MenuLanguage, PaymentGraceTexts> = { de, en };

/** German when the shop's first menu language is `de`; `FALLBACK_MENU_LANGUAGE` (English) otherwise. */
export function paymentGraceTextsFor(firstMenuLanguage: MenuLanguage | undefined): PaymentGraceTexts {
  return PAYMENT_GRACE_TEXTS[firstMenuLanguage === 'de' ? 'de' : FALLBACK_MENU_LANGUAGE];
}
