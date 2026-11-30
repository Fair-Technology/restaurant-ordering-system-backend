import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({ authorizeShopAction: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', () => ({
  getPlatformLegalIdentity: vi.fn(),
}));

import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { findShopById } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { getPlatformLegalIdentity } from '../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { DEFAULT_PLATFORM_LEGAL_IDENTITY } from '../../../src/domain/legal/PlatformLegalIdentity';
import { PRIVACY_TEMPLATE_VERSION } from '../../../src/domain/legal/privacyNotice';
import { executeGetShopPrivacyNoticePreview } from '../../../src/application/legal/getShopPrivacyNoticePreview/executeGetShopPrivacyNoticePreview';
import { COMPLETE_IDENTITY, COMPLETE_LEGAL } from '../../fixtures/legal';

describe('executeGetShopPrivacyNoticePreview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue({ ok: true, actor: { actorType: 'staff', actorId: 's1' } });
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (findShopById as any).mockResolvedValue({ id: 's', name: 'Pizzeria', isDeleted: false, legal: COMPLETE_LEGAL });
  });

  it('404s for an unknown shop', async () => {
    (findShopById as any).mockResolvedValue(null);
    expect(await executeGetShopPrivacyNoticePreview({ shopId: 's' }, {} as any)).toMatchObject({
      ok: false,
      code: 'NOT_FOUND',
    });
  });

  it('passes through an authorization failure', async () => {
    (authorizeShopAction as any).mockResolvedValue({ ok: false, code: 'FORBIDDEN', error: 'no' });
    expect(await executeGetShopPrivacyNoticePreview({ shopId: 's' }, {} as any)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('is unavailable while the Impressum is incomplete', async () => {
    (findShopById as any).mockResolvedValue({ id: 's', name: 'Pizzeria', isDeleted: false });
    const r: any = await executeGetShopPrivacyNoticePreview({ shopId: 's' }, {} as any);
    expect(r.data).toEqual({
      templateVersion: PRIVACY_TEMPLATE_VERSION,
      isDraft: false,
      available: false,
      sections: { de: [], en: [] },
    });
  });

  it('is unavailable while the platform identity is incomplete', async () => {
    (getPlatformLegalIdentity as any).mockResolvedValue(structuredClone(DEFAULT_PLATFORM_LEGAL_IDENTITY));
    const r: any = await executeGetShopPrivacyNoticePreview({ shopId: 's' }, {} as any);
    expect(r.data.available).toBe(false);
  });

  it('returns both languages when complete, including the shop addition', async () => {
    (findShopById as any).mockResolvedValue({
      id: 's',
      name: 'Pizzeria',
      isDeleted: false,
      legal: { ...COMPLETE_LEGAL, privacyAddition: { text: 'ZUSATZ-XYZ'.repeat(6), revision: 1, updatedAt: 'x', updatedBy: 'u' } },
    });
    const r: any = await executeGetShopPrivacyNoticePreview({ shopId: 's' }, {} as any);
    expect(r.data.available).toBe(true);
    expect(r.data.sections.de.length).toBeGreaterThan(0);
    expect(r.data.sections.en.length).toBeGreaterThan(0);
    expect(JSON.stringify(r.data.sections.en)).toContain('ZUSATZ-XYZ');
    expect(JSON.stringify(r.data.sections.de)).toContain('ZUSATZ-XYZ');
  });
});
