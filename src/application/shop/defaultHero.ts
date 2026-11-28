import { ShopBranding } from '../../domain/shop/Shop';
import { CoverLibraryImage } from '../../domain/images/coverImageLibrary';

/** Response-only fields: the platform default banner, computed at read time (never stored on the shop). */
export interface DefaultHeroFields {
  defaultHeroImageUrl: string | null;
  defaultHeroCardImageUrl: string | null;
}

const NONE: DefaultHeroFields = { defaultHeroImageUrl: null, defaultHeroCardImageUrl: null };

/**
 * Eligible only when the shop has no cover of its own. `ignoreShowHero` is for the admin preview, which shows the
 * default even while the banner switch is off; the public payload shows no banner at all when it is explicitly off.
 */
export function defaultHeroFieldsFor(
  branding: ShopBranding | null | undefined,
  defaultImage: CoverLibraryImage | null,
  options: { ignoreShowHero?: boolean } = {},
): DefaultHeroFields {
  if (!defaultImage) return NONE;
  if (branding?.heroImageUrl) return NONE;
  if (!options.ignoreShowHero && branding?.showHero === false) return NONE;
  return { defaultHeroImageUrl: defaultImage.imageUrl, defaultHeroCardImageUrl: defaultImage.cardImageUrl };
}
