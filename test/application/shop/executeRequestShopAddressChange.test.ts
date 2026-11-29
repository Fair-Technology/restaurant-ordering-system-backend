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

import { executeRequestShopAddressChange } from '../../../src/application/shop/requestShopAddressChange/executeRequestShopAddressChange';

const address = { street: '1 George St', city: 'Sydney', state: 'NSW', postcode: '2000', country: 'AU' };
const input = { shopId: 'shop-1', street: '9 Pitt St', city: 'Sydney', state: 'NSW', postcode: '2000', country: 'AU' };

describe('executeRequestShopAddressChange', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findShopById as any).mockResolvedValue({ id: 'shop-1', name: 'S', countryCode: 'AU', address });
    (authorizeShopAction as any).mockResolvedValue({ ok: true, actor: { actorType: 'owner', actorId: 'u1' }, permissions: [] });
  });

  it('stores the request, leaves the live address alone and audits the diff', async () => {
    const res = await executeRequestShopAddressChange(input, {} as any);
    expect(res.ok).toBe(true);
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.address).toEqual(address);
    expect(saved.pendingAddressChange).toMatchObject({ requestedBy: 'u1', requestedAddress: { street: '9 Pitt St', country: 'AU' } });
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'shop.addressChange.requested',
        changes: [{ field: 'address.street', from: '1 George St', to: '9 Pitt St' }],
      }),
    );
  });

  it('requires a shopId', async () => {
    expect(await executeRequestShopAddressChange({ ...input, shopId: ' ' }, {} as any)).toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('404 when the shop is missing', async () => {
    (findShopById as any).mockResolvedValue(null);
    expect(await executeRequestShopAddressChange(input, {} as any)).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('passes through an authorization failure', async () => {
    (authorizeShopAction as any).mockResolvedValue({ ok: false, code: 'FORBIDDEN', error: 'no' });
    expect(await executeRequestShopAddressChange(input, {} as any)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('409 when a request is already pending', async () => {
    (findShopById as any).mockResolvedValue({ id: 'shop-1', countryCode: 'AU', address, pendingAddressChange: {} });
    expect(await executeRequestShopAddressChange(input, {} as any)).toMatchObject({ code: 'CONFLICT', errorCode: 'SHOP_ADDRESS_CHANGE_PENDING' });
  });

  it('409 when the address is not locked yet', async () => {
    (findShopById as any).mockResolvedValue({ id: 'shop-1', countryCode: 'AU', address: { country: 'AU' } });
    expect(await executeRequestShopAddressChange(input, {} as any)).toMatchObject({ code: 'CONFLICT', errorCode: 'SHOP_ADDRESS_NOT_LOCKED' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('400 on a country change', async () => {
    const res = await executeRequestShopAddressChange({ ...input, country: 'NZ' }, {} as any);
    expect(res).toMatchObject({ code: 'INVALID_INPUT', errorCode: 'SHOP_ADDRESS_COUNTRY_LOCKED', field: 'country' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('400 on a missing street', async () => {
    expect(await executeRequestShopAddressChange({ ...input, street: '' }, {} as any)).toMatchObject({ code: 'INVALID_INPUT', field: 'street' });
  });

  it('maps an auth throw to FORBIDDEN and other throws to INTERNAL_ERROR', async () => {
    (updateShop as any).mockRejectedValueOnce(new Error('Authentication required'));
    expect(await executeRequestShopAddressChange(input, {} as any)).toMatchObject({ code: 'FORBIDDEN' });
    (updateShop as any).mockRejectedValueOnce(new Error('boom'));
    expect(await executeRequestShopAddressChange(input, {} as any)).toMatchObject({ code: 'INTERNAL_ERROR' });
  });
});
