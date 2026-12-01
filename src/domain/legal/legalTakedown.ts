import { addDays } from '../report/salesReport';
import { Shop } from '../shop/Shop';
import { isImpressumComplete } from './impressum';
import { berlinDateOf, LEGAL_NOTICE_DAYS } from './legalGrace';
import { legalCriteria, LegalCriterion, LegalCriterionKey } from './legalReadiness';
import { legalOf } from './legalTexts';
import { CURRENT_DPA } from './platformDocuments';
import { isPlatformIdentityComplete, PlatformLegalIdentity } from './PlatformLegalIdentity';
import { PlatformTerms } from './platformTerms';
import { PRIVACY_TEMPLATE_VERSION } from './privacyNotice';

/**
 * The Berlin calendar date the legal-overdue takedown rule was decided and shipped (SPECS §15). Frozen once set,
 * in the same spirit as PRIVACY_TEMPLATE_VERSION and CURRENT_DPA.publishedAt: moving it would silently move every
 * grandfathered running shop's deadline.
 */
export const LEGAL_TAKEDOWN_RULE_STARTS_AT = '2026-12-01';

/** The three documents a running shop can be taken offline for. Impressum, terms and withdrawal are out of scope. */
export type LegalTakedownDocument = 'dpa' | 'privacy_notice' | 'platform_terms';

export const LEGAL_TAKEDOWN_KEYS: Record<LegalTakedownDocument, LegalCriterionKey> = {
  dpa: 'dpa_accepted',
  privacy_notice: 'privacy_notice',
  platform_terms: 'platform_terms_accepted',
};

/**
 * The date (Berlin, 'YYYY-MM-DD') a document starts taking a shop OFFLINE; null = it would block at once.
 *
 * Normally exactly the criterion's own `appliesFrom` (the 30-day notice of the oldest unaccepted version). The one
 * exception is the grandfather clause: a shop that was RUNNING when the rule started and has never accepted this
 * document (`appliesFrom === null`, which for switch-on means "blocked at once") gets
 * LEGAL_TAKEDOWN_RULE_STARTS_AT + 30 days instead of an immediate takedown. The switch-on gate itself is unchanged.
 * "Running" is `isPaused === false`, or a shop this very rule took down (`offlineLegalOverdue`), so a takedown does
 * not erase the grandfathered dates of the documents that did not cause it. A shop that was already offline is
 * unaffected: it stays blocked at once, as today.
 */
export function legalTakedownAppliesFrom(
  criterion: Pick<LegalCriterion, 'needsAcceptance' | 'appliesFrom'>,
  shop: Pick<Shop, 'isPaused'> & Partial<Pick<Shop, 'offlineLegalOverdue'>>,
): string | null {
  if (criterion.appliesFrom !== null) return criterion.appliesFrom;
  const wasRunning = shop.isPaused === false || shop.offlineLegalOverdue === true;
  if (criterion.needsAcceptance && wasRunning) return addDays(LEGAL_TAKEDOWN_RULE_STARTS_AT, LEGAL_NOTICE_DAYS);
  return null;
}

export interface LegalTakedownItem {
  document: LegalTakedownDocument;
  /** The version the shop has to accept. */
  version: string;
  needsAcceptance: boolean;
  /** Effective (grandfathered) deadline, 'YYYY-MM-DD' Berlin; null = blocks at once (shop already offline). */
  appliesFrom: string | null;
  /** True when this document currently takes the shop offline / keeps it offline. */
  blocking: boolean;
}

/**
 * The takedown view of the three documents for one shop. Every rule comes from `legalCriteria` plus
 * `legalTakedownAppliesFrom`, so the job, the accept flows, the update guard and the DTO cannot disagree.
 * The privacy notice is left out entirely while it is `unavailable` (Impressum or platform legal identity
 * incomplete): the owner cannot accept their way out of that, so it never takes a shop down nor triggers an email.
 */
export function legalTakedownItems(
  shop: Shop,
  identity: PlatformLegalIdentity,
  platformTerms: PlatformTerms,
  now: Date,
): LegalTakedownItem[] {
  const criteria = legalCriteria(shop, identity, platformTerms, now);
  const privacyUnavailable = !isImpressumComplete(legalOf(shop).impressum) || !isPlatformIdentityComplete(identity);
  const versions: Record<LegalTakedownDocument, string | null> = {
    dpa: CURRENT_DPA.version,
    privacy_notice: PRIVACY_TEMPLATE_VERSION,
    platform_terms: platformTerms.current?.version ?? null,
  };
  const today = berlinDateOf(now);
  const items: LegalTakedownItem[] = [];
  for (const document of Object.keys(LEGAL_TAKEDOWN_KEYS) as LegalTakedownDocument[]) {
    if (document === 'privacy_notice' && privacyUnavailable) continue;
    const version = versions[document];
    const c = criteria.find((x) => x.key === LEGAL_TAKEDOWN_KEYS[document])!;
    if (version === null) continue; // nothing published: nothing to accept
    const appliesFrom = legalTakedownAppliesFrom(c, shop);
    items.push({
      document,
      version,
      needsAcceptance: c.needsAcceptance,
      appliesFrom,
      blocking: c.needsAcceptance && (appliesFrom === null || today >= appliesFrom),
    });
  }
  return items;
}

const KEY_TO_DOCUMENT: Partial<Record<LegalCriterionKey, LegalTakedownDocument>> = Object.fromEntries(
  (Object.keys(LEGAL_TAKEDOWN_KEYS) as LegalTakedownDocument[]).map((d) => [LEGAL_TAKEDOWN_KEYS[d], d]),
);

/**
 * The takedown view ("what will the rule do to this shop") of ONE criterion. Falls back to the switch-on
 * criterion's own fields when `legalTakedownItems` has no entry: (1) nothing published yet (version null), where
 * both views say needsAcceptance false / blocking false; (2) the privacy notice is `unavailable`, where the
 * immediate block must be kept (the owner cannot accept their way out, so it is never grandfathered).
 */
export function legalTakedownView(
  key: LegalCriterionKey,
  criterion: Pick<LegalCriterion, 'needsAcceptance' | 'appliesFrom' | 'blocking'>,
  items: LegalTakedownItem[],
): Pick<LegalTakedownItem, 'needsAcceptance' | 'appliesFrom' | 'blocking'> {
  const document = KEY_TO_DOCUMENT[key];
  const item = document ? items.find((i) => i.document === document) : undefined;
  return item ?? criterion;
}

/** Whole Berlin calendar days from `from` to `to` ('YYYY-MM-DD'); negative when `to` is earlier. */
export function calendarDaysBetween(from: string, to: string): number {
  const ms = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((ms(to) - ms(from)) / 86_400_000);
}
