import { isOrdersPausedAt } from '../../../domain/shop/ordersPause';
import { CoverLibraryImage } from '../../../domain/images/coverImageLibrary';
import { lastOrdersLeadMinutes } from '../../../domain/order/kitchenTiming';
import { orderableModesFor } from '../../../domain/order/fulfilment';
import { Shop, isShopOffline } from '../../../domain/shop/Shop';
import { findAllShops } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { getDefaultCoverLibraryImage } from '../../../infrastructure/cosmos/system/CosmosCoverImageLibraryRepository';
import { defaultHeroFieldsFor, DefaultHeroFields } from '../defaultHero';
import { ApplicationResult } from '../../_shared/types';
import { GetPublicShopsResultDto, PublicShopSummaryDto } from './dtos';
import { logServiceFailure } from '../../_shared/logServiceFailure';

/** The latest moment ANY offered mode still takes orders: the smallest last-orders lead across the modes the shop offers. */
function effectiveLastOrdersMinutes(shop: Shop): number {
  return Math.min(...orderableModesFor(shop).map((mode) => lastOrdersLeadMinutes(shop, mode)));
}

/** Public fields only. Every field is picked by name so nothing private can leak through a spread. */
export function toPublicShopSummary(shop: Shop, now: Date, defaultImage: CoverLibraryImage | null = null): PublicShopSummaryDto {
  const b = shop.branding;
  return {
    id: shop.id,
    slug: shop.slug,
    name: shop.name,
    address: {
      city: shop.address?.city?.trim() || null,
      postcode: shop.address?.postcode?.trim() || null,
    },
    branding: b
      ? { logoUrl: b.logoUrl ?? null, heroImageUrl: b.heroImageUrl ?? null, accentColor: b.accentColor ?? null, showHero: b.showHero !== false, logoIncludesName: b.logoIncludesName === true, ...defaultHeroFieldsFor(b, defaultImage) }
      : defaultImage
        ? { logoUrl: null, heroImageUrl: null, accentColor: null, showHero: true, logoIncludesName: false, ...defaultHeroFieldsFor(null, defaultImage) }
        : null,
    openingHours: shop.openingHours ?? {},
    closures: shop.closures ?? [],
    timezone: shop.timezone,
    ordersPaused: isOrdersPausedAt(shop, now),
    lastOrdersMinutes: effectiveLastOrdersMinutes(shop),
  };
}

/** The diner home page's restaurant list: every shop that is not deleted and not offline (owner or platform). */
export async function executeGetPublicShops(options: { now?: Date } = {}): Promise<ApplicationResult<GetPublicShopsResultDto>> {
  try {
    const now = options.now ?? new Date();
    const [allShops, defaultImage] = await Promise.all([findAllShops(), getDefaultCoverLibraryImage()]);
    const shops = allShops
      .filter((shop) => shop.isDeleted !== true && !isShopOffline(shop))
      .map((s) => toPublicShopSummary(s, now, defaultImage))
      .sort((a, b) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' }));
    return { ok: true, data: { shops } };
  } catch (error) {
    logServiceFailure('getPublicShops', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to retrieve shops' };
  }
}
