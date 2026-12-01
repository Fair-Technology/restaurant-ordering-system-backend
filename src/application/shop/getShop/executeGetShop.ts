import { errorBrief } from '../../_shared/errorBrief';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { ordersPauseFieldsOf } from '../../../domain/shop/ordersPause';
import { isShopAddressComplete } from '../../../domain/shop/addressReadiness';
import { isShopOffline, ownerIdOf } from '../../../domain/shop/Shop';
import { orderSettingsOf } from '../../../domain/order/orderSettings';
import { HttpRequest } from '@azure/functions';
import { findShopById } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { findUserById } from '../../../infrastructure/cosmos/user/CosmosUserRepository';
import { authenticate } from '../../../infrastructure/auth/principal';
import { realDeps, resolveShopAccess } from '../../_shared/shopAccess';
import { menuLanguagesOf } from '../../../domain/menu/menuLanguage';
import { getDefaultCoverLibraryImage } from '../../../infrastructure/cosmos/system/CosmosCoverImageLibraryRepository';
import { getPlatformLegalIdentity } from '../../../infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { toShopLegalSummaryDto } from '../../legal/toShopLegalSummaryDto';
import { toShopLegalWarningDto } from '../../legal/toShopLegalWarningDto';
import { defaultHeroFieldsFor } from '../defaultHero';
import { GetShopRequestDto, GetShopResultDto } from './dtos';
import { ApplicationResult } from '../../_shared/types';
import { getScheduleHorizonDays } from '../../_shared/scheduleHorizon';

export async function executeGetShop(
  request: GetShopRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<GetShopResultDto>> {
  // Validate input
  if (
    !request.shopId ||
    typeof request.shopId !== 'string' ||
    request.shopId.trim() === ''
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'shopId is required and must be a non-empty string',
    };
  }

  try {
    const principal = await authenticate(httpRequest);

    const shop = await findShopById(request.shopId.trim());

    if (!shop) {
      return {
        ok: false,
        code: 'NOT_FOUND',
        error: 'Shop not found',
      };
    }

    if (principal.kind === 'staff' && principal.shopId !== shop.id) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        error: 'You do not have access to this restaurant',
      };
    }

    const access = await resolveShopAccess(principal, shop, realDeps, { allowSuperadmin: true, allowPlatformRead: true });

    // A deleted shop is gone for everyone except superadmin (who can restore it).
    if (shop.isDeleted && access?.actor.actorType !== 'superadmin') {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }

    // Admin preview: ignores the banner switch so Settings → Look can show what would display.
    const defaultHero = defaultHeroFieldsFor(shop.branding, await getDefaultCoverLibraryImage(), { ignoreShowHero: true });

    const isSuperadmin = access?.actor.actorType === 'superadmin';
    // The full summary is for the platform only (owners and staff use GET /shops/{id}/legal); the minimal
    // warning goes to every caller who resolves, so managers and staff see an overdue document too.
    // A failed read of the platform legal data must not take the whole shop read down with it.
    const [identity, platformTerms] = access
      ? await Promise.all([getPlatformLegalIdentity(), getPlatformTerms()]).catch((err) => {
          console.error('[getShop:error] platform legal data', errorBrief(err));
          return [null, null] as const;
        })
      : [null, null];
    const now = new Date();

    const ownerId = isSuperadmin ? ownerIdOf(shop) : null;
    const ownerUser = ownerId ? await findUserById(ownerId) : null;

    const shopDto: GetShopResultDto = {
      id: shop.id,
      slug: shop.slug,
      name: shop.name,
      isDeleted: shop.isDeleted,
      deletedAt: shop.deletedAt,
      isPaused: shop.isPaused,
      pausedMessage: shop.pausedMessage,
      ...ordersPauseFieldsOf(shop, new Date()),
      ordersPausedMessage: shop.ordersPausedMessage,
      isOffline: isShopOffline(shop),
      offlineBySuperadmin: shop.offlineBySuperadmin === true,
      offlineLegalOverdue: shop.offlineLegalOverdue === true,
      // The internal reason is for the platform only
      ...(access?.actor.actorType === 'superadmin' && { offlineBySuperadminReason: shop.offlineBySuperadminReason }),
      orderAcceptanceMode: shop.orderAcceptanceMode,
      currency: shop.currency,
      timezone: shop.timezone,
      minOrderAmountCents: shop.minOrderAmountCents,
      addressLocked: isShopAddressComplete(shop.address, shop.countryCode),
      address: shop.address,
      openingHours: shop.openingHours,
      closures: shop.closures,
      callerRole: access ? (access.actor.role ?? 'superadmin') : null,
      callerPermissions: access?.permissions ?? [],
      countryCode: shop.countryCode ?? '',
      menuLanguages: menuLanguagesOf(shop),
      branding:
        shop.branding || defaultHero.defaultHeroImageUrl
          ? { logoUrl: null, heroImageUrl: null, accentColor: null, logoIncludesName: false, ...shop.branding, ...defaultHero }
          : null,
      pendingNameChange: shop.pendingNameChange ?? null,
      pendingAddressChange: shop.pendingAddressChange ?? null,
      stripe: shop.stripe
        ? {
            connectAccountId: shop.stripe.connectAccountId ?? null,
            connectOnboardingStatus: shop.stripe.connectOnboardingStatus ?? null,
          }
        : null,
      orderSettings: orderSettingsOf(shop),
      scheduleHorizonDays: await getScheduleHorizonDays(),
      ...(isSuperadmin && identity && platformTerms && { legalSummary: toShopLegalSummaryDto(shop, identity, platformTerms) }),
      ...(isSuperadmin && { ownerName: ownerUser?.name ?? null, ownerEmail: ownerUser?.email ?? null }),
      ...(identity && platformTerms && { legalWarning: toShopLegalWarningDto(shop, identity, platformTerms, now) }),
      createdAt: shop.createdAt,
      updatedAt: shop.updatedAt,
    };

    return {
      ok: true,
      data: shopDto,
    };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('GetShop', error);
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      error: 'Failed to retrieve shop',
    };
  }
}
