import type { MenuLanguage } from '../../reference/ReferenceLists';
import { de } from './de';
import { en } from './en';
import type { PrivacyNoticeTexts } from './types';

export type { PrivacyNoticeTexts } from './types';

/** One entry per supported language: a language missing here (or a member missing in its file)
 * does not compile. */
export const PRIVACY_NOTICE_TOKENS: Record<MenuLanguage, PrivacyNoticeTexts> = { de, en };
