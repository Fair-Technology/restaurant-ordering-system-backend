import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { HttpRequest } from '@azure/functions';

const stripeMock = vi.hoisted(() => ({
  subscriptions: {
    update: vi.fn(async (..._a: unknown[]) => ({})),
  },
}));
vi.mock('stripe', () => ({
  default: function () {
    return stripeMock;
  },
}));
vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', async (orig) => ({
  ...(await orig<object>()),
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
const PLANS: Record<string, { id: string; isDefault: boolean; sortOrder: number }> = {
  'plan-basic': { id: 'plan-basic', isDefault: true, sortOrder: 0 },
  'plan-pro': { id: 'plan-pro', isDefault: false, sortOrder: 1 },
  'plan-max': { id: 'plan-max', isDefault: false, sortOrder: 2 },
};
vi.mock('../../../src/infrastructure/cosmos/plan/CosmosPlanRepository', () => ({
  findPlanById: vi.fn(async (id: string) => PLANS[id] ?? null),
  findDefaultPlan: vi.fn(async () => PLANS['plan-basic']),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(async () => ({ id: 'shop-1', name: 'Bella Pizza' })),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(async () => undefined) }));

import {
  findSubscriptionByShopId,
  upsertSubscription,
} from '../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { upsertPlatformOperator } from '../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
import { executeOverrideShopSubscription } from '../../../src/application/subscription/overrideShopSubscription/executeOverrideShopSubscription';
import { defaultSubscription } from '../../../src/domain/subscription/ShopSubscription';

const http = {} as HttpRequest;
const BASE = defaultSubscription('shop-1', 'plan-basic', 'x');
const PAYING = {
  ...BASE,
  planId: 'plan-pro',
  status: 'past_due' as const,
  planSource: 'billing' as const,
  billingSubscriptionId: 'sub_1',
  paymentFailedAt: '2026-10-01T00:00:00.000Z',
  graceWarningsSent: 2,
};
const NOW = new Date('2026-10-07T12:00:00.000Z');
const run = (planId: string, duration: any = 'unlimited') =>
  executeOverrideShopSubscription('shop-1', { planId, overrideReason: 'trial', duration }, http);

describe('executeOverrideShopSubscription', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('remembers the plan in force before the override', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...BASE, planId: 'plan-pro', planSource: 'billing' });
    await run('plan-max');
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ planBeforeOverride: 'plan-pro', overrideExpiresAt: null }));
  });

  it.each([['plan-max'], ['plan-pro']])('a second override on %s (same or higher) keeps the original plan', async (planId) => {
    (findSubscriptionByShopId as any).mockResolvedValue({
      ...BASE,
      planId: 'plan-pro',
      planSource: 'superadmin_override',
      planBeforeOverride: 'plan-basic',
    });
    const res = await run(planId);
    expect(res.ok).toBe(true);
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ planBeforeOverride: 'plan-basic' }));
  });

  it('returns the operator label and caches the operator identity', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...BASE, planId: 'plan-pro', planSource: 'billing' });
    (upsertSubscription as any).mockImplementationOnce(async (s: unknown) => ({ ...(s as object) }));
    const res = await run('plan-max');
    expect(upsertPlatformOperator).toHaveBeenCalledWith('sa-1', 'Ada Admin', 'ada@example.com');
    expect(res.ok && res.data.subscription.overriddenByLabel).toBe('Ada Admin');
    // read-time only: the persisted document carries no label
    expect((upsertSubscription as any).mock.calls[0][0]).not.toHaveProperty('overriddenByLabel');
  });

  it('a failing operator cache does not fail the override', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...BASE, planId: 'plan-pro', planSource: 'billing' });
    (upsertPlatformOperator as any).mockRejectedValueOnce(new Error('cosmos down'));
    const res = await run('plan-max');
    expect(res.ok).toBe(true);
  });

  it('logs the audit entry with the shop name, not the id', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...BASE, planId: 'plan-pro', planSource: 'billing' });
    await run('plan-max');
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ entityName: 'Bella Pizza', shopId: 'shop-1' }));
  });

  it('rejects a lower plan than the one in force', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...PAYING, planId: 'plan-max' });
    const res = await run('plan-pro');
    expect(res).toMatchObject({ ok: false, code: 'INVALID_INPUT', errorCode: 'OVERRIDE_PLAN_TOO_LOW' });
    expect(upsertSubscription).not.toHaveBeenCalled();
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it('1_month on a paying shop extends the Stripe trial and keeps it active', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(PAYING);
    const res = await run('plan-max', '1_month');
    expect(res.ok).toBe(true);
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_1', {
      trial_end: Math.floor(Date.parse('2026-11-07T12:00:00.000Z') / 1000),
      proration_behavior: 'none',
    });
    expect(upsertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'active', paymentFailedAt: null, graceWarningsSent: 0, overrideExpiresAt: '2026-11-07T12:00:00.000Z' }),
    );
  });

  it('3_months sets trial_end three months ahead', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(PAYING);
    await run('plan-max', '3_months');
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_1', {
      trial_end: Math.floor(Date.parse('2027-01-07T12:00:00.000Z') / 1000),
      proration_behavior: 'none',
    });
  });

  it('unlimited on a paying shop pauses collection with no resumes_at', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(PAYING);
    await run('plan-max', 'unlimited');
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_1', { pause_collection: { behavior: 'void' } });
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ overrideExpiresAt: null, status: 'active' }));
  });

  it.each(['1_month', '3_months', 'unlimited'])('a shop with no Stripe subscription never touches Stripe (%s)', async (duration) => {
    (findSubscriptionByShopId as any).mockResolvedValue(BASE);
    const res = await run('plan-max', duration);
    expect(res.ok).toBe(true);
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(upsertSubscription).toHaveBeenCalled();
  });

  it('a Stripe failure returns INTERNAL_ERROR and writes nothing', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(PAYING);
    stripeMock.subscriptions.update.mockRejectedValueOnce(new Error('stripe down'));
    const res = await run('plan-max', '1_month');
    expect(res).toMatchObject({ ok: false, code: 'INTERNAL_ERROR' });
    expect(upsertSubscription).not.toHaveBeenCalled();
  });

  it.each([undefined, 'forever', '2026-12-01'])('duration %s is invalid', async (duration) => {
    const res = await executeOverrideShopSubscription('shop-1', { planId: 'plan-max', overrideReason: 'trial', duration } as any, http);
    expect(res).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(upsertSubscription).not.toHaveBeenCalled();
  });
});
