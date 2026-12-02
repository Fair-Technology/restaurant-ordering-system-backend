import { resolveSubscriptionOperatorLabels } from '../../_shared/resolveSubscriptionOperatorLabels';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { HttpRequest } from '@azure/functions';
import { findSubscriptionByShopId, upsertSubscription } from '../../../infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { findPlanById, findDefaultPlan } from '../../../infrastructure/cosmos/plan/CosmosPlanRepository';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { OverrideShopSubscriptionRequestDto, OverrideShopSubscriptionResultDto } from './dtos';
import { ShopSubscription, defaultSubscription } from '../../../domain/subscription/ShopSubscription';
import { FALLBACK_DEFAULT_PLAN_ID, effectivePlanId } from '../../../domain/subscription/entitlements';
import { OVERRIDE_DURATIONS, overrideDurationToExpiresAt } from '../../../domain/subscription/overrideDuration';
import { isApplicationError, stripeFromEnv } from '../_shared/billingAccess';
import { upsertPlatformOperator } from '../../../infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
import { findShopById } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { requirePlatformPrincipal } from '../../../infrastructure/auth/superAdminAuthHelpers';

export async function executeOverrideShopSubscription(
  shopId: string,
  request: OverrideShopSubscriptionRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<OverrideShopSubscriptionResultDto>> {
  if (!shopId) {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  if (!request.planId || typeof request.planId !== 'string') {
    return { ok: false, code: 'INVALID_INPUT', error: 'planId is required' };
  }

  if (!request.overrideReason || typeof request.overrideReason !== 'string' || request.overrideReason.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'overrideReason is required and must be a non-empty string' };
  }

  if (!OVERRIDE_DURATIONS.includes(request.duration)) {
    return { ok: false, code: 'INVALID_INPUT', error: 'duration is required and must be 1_month, 3_months, or unlimited' };
  }

  try {
    const principal = await requirePlatformPrincipal(httpRequest, 'write');
    if (!principal) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }
    const adminId = principal.userId;
    const shop = await findShopById(shopId);

    const plan = await findPlanById(request.planId);
    if (!plan) {
      return { ok: false, code: 'NOT_FOUND', error: 'Plan not found' };
    }

    const nowDate = new Date();
    const now = nowDate.toISOString();
    const defaultPlan = await findDefaultPlan();
    let current = await findSubscriptionByShopId(shopId);

    if (!current) {
      current = defaultSubscription(shopId, defaultPlan?.id ?? FALLBACK_DEFAULT_PLAN_ID, now);
    }

    // Only the same plan or a higher one than the one in force may be assigned.
    const inForcePlanId = effectivePlanId(current, defaultPlan?.id ?? FALLBACK_DEFAULT_PLAN_ID, nowDate);
    const inForcePlan = await findPlanById(inForcePlanId);
    if (plan.sortOrder < (inForcePlan?.sortOrder ?? 0)) {
      return { ok: false, code: 'INVALID_INPUT', error: 'Only the same plan or a higher plan may be assigned', errorCode: 'OVERRIDE_PLAN_TOO_LOW' };
    }

    const overrideExpiresAt = overrideDurationToExpiresAt(request.duration, nowDate);
    const paying = !!current.billingSubscriptionId;

    if (current.billingSubscriptionId) {
      const stripe = stripeFromEnv();
      if (isApplicationError(stripe)) return stripe;
      try {
        // Stripe first: if it fails nothing is written to Cosmos, so the two never disagree.
        if (overrideExpiresAt) {
          await stripe.subscriptions.update(current.billingSubscriptionId, {
            trial_end: Math.floor(Date.parse(overrideExpiresAt) / 1000),
            proration_behavior: 'none',
          });
        } else {
          await stripe.subscriptions.update(current.billingSubscriptionId, { pause_collection: { behavior: 'void' } });
        }
      } catch (error) {
        logServiceFailure('OverrideShopSubscription', error);
        return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to pause billing in Stripe' };
      }
    }

    const updated: ShopSubscription = {
      ...current,
      planId: request.planId,
      status: paying || !plan.isDefault ? 'active' : 'free',
      planSource: 'superadmin_override',
      planBeforeOverride: current.planSource === 'superadmin_override' ? (current.planBeforeOverride ?? null) : current.planId,
      overriddenBy: adminId,
      overrideReason: request.overrideReason.trim(),
      overrideExpiresAt,
      ...(paying ? { paymentFailedAt: null, graceWarningsSent: 0 } : {}),
      updatedAt: now,
    };

    const result = await upsertSubscription(updated);

    // Cache the operator's display identity so the override can be labelled at read time.
    // Best-effort: a cache hiccup must never fail the write itself.
    try {
      await upsertPlatformOperator(adminId, principal.name ?? principal.email ?? adminId, principal.email);
    } catch (error) {
      logServiceFailure('overrideShopSubscription.cacheOperator', error);
    }

    await logAudit({
      shopId,
      actorType: 'superadmin',
      actorId: adminId,
      action: 'subscription.override',
      entityType: 'subscription',
      entityId: shopId,
      entityName: shop?.name ?? `Shop ${shopId}`,
      changes: [
        { field: 'planId', from: current.planId, to: request.planId },
        { field: 'planSource', from: current.planSource, to: 'superadmin_override' },
        { field: 'overrideExpiresAt', from: current.overrideExpiresAt, to: overrideExpiresAt },
      ],
    });

    await resolveSubscriptionOperatorLabels([result]);

    return { ok: true, data: { subscription: result } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('OverrideShopSubscription', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to override subscription' };
  }
}
