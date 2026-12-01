import type { OrdersAutoPaused } from '../../../domain/shop/ordersPause';
import { ShopBranding, ShopPermission, ShopRoleKey } from '../../../domain/shop/Shop';
import type { ShopLegalSummaryDto } from '../../legal/toShopLegalSummaryDto';
import type { ShopLegalWarningDto } from '../../legal/toShopLegalWarningDto';
import { DefaultHeroFields } from '../defaultHero';
import { OrderSettings } from '../../../domain/order/orderSettings';
import { MenuLanguage } from '../../../domain/reference/ReferenceLists';

export interface GetShopRequestDto {
  shopId: string;
}

export interface GetShopResultDto {
  id: string;
  slug: string;
  name: string;
  isDeleted: boolean;
  deletedAt?: string;
  isPaused: boolean;
  pausedMessage?: string;
  ordersPaused: boolean; // in force now (an expired timed pause reads false)
  ordersPausedUntil: string | null; // end of a timed pause; null = until switched back
  ordersAutoPaused: OrdersAutoPaused | null; // set when missed orders paused the shop
  ordersPausedMessage?: string;
  isOffline: boolean; // isPaused || offlineBySuperadmin
  offlineBySuperadmin: boolean;
  offlineLegalOverdue: boolean; // taken offline by the legal-overdue takedown (isPaused is true too); spec §15
  offlineBySuperadminReason?: string;
  orderAcceptanceMode: string;
  currency: string;
  timezone: string;
  minOrderAmountCents: number;
  addressLocked: boolean;
  address: {
    street?: string;
    city?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
  openingHours: Record<
    'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun',
    Array<{
      open: string;
      close: string;
    }>
  >;
  closures: Array<{
    id: string;
    start: string;
    end: string;
    reason?: string;
  }>;
  callerRole: ShopRoleKey | 'superadmin' | null;
  callerPermissions: ShopPermission[];
  countryCode: string;
  menuLanguages: MenuLanguage[];
  branding: (ShopBranding & DefaultHeroFields) | null; // default* = platform default banner when the shop has no cover of its own
  pendingNameChange: {
    requestedName: string;
    requestedSlug: string;
    requestedBy: string;
    requestedAt: string;
  } | null;
  pendingAddressChange: {
    requestedAddress: {
      street: string;
      city: string;
      state?: string;
      postcode: string;
      country: string;
    };
    requestedBy: string;
    requestedAt: string;
  } | null;
  stripe: {
    connectAccountId: string | null;
    connectOnboardingStatus: 'not_started' | 'pending' | 'complete' | null;
  } | null;
  orderSettings: OrderSettings;
  scheduleHorizonDays: number; // platform-wide order-ahead limit (1-6 days); read-only here, set via PATCH /platform/config
  legalSummary?: ShopLegalSummaryDto; // superadmin callers only (spec §15)
  ownerName?: string | null; // superadmin callers only; null = no owner record or the owner user was deleted
  ownerEmail?: string | null; // superadmin callers only; same null rule as ownerName
  legalWarning?: ShopLegalWarningDto | null; // every resolved caller (owner, staff, superadmin); null = nothing open (spec §15)
  createdAt: string;
  updatedAt: string;
}
