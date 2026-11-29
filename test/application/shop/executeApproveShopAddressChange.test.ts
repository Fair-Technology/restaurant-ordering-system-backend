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

import { executeApproveShopAddressChange } from '../../../src/application/shop/approveShopAddressChange/executeApproveShopAddressChange';

const old = { street: '1 George St', city: 'Sydney', state: 'NSW', postcode: '2000', country: 'AU' };
const requested = { street: '9 Pitt St', city: 'Sydney', postcode: '2000', country: 'AU' };

describe('executeApproveShopAddressChange', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (verifySuperAdminToken as any).mockResolvedValue('admin-1');
    (findShopById as any).mockResolvedValue({
      id: 'shop-1', name: 'S', address: old,
      pendingAddressChange: { requestedAddress: requested, requestedBy: 'u1', requestedAt: 't' },
    });
  });

  it('replaces the whole address (no merge), clears the request and audits', async () => {
    const res = await executeApproveShopAddressChange({ shopId: 'shop-1' }, {} as any);
    expect(res).toMatchObject({ ok: true, data: { id: 'shop-1', address: requested } });
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.address).toEqual(requested);
    expect(saved.address.state).toBeUndefined();
    expect(saved.pendingAddressChange).toBeNull();
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'shop.addressChange.approved', actorType: 'superadmin', actorId: 'admin-1' }),
    );
  });

  it('requires a shopId', async () => {
    expect(await executeApproveShopAddressChange({ shopId: '' }, {} as any)).toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('403 for non-superadmin', async () => {
    (verifySuperAdminToken as any).mockResolvedValue(null);
    expect(await executeApproveShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'FORBIDDEN' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('404 for missing shop and missing request', async () => {
    (findShopById as any).mockResolvedValueOnce(null);
    expect(await executeApproveShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'NOT_FOUND' });
    (findShopById as any).mockResolvedValueOnce({ id: 'shop-1', address: old });
    expect(await executeApproveShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'NOT_FOUND', error: 'No pending address change request found' });
  });

  it('maps unexpected throws to INTERNAL_ERROR', async () => {
    (updateShop as any).mockRejectedValueOnce(new Error('boom'));
    expect(await executeApproveShopAddressChange({ shopId: 'shop-1' }, {} as any)).toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});
