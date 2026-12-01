import { addDays } from '../report/salesReport';
import { Shop } from '../shop/Shop';
import { CURRENT_DPA, DPA_VERSIONS } from './platformDocuments';
import { PlatformTerms } from './platformTerms';
import { PRIVACY_TEMPLATE_VERSION } from './privacyNotice';

export const LEGAL_NOTICE_DAYS = 30;
export const LEGAL_GRACE_TIMEZONE = 'Europe/Berlin';

/** 'YYYY-MM-DD' calendar date of `at` in Europe/Berlin. */
export function berlinDateOf(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LEGAL_GRACE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(at);
}

export interface LegalItemGrace {
  /** True while the shop has not accepted this item's current version (regardless of grace). */
  needsAcceptance: boolean;
  /** 'YYYY-MM-DD', Europe/Berlin: the day this item starts blocking switch-on. Null when not in grace (nothing to accept, already accepted, or blocking immediately with no grace at all). */
  appliesFrom: string | null;
  /** True when this item currently blocks switching the shop online. */
  blocking: boolean;
}

const NOT_NEEDED: LegalItemGrace = { needsAcceptance: false, appliesFrom: null, blocking: false };
const IMMEDIATE_BLOCK: LegalItemGrace = { needsAcceptance: true, appliesFrom: null, blocking: true };

/**
 * Generic 30-day grace calculation (spec §15). `versions` is every published version of one
 * legal item, oldest first, each carrying the calendar date (Europe/Berlin) its own 30-day
 * notice starts from (platform terms: publishedAt; DPA/privacy template: the version's own
 * date). The grace deadline is pinned to the OLDEST version the shop has not yet accepted:
 * a later republish never pushes the deadline further out ("must not extend it forever"),
 * and the deadline this produces is never less than 30 days after that one version's own date
 * ("never shorten below that version's own notice") — both fall out for free from always
 * anchoring on the oldest, never the newest, unaccepted version.
 *
 * A shop that has never accepted ANY version of this item is blocked at once, no grace — the
 * same behaviour as today for a brand new shop or the very first publish of an item.
 */
function legalItemGrace(input: {
  acceptedVersion: string | null;
  /** Oldest first. Must include every version the shop could plausibly hold an acceptance for. */
  versions: ReadonlyArray<{ version: string; noticeStartsAt: string }>;
  currentVersion: string | null;
  now: Date;
}): LegalItemGrace {
  const { acceptedVersion, versions, currentVersion, now } = input;
  if (currentVersion === null || acceptedVersion === currentVersion) return NOT_NEEDED;
  if (acceptedVersion === null) return IMMEDIATE_BLOCK;
  const acceptedIdx = versions.findIndex((v) => v.version === acceptedVersion);
  // Defensive: an accepted version this module's `versions` list doesn't recognise (e.g. older
  // than any version it tracks) falls back to the oldest known version — never more generous
  // than the immediate-block default above.
  const oldestUnaccepted = acceptedIdx === -1 ? versions[0] : versions[acceptedIdx + 1];
  if (!oldestUnaccepted) return IMMEDIATE_BLOCK; // should not happen; versions[acceptedIdx] === currentVersion is handled above
  const appliesFrom = addDays(oldestUnaccepted.noticeStartsAt, LEGAL_NOTICE_DAYS);
  const blocking = berlinDateOf(now) >= appliesFrom;
  return { needsAcceptance: true, appliesFrom, blocking };
}

export function dpaGrace(shop: Pick<Shop, 'dpaAcceptance'>, now: Date): LegalItemGrace {
  return legalItemGrace({
    acceptedVersion: shop.dpaAcceptance?.version ?? null,
    versions: DPA_VERSIONS.map((v) => ({ version: v.version, noticeStartsAt: v.publishedAt })),
    currentVersion: CURRENT_DPA.version,
    now,
  });
}

export function privacyNoticeGrace(shop: Pick<Shop, 'privacyNoticeAcceptance'>, now: Date): LegalItemGrace {
  return legalItemGrace({
    acceptedVersion: shop.privacyNoticeAcceptance?.version ?? null,
    versions: [{ version: PRIVACY_TEMPLATE_VERSION, noticeStartsAt: PRIVACY_TEMPLATE_VERSION }],
    currentVersion: PRIVACY_TEMPLATE_VERSION,
    now,
  });
}

export function platformTermsGrace(
  shop: Pick<Shop, 'platformTermsAcceptance'>,
  platformTerms: PlatformTerms,
  now: Date,
): LegalItemGrace {
  return legalItemGrace({
    acceptedVersion: shop.platformTermsAcceptance?.version ?? null,
    versions: platformTerms.history.map((v) => ({
      version: v.version,
      noticeStartsAt: berlinDateOf(new Date(v.publishedAt)),
    })),
    currentVersion: platformTerms.current?.version ?? null,
    now,
  });
}

/** The date (Europe/Berlin) a platform-terms publish made right now would apply from — shown to the superadmin before they publish. */
export function nextPlatformTermsAppliesFrom(now: Date): string {
  return addDays(berlinDateOf(now), LEGAL_NOTICE_DAYS);
}
