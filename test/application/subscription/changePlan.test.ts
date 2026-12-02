import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { HttpRequest } from '@azure/functions';

const stripeMock = vi.hoisted(() => ({
  subscriptions: {
    retrieve: vi.fn(async (..._a: unknown[]) => ({ items: { data: [{ id: 'si_1' }] } })),
    update: vi.fn(async (..._a: unknown[]) => ({})),
  },
  checkout: {
    sessions: {
      create: vi.fn(async (..._a: unknown[]) => ({ url: 'https://checkout.example' })),
      retrieve: vi.fn(),
    },
  },
}));
vi.mock('stripe', () => ({
  default: function () {
    return stripeMock;
  },
}));
vi.mock('../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository', () => ({
  findSubscriptionByShopId: vi.fn(),
  upsertSubscription: vi.fn(async (s: unknown) => s),
}));
vi.mock('../../../src/infrastructure/cosmos/plan/CosmosPlanRepository', () => ({
  findPlanById: vi.fn(),
  findDefaultPlan: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/plan/CosmosPlanPricingRepository', () => ({
  findPricingByPlanAndCurrency: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/staff/CosmosStaffAccountRepository', () => ({ listStaffAccounts: vi.fn() }));
vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(async () => ({ ok: true, actor: { actorType: 'owner', actorId: 'u1', role: 'owner' }, permissions: [] })),
  toAuditActor: (a: { actorType: string; actorId: string }) => ({ actorType: a.actorType, actorId: a.actorId }),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(async () => undefined) }));

import {
  findSubscriptionByShopId,
  upsertSubscription,
} from '../../../src/infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { findDefaultPlan, findPlanById } from '../../../src/infrastructure/cosmos/plan/CosmosPlanRepository';
import { findPricingByPlanAndCurrency } from '../../../src/infrastructure/cosmos/plan/CosmosPlanPricingRepository';
import { findShopById } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { listStaffAccounts } from '../../../src/infrastructure/cosmos/staff/CosmosStaffAccountRepository';
import { executeCreateSubscriptionCheckout } from '../../../src/application/subscription/createSubscriptionCheckout/executeCreateSubscriptionCheckout';
import { executeConfirmSubscriptionCheckout } from '../../../src/application/subscription/confirmCheckout/executeConfirmSubscriptionCheckout';
import { executeHandleCheckoutSessionCompleted } from '../../../src/application/subscription/handleCheckoutSessionCompleted/executeHandleCheckoutSessionCompleted';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { executeCancelScheduledChange } from '../../../src/application/subscription/cancelScheduledChange/executeCancelScheduledChange';
import { defaultSubscription } from '../../../src/domain/subscription/ShopSubscription';
import { UPGRADE_DECLINED_ERROR } from '../../../src/domain/order/orderErrors';
import { CARD_SHOP } from '../../fixtures/orders';

const plan = (id: string, sortOrder: number, staff: number, isDefault = false) => ({
  id,
  isDefault,
  sortOrder,
  limits: [{ key: 'ORDERS_PER_MONTH', value: 30 }, { key: 'STAFF_ACCOUNTS', value: staff }],
});
const PLANS: Record<string, ReturnType<typeof plan>> = {
  'plan-basic': plan('plan-basic', 0, 5, true),
  'plan-pro': plan('plan-pro', 1, 2),
  'plan-max': plan('plan-max', 2, 10),
};
const PRICING = { billingPriceIdMonthly: 'price_m', billingPriceIdYearly: 'price_y' };
const paidOn = (planId: string) => ({
  ...defaultSubscription('shop-1', planId, 'x'),
  status: 'active' as const,
  planSource: 'billing' as const,
  billingInterval: 'monthly' as const,
  billingSubscriptionId: 'sub_1',
  billingCustomerId: 'cus_1',
  currentPeriodEnd: '2026-11-01T00:00:00.000Z',
});
const call = (body: unknown) => executeCreateSubscriptionCheckout('shop-1', { json: async () => body } as unknown as HttpRequest);
const staff = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `st${i}`, isActive: true }));

