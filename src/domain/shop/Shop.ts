import { MenuLanguage } from '../reference/ReferenceLists';
import { ShopLegal } from '../legal/legalTexts';
import type { StoredOrderSettings } from '../order/orderSettings';
import type { BusyMode } from '../order/kitchenTiming';

export interface ShopBranding {
  logoUrl: string | null;
  heroImageUrl: string | null;
  accentColor: string | null;
  /** Whether the shop page shows its banner at all. Missing means on; the uploaded picture is kept while off. */
  showHero?: boolean;
  // Whether the uploaded logo image already contains the restaurant name. Missing means false (not ticked).
  logoIncludesName?: boolean;
}

export type ShopRoleKey = 'owner' | 'manager' | 'staff';

export type ShopPermission =
  | 'view_orders'
  | 'manage_menu'
  | 'manage_stock'
  | 'manage_shop'
  | 'manage_staff'
  | 'manage_billing'
  | 'view_audit'
  | 'refund_orders'
  | 'view_reports';

export const ALL_SHOP_PERMISSIONS: readonly ShopPermission[] = [
  'view_orders',
  'manage_menu',
  'manage_stock',
  'manage_shop',
  'manage_staff',
  'manage_billing',
  'view_audit',
  'refund_orders',
  'view_reports',
];

export interface DpaAcceptance {
  version: string;
  acceptedAt: string; // ISO
  acceptedByUserId: string;
  shopNameAtAcceptance: string;
}

export interface PrivacyNoticeAcceptance {
  version: string;
  acceptedAt: string; // ISO
  acceptedByUserId: string;
  shopNameAtAcceptance: string;
}

export interface PlatformTermsAcceptance {
  version: string;
  acceptedAt: string; // ISO
  acceptedByUserId: string;
  shopNameAtAcceptance: string;
}

export interface Shop {
  // Identity
  id: string; // UUID (Cosmos item id)
  slug: string; // globally unique, public identifier
  // Slugs this shop used before an approved rename, newest last. Retired but still reserved and
  // resolvable: a request for one finds this shop, and the storefront redirects to `slug` (SPECS §16).
  // Absent on a shop that was never renamed.
  previousSlugs?: string[];
  name: string;

  // Industry / business type
  industry?: string;

  // State & visibility
  isDeleted: boolean; // soft delete
  deletedAt?: string; // ISO, when the owner deleted it; cleared on restore
  deletedBy?: string; // user id of whoever deleted it; cleared on restore
  isPaused: boolean;
  pausedMessage?: string; // optional note shown with the offline state
  // Owner temporarily stops taking NEW orders; the menu stays visible. Absent on older shops = false.
  ordersPaused?: boolean;
  ordersPausedMessage?: string;
  ordersPausedUntil?: string | null; // ISO end of a timed pause; null/absent = until switched back
  ordersAutoPaused?: { missedOrders: number; at: string } | null; // set by the missed-orders auto-pause; cleared by any owner pause write
  missedOrdersPauseLimit?: number; // superadmin: 0 = off, 1-10; absent = 3
  // Platform (superadmin) took the shop offline. The owner cannot switch it back online. Absent = false.
  offlineBySuperadmin?: boolean;
  offlineBySuperadminReason?: string; // internal note, never shown to the public
  // The platform's legal-overdue takedown (SPECS §15) switched this shop off because the DPA, the privacy notice or the
  // platform terms passed their 30-day deadline unaccepted. The WHY only: the shop is offline through isPaused (the read
  // path diners already use), kept apart from offlineBySuperadmin and from pausedMessage. Cleared, with the At, when
  // the owner has accepted everything overdue; the shop then stays paused until the owner switches it on. Absent = false.
  offlineLegalOverdue?: boolean;
  offlineLegalOverdueAt?: string; // ISO moment the takedown ran
  // Which legal-overdue emails were already sent, per document and version (SPECS §15). Owner-facing bookkeeping only.
  legalOverdueNotices?: LegalOverdueNotices;

  // Checkout
  orderAcceptanceMode: 'auto'; // fixed for now

  // Locale & rules
  currency: string; // ISO code, e.g. "AUD"
  timezone: string; // e.g. "Australia/Sydney"
  minOrderAmountCents: number;

  // Address (structured)
  address: {
    street?: string;
    city?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };

  // Opening hours (per weekday)
  openingHours: Record<
    'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun',
    Array<{
      open: string; // "HH:mm"
      close: string; // "HH:mm"
    }>
  >;

  // Whether the owner has explicitly saved opening hours at least once via
  // Settings (even unchanged). Absent = true for any shop that existed before
  // this field was introduced (no migration needed). Only an explicit `false`
  // (set at creation) keeps the opening_hours go-live criterion unmet.
  openingHoursConfirmed?: boolean;

  // One-off closures / holidays
  closures: Array<{
    id: string;
    start: string; // ISO datetime
    end: string; // ISO datetime
    reason?: string;
  }>;

  // Admins & staff (only owners are Entra members; custom roles removed)
  members: Array<{
    userId: string; // Entra object id
    role: 'owner';
    isActive: boolean;
  }>;

  // Tax configuration
  countryCode: string; // ISO 3166-1 alpha-2, e.g. "AU", "DE"

  // Menu languages: [original, ...additional]. Original is fixed at creation.
  menuLanguages: MenuLanguage[];

