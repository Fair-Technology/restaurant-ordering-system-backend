import { Shop } from '../shop/Shop';
import { isImpressumComplete } from './impressum';
import { isLegalTextPublished, legalOf } from './legalTexts';
import { CURRENT_DPA } from './platformDocuments';
import { isPlatformTermsPublished, PlatformTerms } from './platformTerms';
import { PRIVACY_TEMPLATE_VERSION } from './privacyNotice';
import { dpaGrace, LegalItemGrace, platformTermsGrace, privacyNoticeGrace } from './legalGrace';
import { isPlatformIdentityComplete, PlatformLegalIdentity } from './PlatformLegalIdentity';

export type LegalCriterionKey = 'dpa_accepted' | 'impressum' | 'terms' | 'withdrawal' | 'privacy_notice' | 'platform_terms_accepted';

export const LEGAL_CRITERION_DESCRIPTIONS: Record<LegalCriterionKey, string> = {
  dpa_accepted: 'Data processing agreement accepted (current version)',
  impressum: 'Impressum (legal notice) is complete',
  terms: 'Terms and conditions are published',
  withdrawal: 'Withdrawal policy is published',
  privacy_notice: 'Privacy notice is generated and agreed by the owner (current wording version)',
  platform_terms_accepted: 'Platform terms and conditions accepted (current version)',
};

export const LEGAL_GO_LIVE_ERRORS: Record<LegalCriterionKey, string> = {
  dpa_accepted: 'Accept the data processing agreement before going live',
  impressum: 'Complete the Impressum before going live',
  terms: 'Publish your terms and conditions before going live',
  withdrawal: 'Publish your withdrawal policy before going live',
  privacy_notice: 'Read and agree to the privacy notice before going live',
  platform_terms_accepted: 'Accept the platform terms and conditions before going live',
};

export interface LegalCriterion {
  key: LegalCriterionKey;
  /** Strict: the shop has accepted the current version / the text is complete or published. */
  met: boolean;
  description: string;
  /** True when this item currently blocks switching the shop online (false while inside the 30-day grace, spec §15). */
  blocking: boolean;
  needsAcceptance: boolean;
  /** 'YYYY-MM-DD' (Europe/Berlin) the item starts blocking switch-on; null when not in grace. */
  appliesFrom: string | null;
}

export function legalCriteria(
  shop: Shop,
  identity: PlatformLegalIdentity,
  platformTerms: PlatformTerms,
  now: Date = new Date(),
): LegalCriterion[] {
  const legal = legalOf(shop);
  const impressumComplete = isImpressumComplete(legal.impressum);
  const identityComplete = isPlatformIdentityComplete(identity);
  const met: Record<LegalCriterionKey, boolean> = {
    dpa_accepted: shop.dpaAcceptance?.version === CURRENT_DPA.version,
    impressum: impressumComplete,
    terms: isLegalTextPublished(legal.terms),
    withdrawal: isLegalTextPublished(legal.withdrawal),
    privacy_notice:
      impressumComplete &&
      identityComplete &&
      shop.privacyNoticeAcceptance?.version === PRIVACY_TEMPLATE_VERSION,
    platform_terms_accepted:
      !isPlatformTermsPublished(platformTerms) ||
      shop.platformTermsAcceptance?.version === platformTerms.current?.version,
  };
  const plain = (key: LegalCriterionKey): LegalItemGrace => ({
    needsAcceptance: !met[key],
    appliesFrom: null,
    blocking: !met[key],
  });
  const grace: Record<LegalCriterionKey, LegalItemGrace> = {
    dpa_accepted: dpaGrace(shop, now),
    impressum: plain('impressum'),
    terms: plain('terms'),
    withdrawal: plain('withdrawal'),
    // The notice cannot even be generated without a complete Impressum and platform identity: no grace.
    privacy_notice:
      impressumComplete && identityComplete
        ? privacyNoticeGrace(shop, now)
        : { needsAcceptance: true, appliesFrom: null, blocking: true },
    platform_terms_accepted: platformTermsGrace(shop, platformTerms, now),
  };
  return (Object.keys(LEGAL_CRITERION_DESCRIPTIONS) as LegalCriterionKey[]).map((key) => ({
    key,
    met: met[key],
    description: LEGAL_CRITERION_DESCRIPTIONS[key],
    blocking: grace[key].blocking,
    needsAcceptance: grace[key].needsAcceptance,
    appliesFrom: grace[key].appliesFrom,
  }));
}

/**
 * The storefront publishes the generated privacy notice only once the owner has agreed to the
 * current wording version — UNLESS the shop is already live (isPaused === false), in which case
 * it keeps publishing regardless (a live shop is never taken offline by a new wording version;
 * agreement is asked for again only at the next switch-on, via the go-live gate above) — and the
 * same holds for an offline shop still inside its 30-day grace period (spec §15).
 */
export function canPublishPrivacyNotice(
  shop: Shop,
  identity: PlatformLegalIdentity,
  now: Date = new Date(),
): boolean {
  const legal = legalOf(shop);
  if (!isImpressumComplete(legal.impressum) || !isPlatformIdentityComplete(identity)) return false;
  return shop.isPaused === false || !privacyNoticeGrace(shop, now).blocking;
}

/** Checkout gate: any accepted DPA version is enough here (go-live needs the current one). */
export function isLegalPackComplete(shop: Shop): boolean {
  const legal = legalOf(shop);
  return (
    (shop.dpaAcceptance ?? null) !== null &&
    isImpressumComplete(legal.impressum) &&
    isLegalTextPublished(legal.terms) &&
    isLegalTextPublished(legal.withdrawal)
  );
}

export const LEGAL_PACK_INCOMPLETE_ERROR = 'This restaurant has not finished its legal setup yet';
