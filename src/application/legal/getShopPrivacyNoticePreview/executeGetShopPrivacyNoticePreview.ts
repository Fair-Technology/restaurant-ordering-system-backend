import { HttpRequest } from '@azure/functions';
import { findShopById } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { getPlatformLegalIdentity } from '../../../infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { isImpressumComplete, LegalLanguage } from '../../../domain/legal/impressum';
import { legalOf } from '../../../domain/legal/legalTexts';
import { isPlatformIdentityComplete } from '../../../domain/legal/PlatformLegalIdentity';
import { LegalSection } from '../../../domain/legal/platformDocuments';
import { buildPrivacyNotice, PRIVACY_IS_DRAFT, PRIVACY_TEMPLATE_VERSION } from '../../../domain/legal/privacyNotice';
import { authorizeShopAction } from '../../_shared/shopAccess';
import { ApplicationResult } from '../../_shared/types';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export interface ShopPrivacyNoticePreviewDto {
  templateVersion: string;
  isDraft: boolean;
  available: boolean; // false until impressum + platform identity are complete
  sections: Record<LegalLanguage, LegalSection[]>; // empty arrays when !available
}

/**
 * The full generated privacy notice, for the owner to read before agreeing. The public storefront page
 * hides the notice of a not-yet-live shop that has not agreed, so the admin needs its own read path.
 */
export async function executeGetShopPrivacyNoticePreview(
  input: { shopId: string },
  httpRequest: HttpRequest,
): Promise<ApplicationResult<ShopPrivacyNoticePreviewDto>> {
  if (!input.shopId || input.shopId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }
  try {
    const shop = await findShopById(input.shopId.trim());
    if (!shop || shop.isDeleted) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }
    const access = await authorizeShopAction(httpRequest, shop, 'manage_shop', { allowPlatformRead: true });
    if (!access.ok) return access;

    const legal = legalOf(shop);
    const identity = await getPlatformLegalIdentity();
    const impressum = legal.impressum;
    if (!impressum || !isImpressumComplete(impressum) || !isPlatformIdentityComplete(identity)) {
      return {
        ok: true,
        data: {
          templateVersion: PRIVACY_TEMPLATE_VERSION,
          isDraft: PRIVACY_IS_DRAFT,
          available: false,
          sections: { de: [], en: [] },
        },
      };
    }
    const build = (lang: LegalLanguage) =>
      buildPrivacyNotice({ lang, impressum, identity, privacyAddition: legal.privacyAddition?.text ?? null }).sections;
    return {
      ok: true,
      data: {
        templateVersion: PRIVACY_TEMPLATE_VERSION,
        isDraft: PRIVACY_IS_DRAFT,
        available: true,
        sections: { de: build('de'), en: build('en') },
      },
    };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('getShopPrivacyNoticePreview', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to load privacy notice preview' };
  }
}
