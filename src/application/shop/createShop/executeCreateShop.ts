import { HttpRequest } from '@azure/functions';
import {
  createShop as createShopInRepo,
  isSlugReservedByAnother,
  findOwnedShopIds,
} from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { getPrincipalFromAuth } from '../../../infrastructure/auth/authHelpers';
import { isSuperAdminPrincipal } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { findUserById } from '../../../infrastructure/cosmos/user/CosmosUserRepository';
import { getSystemConfig } from '../../../infrastructure/cosmos/system/CosmosSystemConfigRepository';
import { CreateShopRequestDto, CreateShopResultDto } from './dtos';
import { ApplicationResult } from '../../_shared/types';
import { PLATFORM_TERMS_CHANGED_ERROR } from '../../../domain/legal/platformTerms';
import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { DpaAcceptance, PlatformTermsAcceptance, Shop } from '../../../domain/shop/Shop';
import { CURRENT_DPA, DPA_CHANGED_ERROR } from '../../../domain/legal/platformDocuments';
import { SLUG_EMPTY_MESSAGE, validateSlugFormat, validateUniqueSlug } from './slugHelpers';
import { SUPPORTED_MENU_LANGUAGES } from '../../../domain/reference/ReferenceLists';
import { defaultMenuLanguageForCountry } from '../../../domain/menu/menuLanguage';
import { upsertSubscription } from '../../../infrastructure/cosmos/subscription/CosmosSubscriptionRepository';
import { upsertUsage } from '../../../infrastructure/cosmos/usage/CosmosUsageRepository';
import { findDefaultPlan } from '../../../infrastructure/cosmos/plan/CosmosPlanRepository';
import { defaultSubscription } from '../../../domain/subscription/ShopSubscription';
import { FALLBACK_DEFAULT_PLAN_ID } from '../../../domain/subscription/entitlements';
import { ShopUsage } from '../../../domain/usage/ShopUsage';
import { periodKeyFor } from '../../../domain/usage/usagePeriod';
import { validateAccentColor } from '../../_shared/contrast';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { seedDefaultOptionGroupsForShop } from '../../optionGroup/seedDefaultOptionGroups';

function validateBranding(branding: unknown): string | null {
  if (branding === null || branding === undefined) return null;
  if (typeof branding !== 'object' || Array.isArray(branding)) {
    return 'branding must be an object or null';
  }
  const b = branding as any;
  if (b.logoUrl !== null && b.logoUrl !== undefined) {
    if (typeof b.logoUrl !== 'string' || !b.logoUrl.startsWith('https://')) {
      return 'branding.logoUrl must be a valid https URL or null';
    }
  }
  if (b.heroImageUrl !== null && b.heroImageUrl !== undefined) {
    if (typeof b.heroImageUrl !== 'string' || !b.heroImageUrl.startsWith('https://')) {
      return 'branding.heroImageUrl must be a valid https URL or null';
    }
  }
  const accentError = validateAccentColor(b.accentColor);
  if (accentError) return accentError;
  return null;
}

