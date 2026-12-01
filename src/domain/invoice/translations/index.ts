import type { MenuLanguage } from '../../reference/ReferenceLists';
import { de } from './de';
import { en } from './en';
import type { InvoiceV2Texts } from './types';

export type { InvoiceV2Texts } from './types';

/** One entry per supported language: a language missing here (or a member missing in its file) does not compile. */
export const INVOICE_TOKENS: Record<MenuLanguage, InvoiceV2Texts> = { de, en };
