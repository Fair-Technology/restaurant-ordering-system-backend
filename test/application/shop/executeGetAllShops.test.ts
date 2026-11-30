import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findAllShopsIncludingDeleted: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/user/CosmosUserRepository', () => ({ findUserById: vi.fn() }));
vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({ requirePlatform: vi.fn() }));

import { executeGetAllShops } from '../../../src/application/shop/getAllShops/executeGetAllShops';
import { findAllShopsIncludingDeleted } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { findUserById } from '../../../src/infrastructure/cosmos/user/CosmosUserRepository';
import { requirePlatform } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { CARD_SHOP } from '../../fixtures/orders';

describe('executeGetAllShops change-request labels', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    (requirePlatform as any).mockResolvedValue('admin');
  });

  it('carries resolved requestedBy labels into the DTO', async () => {
    (findAllShopsIncludingDeleted as any).mockResolvedValue([
      {
        ...CARD_SHOP,
        pendingNameChange: { requestedName: 'N', requestedSlug: 'n', requestedBy: 'u1', requestedAt: 't' },
        pendingAddressChange: { requestedAddress: { street: 's', city: 'c', postcode: 'p', country: 'x' }, requestedBy: 'gone', requestedAt: 't' },
      },
    ]);
    (findUserById as any).mockImplementation(async (id: string) => (id === 'u1' ? { name: 'Ada' } : null));
    const result = await executeGetAllShops({}, {} as any);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const dto = result.data.shops[0];
    expect(dto.pendingNameChange).toMatchObject({ requestedBy: 'u1', requestedByLabel: 'Ada', requestedByDeleted: false });
    expect(dto.pendingAddressChange).toMatchObject({ requestedBy: 'gone', requestedByDeleted: true });
    expect(dto.pendingAddressChange?.requestedByLabel).toBeUndefined();
  });

  it('keeps null when there are no pending changes', async () => {
    (findAllShopsIncludingDeleted as any).mockResolvedValue([{ ...CARD_SHOP }]);
    const result = await executeGetAllShops({}, {} as any);
    expect(result.ok && result.data.shops[0].pendingNameChange).toBeNull();
  });
});
