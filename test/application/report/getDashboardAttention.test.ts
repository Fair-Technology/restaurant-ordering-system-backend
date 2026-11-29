import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { HttpRequest } from '@azure/functions';

vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({ requirePlatform: vi.fn(async () => 'sa-1') }));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findAllShops: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository', () => ({
  findAllSubscriptions: vi.fn(),
  findSubscriptionByShopId: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/usage/CosmosUsageRepository', () => ({
  findAllUsage: vi.fn(),
  findUsageByShopId: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/plan/CosmosPlanRepository', () => ({
  findAllPlans: vi.fn(),
  findDefaultPlan: vi.fn(),
  findPlanById: vi.fn(),
}));

import { findAllShops } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { findAllSubscriptions, findSubscriptionByShopId } from '../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { findAllUsage, findUsageByShopId } from '../../../src/infrastructure/cosmos/usage/CosmosUsageRepository';
import { findAllPlans, findDefaultPlan, findPlanById } from '../../../src/infrastructure/cosmos/plan/CosmosPlanRepository';
import { requirePlatform } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { executeGetDashboardAttention } from '../../../src/application/report/getDashboardAttention/executeGetDashboardAttention';
import { periodKeyFor } from '../../../src/domain/usage/usagePeriod';

const http = {} as HttpRequest;
const TZ = 'Europe/Berlin';
const periodKey = () => periodKeyFor(new Date(), TZ);

const shop = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  name: `Shop ${id}`,
  timezone: TZ,
  isPaused: true,
  isDeleted: false,
  stripe: { connectOnboardingStatus: 'complete' },
  ...extra,
});
const plan = (id: string, limit: number, isDefault = false) => ({
  id,
  isDefault,
  limits: [{ key: 'ORDERS_PER_MONTH', value: limit }],
});
const sub = (shopId: string, extra: Record<string, unknown> = {}) => ({
  id: shopId,
  shopId,
  planId: 'paid',
  status: 'active',
  planSource: 'billing',
  cancelAtPeriodEnd: false,
  ...extra,
});
const usage = (shopId: string, acceptedOrderCount: number) => ({ id: shopId, shopId, periodKey: periodKey(), acceptedOrderCount });
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

async function run() {
  const res = await executeGetDashboardAttention(http);
  if (!res.ok) throw new Error(res.error);
  return res.data;
}

