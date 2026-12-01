import { LegalTakedownDocument, legalTakedownItems } from '../../domain/legal/legalTakedown';
import type { PlatformLegalIdentity } from '../../domain/legal/PlatformLegalIdentity';
import type { PlatformTerms } from '../../domain/legal/platformTerms';
import type { Shop } from '../../domain/shop/Shop';

export const LEGAL_WARNING_DOCUMENT_NAMES: Record<LegalTakedownDocument, string> = {
  dpa: 'Data processing agreement',
  privacy_notice: 'Privacy notice',
  platform_terms: 'Platform terms and conditions',
};

/**
 * Deliberately minimal, for every caller who can see the shop (owner, staff, superadmin): which of the three
 * documents is open, by when, whether it is already overdue, and whether the shop is offline because of it.
 * No acceptance details and no legal text. Null when nothing is open and the shop is not offline for this reason.
 */
export interface ShopLegalWarningDto {
  offlineReason: 'legal_overdue' | null;
  items: Array<{
    document: LegalTakedownDocument;
    name: string;
    appliesFrom: string | null; // 'YYYY-MM-DD' Europe/Berlin, the effective (grandfathered) deadline; null = overdue at once
    blocking: boolean;
  }>;
}

/** No rules of its own: `legalTakedownItems` (over `legalCriteria`) decides, so it agrees with the takedown job. */
export function toShopLegalWarningDto(
  shop: Shop,
  identity: PlatformLegalIdentity,
  platformTerms: PlatformTerms,
  now: Date = new Date(),
): ShopLegalWarningDto | null {
  const items = legalTakedownItems(shop, identity, platformTerms, now)
    .filter((i) => i.needsAcceptance)
    .map((i) => ({ document: i.document, name: LEGAL_WARNING_DOCUMENT_NAMES[i.document], appliesFrom: i.appliesFrom, blocking: i.blocking }));
  const offlineReason = shop.offlineLegalOverdue === true ? ('legal_overdue' as const) : null;
  if (items.length === 0 && offlineReason === null) return null;
  return { offlineReason, items };
}
