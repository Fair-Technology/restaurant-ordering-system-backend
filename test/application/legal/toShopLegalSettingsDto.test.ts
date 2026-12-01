import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository', () => ({
  findPlatformOperatorById: vi.fn(async () => null),
}));

import { toShopLegalSettingsDto } from '../../../src/application/legal/toShopLegalSettingsDto';
import { toPlatformTermsAdminDto } from '../../../src/application/legal/toPlatformTermsAdminDto';
import { DEFAULT_PLATFORM_TERMS } from '../../../src/domain/legal/platformTerms';
import { ACCEPTED_DPA, COMPLETE_IDENTITY, COMPLETE_LEGAL, PUBLISHED_TERMS } from '../../fixtures/legal';

const NOW = new Date('2026-12-01T12:00:00Z');
const dto = (extra: any, terms = DEFAULT_PLATFORM_TERMS) =>
  toShopLegalSettingsDto({ id: 's', legal: COMPLETE_LEGAL, ...extra } as any, COMPLETE_IDENTITY, terms, true, NOW);

describe('toShopLegalSettingsDto grace fields', () => {
  it('never accepted: blocking, no date', () => {
    expect(dto({ dpaAcceptance: null }).dpa).toMatchObject({ needsAcceptance: true, appliesFrom: null, blocking: true });
  });
  it('earlier version: open but inside grace', () => {
    expect(dto({ dpaAcceptance: { ...ACCEPTED_DPA, version: '2026-10-13-draft' } }).dpa).toMatchObject({
      needsAcceptance: true, appliesFrom: '2026-12-30', blocking: false,
    });
  });
  it('current version: nothing to do', () => {
    expect(dto({ dpaAcceptance: ACCEPTED_DPA }).dpa).toMatchObject({ needsAcceptance: false, appliesFrom: null, blocking: false });
  });
  it('privacy notice and platform terms carry the fields too', () => {
    const d = dto({ privacyNoticeAcceptance: null, platformTermsAcceptance: null }, PUBLISHED_TERMS);
    expect(d.privacyNotice).toMatchObject({ needsAcceptance: true, blocking: true, appliesFrom: null });
    expect(d.platformTerms).toMatchObject({ needsAcceptance: true, blocking: true, appliesFrom: null });
    expect(dto({}).platformTerms).toMatchObject({ needsAcceptance: false, blocking: false });
  });
});

describe('toPlatformTermsAdminDto nextAppliesFrom', () => {
  it('is the Berlin date of now + 30 days, published or not', async () => {
    const late = new Date('2026-12-01T23:30:00Z'); // already 2 Dec in Berlin
    expect((await toPlatformTermsAdminDto(DEFAULT_PLATFORM_TERMS, late)).nextAppliesFrom).toBe('2027-01-01');
    expect((await toPlatformTermsAdminDto(PUBLISHED_TERMS, late)).nextAppliesFrom).toBe('2027-01-01');
  });
});
