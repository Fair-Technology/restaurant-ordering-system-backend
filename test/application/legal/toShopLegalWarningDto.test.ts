import { describe, expect, it } from 'vitest';
import { toShopLegalWarningDto } from '../../../src/application/legal/toShopLegalWarningDto';
import { DEFAULT_PLATFORM_LEGAL_IDENTITY } from '../../../src/domain/legal/PlatformLegalIdentity';
import { DPA_VERSIONS } from '../../../src/domain/legal/platformDocuments';
import { ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_IDENTITY, PUBLISHED_TERMS } from '../../fixtures/legal';
import { CARD_SHOP } from '../../fixtures/orders';

const now = new Date('2026-12-01T12:00:00Z');
const full = { ...CARD_SHOP, dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY, platformTermsAcceptance: ACCEPTED_TERMS };

describe('toShopLegalWarningDto', () => {
  it('is null when nothing is open', () => {
    expect(toShopLegalWarningDto(full, COMPLETE_IDENTITY, PUBLISHED_TERMS, now)).toBeNull();
  });
  it('lists only open documents, with name, effective date and blocking, and nothing else', () => {
    const shop = { ...full, dpaAcceptance: { ...ACCEPTED_DPA, version: DPA_VERSIONS[0].version }, platformTermsAcceptance: null };
    const dto = toShopLegalWarningDto(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, now);
    expect(dto).toEqual({
      offlineReason: null,
      items: [
        { document: 'dpa', name: 'Data processing agreement', appliesFrom: '2026-11-12', blocking: true },
        { document: 'platform_terms', name: 'Platform terms and conditions', appliesFrom: '2026-12-31', blocking: false },
      ],
    });
  });
  it('reports the offline reason, even with no item left open', () => {
    expect(toShopLegalWarningDto({ ...full, isPaused: true, offlineLegalOverdue: true }, COMPLETE_IDENTITY, PUBLISHED_TERMS, now)).toEqual({
      offlineReason: 'legal_overdue',
      items: [],
    });
  });
  it('leaves the privacy notice out while it cannot be generated', () => {
    const dto = toShopLegalWarningDto({ ...full, privacyNoticeAcceptance: null }, DEFAULT_PLATFORM_LEGAL_IDENTITY, PUBLISHED_TERMS, now);
    expect(dto).toBeNull();
  });

  describe('appliesFrom: null is a valid value (blocks at once), not missing data', () => {
    const neverTerms = { ...full, platformTermsAcceptance: null };

    it('gives a real date and blocking from it for a previously accepted older DPA version', () => {
      const shop = { ...full, isPaused: true, dpaAcceptance: { ...ACCEPTED_DPA, version: DPA_VERSIONS[0].version } };
      const dpa = toShopLegalWarningDto(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, now)!.items[0];
      expect(dpa.appliesFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(dpa).toMatchObject({ document: 'dpa', appliesFrom: '2026-11-12', blocking: true });
      const before = toShopLegalWarningDto(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, new Date('2026-11-11T12:00:00Z'))!.items[0];
      expect(before.blocking).toBe(false);
    });
    it('has appliesFrom null and blocking true for an offline shop that never accepted (not grandfathered)', () => {
      for (const shop of [{ ...neverTerms, isPaused: true }, { ...neverTerms, isPaused: true, offlineLegalOverdue: false }]) {
        const dto = toShopLegalWarningDto(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, now);
        expect(dto).toEqual({
          offlineReason: null,
          items: [{ document: 'platform_terms', name: 'Platform terms and conditions', appliesFrom: null, blocking: true }],
        });
      }
    });
    it('turns the missing deadline into rule start + 30 days for a running shop', () => {
      const shop = { ...neverTerms, isPaused: false };
      const item = (d: Date) => toShopLegalWarningDto(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, d)!.items[0];
      expect(item(now)).toMatchObject({ appliesFrom: '2026-12-31', blocking: false });
      expect(item(new Date('2026-12-31T12:00:00Z'))).toMatchObject({ appliesFrom: '2026-12-31', blocking: true });
    });
  });

  describe('offlineReason', () => {
    it("is 'legal_overdue' only when offlineLegalOverdue is true", () => {
      const open = { ...full, platformTermsAcceptance: null, isPaused: false };
      expect(toShopLegalWarningDto({ ...open, offlineLegalOverdue: true }, COMPLETE_IDENTITY, PUBLISHED_TERMS, now)!.offlineReason).toBe('legal_overdue');
      expect(toShopLegalWarningDto({ ...open, offlineLegalOverdue: false }, COMPLETE_IDENTITY, PUBLISHED_TERMS, now)!.offlineReason).toBeNull();
      expect(toShopLegalWarningDto(open, COMPLETE_IDENTITY, PUBLISHED_TERMS, now)!.offlineReason).toBeNull();
    });
    it('makes the whole DTO null when no item is open and the reason is null', () => {
      expect(toShopLegalWarningDto({ ...full, isPaused: true, offlineLegalOverdue: false }, COMPLETE_IDENTITY, PUBLISHED_TERMS, now)).toBeNull();
    });
  });
});
