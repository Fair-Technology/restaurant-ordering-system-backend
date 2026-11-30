import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
  toAuditActor: (a: any) => ({ actorType: a.actorType, actorId: a.actorId }),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
  updateShop: vi.fn(async (s: any) => s),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository', async () => {
  const { DEFAULT_PLATFORM_TERMS } = await import('../../../src/domain/legal/platformTerms');
  return { getPlatformTerms: vi.fn(async () => structuredClone(DEFAULT_PLATFORM_TERMS)), savePlatformTerms: vi.fn() };
});
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', async () => {
  const { COMPLETE_IDENTITY } = await import('../../fixtures/legal');
  return { getPlatformLegalIdentity: vi.fn(async () => COMPLETE_IDENTITY) };
});
vi.mock('../../../src/application/_shared/auditHelpers', () => ({
  logAudit: vi.fn(),
  diffFields: vi.fn(() => []),
}));

import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { findShopById, updateShop } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { PRIVACY_TEMPLATE_VERSION as CURRENT } from '../../../src/domain/legal/privacyNotice';
import { executeAcceptPrivacyNotice } from '../../../src/application/legal/acceptPrivacyNotice/executeAcceptPrivacyNotice';
import { ACCEPTED_PRIVACY } from '../../fixtures/legal';

const OLD = { ...ACCEPTED_PRIVACY, version: 'old' };
const OUTDATED_ERROR = 'The privacy notice wording has changed — reload and agree to the current version';

describe('executeAcceptPrivacyNotice', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue({
      ok: true,
      actor: { actorType: 'owner', actorId: 'u1', role: 'owner' },
      permissions: [],
    });
    (findShopById as any).mockResolvedValue({
      id: 'shop-1',
      name: 'Pizzeria',
      isDeleted: false,
      members: [],
      privacyNoticeAcceptance: OLD,
      privacyNoticeAcceptanceHistory: [OLD],
    });
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('404s for an unknown shop', async () => {
    (findShopById as any).mockResolvedValue(null);
    const r = await executeAcceptPrivacyNotice({ shopId: 'x', version: CURRENT }, {} as any);
    expect(r).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('requires authentication', async () => {
    (authorizeShopAction as any).mockRejectedValue(new Error('Authentication required'));
    const r = await executeAcceptPrivacyNotice({ shopId: 'shop-1', version: CURRENT }, {} as any);
    expect(r).toEqual({ ok: false, code: 'FORBIDDEN', error: 'Authentication required' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('refuses a non-owner', async () => {
    (authorizeShopAction as any).mockResolvedValue({
      ok: true,
      actor: { actorType: 'staff', actorId: 's1', role: 'manager' },
      permissions: ['manage_shop'],
    });
    const r = await executeAcceptPrivacyNotice({ shopId: 'shop-1', version: CURRENT }, {} as any);
    expect(r).toEqual({ ok: false, code: 'FORBIDDEN', error: 'Only the restaurant owner can do this' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('refuses an outdated version', async () => {
    const r = await executeAcceptPrivacyNotice({ shopId: 'shop-1', version: '2025-01-01' }, {} as any);
    expect(r).toEqual({ ok: false, code: 'INVALID_INPUT', error: OUTDATED_ERROR });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('records acceptance and keeps history', async () => {
    const r: any = await executeAcceptPrivacyNotice(
      { shopId: 'shop-1', version: CURRENT, now: new Date('2026-10-02T09:00:00Z') },
      {} as any,
    );
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.privacyNoticeAcceptance).toEqual({
      version: CURRENT,
      acceptedAt: '2026-10-02T09:00:00.000Z',
      acceptedByUserId: 'u1',
      shopNameAtAcceptance: 'Pizzeria',
    });
    expect(saved.privacyNoticeAcceptanceHistory).toHaveLength(2);
    expect(r.data.privacyNotice.accepted.version).toBe(CURRENT);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'shop.privacy_notice_accept',
        changes: [{ field: 'privacyNoticeVersion', from: 'old', to: CURRENT }],
      }),
    );
  });
});
