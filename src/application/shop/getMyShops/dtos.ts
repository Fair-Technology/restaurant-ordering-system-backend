import type { OrdersAutoPaused } from '../../../domain/shop/ordersPause';
import { ShopBranding } from '../../../domain/shop/Shop';

export interface GetMyShopsRequestDto {}

export interface ShopSummaryDto {
  id: string;
  slug: string;
  name: string;
  isDeleted: boolean;
  isPaused: boolean;
  pausedMessage?: string;
  ordersPaused: boolean; // in force now (an expired timed pause reads false)
  ordersPausedUntil: string | null; // end of a timed pause; null = until switched back
  ordersAutoPaused: OrdersAutoPaused | null;
  ordersPausedMessage?: string;
  isOffline: boolean; // isPaused || offlineBySuperadmin
  offlineBySuperadmin: boolean;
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
  branding: ShopBranding | null;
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
  createdAt: string;
  updatedAt: string;
}

export interface GetMyShopsResultDto {
  shops: ShopSummaryDto[];
  total: number;
}