  // Branding
  branding: ShopBranding | null;

  // Pending name change request (set by owner, cleared on approve/reject)
  pendingNameChange?: {
    requestedName: string;
    requestedSlug: string;
    requestedBy: string; // userId
    requestedAt: string; // ISO timestamp
    requestedByLabel?: string; // read-time only, resolved from requestedBy; never persisted
    requestedByDeleted?: boolean; // read-time only; true when the requesting user no longer exists; never persisted
  } | null;

  // Pending address change request (set by owner, cleared on approve/reject)
  pendingAddressChange?: {
    requestedAddress: {
      street: string;
      city: string;
      state?: string;
      postcode: string;
      country: string;
    };
    requestedBy: string; // userId
    requestedAt: string; // ISO timestamp
    requestedByLabel?: string; // read-time only, resolved from requestedBy; never persisted
    requestedByDeleted?: boolean; // read-time only; true when the requesting user no longer exists; never persisted
  } | null;

  // Stripe Connect (payments onboarding)
  stripe?: {
    connectAccountId?: string | null;
    connectOnboardingStatus?: 'not_started' | 'pending' | 'complete' | null;
    // Absent = generation 0. A future "disconnect" flow must increment this when it clears
    // connectAccountId, so the next accounts.create gets a fresh idempotency key (and a genuinely
    // new Stripe account) instead of Stripe replaying the cached response within its 24h window.
    connectAccountGeneration?: number;
  } | null;


  // Legal pack: Impressum, terms, withdrawal, privacy addition. Absent on older shops; read via legalOf().
  legal?: ShopLegal;
  // Data processing agreement acceptance. Absent or null = not accepted.
  dpaAcceptance?: DpaAcceptance | null;
  dpaAcceptanceHistory?: DpaAcceptance[];
  // Privacy notice (diner-facing) acceptance by the owner, for the current PRIVACY_TEMPLATE_VERSION.
  // Absent or null = not accepted. A shop already live when this field was absent keeps running and
  // publishing regardless (see canPublishPrivacyNotice); acceptance is required at the next switch-on.
  privacyNoticeAcceptance?: PrivacyNoticeAcceptance | null;
  privacyNoticeAcceptanceHistory?: PrivacyNoticeAcceptance[];
  platformTermsAcceptance?: PlatformTermsAcceptance | null;
  platformTermsAcceptanceHistory?: PlatformTermsAcceptance[];

  // Order alert settings. Absent = defaults; read via orderSettingsOf().
  orderSettings?: StoredOrderSettings | null;
  // Busy mode: absent/null = not busy. Only counts while its serviceDate is today's service day.
  busyMode?: BusyMode | null;

  // Audit
  createdAt: string; // ISO
  updatedAt: string; // ISO
}

// Whether a shop's Stripe Connect onboarding is complete enough to accept
// online payment. Every order is paid by card, so this gates both taking orders and going live.
export function stripeReady(shop: Pick<Shop, 'stripe'>): boolean {
  return shop.stripe?.connectOnboardingStatus === 'complete';
}

// What a restaurant's own Stripe account is created with. The country must be the restaurant's:
// left out, Stripe uses the platform's (Fair Technology is registered in Australia), and an
// account's country can never be changed afterwards.
// business_profile prefills Stripe's "Business website" so restaurants with only our storefront page
// aren't blocked. The url is only sent when a public storefront domain is configured (the caller passes
// null otherwise), and it never overwrites anything: this only runs once, at account creation.
export function stripeAccountCreateParams(
  shop: Pick<Shop, 'id' | 'countryCode' | 'name'>,
  storefrontUrl: string | null,
) {
  return {
    country: shop.countryCode,
    metadata: { shopId: shop.id },
    business_profile: {
      product_description: `Online food ordering for ${shop.name}`,
      ...(storefrontUrl ? { url: storefrontUrl } : {}),
    },
  };
}

// Stripe idempotency key for accounts.create: concurrent onboarding requests for the same shop
// (and generation) get the same account back instead of creating two.
export function stripeAccountCreateIdempotencyKey(shop: Pick<Shop, 'id' | 'stripe'>): string {
  return `connect-account:${shop.id}:${shop.stripe?.connectAccountGeneration ?? 0}`;
}

export const ORDERS_PAUSED_MESSAGE_MAX_LENGTH = 280;

/** The shop's active owner member's userId, or null when no owner member is active (no owner record). */
export function ownerIdOf(shop: Shop): string | null {
  return shop.members.find((m) => m.role === 'owner' && m.isActive)?.userId ?? null;
}

/** Offline = not presented at all: switched off by the owner (isPaused) or by the platform. */
export function isShopOffline(shop: Pick<Shop, 'isPaused' | 'offlineBySuperadmin'>): boolean {
  return shop.isPaused === true || shop.offlineBySuperadmin === true;
}

/** Which of the three warning emails went out for one version of a legal document. A new version re-arms all three. */
export interface LegalOverdueNoticeState {
  version: string; // the document version these flags belong to
  appeared?: boolean; // "a new version needs your acceptance"
  day14?: boolean; // 14 days before the deadline
  day3?: boolean; // 3 days before the deadline
}

export interface LegalOverdueNotices {
  dpa?: LegalOverdueNoticeState;
  privacyNotice?: LegalOverdueNoticeState;
  platformTerms?: LegalOverdueNoticeState;
}
