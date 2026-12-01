import { isImpressumComplete } from '../../domain/legal/impressum';
import { legalTakedownItems, legalTakedownView } from '../../domain/legal/legalTakedown';
import { legalCriteria, LegalCriterion, LegalCriterionKey } from '../../domain/legal/legalReadiness';
import { legalOf } from '../../domain/legal/legalTexts';
import { CURRENT_DPA } from '../../domain/legal/platformDocuments';
import { isPlatformIdentityComplete, PlatformLegalIdentity } from '../../domain/legal/PlatformLegalIdentity';
import { PlatformTerms } from '../../domain/legal/platformTerms';
import { PRIVACY_TEMPLATE_VERSION } from '../../domain/legal/privacyNotice';
import { Shop } from '../../domain/shop/Shop';

export interface ShopLegalDocumentSummaryDto {
  currentVersion: string | null; // null only for platformTerms when nothing is published yet
  acceptedVersion: string | null; // null = never accepted
  acceptedAt: string | null; // ISO; null = never accepted
  needsAcceptance: boolean;
  appliesFrom: string | null; // 'YYYY-MM-DD' Europe/Berlin; null when not in grace
  blocking: boolean; // true = currently overdue (would block switch-on today)
  overdueSince: string | null; // = appliesFrom once blocking; null otherwise (incl. never accepted: no grace date exists)
}

export interface ShopLegalSummaryDto {
  dpa: ShopLegalDocumentSummaryDto;
  privacyNotice: ShopLegalDocumentSummaryDto & {
    unavailable: boolean; // Impressum or platform legal identity incomplete: the notice cannot be generated yet
  };
  platformTerms: ShopLegalDocumentSummaryDto;
  hasOpenItems: boolean; // any of the three needsAcceptance
  hasOverdueItems: boolean; // any of the three blocking
}

/**
 * Read-only presentation of the DPA / privacy notice / platform terms state of one shop for the
 * platform operator. No rules of its own: needsAcceptance/appliesFrom/blocking come from the takedown view (`legalTakedownItems`, spec §15), not the switch-on gate.
 */
export function toShopLegalSummaryDto(
  shop: Shop,
  identity: PlatformLegalIdentity,
  platformTerms: PlatformTerms,
  now: Date = new Date(),
): ShopLegalSummaryDto {
  const criteria = legalCriteria(shop, identity, platformTerms, now);
  const items = legalTakedownItems(shop, identity, platformTerms, now);
  const by = (key: LegalCriterionKey): LegalCriterion => criteria.find((c) => c.key === key)!;
  const summarise = (
    key: LegalCriterionKey,
    currentVersion: string | null,
    accepted: { version: string; acceptedAt: string } | null | undefined,
  ): ShopLegalDocumentSummaryDto => {
    const view = legalTakedownView(key, by(key), items);
    return {
      currentVersion,
      acceptedVersion: accepted?.version ?? null,
      acceptedAt: accepted?.acceptedAt ?? null,
      needsAcceptance: view.needsAcceptance,
      appliesFrom: view.appliesFrom,
      blocking: view.blocking,
      overdueSince: view.blocking && view.appliesFrom ? view.appliesFrom : null,
    };
  };

  const dpa = summarise('dpa_accepted', CURRENT_DPA.version, shop.dpaAcceptance);
  const privacyNotice = {
    ...summarise('privacy_notice', PRIVACY_TEMPLATE_VERSION, shop.privacyNoticeAcceptance),
    unavailable: !isImpressumComplete(legalOf(shop).impressum) || !isPlatformIdentityComplete(identity),
  };
  const terms = summarise('platform_terms_accepted', platformTerms.current?.version ?? null, shop.platformTermsAcceptance);
  const all = [dpa, privacyNotice, terms];

  return {
    dpa,
    privacyNotice,
    platformTerms: terms,
    hasOpenItems: all.some((d) => d.needsAcceptance),
    hasOverdueItems: all.some((d) => d.blocking),
  };
}
