import { FALLBACK_MENU_LANGUAGE, type MenuLanguage } from '../../../../domain/reference/ReferenceLists';
import { de } from './de';
import { en } from './en';
import type { LegalTakedownTexts } from './types';

export type { LegalTakedownTexts } from './types';

/** One entry per supported language: a language missing here does not compile. */
export const LEGAL_TAKEDOWN_TEXTS: Record<MenuLanguage, LegalTakedownTexts> = { de, en };

/** German when the shop's first menu language is `de`; `FALLBACK_MENU_LANGUAGE` (English) otherwise. */
export function legalTakedownTextsFor(firstMenuLanguage: MenuLanguage | undefined): LegalTakedownTexts {
  return LEGAL_TAKEDOWN_TEXTS[firstMenuLanguage === 'de' ? 'de' : FALLBACK_MENU_LANGUAGE];
}