describe('changing plan', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = 'sk_test';
    process.env.ADMIN_APP_URL = 'http://admin';
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-07T12:00:00Z'));
    (findShopById as any).mockResolvedValue(CARD_SHOP);
    (findPlanById as any).mockImplementation(async (id: string) => PLANS[id] ?? null);
    (findDefaultPlan as any).mockResolvedValue(PLANS['plan-basic']);
    (findPricingByPlanAndCurrency as any).mockResolvedValue(PRICING);
    (listStaffAccounts as any).mockResolvedValue(staff(1));
    (findSubscriptionByShopId as any).mockResolvedValue(defaultSubscription('shop-1', 'plan-basic', 'x'));
  });
  afterEach(() => {
    vi.useRealTimers();
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.ADMIN_APP_URL;
  });

  it('a free restaurant goes to Checkout and comes back with the session id', async () => {
    const res = await call({ planId: 'plan-pro', billingInterval: 'monthly' });
    expect(res).toEqual({ ok: true, data: { kind: 'checkout', url: 'https://checkout.example' } });
    const arg = (stripeMock.checkout.sessions.create.mock.calls[0] as any)[0];
    expect(arg.success_url.endsWith('session_id={CHECKOUT_SESSION_ID}')).toBe(true);
  });

  it('a free restaurant\'s Checkout uses only options Stripe allows in subscription mode', async () => {
    await call({ planId: 'plan-pro', billingInterval: 'monthly' });
    const arg = (stripeMock.checkout.sessions.create.mock.calls[0] as any)[0];
    expect(arg.mode).toBe('subscription');
    expect(arg).not.toHaveProperty('customer_creation');
    expect(arg).not.toHaveProperty('customer');
  });

  it('a restaurant that already has a billing customer reuses it in Checkout', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...defaultSubscription('shop-1', 'plan-basic', 'x'), billingCustomerId: 'cus_1' });
    await call({ planId: 'plan-pro', billingInterval: 'monthly' });
    const arg = (stripeMock.checkout.sessions.create.mock.calls[0] as any)[0];
    expect(arg.customer).toBe('cus_1');
    expect(arg).not.toHaveProperty('customer_creation');
  });

  it('an upgrade is applied at once', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-pro'));
    const res = await call({ planId: 'plan-max', billingInterval: 'monthly' });
    expect(res).toEqual({ ok: true, data: { kind: 'applied', planId: 'plan-max' } });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
      'sub_1',
      expect.objectContaining({ payment_behavior: 'error_if_incomplete', proration_behavior: 'always_invoice' }),
    );
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ planId: 'plan-max', scheduledChange: null }));
  });

  it('an upgrade stores the new billing period Stripe returns', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-pro'));
    stripeMock.subscriptions.update.mockResolvedValueOnce({
      items: { data: [{ current_period_start: Date.parse('2026-10-20T00:00:00Z') / 1000, current_period_end: Date.parse('2027-10-20T00:00:00Z') / 1000 }] },
    } as never);
    await call({ planId: 'plan-max', billingInterval: 'yearly' });
    expect(upsertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ currentPeriodStart: '2026-10-20T00:00:00.000Z', currentPeriodEnd: '2027-10-20T00:00:00.000Z' }),
    );
  });

  it('a downgrade uses Stripe\'s period end, not a stale stored one (Ma Pasta)', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...paidOn('plan-max'), currentPeriodEnd: '2026-11-20T00:00:00.000Z' });
    stripeMock.subscriptions.retrieve.mockResolvedValueOnce({
      items: { data: [{ id: 'si_1', current_period_end: Date.parse('2027-10-20T00:00:00Z') / 1000 }] },
    } as never);
    const res = await call({ planId: 'plan-pro', billingInterval: 'yearly' });
    expect(res).toEqual({ ok: true, data: { kind: 'scheduled', planId: 'plan-pro', effectiveAt: '2027-10-20T00:00:00.000Z' } });
    expect(upsertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ scheduledChange: expect.objectContaining({ effectiveAt: '2027-10-20T00:00:00.000Z' }) }),
    );
  });

  it('a downgrade fails instead of scheduling for now when no period end can be found', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...paidOn('plan-max'), currentPeriodEnd: null });
    const res = await call({ planId: 'plan-pro', billingInterval: 'monthly' });
    expect(res).toMatchObject({ ok: false, code: 'INTERNAL_ERROR' });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
    expect(upsertSubscription).not.toHaveBeenCalled();
  });

  it('a declined upgrade leaves the plan alone', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-pro'));
    stripeMock.subscriptions.update.mockRejectedValueOnce({ type: 'StripeCardError' } as never);
    const res = await call({ planId: 'plan-max', billingInterval: 'monthly' });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT', error: UPGRADE_DECLINED_ERROR, errorCode: 'UPGRADE_DECLINED' });
    expect(upsertSubscription).not.toHaveBeenCalled();
  });

  it('a downgrade waits for the period end', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-max'));
    const res = await call({ planId: 'plan-pro', billingInterval: 'monthly' });
    expect(res).toEqual({ ok: true, data: { kind: 'scheduled', planId: 'plan-pro', effectiveAt: '2026-11-01T00:00:00.000Z' } });
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith('sub_1', expect.objectContaining({ proration_behavior: 'none' }));
    expect(upsertSubscription).toHaveBeenCalledWith(
      expect.objectContaining({ planId: 'plan-max', scheduledChange: expect.objectContaining({ planId: 'plan-pro' }) }),
    );
  });

  it('a downgrade is blocked while too many staff logins are active', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-max'));
    (listStaffAccounts as any).mockResolvedValue(staff(3));
    const res = await call({ planId: 'plan-pro', billingInterval: 'monthly' });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT', error: 'Remove staff logins first: the target plan allows 2', errorCode: 'DOWNGRADE_BLOCKED_STAFF', max: 2 });
    expect(stripeMock.subscriptions.update).not.toHaveBeenCalled();
  });

  it('the free plan is refused here and the same plan is refused too', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-pro'));
    expect(await call({ planId: 'plan-basic', billingInterval: 'monthly' })).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Use cancel to move to the free plan',
    });
    expect(await call({ planId: 'plan-pro', billingInterval: 'monthly' })).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Already on this plan',
    });
  });

  it('the same plan on the other interval is applied at once', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-pro'));
    const res = await call({ planId: 'plan-pro', billingInterval: 'yearly' });
    expect(res).toEqual({ ok: true, data: { kind: 'applied', planId: 'plan-pro' } });
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ billingInterval: 'yearly' }));
  });

  it('confirm refuses another restaurant\'s checkout', async () => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({ metadata: { shopId: 'other' } } as never);
    const res = await executeConfirmSubscriptionCheckout('shop-1', { json: async () => ({ sessionId: 'cs_1' }) } as unknown as HttpRequest);
    expect(res).toMatchObject({ ok: false, code: 'FORBIDDEN' });
  });

  it('confirm refuses a checkout that is not complete', async () => {
    stripeMock.checkout.sessions.retrieve.mockResolvedValueOnce({ metadata: { shopId: 'shop-1' }, mode: 'subscription', status: 'open' } as never);
    const res = await executeConfirmSubscriptionCheckout('shop-1', { json: async () => ({ sessionId: 'cs_1' }) } as unknown as HttpRequest);
    expect(res).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'Checkout is not complete' });
  });

  it('keep current plan puts the old price back and clears the schedule', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({
      ...paidOn('plan-max'),
      scheduledChange: { planId: 'plan-pro', billingInterval: 'monthly', effectiveAt: '2026-11-01T00:00:00.000Z' },
    });
    await executeCancelScheduledChange('shop-1', {} as HttpRequest);
    expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
      'sub_1',
      expect.objectContaining({ items: [{ id: 'si_1', price: 'price_m' }], proration_behavior: 'none' }),
    );
    expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ scheduledChange: null }));
  });

  describe('while a superadmin plan override is active', () => {
    const gifted = (planId: string) => ({
      ...paidOn(planId),
      planSource: 'superadmin_override' as const,
      planBeforeOverride: 'plan-pro',
      overriddenBy: 'sa-1',
      overrideReason: 'gift',
      overrideExpiresAt: '2026-12-01T00:00:00.000Z',
    });
    const cleared = { overriddenBy: null, overrideReason: null, overrideExpiresAt: null, planBeforeOverride: null };

    it('an upgrade ends the gift: Stripe charges now and the override is cleared', async () => {
      (findSubscriptionByShopId as any).mockResolvedValue(gifted('plan-pro'));
      const res = await call({ planId: 'plan-max', billingInterval: 'monthly' });
      expect(res).toEqual({ ok: true, data: { kind: 'applied', planId: 'plan-max' } });
      expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        expect.objectContaining({ items: [{ id: 'si_1', price: 'price_m' }], trial_end: 'now', pause_collection: null }),
      );
      expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ planId: 'plan-max', planSource: 'billing', ...cleared }));
    });

    it('a downgrade ends the gift too; planSource becomes billing because the owner is now a normal paying customer', async () => {
      (findSubscriptionByShopId as any).mockResolvedValue(gifted('plan-max'));
      const res = await call({ planId: 'plan-pro', billingInterval: 'monthly' });
      expect(res).toMatchObject({ ok: true, data: { kind: 'scheduled', planId: 'plan-pro' } });
      expect(stripeMock.subscriptions.update).toHaveBeenCalledWith(
        'sub_1',
        expect.objectContaining({ proration_behavior: 'none', trial_end: 'now', pause_collection: null }),
      );
      expect(upsertSubscription).toHaveBeenCalledWith(expect.objectContaining({ planSource: 'billing', ...cleared }));
    });

    it('with no active override nothing extra is sent or cleared', async () => {
      (findSubscriptionByShopId as any).mockResolvedValue(paidOn('plan-max'));
      await call({ planId: 'plan-pro', billingInterval: 'monthly' });
      const params = (stripeMock.subscriptions.update.mock.calls[0] as any)[1];
      expect(params).not.toHaveProperty('trial_end');
      expect(params).not.toHaveProperty('pause_collection');
      const saved = (upsertSubscription as any).mock.calls[0][0];
      expect(saved.planSource).toBe('billing');
    });
  });
});

