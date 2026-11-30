import { HttpRequest } from '@azure/functions';
import Stripe from 'stripe';
import { createStripeClient } from '../../../infrastructure/stripe/stripeClient';
import {
  findShopById,
  patchShopPath,
} from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { findProductsByShopId } from '../../../infrastructure/cosmos/product/CosmosProductRepository';
import { findCategoriesByShopId } from '../../../infrastructure/cosmos/category/CosmosCategoryRepository';
import { logStripeFailure } from '../../../infrastructure/stripe/stripeErrorDiagnostics';
import { authorizeShopAction } from '../../_shared/shopAccess';
import { ApplicationResult } from '../../_shared/types';
import {
  GetGoLiveStatusRequestDto,
  GetGoLiveStatusResultDto,
  GoLiveCriterion,
} from './dtos';
import { Shop, stripeReady } from '../../../domain/shop/Shop';
import { isShopAddressComplete, shopAddressRequirement } from '../../../domain/shop/addressReadiness';
import { isOnMenu } from '../../../domain/product/Product';
import { legalCriteria } from '../../../domain/legal/legalReadiness';
import { hasInvoiceTaxId } from '../../../domain/legal/legalTexts';
import { PlatformLegalIdentity } from '../../../domain/legal/PlatformLegalIdentity';
import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { PlatformTerms } from '../../../domain/legal/platformTerms';
import { getPlatformLegalIdentity } from '../../../infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { logServiceFailure } from '../../_shared/logServiceFailure';

function buildCriteria(
  shop: Shop,
  hasProducts: boolean,
  hasCategories: boolean,
  identity: PlatformLegalIdentity,
  platformTerms: PlatformTerms,
): GoLiveCriterion[] {
  const addressComplete = isShopAddressComplete(shop.address, shop.countryCode);

  // Preset hours only count once the owner has saved them (absent = confirmed).
  const hasOpeningHours =
    Object.values(shop.openingHours ?? {}).some(
      (slots) => Array.isArray(slots) && slots.length > 0,
    ) && shop.openingHoursConfirmed !== false;

  // Every order is paid by card, so Stripe is always required. Keep the criterion
  // key (stripe_connected) stable since the admin UI links out to Stripe on it.
  const stripeOk = stripeReady(shop);
  const taxIdOk = hasInvoiceTaxId(shop);

  return [
    {
      key: 'stripe_connected',
      met: stripeOk,
      description: stripeOk
        ? 'Stripe payments onboarding is complete'
        : 'Connect Stripe — every order is paid online',
    },
    {
      key: 'has_products',
      met: hasProducts,
      description: 'Shop has at least one dish on the menu, with a photo and allergens and additives declared',
    },
    {
      key: 'has_categories',
      met: hasCategories,
      description: 'Shop has at least one category',
    },
    {
      key: 'profile_name',
      met: !!(shop.name?.trim()),
      description: 'Shop name is set',
    },
    {
      key: 'profile_address',
      met: addressComplete,
      description: shopAddressRequirement(shop.countryCode),
    },
    {
      key: 'opening_hours',
      met: hasOpeningHours,
      description: 'Opening hours are configured for at least one day',
    },
    ...legalCriteria(shop, identity, platformTerms),
    {
      key: 'invoice_tax_id',
      met: taxIdOk,
      description: taxIdOk
        ? 'Tax number or VAT ID for invoices is set'
        : 'Enter a tax number (Steuernummer) or VAT ID for invoices (Legal → Impressum)',
    },
  ];
}

export async function executeGetGoLiveStatus(
  request: GetGoLiveStatusRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<GetGoLiveStatusResultDto>> {
  if (!request.shopId || request.shopId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  try {
    let shop = await findShopById(request.shopId.trim());
    if (!shop) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }

    const access = await authorizeShopAction(httpRequest, shop, 'manage_shop');
    if (!access.ok) return access;

    // Sync Stripe Connect status directly — don't rely solely on webhooks
    if (shop.stripe?.connectAccountId) {
      const stripeSecretKey = process.env.STRIPE_SECRET_KEY;
      if (stripeSecretKey) {
        const stripe = createStripeClient(stripeSecretKey);
        let stripeAccount: Stripe.Account | null = null;
        try {
          stripeAccount = await stripe.accounts.retrieve(shop.stripe.connectAccountId);
        } catch (err: unknown) {
          // The stored status is still a fair answer; a Stripe or permission problem must not hide the whole checklist.
          logStripeFailure('go_live_account_retrieve', err, { shopId: shop.id, account: shop.stripe.connectAccountId });
        }
        const liveStatus = !stripeAccount ? shop.stripe.connectOnboardingStatus ?? 'not_started' :
          stripeAccount.charges_enabled && stripeAccount.details_submitted
            ? 'complete'
            : stripeAccount.details_submitted
              ? 'pending'
              : 'not_started';
        // Only 'complete' is sticky; not_started <-> pending always follow the live account.
        const currentStatus = shop.stripe.connectOnboardingStatus ?? 'not_started';
        if (stripeAccount && liveStatus !== currentStatus && currentStatus !== 'complete') {
          // Patch only this field: rewriting the whole shop from a GET could undo a settings save made meanwhile.
          await patchShopPath(shop.id, '/stripe/connectOnboardingStatus', liveStatus);
          shop = { ...shop, stripe: { ...shop.stripe, connectOnboardingStatus: liveStatus } };
        }
      }
    }

    const [products, categories, identity, platformTerms] = await Promise.all([
      findProductsByShopId(shop.id),
      findCategoriesByShopId(shop.id),
      getPlatformLegalIdentity(),
      getPlatformTerms(),
    ]);

    const hasProducts = products.some((p) => isOnMenu(p));
    const hasAnyProducts = products.some((p) => !p.isDeleted);
    const hasCategories = categories.some((c) => !c.isDeleted);

    const criteria = buildCriteria(shop, hasProducts, hasCategories, identity, platformTerms);
    const allMet = criteria.every((c) => c.met);

    return { ok: true, data: { allMet, criteria, hasAnyProducts } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('getGoLiveStatus', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to get go-live status' };
  }
}
