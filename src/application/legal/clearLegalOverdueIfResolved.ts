import { legalTakedownItems } from '../../domain/legal/legalTakedown';
import type { PlatformLegalIdentity } from '../../domain/legal/PlatformLegalIdentity';
import type { PlatformTerms } from '../../domain/legal/platformTerms';
import type { Shop } from '../../domain/shop/Shop';
import type { AuditChange } from '../../domain/audit/AuditEntry';

/**
 * Called by the three accept flows on the shop AS IT WILL BE SAVED (acceptance already applied).
 * When the shop was taken offline for overdue legal documents and none of the three is blocking any more, drops
 * `offlineLegalOverdue`/`offlineLegalOverdueAt` so they go out in the same write as the acceptance. Only the why
 * is lifted: `isPaused` stays true (the owner switches the shop on themselves) and `offlineBySuperadmin` is never
 * read or touched. Returns the audit rows for the flag when it flipped, to append to the acceptance's entry.
 */
export function clearLegalOverdueIfResolved(
  accepted: Shop,
  identity: PlatformLegalIdentity,
  platformTerms: PlatformTerms,
  now: Date,
): { shop: Shop; changes: AuditChange[] } {
  if (accepted.offlineLegalOverdue !== true) return { shop: accepted, changes: [] };
  if (legalTakedownItems(accepted, identity, platformTerms, now).some((i) => i.blocking)) {
    return { shop: accepted, changes: [] };
  }
  const { offlineLegalOverdue: _flag, offlineLegalOverdueAt: _at, ...rest } = accepted;
  return { shop: rest, changes: [{ field: 'offlineLegalOverdue', from: true, to: false }] };
}
