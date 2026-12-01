import type { MenuLanguage } from '../../../../domain/reference/ReferenceLists';
import { de } from './de';
import { en } from './en';
import type { EmailTexts } from './types';

export type { EmailTexts } from './types';

/** One entry per supported language: a language missing here (or a member missing in its file) does not compile. */
export const EMAIL_TEXTS: Record<MenuLanguage, EmailTexts> = { de, en };
