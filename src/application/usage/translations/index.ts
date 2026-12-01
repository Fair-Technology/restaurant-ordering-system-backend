import { FALLBACK_MENU_LANGUAGE, type MenuLanguage } from '../../../domain/reference/ReferenceLists';
import { de } from './de';
import { en } from './en';
import type { OrderLimitTexts } from './types';

export type { OrderLimitTexts } from './types';

/** One entry per supported language: a language missing here does not compile. */
export const ORDER_LIMIT_TEXTS: Record<MenuLanguage, OrderLimitTexts> = { de, en };

/** German when the shop's first menu language is `de`; `FALLBACK_MENU_LANGUAGE` (English) otherwise. */
export function orderLimitTextsFor(firstMenuLanguage: MenuLanguage | undefined): OrderLimitTexts {
  return ORDER_LIMIT_TEXTS[firstMenuLanguage === 'de' ? 'de' : FALLBACK_MENU_LANGUAGE];
}
