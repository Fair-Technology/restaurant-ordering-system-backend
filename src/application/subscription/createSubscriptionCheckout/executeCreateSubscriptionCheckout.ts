import { logServiceFailure } from '../../_shared/logServiceFailure';
import { HttpRequest } from '@azure/functions';
import { findPlanById } from '../../../infrastructure/cosmos/plan/CosmosPlanRepository';
import { findPricingByPlanAndCurrency } from '../../../infrastructure/cosmos/plan/CosmosPlanPricingRepository';
import {
  findSubscriptionByShopId,
  upsertSubscription,
} from '../../../infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { isStripeCardError, subscriptionPeriod } from '../../../infrastructure/stripe/billingEventParsing';
import { UPGRADE_DECLINED_ERROR, downgradeBlockedStaffError } from '../../../domain/order/orderErrors';
import { toAuditActor } from '../../_shared/shopAccess';
import { ApplicationResult } from '../../_shared/types';
import { logAudit } from '../../_shared/auditHelpers';
import { loadEntitlements } from '../../_shared/entitlements';
import { isOverrideActive } from '../../../domain/subscription/entitlements';
import { adminSubscriptionUrl, authorizeBilling, isApplicationError, staffCapIfBlocked, stripeFromEnv } from '../_shared/billingAccess';

export type SubscriptionChangeResultDto =
  | { kind: 'checkout'; url: string } // no paid subscription yet: pay through Stripe Checkout
  | { kind: 'applied'; planId: string } // an upgrade or interval switch, done now
  | { kind: 'scheduled'; planId: string; effectiveAt: string }; // a downgrade, at the end of the paid period

