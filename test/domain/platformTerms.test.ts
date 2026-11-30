import { describe, expect, it } from 'vitest';
import {
  canPublishPlatformTerms,
  DEFAULT_PLATFORM_TERMS,
  isPlatformTermsPublished,
  PLATFORM_TERMS_MAX_CHARS,
  PLATFORM_TERMS_MIN_CHARS,
  validatePlatformTermsDraftInput,
} from '../../src/domain/legal/platformTerms';
import { LEGAL_TEXT_MAX_CHARS, MIN_LEGAL_TEXT_CHARS } from '../../src/domain/legal/legalTexts';
import { PUBLISHED_TERMS } from '../fixtures/legal';

describe('platform terms domain', () => {
  it('limits match the restaurant terms limits', () => {
    expect(PLATFORM_TERMS_MIN_CHARS).toBe(MIN_LEGAL_TEXT_CHARS);
    expect(PLATFORM_TERMS_MAX_CHARS).toBe(LEGAL_TEXT_MAX_CHARS.terms);
  });

  it('default is empty and unpublished', () => {
    expect(DEFAULT_PLATFORM_TERMS.draft).toEqual({ de: '', en: '' });
    expect(isPlatformTermsPublished(DEFAULT_PLATFORM_TERMS)).toBe(false);
    expect(isPlatformTermsPublished(PUBLISHED_TERMS)).toBe(true);
  });

  describe('validatePlatformTermsDraftInput', () => {
    it('accepts an empty or short draft (no minimum on save)', () => {
      expect(validatePlatformTermsDraftInput({ de: '' })).toEqual({ de: '', en: '' });
      expect(validatePlatformTermsDraftInput({ de: 'kurz', en: 'short' })).toEqual({ de: 'kurz', en: 'short' });
    });

    it('trims both languages and defaults a missing/null en to empty', () => {
      expect(validatePlatformTermsDraftInput({ de: '  hallo \n', en: '  hi ' })).toEqual({ de: 'hallo', en: 'hi' });
      expect(validatePlatformTermsDraftInput({ de: 'x', en: null })).toEqual({ de: 'x', en: '' });
    });

    it('rejects a non-object body and non-string fields', () => {
      for (const bad of [null, undefined, 'x', 5, [], { en: 'x' }, { de: 5 }, { de: 'x', en: 5 }]) {
        expect(typeof validatePlatformTermsDraftInput(bad)).toBe('string');
      }
    });

    it('enforces the max length per language after trimming', () => {
      const max = 'a'.repeat(PLATFORM_TERMS_MAX_CHARS);
      expect(validatePlatformTermsDraftInput({ de: max, en: max })).toEqual({ de: max, en: max });
      expect(validatePlatformTermsDraftInput({ de: `${max}a` })).toMatch(/^de must be at most/);
      expect(validatePlatformTermsDraftInput({ de: 'x', en: `${max}a` })).toMatch(/^en must be at most/);
      expect(validatePlatformTermsDraftInput({ de: ` ${max} ` })).toEqual({ de: max, en: '' });
    });
  });

  describe('canPublishPlatformTerms', () => {
    it('needs German text of at least the minimum (trimmed); English may stay empty', () => {
      expect(canPublishPlatformTerms({ de: 'a'.repeat(PLATFORM_TERMS_MIN_CHARS), en: '' })).toBe(true);
      expect(canPublishPlatformTerms({ de: 'a'.repeat(PLATFORM_TERMS_MIN_CHARS - 1), en: '' })).toBe(false);
      expect(canPublishPlatformTerms({ de: ` ${'a'.repeat(PLATFORM_TERMS_MIN_CHARS - 1)} `, en: '' })).toBe(false);
      expect(canPublishPlatformTerms({ de: '', en: 'e'.repeat(500) })).toBe(false);
    });
  });
});