describe('first subscribe via Checkout', () => {
  const completedSession = {
    mode: 'subscription',
    status: 'complete',
    metadata: { shopId: 'shop-1', planId: 'plan-pro', billingInterval: 'monthly' },
    // A bare id: the period fold that follows an expanded subscription is not under test here.
    subscription: 'sub_new',
    customer: 'cus_new',
  };
  const confirm = () =>
    executeConfirmSubscriptionCheckout('shop-1', { json: async () => ({ sessionId: 'cs_1' }) } as unknown as HttpRequest);

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.STRIPE_SECRET_KEY = 'sk_test';
    stripeMock.checkout.sessions.retrieve.mockResolvedValue(completedSession as never);
  });
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('confirming logs one subscription.upgrade row attributed to the owner', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(defaultSubscription('shop-1', 'plan-basic', 'x'));
    await confirm();
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'subscription.upgrade',
        entityName: CARD_SHOP.name,
        actorType: 'owner',
        actorId: 'u1',
        shopId: 'shop-1',
        changes: [{ field: 'planId', from: 'plan-basic', to: 'plan-pro' }],
      }),
    );
  });

  it('confirming after the webhook already attached the subscription logs nothing', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue({ ...paidOn('plan-pro'), billingSubscriptionId: 'sub_new' });
    await confirm();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('the raw webhook path logs as system/stripeWebhook', async () => {
    (findSubscriptionByShopId as any).mockResolvedValue(defaultSubscription('shop-1', 'plan-basic', 'x'));
    await executeHandleCheckoutSessionCompleted({
      shopId: 'shop-1',
      planId: 'plan-pro',
      billingInterval: 'monthly',
      billingSubscriptionId: 'sub_new',
      billingCustomerId: 'cus_new',
    });
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'subscription.upgrade', actorType: 'system', actorId: 'stripeWebhook', entityName: CARD_SHOP.name }),
    );
  });
});
