import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { HttpRequest } from '@azure/functions';

vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({
  verifySuperAdminToken: vi.fn(async () => 'sa-1'),
  requirePlatformPrincipal: vi.fn(async () => ({ kind: 'entra', userId: 'sa-1', name: 'Ada Admin', email: 'ada@example.com' })),
}));
vi.mock('../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository', () => ({
  upsertPlatformOperator: vi.fn(async () => undefined),
  findPlatformOperatorById: vi.fn(async (id: string) => (id === 'sa-1' ? { id, name: 'Ada Admin', email: 'ada@example.com' } : null)),
}));
vi.mock('../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository', () => ({
  findSubscriptionByShopId: vi.fn(),
  upsertSubscription: vi.fn(async (s: unknown) => s),
}));
vi.mock('../../../src/infrastructure/cosmos/plan/CosmosPlanRepository', () => ({
  findPlanById: vi.fn(),
  findDefaultPlan: vi.fn(async () => ({ id: 'plan-basic', isDefault: true })),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: vi.fn() }));

import {
  findSubscriptionByShopId,
  upsertSubscription,
} from '../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { executeSetLimitOverride } from '../../../src/application/subscription/limitOverride/executeSetLimitOverride';
import { executeClearLimitOverride } from '../../../src/application/subscription/limitOverride/executeClearLimitOverride';
import { defaultSubscription } from '../../../src/domain/subscription/ShopSubscription';
import { upsertPlatformOperator } from '../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
import { verifySuperAdminToken, requirePlatformPrincipal } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { findShopById } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';

const http = {} as HttpRequest;
const ok = { limits: [{ key: 'ORDERS_PER_MONTH', value: 100 }], reason: 'Opening week' };

describe('limit override', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findSubscriptionByShopId as any).mockResolvedValue(defaultSubscription('shop-1', 'plan-basic', 'x'));
    (findShopById as any).mockResolvedValue({ id: 'shop-1', name: 'Bella Pizza' });
  });

  it('only a superadmin may override limits', async () => {
    (requirePlatformPrincipal as any).mockResolvedValueOnce(null);
    const res = await executeSetLimitOverride('shop-1', ok, http);
    expect(res).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('rejects an unknown limit key', async () => {
    const res = await executeSetLimitOverride('shop-1', { limits: [{ key: 'FOO', value: 1 }], reason: 'r' }, http);
    expect(res).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'Unknown limit key: FOO' });
  });

  it('rejects a value below -1', async () => {
    const res = await executeSetLimitOverride('shop-1', { limits: [{ key: 'ORDERS_PER_MONTH', value: -2 }], reason: 'r' }, http);
    expect(res).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'Limit value for ORDERS_PER_MONTH must be an integer >= -1' });
  });

  describe('with a fixed clock', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-10-07T12:00:00Z'));
    });
    afterEach(() => vi.useRealTimers());

    it('rejects a past expiry', async () => {
      const res = await executeSetLimitOverride('shop-1', { ...ok, expiresAt: '2026-10-01T00:00:00.000Z' }, http);
      expect(res).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'expiresAt must be in the future' });
    });
  });

  it('stores the override and audits each changed key', async () => {
    const res = await executeSetLimitOverride('shop-1', ok, http);
    expect(res.ok).toBe(true);
    expect(upsertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        limitOverride: expect.objectContaining({
          limits: [{ key: 'ORDERS_PER_MONTH', value: 100 }],
          reason: 'Opening week',
          expiresAt: null,
          setBy: 'sa-1',
        }),
      }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'subscription.limit_override',
        entityName: 'Bella Pizza',
        changes: [{ field: 'limit.ORDERS_PER_MONTH', from: null, to: 100 }],
      }),
    );
  });

  it('returns the operator label and caches the operator identity', async () => {
    (upsertSubscription as any).mockImplementationOnce(async (s: unknown) => ({ ...(s as object) }));
    const res = await executeSetLimitOverride('shop-1', ok, http);
    expect(upsertPlatformOperator).toHaveBeenCalledWith('sa-1', 'Ada Admin', 'ada@example.com');
    expect(res.ok && res.data.subscription.limitOverride?.setByLabel).toBe('Ada Admin');
    expect((upsertSubscription as any).mock.calls[0][0].limitOverride).not.toHaveProperty('setByLabel');
  });

  it('a failing operator cache does not fail the limit override', async () => {
    (upsertPlatformOperator as any).mockRejectedValueOnce(new Error('cosmos down'));
    const res = await executeSetLimitOverride('shop-1', ok, http);
    expect(res.ok).toBe(true);
  });

  it('clearing removes the override', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({
      ...defaultSubscription('shop-1', 'plan-basic', 'x'),
      limitOverride: { limits: [{ key: 'ORDERS_PER_MONTH', value: 100 }], reason: 'r', expiresAt: null, setBy: 'sa-1', setAt: 'x' },
    });
    const res = await executeClearLimitOverride('shop-1', http);
    expect(res.ok).toBe(true);
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ limitOverride: null }));
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'subscription.limit_override_clear', changes: [] }));
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ entityName: 'Bella Pizza' }));
  });

  it('overriding limits for a missing shop is a 404', async () => {
    (findShopById as any).mockResolvedValue(null);
    const res = await executeSetLimitOverride('shop-1', ok, http);
    expect(res).toEqual({ ok: false, code: 'NOT_FOUND', error: 'Shop not found' });
    expect(upsertSubscription).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('clearing the override for a missing shop is a 404', async () => {
    (findShopById as any).mockResolvedValue(null);
    const res = await executeClearLimitOverride('shop-1', http);
    expect(res).toEqual({ ok: false, code: 'NOT_FOUND', error: 'Shop not found' });
    expect(upsertSubscription).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('clearing with no override is a 404', async () => {
    const res = await executeClearLimitOverride('shop-1', http);
    expect(res).toEqual({ ok: false, code: 'NOT_FOUND', error: 'No limit override' });
  });
});