export async function executeCreateSubscriptionCheckout(
  shopId: string,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<SubscriptionChangeResultDto>> {
  if (!shopId) {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  try {
    const body = (await httpRequest.json()) as { planId?: string; billingInterval?: string };
    const { planId, billingInterval } = body;

    if (!planId) {
      return { ok: false, code: 'INVALID_INPUT', error: 'planId is required' };
    }
    if (billingInterval !== 'monthly' && billingInterval !== 'yearly') {
      return { ok: false, code: 'INVALID_INPUT', error: 'billingInterval must be monthly or yearly' };
    }

    const access = await authorizeBilling(shopId, httpRequest);
    if (!access.ok) return access;
    const { shop } = access;

    const target = await findPlanById(planId);
    if (!target) {
      return { ok: false, code: 'NOT_FOUND', error: 'Plan not found' };
    }
    if (target.isDefault) {
      return { ok: false, code: 'INVALID_INPUT', error: 'Use cancel to move to the free plan', errorCode: 'SUBSCRIPTION_USE_CANCEL_FOR_FREE' };
    }

    const pricing = await findPricingByPlanAndCurrency(planId, shop.currency ?? '');
    if (!pricing) {
      return { ok: false, code: 'INVALID_INPUT', error: 'No pricing configured for your currency', errorCode: 'PLAN_PRICING_MISSING' };
    }
    const stripePriceId = billingInterval === 'monthly' ? pricing.billingPriceIdMonthly : pricing.billingPriceIdYearly;
    if (!stripePriceId) {
      return { ok: false, code: 'INVALID_INPUT', error: 'Billing not configured for this interval', errorCode: 'PLAN_INTERVAL_NOT_BILLABLE' };
    }

    const stripe = stripeFromEnv();
    if (isApplicationError(stripe)) return stripe;
    const subscriptionUrl = adminSubscriptionUrl(shopId);
    if (isApplicationError(subscriptionUrl)) return subscriptionUrl;

    const now = new Date();
    const sub = await findSubscriptionByShopId(shopId);
    // Paying while a superadmin gift is active ends the gift: clear any trial/pause and the override bookkeeping.
    const clearingGift = !!sub && isOverrideActive(sub, now);
    const giftStripe = clearingGift ? { trial_end: 'now' as const, pause_collection: null } : {};
    const giftCleared = clearingGift ? { overriddenBy: null, overrideReason: null, overrideExpiresAt: null, planBeforeOverride: null } : {};

    // No paid subscription yet: a card is needed, so go through Checkout.
    if (!sub?.billingSubscriptionId) {
      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        line_items: [{ price: stripePriceId, quantity: 1 }],
        metadata: { shopId, planId, billingInterval },
        // Subscription mode always creates a customer; Stripe rejects `customer_creation` outside payment mode.
        ...(sub?.billingCustomerId ? { customer: sub.billingCustomerId } : {}),
        success_url: `${subscriptionUrl}?payment=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${subscriptionUrl}?payment=cancelled`,
      });
      if (!session.url) {
        return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to create checkout session' };
      }
      return { ok: true, data: { kind: 'checkout', url: session.url } };
    }

    const ent = await loadEntitlements(shopId, now);
    const current = await findPlanById(ent.planId);
    if (!current) {
      return { ok: false, code: 'INTERNAL_ERROR', error: 'Could not read the current plan' };
    }
    if (target.id === current.id && sub.billingInterval === billingInterval) {
      return { ok: false, code: 'INVALID_INPUT', error: 'Already on this plan', errorCode: 'SUBSCRIPTION_ALREADY_ON_PLAN' };
    }

    const stripeSubscription = await stripe.subscriptions.retrieve(sub.billingSubscriptionId);
    const itemId = stripeSubscription.items.data[0]?.id;
    if (!itemId) {
      return { ok: false, code: 'INTERNAL_ERROR', error: 'Could not read current subscription' };
    }

    // A higher plan, or the same plan on the other interval: charged the difference now, effective at once.
    if (target.sortOrder >= current.sortOrder) {
      let updated: unknown;
      try {
        updated = await stripe.subscriptions.update(sub.billingSubscriptionId, {
          items: [{ id: itemId, price: stripePriceId }],
          proration_behavior: 'always_invoice',
          payment_behavior: 'error_if_incomplete',
          ...giftStripe,
        });
      } catch (err) {
        if (isStripeCardError(err)) return { ok: false, code: 'CONFLICT', error: UPGRADE_DECLINED_ERROR, errorCode: 'UPGRADE_DECLINED' };
        throw err;
      }
      // The upgrade may start a new billing period (e.g. monthly to yearly); keep the stored dates in step with Stripe.
      const newPeriod = subscriptionPeriod(updated);
      await upsertSubscription({
        ...sub,
        currentPeriodStart: newPeriod.start ?? sub.currentPeriodStart,
        currentPeriodEnd: newPeriod.end ?? sub.currentPeriodEnd,
        planId: target.id,
        billingInterval,
        planSource: 'billing',
        ...giftCleared,
        scheduledChange: null,
        updatedAt: now.toISOString(),
      });
      await logAudit({
        ...toAuditActor(access.actor),
        action: 'subscription.upgrade',
        entityType: 'subscription',
        entityId: sub.id,
        entityName: `Shop ${shopId}`,
        shopId,
        changes: [{ field: 'planId', from: current.id, to: target.id }],
      });
      return { ok: true, data: { kind: 'applied', planId: target.id } };
    }

    // A lower plan: the price changes now (no proration), the plan changes when the paid period ends.
    const blockedAt = await staffCapIfBlocked(shopId, target, sub, now);
    if (blockedAt !== null) {
      return { ok: false, code: 'CONFLICT', error: downgradeBlockedStaffError(blockedAt), errorCode: 'DOWNGRADE_BLOCKED_STAFF', max: blockedAt };
    }
    // Never schedule a downgrade for "now" mislabelled as period end: if the end is unknown, fail before changing anything.
    const periodEnd = subscriptionPeriod(stripeSubscription).end ?? sub.currentPeriodEnd;
    if (!periodEnd) {
      return { ok: false, code: 'INTERNAL_ERROR', error: 'Could not determine the current billing period end' };
    }
    await stripe.subscriptions.update(sub.billingSubscriptionId, {
      items: [{ id: itemId, price: stripePriceId }],
      proration_behavior: 'none',
      ...giftStripe,
    });
    const effectiveAt = periodEnd;
    await upsertSubscription({
      ...sub,
      // Owner is now a normal billing customer; only changed when ending a gift so a plain downgrade is untouched.
      ...(clearingGift ? { planSource: 'billing' as const } : {}),
      ...giftCleared,
      scheduledChange: { planId: target.id, billingInterval, effectiveAt },
      updatedAt: now.toISOString(),
    });
    await logAudit({
      ...toAuditActor(access.actor),
      action: 'subscription.change_scheduled',
      entityType: 'subscription',
      entityId: sub.id,
      entityName: `Shop ${shopId}`,
      shopId,
      changes: [{ field: 'planId', from: current.id, to: target.id }],
    });
    return { ok: true, data: { kind: 'scheduled', planId: target.id, effectiveAt } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('CreateSubscriptionCheckout', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to change the plan' };
  }
}
