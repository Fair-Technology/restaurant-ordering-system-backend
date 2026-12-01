import { describe, expect, it } from 'vitest';
import { SUPPORTED_MENU_LANGUAGES } from '../../../../src/domain/reference/ReferenceLists';
import { EMAIL_TEXTS } from '../../../../src/application/order/notifications/translations';
import { de } from '../../../../src/application/order/notifications/translations/de';
import { en } from '../../../../src/application/order/notifications/translations/en';

describe('order-email translation files', () => {
  it('de and en define exactly the same keys', () => {
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
  });

  it('reject sentences cover the same reasons in both languages', () => {
    expect(Object.keys(de.rejectSentences).sort()).toEqual(Object.keys(en.rejectSentences).sort());
  });

  it('every supported language has a translation file', () => {
    for (const lang of SUPPORTED_MENU_LANGUAGES) expect(EMAIL_TEXTS[lang]).toBeDefined();
    expect(Object.keys(EMAIL_TEXTS).sort()).toEqual([...SUPPORTED_MENU_LANGUAGES].sort());
  });
});
