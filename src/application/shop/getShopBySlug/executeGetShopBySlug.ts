import { isOrdersPausedAt, ordersPauseFieldsOf } from '../../../domain/shop/ordersPause';
import { isShopOffline } from '../../../domain/shop/Shop';
import { orderableModesFor } from '../../../domain/order/fulfilment';
import { effectivePrepByMode, lastOrdersLeadMinutes } from '../../../domain/order/kitchenTiming';
import { orderSettingsOf } from '../../../domain/order/orderSettings';
import { legalOf } from '../../../domain/legal/legalTexts';
import { findShopBySlug, findShopByPreviousSlug } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { getDefaultCoverLibraryImage } from '../../../infrastructure/cosmos/system/CosmosCoverImageLibraryRepository';
import { defaultHeroFieldsFor, DefaultHeroFields } from '../defaultHero';
import { GetShopBySlugRequestDto, GetShopBySlugResultDto } from './dtos';
import { ApplicationResult } from '../../_shared/types';
import { loadOrderLimitStatus } from '../../usage/orderLimitStatus';
import { errorBrief } from '../../_shared/errorBrief';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeGetShopBySlug(
  request: GetShopBySlugRequestDto,
  options: { now?: Date } = {},
): Promise<ApplicationResult<GetShopBySlugResultDto>> {
  // Validate input
  if (
    !request.slug ||
    typeof request.slug !== 'string' ||
    request.slug.trim() === ''
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'slug is required and must be a non-empty string',
    };
  }

  try {
    const now = options.now ?? new Date();
    // A retired slug resolves to the live shop. The DTO's `slug` is the shop's current slug, so the
    // storefront compares the requested slug with the returned one and issues the permanent redirect.
    const shop =
      (await findShopBySlug(request.slug.trim())) ??
      (await findShopByPreviousSlug(request.slug.trim()));

    if (!shop) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: 'Shop not found',
      };
    }

    let orderLimitReached = false;
    try {
      orderLimitReached = (await loadOrderLimitStatus(shop, now)).limitReached;
    } catch (err: unknown) {
      console.error('[order-limit:error] shop page', shop.id, errorBrief(err));
    }

    const defaultHero = defaultHeroFieldsFor(shop.branding, await getDefaultCoverLibraryImage());
    // No stored branding but a default applies: still hand the storefront an object to carry it.
    const branding =
      shop.branding || defaultHero.defaultHeroImageUrl
        ? { logoUrl: null, heroImageUrl: null, accentColor: null, logoIncludesName: false, ...shop.branding, ...defaultHero }
        : null;
    const modes = orderableModesFor(shop);
    const shopDto: GetShopBySlugResultDto = {
      id: shop.id,
      slug: shop.slug,
      name: shop.name,
      isDeleted: shop.isDeleted,
      isPaused: shop.isPaused,
      pausedMessage: shop.pausedMessage,
      ordersPaused: isOrdersPausedAt(shop, now),
      ordersPausedUntil: ordersPauseFieldsOf(shop, now).ordersPausedUntil,
      ordersPausedMessage: shop.ordersPausedMessage,
      isOffline: isShopOffline(shop),
      orderAcceptanceMode: shop.orderAcceptanceMode,
      currency: shop.currency,
      timezone: shop.timezone,
      minOrderAmountCents: shop.minOrderAmountCents,
      address: shop.address,
      // The restaurant's phone from its legal notice, shown in the shop-page info footer
      phone: legalOf(shop).impressum?.phone?.trim() || null,
      openingHours: shop.openingHours,
      closures: shop.closures,
      branding,
      countryCode: shop.countryCode,
      fulfilment: {
        modes,
        prepMinutes: effectivePrepByMode(shop, now),
        lastOrdersMinutes: Math.min(...modes.map((m) => lastOrdersLeadMinutes(shop, m))),
        delivery: modes.includes('delivery')
          ? { zones: orderSettingsOf(shop).deliveryZones, hours: orderSettingsOf(shop).deliveryHours ?? null }
          : null,
      },
      orderLimitReached,
      createdAt: shop.createdAt,
      updatedAt: shop.updatedAt,
    };

    return {
      ok: true,
      data: shopDto,
    };
  } catch (error) {
    logServiceFailure('getShopBySlug', error);
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      error: 'Failed to retrieve shop',
    };
  }
}