export async function executeCreateShop(
  request: CreateShopRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<CreateShopResultDto>> {
  // Validate required fields
  if (
    !request.name ||
    typeof request.name !== 'string' ||
    request.name.trim() === ''
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'name is required and must be a non-empty string',
    };
  }

  if (request.name.trim().length < 3) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Shop name must be at least 3 characters long',
    };
  }

  if (request.name.trim().length > 80) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Shop name must be at most 80 characters long',
    };
  }

  if (
    !request.countryCode ||
    typeof request.countryCode !== 'string' ||
    request.countryCode.trim() === ''
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'countryCode is required and must be a non-empty string',
    };
  }

  if (
    !request.currency ||
    typeof request.currency !== 'string' ||
    request.currency.trim() === ''
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'currency is required and must be a non-empty string',
    };
  }

  if (
    !request.timezone ||
    typeof request.timezone !== 'string' ||
    request.timezone.trim() === ''
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'timezone is required and must be a non-empty string',
    };
  }

  if (!request.address || typeof request.address !== 'object') {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'address is required and must be an object',
    };
  }

  if (
    typeof request.minOrderAmountCents !== 'number' ||
    request.minOrderAmountCents < 0
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error:
        'minOrderAmountCents is required and must be a non-negative number',
    };
  }

  // Validate openingHours
  if (!request.openingHours || typeof request.openingHours !== 'object') {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'openingHours is required',
    };
  }

  // Check that at least one day has opening hours
  const hasOpeningHours = Object.values(request.openingHours).some(
    (dayHours) => Array.isArray(dayHours) && dayHours.length > 0,
  );

  if (!hasOpeningHours) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: 'At least one day must have opening hours',
    };
  }

  const brandingError = validateBranding(request.branding);
  if (brandingError) {
    return { ok: false, code: 'INVALID_INPUT', error: brandingError };
  }

  if (request.acceptDpaVersion !== undefined && request.acceptDpaVersion !== CURRENT_DPA.version) {
    return { ok: false, code: 'INVALID_INPUT', error: DPA_CHANGED_ERROR, errorCode: 'SHOP_DPA_VERSION_CHANGED' };
  }

  if (
    request.menuLanguage !== undefined &&
    !(SUPPORTED_MENU_LANGUAGES as readonly unknown[]).includes(request.menuLanguage)
  ) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: `menuLanguage must be one of: ${SUPPORTED_MENU_LANGUAGES.join(', ')}`,
    };
  }

  try {
    const principal = await getPrincipalFromAuth(httpRequest);
    const userId = principal.userId;
    const isSuperadmin = await isSuperAdminPrincipal(principal);

    // Enforce per-user shop limit (platform staff are exempt)
    const userProfile = await findUserById(userId);
    if (!isSuperadmin) {
      let config = { maxShopsDefault: 3 };
      try {
        config = await getSystemConfig();
      } catch {
        // Fail-open: if config fetch fails, use safe default and allow creation
      }
      const effectiveLimit =
        userProfile?.maxShops != null ? userProfile.maxShops : config.maxShopsDefault;
      if (effectiveLimit !== -1) {
        const ownedShopIds = await findOwnedShopIds(userId);
        if (ownedShopIds.length >= effectiveLimit) {
          return {
            ok: false,
            code: 'LIMIT_REACHED',
            error: `You have reached your limit of ${effectiveLimit} shop(s).`,
            errorCode: 'SHOP_LIMIT_REACHED',
            max: effectiveLimit,
          };
        }
      }
    }

    // Owner-typed slug (first-come-first-served), else generate one from the name
    let generatedSlug: string;
    if (request.slug !== undefined) {
      const typedSlug = typeof request.slug === 'string' ? request.slug.trim() : '';
      const formatError = validateSlugFormat(typedSlug);
      if (formatError) {
        return { ok: false, code: 'INVALID_INPUT', error: formatError };
      }
      if (await isSlugReservedByAnother(typedSlug)) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          error: 'This link is already taken. Please choose another.',
          errorCode: 'SHOP_SLUG_TAKEN',
          field: 'slug',
        };
      }
      generatedSlug = typedSlug;
    } else {
      const checkSlugExists = async (slug: string): Promise<boolean> => isSlugReservedByAnother(slug);
      generatedSlug = await validateUniqueSlug(request.name.trim(), checkSlugExists);
    }

    if (request.acceptPlatformTermsVersion !== undefined) {
      const terms = await getPlatformTerms();
      if (request.acceptPlatformTermsVersion !== terms.current?.version) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          error: PLATFORM_TERMS_CHANGED_ERROR,
          errorCode: 'SHOP_PLATFORM_TERMS_VERSION_CHANGED',
        };
      }
    }

    const now = new Date().toISOString();
    const shopId = crypto.randomUUID();
    const countryCode = request.countryCode.trim().toUpperCase();

    const dpaAcceptance: DpaAcceptance | null = request.acceptDpaVersion
      ? {
          version: request.acceptDpaVersion,
          acceptedAt: now,
          acceptedByUserId: userId,
          shopNameAtAcceptance: request.name.trim(),
        }
      : null;

    const platformTermsAcceptance: PlatformTermsAcceptance | null = request.acceptPlatformTermsVersion
      ? {
          version: request.acceptPlatformTermsVersion,
          acceptedAt: now,
          acceptedByUserId: userId,
          shopNameAtAcceptance: request.name.trim(),
        }
      : null;

    const shop: Shop = {
      id: shopId,
      slug: generatedSlug,
      name: request.name.trim(),
      industry: request.industry?.trim() || undefined,
      // Set safe defaults automatically
      isDeleted: false,
      isPaused: true,
      // Required fields from user
      countryCode,
      currency: request.currency.trim(),
      timezone: request.timezone.trim(),
      minOrderAmountCents: request.minOrderAmountCents,
      address: request.address,
      openingHours: request.openingHours,
      // Wizard values don't count until the owner saves hours in Settings.
      openingHoursConfirmed: false,
      // Optional fields with defaults
      pausedMessage: request.pausedMessage ?? 'We will be online very soon',
      orderAcceptanceMode: request.orderAcceptanceMode || 'auto',
      closures: request.closures || [],
      members: [{ userId, role: 'owner', isActive: true }],
      menuLanguages: [request.menuLanguage ?? defaultMenuLanguageForCountry(countryCode)],
      branding: request.branding ?? null,
      dpaAcceptance,
      dpaAcceptanceHistory: dpaAcceptance ? [dpaAcceptance] : [],
      platformTermsAcceptance,
      platformTermsAcceptanceHistory: platformTermsAcceptance ? [platformTermsAcceptance] : [],
      createdAt: now,
      updatedAt: now,
    };

    const createdShop = await createShopInRepo(shop);

    // Initialize subscription on free plan
    const defaultPlan = await findDefaultPlan();
    const subscription = defaultSubscription(shopId, defaultPlan?.id ?? FALLBACK_DEFAULT_PLAN_ID, now);
    await upsertSubscription(subscription);

    // Initialize usage counters
    const usage: ShopUsage = {
      id: shopId,
      shopId,
      periodKey: periodKeyFor(new Date(), createdShop.timezone),
      acceptedOrderCount: 0,
      lastReconciled: null,
      createdAt: now,
      updatedAt: now,
    };
    await upsertUsage(usage);

    try {
      await seedDefaultOptionGroupsForShop(createdShop);
    } catch (seedError: any) {
      logServiceFailure('seedDefaultOptionGroups', seedError);
      // Shop creation must still succeed — the owner can create option groups by hand.
    }

    const resultDto: CreateShopResultDto = {
      id: createdShop.id,
      slug: createdShop.slug,
      name: createdShop.name,
      isDeleted: createdShop.isDeleted,
      createdAt: createdShop.createdAt,
      updatedAt: createdShop.updatedAt,
    };

    return {
      ok: true,
      data: resultDto,
    };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    // Handle slug validation error
    if (error.message === 'A shop with this name already exists') {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: 'A shop with this name already exists',
        errorCode: 'SHOP_NAME_EXISTS',
        field: 'name',
      };
    }

    if (error.message === SLUG_EMPTY_MESSAGE) {
      return { ok: false, code: 'INVALID_INPUT', error: SLUG_EMPTY_MESSAGE };
    }

    logServiceFailure('createShop', error);
    return {
      ok: false,
      code: 'INTERNAL_ERROR',
      error: 'Failed to create shop',
    };
  }
}
