import { HttpRequest } from '@azure/functions';
import { findAllShops } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { findAllSubscriptions } from '../../../infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { findAllUsage } from '../../../infrastructure/cosmos/usage/CosmosUsageRepository';
import { findAllPlans, findDefaultPlan } from '../../../infrastructure/cosmos/plan/CosmosPlanRepository';
import { requirePlatform } from '../../../infrastructure/auth/superAdminAuthHelpers';
import {
  FALLBACK_DEFAULT_PLAN_ID,
  effectiveLimits,
  effectivePlanId,
  graceEndsAt,
  isGraceOver,
  limitOf,
} from '../../../domain/subscription/entitlements';
import { currentAcceptedCount, orderLimitStatus } from '../../../domain/usage/orderLimit';
import { periodKeyFor } from '../../../domain/usage/usagePeriod';
import { isShopOffline } from '../../../domain/shop/Shop';
import type { Plan } from '../../../domain/plan/Plan';
import type { ShopSubscription } from '../../../domain/subscription/ShopSubscription';
import type { ShopUsage } from '../../../domain/usage/ShopUsage';
import { ApplicationResult } from '../../_shared/types';
import { PLAN_LIMIT_KEYS } from '../../_shared/planLimitKeys';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { CardPaymentsNotReadyRowDto, DashboardAttentionDto, NearOrderLimitRowDto, PaymentFailedRowDto } from './dtos';

/**
 * Three cross-shop attention lists for the superadmin Dashboard. Each container is read once and
 * joined in memory — never a per-shop query (Cosmos serverless cost).
 */
export async function executeGetDashboardAttention(httpRequest: HttpRequest): Promise<ApplicationResult<DashboardAttentionDto>> {
  try {
    const adminId = await requirePlatform(httpRequest, 'read');
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const now = new Date();
    const [shops, subscriptions, usages, plans, defaultPlan] = await Promise.all([
      findAllShops(),
      findAllSubscriptions(),
      findAllUsage(),
      findAllPlans(),
      findDefaultPlan(),
    ]);
    const subByShop = new Map<string, ShopSubscription>(subscriptions.map((s) => [s.shopId, s]));
    const usageByShop = new Map<string, ShopUsage>(usages.map((u) => [u.id, u]));
    const planById = new Map<string, Plan>(plans.map((p) => [p.id, p]));
    const defaultId = defaultPlan?.id ?? FALLBACK_DEFAULT_PLAN_ID;

    const nearOrderLimit: NearOrderLimitRowDto[] = [];
    const paymentFailed: PaymentFailedRowDto[] = [];
    const cardPaymentsNotReady: CardPaymentsNotReadyRowDto[] = [];

    for (const shop of shops) {
      if (shop.isDeleted) continue;
      const sub = subByShop.get(shop.id) ?? null;

      const planId = effectivePlanId(sub, defaultId, now);
      const plan = planById.get(planId) ?? (planId === defaultPlan?.id ? defaultPlan : null);
      const limit = limitOf({ limits: effectiveLimits(plan, sub?.limitOverride, now) }, PLAN_LIMIT_KEYS.ORDERS_PER_MONTH);
      const periodKey = periodKeyFor(now, shop.timezone);
      const status = orderLimitStatus(currentAcceptedCount(usageByShop.get(shop.id) ?? null, periodKey), limit, periodKey);
      if (status.warningLevel >= 80 && status.limit !== null) {
        nearOrderLimit.push({
          shopId: shop.id,
          name: shop.name,
          acceptedOrderCount: status.acceptedOrderCount,
          limit: status.limit,
          warningLevel: status.warningLevel as 80 | 90 | 95 | 100,
        });
      }

      if (sub && sub.status === 'past_due') {
        const grace = graceEndsAt(sub);
        if (grace) {
          paymentFailed.push({
            shopId: shop.id,
            name: shop.name,
            daysLeft: Math.max(0, Math.ceil((Date.parse(grace) - now.getTime()) / 86_400_000)),
            graceEndsAt: grace,
            droppedForNonPayment: isGraceOver(sub, now),
          });
        }
      }

      const onboarding = shop.stripe?.connectOnboardingStatus;
      if (!isShopOffline(shop) && onboarding !== 'complete') {
        cardPaymentsNotReady.push({ shopId: shop.id, name: shop.name, connectOnboardingStatus: onboarding ?? null });
      }
    }

    nearOrderLimit.sort((a, b) => b.warningLevel - a.warningLevel || a.name.localeCompare(b.name));
    paymentFailed.sort((a, b) => a.daysLeft - b.daysLeft || a.name.localeCompare(b.name));
    cardPaymentsNotReady.sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, data: { nearOrderLimit, paymentFailed, cardPaymentsNotReady } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('getDashboardAttention', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to load the dashboard attention lists' };
  }
}
