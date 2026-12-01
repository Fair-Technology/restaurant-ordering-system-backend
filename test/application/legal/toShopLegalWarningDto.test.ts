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
});
