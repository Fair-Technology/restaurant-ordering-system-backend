import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/staff/CosmosStaffAccountRepository', () => ({
  listStaffAccounts: vi.fn(),
}));
vi.mock('../../../src/application/_shared/planLimits', () => ({
  getPlanLimitForShop: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosRolePermissionsRepository', () => ({
  getRolePermissions: vi.fn(),
}));

import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { findShopById } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { listStaffAccounts } from '../../../src/infrastructure/cosmos/staff/CosmosStaffAccountRepository';
import { getPlanLimitForShop } from '../../../src/application/_shared/planLimits';
import { getRolePermissions } from '../../../src/infrastructure/cosmos/system/CosmosRolePermissionsRepository';
import { executeListStaff } from '../../../src/application/staff/listStaff/executeListStaff';

const rolePermissions = {
  manager: ['manage_menu', 'view_orders', 'manage_staff'],
  staff: ['view_orders'],
};

describe('executeListStaff', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findShopById as any).mockResolvedValue({ id: 'shop-1' });
    (authorizeShopAction as any).mockResolvedValue({
      ok: true,
      actor: { actorType: 'owner', actorId: 'u-owner', role: 'owner' },
      permissions: ['manage_staff'],
    });
    (listStaffAccounts as any).mockResolvedValue([]);
    (getPlanLimitForShop as any).mockResolvedValue(5);
    (getRolePermissions as any).mockResolvedValue({ id: 'role-permissions', ...rolePermissions });
  });

  it('returns the live role→permission map for manager and staff', async () => {
    const result = await executeListStaff({ shopId: 'shop-1' }, {} as any);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.rolePermissions).toEqual(rolePermissions);
    expect(result.data.limit).toBe(5);
    expect(result.data.activeCount).toBe(0);
  });
});
