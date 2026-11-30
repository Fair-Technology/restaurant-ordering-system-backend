import { Shop } from '../../domain/shop/Shop';
import { findUserById } from '../../infrastructure/cosmos/user/CosmosUserRepository';

export const DELETED_USER_LABEL = 'Deleted account';

type ChangeRequest = { requestedBy: string; requestedByLabel?: string; requestedByDeleted?: boolean };

/** Mutates each shop's pendingNameChange/pendingAddressChange in place with a read-time-only
 *  requestedByLabel/requestedByDeleted. Never persisted. When the user no longer exists the label
 *  is left unset and requestedByDeleted is true (callers render DELETED_USER_LABEL). */
export async function resolveShopChangeRequestLabels(shops: Shop[]): Promise<void> {
  const ids = new Set<string>();
  for (const shop of shops) {
    if (shop.pendingNameChange) ids.add(shop.pendingNameChange.requestedBy);
    if (shop.pendingAddressChange) ids.add(shop.pendingAddressChange.requestedBy);
  }
  if (ids.size === 0) return;
  const entries = await Promise.all(
    [...ids].map(async (id): Promise<[string, string | null]> => {
      const user = await findUserById(id);
      return [id, user ? user.name || user.email || null : null];
    }),
  );
  const labels = new Map(entries);
  const apply = (change: ChangeRequest) => {
    const label = labels.get(change.requestedBy);
    change.requestedByLabel = label || undefined;
    change.requestedByDeleted = !label;
  };
  for (const shop of shops) {
    if (shop.pendingNameChange) apply(shop.pendingNameChange);
    if (shop.pendingAddressChange) apply(shop.pendingAddressChange);
  }
}
