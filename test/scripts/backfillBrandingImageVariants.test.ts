import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Shop } from '../../src/domain/shop/Shop';
import { COVER_IMAGE_CARD_SIZE, LOGO_THUMB_SIZE } from '../../src/domain/images/imageRules';
import { brandingVariantCandidates } from '../../scripts/backfillBrandingImageVariants';

const BASE = 'https://acct.blob.core.windows.net/product-media/';
const shop = (branding: { logoUrl: string | null; heroImageUrl: string | null }) =>
  ({ id: 's1', name: 'Shop One', branding }) as unknown as Shop;

describe('brandingVariantCandidates', () => {
  beforeEach(() => vi.stubEnv('STORAGE_ACCOUNT_NAME', 'acct'));
  afterEach(() => vi.unstubAllEnvs());

  it('yields a logo/thumb and a cover/card candidate for own branding blobs', () => {
    const r = brandingVariantCandidates(
      shop({ logoUrl: BASE + 'shops/s1/branding/logo1.png', heroImageUrl: BASE + 'shops/s1/branding/hero1.jpg' }),
    );
    expect(r).toEqual([
      { shopId: 's1', shopName: 'Shop One', kind: 'logo', path: 'shops/s1/branding/logo1.png', suffix: 'thumb', size: LOGO_THUMB_SIZE, fit: 'contain' },
      { shopId: 's1', shopName: 'Shop One', kind: 'cover', path: 'shops/s1/branding/hero1.jpg', suffix: 'card', size: COVER_IMAGE_CARD_SIZE, fit: 'cover' },
    ]);
  });

  it('yields nothing when there is no logo or cover', () => {
    expect(brandingVariantCandidates(shop({ logoUrl: null, heroImageUrl: null }))).toEqual([]);
  });

  it('skips foreign URLs and other shops\' folders', () => {
    const r = brandingVariantCandidates(
      shop({
        logoUrl: 'https://other.blob.core.windows.net/product-media/shops/s1/branding/logo1.png',
        heroImageUrl: BASE + 'shops/s2/branding/hero1.jpg',
      }),
    );
    expect(r).toEqual([]);
  });

  it('yields only the cover when the logo is foreign', () => {
    const r = brandingVariantCandidates(
      shop({ logoUrl: 'https://example.com/logo.png', heroImageUrl: BASE + 'shops/s1/branding/hero1.webp' }),
    );
    expect(r.map((c) => c.kind)).toEqual(['cover']);
  });
});
