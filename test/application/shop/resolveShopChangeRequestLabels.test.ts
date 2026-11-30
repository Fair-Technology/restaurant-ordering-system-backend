import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/user/CosmosUserRepository', () => ({
  findUserById: vi.fn(),
}));

import { findUserById } from '../../../src/infrastructure/cosmos/user/CosmosUserRepository';
import {
  resolveShopChangeRequestLabels,
  DELETED_USER_LABEL,
} from '../../../src/application/shop/resolveShopChangeRequestLabels';

const nameShop = (requestedBy: string): any => ({
  id: 's1',
  pendingNameChange: { requestedName: 'N', requestedSlug: 'n', requestedBy, requestedAt: 't' },
});
const addrShop = (requestedBy: string): any => ({
  id: 's2',
  pendingAddressChange: { requestedAddress: {}, requestedBy, requestedAt: 't' },
});

describe('resolveShopChangeRequestLabels', () => {
  beforeEach(() => vi.resetAllMocks());

  it('labels a name change with the user name', async () => {
    (findUserById as any).mockResolvedValue({ name: 'Ada', email: 'a@x.com' });
    const shop = nameShop('u1');
    await resolveShopChangeRequestLabels([shop]);
    expect(shop.pendingNameChange).toMatchObject({ requestedBy: 'u1', requestedByLabel: 'Ada', requestedByDeleted: false });
  });

  it('falls back to email when there is no name', async () => {
    (findUserById as any).mockResolvedValue({ email: 'a@x.com' });
    const shop = nameShop('u1');
    await resolveShopChangeRequestLabels([shop]);
    expect(shop.pendingNameChange.requestedByLabel).toBe('a@x.com');
  });

  it('flags an address change by a missing user as deleted, label unset', async () => {
    (findUserById as any).mockResolvedValue(null);
    const shop = addrShop('gone');
    await resolveShopChangeRequestLabels([shop]);
    expect(shop.pendingAddressChange.requestedByDeleted).toBe(true);
    expect(shop.pendingAddressChange.requestedByLabel).toBeUndefined();
    expect(DELETED_USER_LABEL).toBe('Deleted account');
  });

  it('looks each distinct id up once', async () => {
    (findUserById as any).mockResolvedValue({ name: 'Ada' });
    await resolveShopChangeRequestLabels([nameShop('u1'), addrShop('u1')]);
    expect(findUserById).toHaveBeenCalledTimes(1);
  });

  it('is a no-op without pending changes', async () => {
    const shop: any = { id: 's3' };
    await resolveShopChangeRequestLabels([shop]);
    expect(findUserById).not.toHaveBeenCalled();
    expect(shop).toEqual({ id: 's3' });
  });
});
