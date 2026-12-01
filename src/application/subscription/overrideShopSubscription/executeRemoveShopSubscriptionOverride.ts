import { resolveSubscriptionOperatorLabels } from '../../_shared/resolveSubscriptionOperatorLabels';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { HttpRequest } from '@azure/functions';
import { findSubscriptionByShopId, upsertSubscription } from '../../../infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { findPlanById, findDefaultPlan } from '../../../infrastructure/cosmos/plan/CosmosPlanRepository';
import { findShopById } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { OverrideShopSubscriptionResultDto } from './dtos';
import { ShopSubscription } from '../../../domain/subscription/ShopSubscription';
import { FALLBACK_DEFAULT_PLAN_ID } from '../../../domain/subscription/entitlements';
import { verifySuperAdminToken } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { isApplicationError, stripeFromEnv } from '../_shared/billingAccess';

/** Superadmin: end a plan override now. The shop returns to its previous plan and, if it pays through Stripe, billing resumes from now. */
export async function executeRemoveShopSubscriptionOverride(
  shopId: string,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<OverrideShopSubscriptionResultDto>> {
  if (!shopId) {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  try {
    const adminId = await verifySuperAdminToken(httpRequest);
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const shop = await findShopById(shopId);
    if (!shop) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }

    const current = await findSubscriptionByShopId(shopId);
    if (!current || current.planSource !== 'superadmin_override') {
      return { ok: false, code: 'NOT_FOUND', error: 'No plan override to remove' };
    }

    const defaultPlan = await findDefaultPlan();
    const revertPlanId = current.planBeforeOverride ?? defaultPlan?.id ?? FALLBACK_DEFAULT_PLAN_ID;
    const revertPlan = await findPlanById(revertPlanId);
    const paying = !!current.billingSubscriptionId;

    if (current.billingSubscriptionId) {
      const stripe = stripeFromEnv();
      if (isApplicationError(stripe)) return stripe;
      try {
        // Covers both ways billing was paused (trial extension or pause_collection); nothing is back-charged.
        await stripe.subscriptions.update(current.billingSubscriptionId, { trial_end: 'now', pause_collection: null });
      } catch (error) {
        logServiceFailure('RemoveShopSubscriptionOverride', error);
        return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to resume billing in Stripe' };
      }
    }

    const newSource = paying ? 'billing' : 'default';
    const updated: ShopSubscription = {
      ...current,
      planId: revertPlanId,
      planSource: newSource,
      status: paying ? 'active' : revertPlan?.isDefault ? 'free' : 'active',
      overriddenBy: null,
      overrideReason: null,
      overrideExpiresAt: null,
      planBeforeOverride: null,
      paymentFailedAt: null,
      graceWarningsSent: 0,
      updatedAt: new Date().toISOString(),
    };
    const result = await upsertSubscription(updated);

    await logAudit({
      shopId,
      actorType: 'superadmin',
      actorId: adminId,
      action: 'subscription.override_removed',
      entityType: 'subscription',
      entityId: shopId,
      entityName: shop.name,
      changes: [
        { field: 'planId', from: current.planId, to: revertPlanId },
        { field: 'planSource', from: 'superadmin_override', to: newSource },
      ],
    });

    await resolveSubscriptionOperatorLabels([result]);

    return { ok: true, data: { subscription: result } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('RemoveShopSubscriptionOverride', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to remove the plan override' };
  }
}
