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
}));
vi.mock('../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository', () => ({
  upsertPlatformOperator: vi.fn(async () => undefined),
  findPlatformOperatorById: vi.fn(async (id: string) => (id === 'sa-1' ? { id, name: 'Ada Admin', email: 'ada@example.com' } : null)),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: vi.fn(async () => ({ id: 'shop-1', name: 'Bella Pizza' })) }));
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
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(async () => undefined) }));

import {
  findSubscriptionByShopId,
  upsertSubscription,
} from '../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { executeRemoveShopSubscriptionOverride } from '../../../src/application/subscription/overrideShopSubscription/executeRemoveShopSubscriptionOverride';
import { defaultSubscription } from '../../../src/domain/subscription/ShopSubscription';

const http = {} as HttpRequest;
const overridden = {
  ...defaultSubscription('shop-1', 'plan-max', 'x'),
  status: 'active' as const,
  planSource: 'superadmin_override' as const,
  planBeforeOverride: 'plan-pro',
  overriddenBy: 'sa-1',
  overrideReason: 'gift',
  overrideExpiresAt: '2026-12-01T00:00:00.000Z',
};
const payingOverridden = { ...overridden, billingSubscriptionId: 'sub_1' };

describe('executeRemoveShopSubscriptionOverride', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
  });
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('is NOT_FOUND when there is no active override', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...payingOverridden, planSource: 'billing' });
    const res = await executeRemoveShopSubscriptionOverride('shop-1', http);
    expect(res).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(upsertSubscription).not.toHaveBeenCalled();
  });

  it('resumes Stripe billing and restores the previous plan for a paying shop', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(payingOverridden);
    const res = await executeRemoveShopSubscriptionOverride('shop-1', http);
    expect(res.ok).toBe(true);
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_1', { trial_end: 'now', pause_collection: null });
    expect(upsertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({
        planId: 'plan-pro',
        planSource: 'billing',
        status: 'active',
        overriddenBy: null,
        overrideReason: null,
        overrideExpiresAt: null,
        planBeforeOverride: null,
        paymentFailedAt: null,
        graceWarningsSent: 0,
      }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'subscription.override_removed', entityId: 'shop-1', entityName: 'Bella Pizza', shopId: 'shop-1' }),
    );
  });

  it('a free shop never touches Stripe and goes back to planSource default', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...overridden, planBeforeOverride: 'plan-basic' });
    await executeRemoveShopSubscriptionOverride('shop-1', http);
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ planId: 'plan-basic', planSource: 'default', status: 'free' }));
  });

  it('with no planBeforeOverride stored, reverts to the default plan', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...overridden, planBeforeOverride: null });
    await executeRemoveShopSubscriptionOverride('shop-1', http);
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ planId: 'plan-basic' }));
  });

  it('a Stripe failure returns INTERNAL_ERROR and writes nothing', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(payingOverridden);
    stripeMock.subscriptions.update.mockRejectedValueOnce(new Error('stripe down'));
    const res = await executeRemoveShopSubscriptionOverride('shop-1', http);
    expect(res).toMatchObject({ ok: false, code: 'INTERNAL_ERROR' });
    expect(upsertSubscription).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});