describe('executeGetDashboardAttention', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findAllShops as any).mockResolvedValue([]);
    (findAllSubscriptions as any).mockResolvedValue([]);
    (findAllUsage as any).mockResolvedValue([]);
    (findAllPlans as any).mockResolvedValue([plan('paid', 100), plan('unlimited', -1), plan('free', 10, true)]);
    (findDefaultPlan as any).mockResolvedValue(plan('free', 10, true));
  });

  describe('nearOrderLimit', () => {
    it('includes shops at 80%+ with the right level, highest level first; omits shops below 80%', async () => {
      (findAllShops as any).mockResolvedValue([shop('a'), shop('b'), shop('c'), shop('d')]);
      (findAllSubscriptions as any).mockResolvedValue(['a', 'b', 'c', 'd'].map((id) => sub(id)));
      (findAllUsage as any).mockResolvedValue([usage('a', 80), usage('b', 100), usage('c', 79), usage('d', 95)]);
      const data = await run();
      expect(data.nearOrderLimit.map((r) => [r.shopId, r.warningLevel])).toEqual([
        ['b', 100],
        ['d', 95],
        ['a', 80],
      ]);
      expect(data.nearOrderLimit[0]).toMatchObject({ acceptedOrderCount: 100, limit: 100 });
    });

    it('never lists a shop on an unlimited plan, even at huge usage', async () => {
      (findAllShops as any).mockResolvedValue([shop('u')]);
      (findAllSubscriptions as any).mockResolvedValue([sub('u', { planId: 'unlimited' })]);
      (findAllUsage as any).mockResolvedValue([usage('u', 1_000_000)]);
      expect((await run()).nearOrderLimit).toEqual([]);
    });

    it('uses the default plan for a shop with no subscription document', async () => {
      (findAllShops as any).mockResolvedValue([shop('n')]);
      (findAllUsage as any).mockResolvedValue([usage('n', 9)]);
      expect((await run()).nearOrderLimit).toMatchObject([{ shopId: 'n', limit: 10, warningLevel: 90 }]);
    });

    it('ignores usage from a previous month', async () => {
      (findAllShops as any).mockResolvedValue([shop('o')]);
      (findAllSubscriptions as any).mockResolvedValue([sub('o')]);
      (findAllUsage as any).mockResolvedValue([{ ...usage('o', 99), periodKey: '2000-01' }]);
      expect((await run()).nearOrderLimit).toEqual([]);
    });
  });

  describe('paymentFailed', () => {
    it('lists past_due shops with days left, fewest first; never an active one', async () => {
      (findAllShops as any).mockResolvedValue([shop('a'), shop('b'), shop('c')]);
      (findAllSubscriptions as any).mockResolvedValue([
        sub('a', { status: 'past_due', paymentFailedAt: daysAgo(1) }),
        sub('b', { status: 'past_due', paymentFailedAt: daysAgo(5) }),
        sub('c', { status: 'active' }),
      ]);
      const data = await run();
      expect(data.paymentFailed.map((r) => [r.shopId, r.daysLeft, r.droppedForNonPayment])).toEqual([
        ['b', 2, false],
        ['a', 6, false],
      ]);
      expect(typeof data.paymentFailed[0].graceEndsAt).toBe('string');
    });

    it('keeps a shop after grace has run out: daysLeft 0, droppedForNonPayment true', async () => {
      (findAllShops as any).mockResolvedValue([shop('x')]);
      (findAllSubscriptions as any).mockResolvedValue([sub('x', { status: 'past_due', paymentFailedAt: daysAgo(30) })]);
      expect((await run()).paymentFailed).toMatchObject([{ shopId: 'x', daysLeft: 0, droppedForNonPayment: true }]);
    });
  });

  describe('cardPaymentsNotReady', () => {
    it('lists online shops whose Stripe is not complete (pending, not_started or no stripe object); sorted by name', async () => {
      (findAllShops as any).mockResolvedValue([
        shop('b', { isPaused: false, stripe: { connectOnboardingStatus: 'pending' } }),
        shop('a', { isPaused: false, stripe: undefined }),
        shop('c', { isPaused: false, stripe: { connectOnboardingStatus: 'complete' } }),
        shop('d', { isPaused: true, stripe: { connectOnboardingStatus: 'pending' } }),
        shop('e', { isPaused: false, stripe: { connectOnboardingStatus: 'not_started' } }),
      ]);
      expect((await run()).cardPaymentsNotReady).toEqual([
        { shopId: 'a', name: 'Shop a', connectOnboardingStatus: null },
        { shopId: 'b', name: 'Shop b', connectOnboardingStatus: 'pending' },
        { shopId: 'e', name: 'Shop e', connectOnboardingStatus: 'not_started' },
      ]);
    });

    it('omits a shop forced offline by the platform even when its owner toggle is on', async () => {
      (findAllShops as any).mockResolvedValue([
        shop('f', { isPaused: false, offlineBySuperadmin: true, stripe: { connectOnboardingStatus: 'pending' } }),
      ]);
      expect((await run()).cardPaymentsNotReady).toEqual([]);
    });
  });

  it('a deleted shop appears in none of the three lists', async () => {
    (findAllShops as any).mockResolvedValue([shop('z', { isDeleted: true, isPaused: false, stripe: undefined })]);
    (findAllSubscriptions as any).mockResolvedValue([sub('z', { status: 'past_due', paymentFailedAt: daysAgo(1) })]);
    (findAllUsage as any).mockResolvedValue([usage('z', 100)]);
    expect(await run()).toEqual({ nearOrderLimit: [], paymentFailed: [], cardPaymentsNotReady: [] });
  });

  it('is FORBIDDEN when the platform gate refuses', async () => {
    (requirePlatform as any).mockResolvedValueOnce(null);
    const res = await executeGetDashboardAttention(http);
    expect(res).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(findAllShops).not.toHaveBeenCalled();
  });

  it('reads each container once and never fans out per shop', async () => {
    (findAllShops as any).mockResolvedValue([shop('a'), shop('b'), shop('c')]);
    await run();
    for (const fn of [findAllShops, findAllSubscriptions, findAllUsage, findAllPlans, findDefaultPlan]) {
      expect(fn).toHaveBeenCalledTimes(1);
    }
    expect(findSubscriptionByShopId).not.toHaveBeenCalled();
    expect(findUsageByShopId).not.toHaveBeenCalled();
    expect(findPlanById).not.toHaveBeenCalled();
  });
});
