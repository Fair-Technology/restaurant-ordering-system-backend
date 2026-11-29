import { ordersPauseFieldsOf } from '../../../domain/shop/ordersPause';
import { isShopAddressComplete } from '../../../domain/shop/addressReadiness';
import { isShopOffline } from '../../../domain/shop/Shop';
import { HttpRequest } from '@azure/functions';
import { findShopsByMemberId } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { getUserIdFromAuth } from '../../../infrastructure/auth/authHelpers';
import { GetMyShopsRequestDto, GetMyShopsResultDto, ShopSummaryDto } from './dtos';
import { ApplicationResult } from '../../_shared/types';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeGetMyShops(
  request: GetMyShopsRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<GetMyShopsResultDto>> {
  try {
    const userId = await getUserIdFromAuth(httpRequest);

    const shops = await findShopsByMemberId(userId);

    const shopDtos: ShopSummaryDto[] = shops.map((shop) => ({
      id: shop.id,
      slug: shop.slug,
      name: shop.name,
      isDeleted: shop.isDeleted,
      isPaused: shop.isPaused,
      pausedMessage: shop.pausedMessage,
      ...ordersPauseFieldsOf(shop, new Date()),
      ordersPausedMessage: shop.ordersPausedMessage,
      isOffline: isShopOffline(shop),
      offlineBySuperadmin: shop.offlineBySuperadmin === true,
      orderAcceptanceMode: shop.orderAcceptanceMode,
      currency: shop.currency,
      timezone: shop.timezone,
      minOrderAmountCents: shop.minOrderAmountCents,
      addressLocked: isShopAddressComplete(shop.address, shop.countryCode),
      address: shop.address,
      openingHours: shop.openingHours,
      closures: shop.closures,
      branding: shop.branding ?? null,
      pendingNameChange: shop.pendingNameChange ?? null,
      pendingAddressChange: shop.pendingAddressChange ?? null,
      createdAt: shop.createdAt,
      updatedAt: shop.updatedAt,
    }));

    return { ok: true, data: { shops: shopDtos, total: shopDtos.length } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('getMyShops', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to retrieve shops' };
  }
}
