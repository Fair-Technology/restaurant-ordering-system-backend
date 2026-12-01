import { missingImpressumFields } from '../../domain/legal/impressum';
import { legalCriteria, LegalCriterionKey } from '../../domain/legal/legalReadiness';
import { legalTakedownItems, legalTakedownView } from '../../domain/legal/legalTakedown';
import { LegalText, legalOf } from '../../domain/legal/legalTexts';
import { PRIVACY_IS_DRAFT, PRIVACY_TEMPLATE_VERSION } from '../../domain/legal/privacyNotice';
import { CURRENT_DPA } from '../../domain/legal/platformDocuments';
import { isPlatformIdentityComplete, PlatformLegalIdentity } from '../../domain/legal/PlatformLegalIdentity';
import { PlatformTerms } from '../../domain/legal/platformTerms';
import { Shop } from '../../domain/shop/Shop';
import { platformTermsVersionLabel } from './toPlatformTermsAdminDto';
import { LegalTextDto, ShopLegalSettingsDto } from './dtos';

function toTextDto(t: LegalText | null): LegalTextDto | null {
  return t ? { text: t.text, revision: t.revision, updatedAt: t.updatedAt } : null;
}

export function toShopLegalSettingsDto(
  shop: Shop,
  identity: PlatformLegalIdentity,
  platformTerms: PlatformTerms,
  callerIsOwner: boolean,
  now: Date = new Date(),
): ShopLegalSettingsDto {
  const legal = legalOf(shop);
  const criteria = legalCriteria(shop, identity, platformTerms, now);
  const items = legalTakedownItems(shop, identity, platformTerms, now);
  const met = criteria.map((c) => c.met);
  const by = (key: LegalCriterionKey) => {
    const c = criteria.find((x) => x.key === key)!;
    const v = legalTakedownView(key, c, items);
    return { needsAcceptance: v.needsAcceptance, appliesFrom: v.appliesFrom, blocking: v.blocking };
  };
  let impressum: ShopLegalSettingsDto['impressum'] = null;
  if (legal.impressum) {
    const { updatedAt: _a, updatedBy: _b, ...fields } = legal.impressum;
    impressum = fields;
  }
  return {
    impressum,
    terms: toTextDto(legal.terms),
    withdrawal: toTextDto(legal.withdrawal),
    privacyAddition: toTextDto(legal.privacyAddition),
    missingImpressumFields: missingImpressumFields(impressum),
    completeness: { dpa: met[0], impressum: met[1], terms: met[2], withdrawal: met[3], privacyNotice: met[4],
      platformTermsAccepted: met[5],
    },
    dpa: {
      currentVersion: CURRENT_DPA.version,
      currentIsDraft: CURRENT_DPA.isDraft,
      accepted: shop.dpaAcceptance ?? null,
      ...by('dpa_accepted'),
    },
    privacyNotice: {
      currentVersion: PRIVACY_TEMPLATE_VERSION,
      currentIsDraft: PRIVACY_IS_DRAFT,
      accepted: shop.privacyNoticeAcceptance ?? null,
      ...by('privacy_notice'),
    },
    platformTerms: {
      currentVersion: platformTerms.current?.version ?? null,
      currentVersionLabel: platformTerms.current
        ? platformTermsVersionLabel(platformTerms.history, platformTerms.current.version)
        : null,
      accepted: shop.platformTermsAcceptance ?? null,
      ...by('platform_terms_accepted'),
    },
    platformIdentityComplete: isPlatformIdentityComplete(identity),
    callerIsOwner,
    taxNumber: legal.taxNumber ?? '',
    invoiceLegalExtras: legal.invoiceLegalExtras ?? null,
  };
}
