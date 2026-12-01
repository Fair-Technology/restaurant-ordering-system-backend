import { describe, expect, it } from 'vitest';
import {
  calendarDaysBetween,
  LEGAL_TAKEDOWN_RULE_STARTS_AT,
  legalTakedownAppliesFrom,
  legalTakedownItems,
} from '../../src/domain/legal/legalTakedown';
import { DEFAULT_PLATFORM_LEGAL_IDENTITY } from '../../src/domain/legal/PlatformLegalIdentity';
import { DPA_VERSIONS } from '../../src/domain/legal/platformDocuments';
import { ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_IDENTITY, COMPLETE_LEGAL, PUBLISHED_TERMS } from '../fixtures/legal';
import { CARD_SHOP } from '../fixtures/orders';
import { DEFAULT_PLATFORM_TERMS } from '../../src/domain/legal/platformTerms';

const NOW = new Date('2026-12-01T12:00:00Z');
const never = { needsAcceptance: true, appliesFrom: null };

describe('legalTakedownAppliesFrom', () => {
  it('grandfathers a running shop that never accepted: rule start + 30 days', () => {
    expect(LEGAL_TAKEDOWN_RULE_STARTS_AT).toBe('2026-12-01');
    expect(legalTakedownAppliesFrom(never, { isPaused: false })).toBe('2026-12-31');
  });
  it('leaves a shop that is already offline blocked at once, as today', () => {
    expect(legalTakedownAppliesFrom(never, { isPaused: true })).toBeNull();
  });
  it('keeps a shop this rule took down grandfathered for its other documents', () => {
    expect(legalTakedownAppliesFrom(never, { isPaused: true, offlineLegalOverdue: true })).toBe('2026-12-31');
  });
  it("uses the document's own notice date unchanged when there is one", () => {
    expect(legalTakedownAppliesFrom({ needsAcceptance: true, appliesFrom: '2026-12-30' }, { isPaused: false })).toBe('2026-12-30');
  });
  it('has nothing to say about an accepted document', () => {
    expect(legalTakedownAppliesFrom({ needsAcceptance: false, appliesFrom: null }, { isPaused: false })).toBeNull();
  });
});

describe('legalTakedownItems', () => {
  const full = { ...CARD_SHOP, dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY, platformTermsAcceptance: ACCEPTED_TERMS };

  it('reports nothing open for a fully accepted shop', () => {
    const items = legalTakedownItems(full, COMPLETE_IDENTITY, PUBLISHED_TERMS, NOW);
    expect(items.map((i) => [i.document, i.needsAcceptance, i.blocking])).toEqual([
      ['dpa', false, false],
      ['privacy_notice', false, false],
      ['platform_terms', false, false],
    ]);
  });
  it('omits platform terms while none are published', () => {
    const items = legalTakedownItems(full, COMPLETE_IDENTITY, DEFAULT_PLATFORM_TERMS, NOW);
    expect(items.map((i) => i.document)).toEqual(['dpa', 'privacy_notice']);
  });
  it('omits the privacy notice entirely while the platform identity is incomplete', () => {
    const shop = { ...full, privacyNoticeAcceptance: null };
    const items = legalTakedownItems(shop, DEFAULT_PLATFORM_LEGAL_IDENTITY, PUBLISHED_TERMS, new Date('2030-01-01T00:00:00Z'));
    expect(items.map((i) => i.document)).toEqual(['dpa', 'platform_terms']);
  });
  it('omits the privacy notice entirely while the Impressum is incomplete', () => {
    const shop = { ...full, privacyNoticeAcceptance: null, legal: { ...COMPLETE_LEGAL, impressum: null } };
    const items = legalTakedownItems(shop as any, COMPLETE_IDENTITY, PUBLISHED_TERMS, new Date('2030-01-01T00:00:00Z'));
    expect(items.map((i) => i.document)).not.toContain('privacy_notice');
  });
  it('is not blocking for a grandfathered running shop before 2026-12-31 Berlin, and blocking from then', () => {
    const shop = { ...full, platformTermsAcceptance: null };
    const at = (iso: string) => legalTakedownItems(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, new Date(iso)).find((i) => i.document === 'platform_terms')!;
    expect(at('2026-12-30T22:59:00Z')).toMatchObject({ appliesFrom: '2026-12-31', blocking: false });
    expect(at('2026-12-30T23:00:00Z').blocking).toBe(true); // 31 Dec in Berlin, still 30 Dec in UTC
  });
  it('anchors on the oldest unaccepted DPA version (two versions inside one window)', () => {
    const shop = { ...full, dpaAcceptance: { ...ACCEPTED_DPA, version: DPA_VERSIONS[0].version } };
    const dpa = legalTakedownItems(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, NOW).find((i) => i.document === 'dpa')!;
    expect(dpa.appliesFrom).toBe('2026-11-12'); // 2026-10-13 + 30, not 2026-11-30 + 30
    expect(dpa.blocking).toBe(true);
  });
});

describe('calendarDaysBetween', () => {
  it('counts whole calendar days across month and year ends', () => {
    expect(calendarDaysBetween('2026-12-17', '2026-12-31')).toBe(14);
    expect(calendarDaysBetween('2026-12-31', '2027-01-02')).toBe(2);
    expect(calendarDaysBetween('2026-12-31', '2026-12-30')).toBe(-1);
  });
});
