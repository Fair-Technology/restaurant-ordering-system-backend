import type { OrdersAutoPaused } from '../../../domain/shop/ordersPause';
import { ShopBranding } from '../../../domain/shop/Shop';
import type { ShopLegalSummaryDto } from '../../legal/toShopLegalSummaryDto';

export interface GetAllShopsRequestDto {
  // No parameters needed for getting all shops
}

export interface ShopSummaryDto {
  id: string;
  ownerId: string | null; // active owner member's userId; null when the shop has no owner record (spec)
  slug: string;
  name: string;
  isDeleted: boolean;
  deletedAt?: string;
  isPaused: boolean;
  pausedMessage?: string;
  ordersPaused: boolean; // in force now (an expired timed pause reads false)
  ordersPausedUntil: string | null; // end of a timed pause; null = until switched back
  ordersAutoPaused: OrdersAutoPaused | null;
  missedOrdersPauseLimit: number; // 0 = auto-pause off; default 3
  ordersPausedMessage?: string;
  isOffline: boolean; // isPaused || offlineBySuperadmin
  offlineBySuperadmin: boolean;
  offlineBySuperadminReason?: string;
  offlineLegalOverdue: boolean; // taken offline by the legal-overdue takedown (isPaused is true too); spec §15
  offlineLegalOverdueAt?: string; // ISO moment the takedown ran; set only while offlineLegalOverdue is true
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
    requestedByLabel?: string;
    requestedByDeleted?: boolean;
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
    requestedByLabel?: string;
    requestedByDeleted?: boolean;
  } | null;
  legalSummary: ShopLegalSummaryDto; // DPA / privacy notice / platform terms acceptance state (spec §15)
  createdAt: string;
  updatedAt: string;
}

export interface GetAllShopsResultDto {
  shops: ShopSummaryDto[];
  total: number;
}
