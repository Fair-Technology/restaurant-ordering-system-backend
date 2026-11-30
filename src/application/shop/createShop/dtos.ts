import { ShopBranding } from '../../../domain/shop/Shop';
import { MenuLanguage } from '../../../domain/reference/ReferenceLists';

export interface CreateShopRequestDto {
  // Required fields from user
  name: string;
  /** Owner-typed link; if omitted, generated from name. */
  slug?: string;
  countryCode: string;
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
  openingHours: Record<
    'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun',
    Array<{
      open: string;
      close: string;
    }>
  >;

  /** Legacy optional field; no longer collected by any client. */
  industry?: string;

  // Optional fields
  pausedMessage?: string;
  orderAcceptanceMode?: 'auto';
  closures?: Array<{
    id: string;
    start: string;
    end: string;
    reason?: string;
  }>;
  branding?: ShopBranding | null;

  // The shop's original (primary) menu language, picked by the owner at signup. Absent = country fallback.
  menuLanguage?: MenuLanguage;

  // Version of the data processing agreement the owner ticked. Absent = not accepted yet.
  acceptDpaVersion?: string;

  // Version of the platform terms and conditions the owner ticked. Absent = not accepted yet.
  acceptPlatformTermsVersion?: string;
}

export interface CreateShopResultDto {
  id: string;
  slug: string;
  name: string;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}
