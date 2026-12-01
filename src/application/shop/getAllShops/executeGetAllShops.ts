import { missedOrdersPauseLimitOf, ordersPauseFieldsOf } from '../../../domain/shop/ordersPause';
import { isShopAddressComplete } from '../../../domain/shop/addressReadiness';
import { isShopOffline, ownerIdOf } from '../../../domain/shop/Shop';
import { HttpRequest } from '@azure/functions';
import { findAllShopsIncludingDeleted } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { GetAllShopsRequestDto, GetAllShopsResultDto, ShopSummaryDto } from './dtos';
import { ApplicationResult } from '../../_shared/types';
import { requirePlatform } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { resolveShopChangeRequestLabels } from '../resolveShopChangeRequestLabels';
import { getPlatformLegalIdentity } from '../../../infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { toShopLegalSummaryDto } from '../../legal/toShopLegalSummaryDto';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeGetAllShops(
  _request: GetAllShopsRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<GetAllShopsResultDto>> {
  try {
    // Superadmin only: the list includes deleted shops, so it must not be public.
    const adminId = await requirePlatform(httpRequest, 'read');
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const shops = await findAllShopsIncludingDeleted();
    await resolveShopChangeRequestLabels(shops);
    // Platform-wide documents: read once, never per shop.
    const [identity, platformTerms] = await Promise.all([getPlatformLegalIdentity(), getPlatformTerms()]);
    const now = new Date();

    const shopDtos: ShopSummaryDto[] = shops.map((shop) => ({
      id: shop.id,
      ownerId: ownerIdOf(shop),
      slug: shop.slug,
      name: shop.name,
      isDeleted: shop.isDeleted,
      deletedAt: shop.deletedAt,
      isPaused: shop.isPaused,
      pausedMessage: shop.pausedMessage,
      ...ordersPauseFieldsOf(shop, new Date()),
      missedOrdersPauseLimit: missedOrdersPauseLimitOf(shop),
      ordersPausedMessage: shop.ordersPausedMessage,
      isOffline: isShopOffline(shop),
      offlineBySuperadmin: shop.offlineBySuperadmin === true,
      offlineBySuperadminReason: shop.offlineBySuperadminReason,
      offlineLegalOverdue: shop.offlineLegalOverdue === true,
      offlineLegalOverdueAt: shop.offlineLegalOverdueAt,
      orderAcceptanceMode: shop.orderAcceptanceMode,
      currency: shop.currency,
      timezone: shop.timezone,
      minOrderAmountCents: shop.minOrderAmountCents,
      addressLocked: isShopAddressComplete(shop.address, shop.countryCode),
      address: shop.address,
      openingHours: shop.openingHours,
      closures: shop.closures,
      branding: shop.branding ?? null,
      pendingNameChange: shop.pendingNameChange
        ? {
            requestedName: shop.pendingNameChange.requestedName,
            requestedSlug: shop.pendingNameChange.requestedSlug,
            requestedBy: shop.pendingNameChange.requestedBy,
            requestedAt: shop.pendingNameChange.requestedAt,
            requestedByLabel: shop.pendingNameChange.requestedByLabel,
            requestedByDeleted: shop.pendingNameChange.requestedByDeleted,
          }
        : null,
      pendingAddressChange: shop.pendingAddressChange
        ? {
            requestedAddress: shop.pendingAddressChange.requestedAddress,
            requestedBy: shop.pendingAddressChange.requestedBy,
            requestedAt: shop.pendingAddressChange.requestedAt,
            requestedByLabel: shop.pendingAddressChange.requestedByLabel,
            requestedByDeleted: shop.pendingAddressChange.requestedByDeleted,
          }
        : null,
      legalSummary: toShopLegalSummaryDto(shop, identity, platformTerms, now),
      createdAt: shop.createdAt,
      updatedAt: shop.updatedAt,
    }));

    const resultDto: GetAllShopsResultDto = {
      shops: shopDtos,
      total: shopDtos.length,
    };

    return {
      ok: true,
      data: resultDto,
    };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('getAllShops', error);
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      error: 'Failed to retrieve shops',
    };
  }
}
