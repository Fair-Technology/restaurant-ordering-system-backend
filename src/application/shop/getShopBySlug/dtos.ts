import { FulfilmentMode } from '../../../domain/order/Order';
import { DeliveryZone, WeeklyHours } from '../../../domain/order/orderSettings';
import { ShopBranding } from '../../../domain/shop/Shop';
import { DefaultHeroFields } from '../defaultHero';

export interface GetShopBySlugRequestDto {
  slug: string;
}

export interface GetShopBySlugResultDto {
  id: string;
  slug: string;
  name: string;
  isDeleted: boolean;
  isPaused: boolean;
  pausedMessage?: string;
  ordersPaused: boolean; // in force now (an expired timed pause reads false)
  ordersPausedUntil: string | null; // end of a timed pause; null = until switched back
  ordersPausedMessage?: string;
  isOffline: boolean; // isPaused || offlineBySuperadmin
  orderAcceptanceMode: string;
  currency: string;
  timezone: string;
  minOrderAmountCents: number;
  address: {
    street?: string;
    city?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
  phone: string | null; // from the legal notice; null until the owner fills it in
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
  branding: (ShopBranding & DefaultHeroFields) | null; // default* = platform default banner, only for a shop with no cover of its own and banner not off
  countryCode: string;
  fulfilment: {
    modes: FulfilmentMode[];
    prepMinutes: Record<FulfilmentMode, number>;
    lastOrdersMinutes: number; // minutes before closing orders stop; smallest lead across the shop's offered fulfilment modes
    delivery: { zones: DeliveryZone[]; hours: WeeklyHours | null } | null; // present while delivery is offered; hours null = same as opening hours
  };
  orderLimitReached: boolean; // true = online ordering is paused for this month
  createdAt: string;
  updatedAt: string;
}
