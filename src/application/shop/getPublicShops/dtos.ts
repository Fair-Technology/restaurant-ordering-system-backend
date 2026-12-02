import { Shop } from '../../../domain/shop/Shop';
import { DefaultHeroFields } from '../defaultHero';

export interface PublicShopBrandingDto extends DefaultHeroFields {
  logoUrl: string | null;
  heroImageUrl: string | null;
  accentColor: string | null;
  showHero: boolean; // stored absent → true
  logoIncludesName: boolean; // stored absent → false
}

export interface PublicShopSummaryDto {
  id: string;
  slug: string;
  name: string;
  address: { city: string | null; postcode: string | null }; // trimmed; '' or absent → null
  branding: PublicShopBrandingDto | null;
  openingHours: Partial<Shop['openingHours']>; // absent → {}
  closures: Array<{
    id: string;
    start: string;
    end: string;
    reason?: string;
  }>; // absent → []
  timezone: string;
  ordersPaused: boolean; // in force now (an expired timed pause reads false)
  lastOrdersMinutes: number; // minutes before closing orders stop; smallest lead across the shop's offered fulfilment modes
}

export interface GetPublicShopsResultDto {
  shops: PublicShopSummaryDto[]; // sorted by name
}
