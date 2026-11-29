import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
  updateShop: vi.fn(async (s: any) => s),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn() }));
vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
  toAuditActor: (a: any) => ({ actorType: a.actorType, actorId: a.actorId }),
}));
vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({ verifySuperAdminToken: vi.fn() }));

import { findShopById, updateShop } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { verifySuperAdminToken } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { logAudit } from '../../../src/application/_shared/auditHelpers';

import { executeRejectShopAddressChange } from '../../../src/application/shop/rejectShopAddressChange/executeRejectShopAddressChange';

const pending = {
  requestedAddress: { street: '9 Pitt St', city: 'Sydney', postcode: '2000', country: 'AU' },
  requestedBy: 'u1',
  requestedAt: 't',
};

describe('executeRejectShopAddressChange', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findShopById as any).mockResolvedValue({ id: 'shop-1', name: 'S', pendingAddressChange: pending });
    (authorizeShopAction as any).mockResolvedValue({ ok: true, actor: { actorType: 'owner', actorId: 'u1' }, permissions: [] });
  });

  it('lets the requester cancel and audits without a reason', async () => {
    const res = await executeRejectShopAddressChange({ shopId: 'shop-1' }, {} as any);
    expect(res.ok).toBe(true);
    expect((updateShop as any).mock.calls[0][0].pendingAddressChange).toBeNull();
    const call = (logAudit as any).mock.calls[0][0];
    expect(call.action).toBe('shop.addressChange.rejected');
    expect(call.changes).toEqual([{ field: 'pendingAddressChange', from: '9 Pitt St, Sydney, 2000, AU', to: null }]);
  });

  it('lets a superadmin reject with a reason, recorded in the audit', async () => {
    (authorizeShopAction as any).mockResolvedValue({ ok: true, actor: { actorType: 'superadmin', actorId: 'a1' }, permissions: [] });
    await executeRejectShopAddressChange({ shopId: 'shop-1', reason: '  Not verifiable  ' }, {} as any);
    expect((logAudit as any).mock.calls[0][0].changes).toContainEqual({ field: 'reason', from: null, to: 'Not verifiable' });
  });

  it('403 for a different owner', async () => {
    (authorizeShopAction as any).mockResolvedValue({ ok: true, actor: { actorType: 'owner', actorId: 'u2' }, permissions: [] });
    expect(await executeRejectShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'FORBIDDEN' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('passes through an authorization failure', async () => {
    (authorizeShopAction as any).mockResolvedValue({ ok: false, code: 'FORBIDDEN', error: 'no' });
    expect(await executeRejectShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('validates shopId and reason', async () => {
    expect(await executeRejectShopAddressChange({ shopId: '' }, {} as any)).toMatchObject({ code: 'INVALID_INPUT' });
    expect(await executeRejectShopAddressChange({ shopId: 'shop-1', reason: 'a'.repeat(501) }, {} as any)).toMatchObject({ code: 'INVALID_INPUT' });
    expect(await executeRejectShopAddressChange({ shopId: 'shop-1', reason: 5 as any }, {} as any)).toMatchObject({ code: 'INVALID_INPUT' });
    expect((await executeRejectShopAddressChange({ shopId: 'shop-1', reason: 'a'.repeat(500) }, {} as any)).ok).toBe(true);
  });

  it('404 when shop or request is missing', async () => {
    (findShopById as any).mockResolvedValueOnce(null);
    expect(await executeRejectShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'NOT_FOUND' });
    (findShopById as any).mockResolvedValueOnce({ id: 'shop-1' });
    expect(await executeRejectShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('maps unexpected throws to INTERNAL_ERROR', async () => {
    (updateShop as any).mockRejectedValueOnce(new Error('boom'));
    expect(await executeRejectShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});
