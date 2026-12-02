import { describe, it, expect } from 'vitest';
import { CONTENT_REPORT_CATEGORIES, isContentReportCategory, normalizeContentReportReason } from '../../../src/domain/contentReport/ContentReport';

describe('isContentReportCategory', () => {
  it('accepts every listed category', () => {
    expect(CONTENT_REPORT_CATEGORIES).toHaveLength(6);
    for (const c of CONTENT_REPORT_CATEGORIES) expect(isContentReportCategory(c)).toBe(true);
  });

  it('rejects anything else', () => {
    for (const v of ['weapons', '', undefined, null, 1, {}]) expect(isContentReportCategory(v)).toBe(false);
  });
});

describe('normalizeContentReportReason', () => {
  it('trims, lower-cases and collapses whitespace runs', () => {
    expect(normalizeContentReportReason('  Selling \t FAKE\n\n watches  ')).toBe('selling fake watches');
  });

  it('keeps punctuation', () => {
    expect(normalizeContentReportReason('Fake, watches!')).toBe('fake, watches!');
  });
});
