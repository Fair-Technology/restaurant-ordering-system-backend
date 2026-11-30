import { LegalLanguage } from './impressum';

export interface PlatformTermsVersion {
  version: string; // crypto.randomUUID(), assigned at publish time
  text: Record<LegalLanguage, string>; // de non-empty at publish time; en may be ''
  publishedAt: string; // ISO
  publishedBy: string; // superadmin actor id
}

export interface PlatformTerms {
  id: 'platform_terms';
  draft: Record<LegalLanguage, string>; // in-progress text, independent of what is published
  current: PlatformTermsVersion | null; // null = never published: nothing changes for restaurants
  history: PlatformTermsVersion[]; // every published version, oldest first; last === current
  updatedAt: string | null; // draft last saved at
  updatedBy: string | null; // superadmin who last saved the draft
}

export const DEFAULT_PLATFORM_TERMS: PlatformTerms = {
  id: 'platform_terms',
  draft: { de: '', en: '' },
  current: null,
  history: [],
  updatedAt: null,
  updatedBy: null,
};

export const PLATFORM_TERMS_MIN_CHARS = 50; // German only; same threshold as MIN_LEGAL_TEXT_CHARS
export const PLATFORM_TERMS_MAX_CHARS = 20000; // both languages; same as LEGAL_TEXT_MAX_CHARS.terms

export const PLATFORM_TERMS_CHANGED_ERROR =
  'The platform terms and conditions have changed — reload and accept the current version';

export function isPlatformTermsPublished(terms: PlatformTerms): boolean {
  return terms.current !== null;
}

/**
 * Validates a draft-save payload `{ de: string; en?: string }`. No minimum length here — an empty
 * or partial draft is always saveable; the minimum is enforced only at publish time.
 */
export function validatePlatformTermsDraftInput(input: unknown): Record<LegalLanguage, string> | string {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return 'Body must be an object with de and optionally en';
  }
  const raw = input as Record<string, unknown>;
  if (typeof raw.de !== 'string') return 'de must be a string';
  if (raw.en !== undefined && raw.en !== null && typeof raw.en !== 'string') return 'en must be a string';
  const de = raw.de.trim();
  const en = typeof raw.en === 'string' ? raw.en.trim() : '';
  if (de.length > PLATFORM_TERMS_MAX_CHARS) return `de must be at most ${PLATFORM_TERMS_MAX_CHARS} characters`;
  if (en.length > PLATFORM_TERMS_MAX_CHARS) return `en must be at most ${PLATFORM_TERMS_MAX_CHARS} characters`;
  return { de, en };
}

/** Publish-time check: can the current draft become a new version? */
export function canPublishPlatformTerms(draft: Record<LegalLanguage, string>): boolean {
  return draft.de.trim().length >= PLATFORM_TERMS_MIN_CHARS;
}
