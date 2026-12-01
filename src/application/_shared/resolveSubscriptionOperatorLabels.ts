import { ShopSubscription } from '../../domain/subscription/ShopSubscription';
import { findPlatformOperatorById } from '../../infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';

/**
 * Mutates each subscription in place with read-time-only operator labels
 * (`overriddenByLabel`, `limitOverride.setByLabel`). Never persisted. A label is `null` when
 * there is no id or the operator record is missing (e.g. deleted).
 */
export async function resolveSubscriptionOperatorLabels(subscriptions: ShopSubscription[]): Promise<void> {
  const ids = new Set<string>();
  for (const sub of subscriptions) {
    if (sub.overriddenBy) ids.add(sub.overriddenBy);
    if (sub.limitOverride?.setBy) ids.add(sub.limitOverride.setBy);
  }

  const entries = await Promise.all(
    [...ids].map(async (id): Promise<[string, string | null]> => {
      const op = await findPlatformOperatorById(id);
      return [id, op ? (op.name || op.email || null) : null];
    }),
  );
  const labels = new Map(entries);

  for (const sub of subscriptions) {
    sub.overriddenByLabel = sub.overriddenBy ? (labels.get(sub.overriddenBy) ?? null) : null;
    if (sub.limitOverride) {
      const setBy = sub.limitOverride.setBy;
      sub.limitOverride = { ...sub.limitOverride, setByLabel: setBy ? (labels.get(setBy) ?? null) : null };
    }
  }
}
