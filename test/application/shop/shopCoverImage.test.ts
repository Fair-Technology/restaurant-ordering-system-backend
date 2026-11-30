import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
  toAuditActor: (actor: any) => ({ actorType: actor.actorType, actorId: actor.actorId }),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
  updateShop: vi.fn(async (s: any) => s),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(), diffFields: vi.fn(() => []) }));
vi.mock('../../../src/infrastructure/storage/blobStorageHelpers', () => ({
  validateContentType: (ct: string) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(ct.toLowerCase())) {
      throw new Error(`Content type ${ct} is not allowed. Allowed types: image/jpeg, image/png, image/webp`);
    }
  },
  getFileExtensionFromContentType: (ct: string) =>
    ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' } as Record<string, string>)[ct.toLowerCase()],
  generateShopBrandingBlobPath: (s: string, i: string, e: string) => `shops/${s}/branding/${i}${e}`,
  generateBlobUrl: (p: string) => `https://acct.blob.core.windows.net/product-media/${p}`,
  generateUploadSasUrl: (p: string) => ({
    sasUrl: `https://acct.blob.core.windows.net/product-media/${p}?sig=x`,
    expiresAt: '2026-10-06T00:10:00.000Z',
  }),
  deleteBlob: vi.fn(async () => {}),
  getBlobProperties: vi.fn(),
  downloadBlob: vi.fn(async () => Buffer.from('x')),
  uploadBlob: vi.fn(async () => {}),
}));

vi.mock('../../../src/infrastructure/image/normalizeImage', () => ({ normalizeImage: vi.fn(), normalizeImageContain: vi.fn() }));

import { normalizeImage, normalizeImageContain } from '../../../src/infrastructure/image/normalizeImage';
import { executeGenerateShopCoverImageUploadUrl } from '../../../src/application/shop/generateShopCoverImageUploadUrl/executeGenerateShopCoverImageUploadUrl';
import { executeSetShopCoverImage } from '../../../src/application/shop/setShopCoverImage/executeSetShopCoverImage';
import { executeSetShopLogo } from '../../../src/application/shop/setShopLogo/executeSetShopLogo';
import { executeRemoveShopCoverImage } from '../../../src/application/shop/removeShopCoverImage/executeRemoveShopCoverImage';
import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { findShopById, updateShop } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { deleteBlob, getBlobProperties, uploadBlob, downloadBlob } from '../../../src/infrastructure/storage/blobStorageHelpers';

const BASE = 'https://acct.blob.core.windows.net/product-media/';
const httpRequest = {} as any;
const ownerAccess = { ok: true, actor: { actorType: 'owner', actorId: 'u1', role: 'owner' }, permissions: ['manage_shop'] };
const forbidden = { ok: false, code: 'FORBIDDEN', error: 'Not allowed' };

const makeShop = (o: Record<string, unknown> = {}): any => ({
  id: 'shop-1',
  name: 'Pizzeria',
  slug: 'p',
  isDeleted: false,
  branding: { logoUrl: BASE + 'shops/shop-1/branding/logo.png', heroImageUrl: null, accentColor: '#E63946' },
  createdAt: 'x',
  updatedAt: 'x',
  ...o,
});
const withHero = (url: string) =>
  makeShop({ branding: { logoUrl: BASE + 'shops/shop-1/branding/logo.png', heroImageUrl: url, accentColor: '#E63946' } });

const newUrl = BASE + 'shops/shop-1/branding/img-1.jpg';
const setReq = { shopId: 'shop-1', imageId: 'img-1', url: newUrl };

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('STORAGE_ACCOUNT_NAME', 'acct');
  vi.mocked(getBlobProperties).mockResolvedValue({ contentLength: 200_000, contentType: 'image/jpeg' });
  vi.mocked(authorizeShopAction).mockResolvedValue(ownerAccess as any);
  vi.mocked(findShopById).mockResolvedValue(makeShop());
  vi.mocked(updateShop).mockImplementation(async (s: any) => s);
  vi.mocked(deleteBlob).mockResolvedValue(undefined as any);
  vi.mocked(normalizeImage).mockResolvedValue({ status: 'ok', bytes: Buffer.from('norm') });
  vi.mocked(normalizeImageContain).mockResolvedValue({ status: 'ok', bytes: Buffer.from('norm') });
});

afterEach(() => vi.unstubAllEnvs());

describe('shop cover image', () => {
  it('cover upload URL: refuses a GIF', async () => {
    const r = await executeGenerateShopCoverImageUploadUrl({ shopId: 'shop-1', contentType: 'image/gif' }, httpRequest);
    expect(r).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Content type image/gif is not allowed. Allowed types: image/jpeg, image/png, image/webp',
    });
  });

  it('cover upload URL: returns a blob URL in the shop branding folder', async () => {
    const r = await executeGenerateShopCoverImageUploadUrl({ shopId: 'shop-1', contentType: 'image/webp' }, httpRequest);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.blobUrl).toBe(BASE + 'shops/shop-1/branding/' + r.data.imageId + '.webp');
    expect(r.data.uploadUrl.startsWith(r.data.blobUrl + '?')).toBe(true);
  });

  it('set cover: saves the URL, keeps logo and accent, logs shop.cover_image', async () => {
    const r = await executeSetShopCoverImage(setReq, httpRequest);
    expect(r.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(
      expect.objectContaining({
        branding: { logoUrl: BASE + 'shops/shop-1/branding/logo.png', heroImageUrl: newUrl, accentColor: '#E63946' },
      }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ shopId: 'shop-1', action: 'shop.cover_image', entityType: 'shop', entityId: 'shop-1', entityName: 'Pizzeria' }),
    );
    expect(deleteBlob).not.toHaveBeenCalled();
    if (r.ok) expect(r.data.branding?.heroImageUrl).toBe(newUrl);
  });

  it('set cover: creates branding when the shop has none', async () => {
    vi.mocked(findShopById).mockResolvedValue(makeShop({ branding: null }));
    const r = await executeSetShopCoverImage(setReq, httpRequest);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.data.branding).toEqual({ logoUrl: null, heroImageUrl: newUrl, accentColor: null, logoIncludesName: false });
  });

  it('set cover: deletes the previous cover file after saving', async () => {
    vi.mocked(findShopById).mockResolvedValue(withHero(BASE + 'shops/shop-1/branding/old.jpg'));
    await executeSetShopCoverImage(setReq, httpRequest);
    expect(deleteBlob).toHaveBeenCalledTimes(2); // canonical + card variant
    expect(deleteBlob).toHaveBeenCalledWith('shops/shop-1/branding/old.jpg');
    expect(deleteBlob).toHaveBeenCalledWith('shops/shop-1/branding/old-card.jpg');
    expect(vi.mocked(updateShop).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(deleteBlob).mock.invocationCallOrder[0]);
  });

  it("set cover: refuses a URL outside this shop's branding folder", async () => {
    for (const url of [
      BASE + 'shops/shop-2/branding/img-1.jpg',
      BASE + 'shops/shop-1/branding/other.jpg',
      'https://evil.example/img-1.jpg',
      'https://evil.example/product-media/shops/shop-1/branding/img-1.jpg',
      BASE + 'shops/shop-1/branding/img-1./../../shop-2/x.jpg',
      BASE + 'shops/shop-1/branding/img-1.jpg/extra.jpg',
      BASE + 'shops/shop-1/branding/img-1.jpg?x=1',
      BASE + 'shops/shop-1/branding/img-1.jpg#frag',
      BASE + 'shops/shop-1/branding/img-1.gif',
    ]) {
      const r = await executeSetShopCoverImage({ shopId: 'shop-1', imageId: 'img-1', url }, httpRequest);
      expect(r).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'url must be the cover image uploaded for this shop' });
    }
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('set cover: refuses an imageId that carries path segments', async () => {
    const imageId = 'x/../../shop-2/y';
    const r = await executeSetShopCoverImage(
      { shopId: 'shop-1', imageId, url: BASE + `shops/shop-1/branding/${imageId}.jpg` },
      httpRequest,
    );
    expect(r).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'url must be the cover image uploaded for this shop' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('set cover: refuses a caller without manage_shop', async () => {
    vi.mocked(authorizeShopAction).mockResolvedValue(forbidden as any);
    const r = await executeSetShopCoverImage(setReq, httpRequest);
    expect(r).toEqual(forbidden);
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('set cover: still succeeds when deleting the old file fails', async () => {
    vi.mocked(findShopById).mockResolvedValue(withHero(BASE + 'shops/shop-1/branding/old.jpg'));
    vi.mocked(deleteBlob).mockRejectedValueOnce(new Error('boom'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await executeSetShopCoverImage(setReq, httpRequest);
    spy.mockRestore();
    expect(r.ok).toBe(true);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'shop.cover_image' }));
  });

  it('remove cover: clears it, deletes the file, logs shop.cover_image_remove', async () => {
    vi.mocked(findShopById).mockResolvedValue(withHero(BASE + 'shops/shop-1/branding/old.jpg'));
    const r = await executeRemoveShopCoverImage({ shopId: 'shop-1' }, httpRequest);
    expect(r.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(
      expect.objectContaining({
        branding: { logoUrl: BASE + 'shops/shop-1/branding/logo.png', heroImageUrl: null, accentColor: '#E63946' },
      }),
    );
    expect(deleteBlob).toHaveBeenCalledWith('shops/shop-1/branding/old.jpg');
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'shop.cover_image_remove' }));
  });

  it('upload and remove keep working while the banner is switched off, and keep it off', async () => {
    const off = (url: string | null) =>
      makeShop({ branding: { logoUrl: null, heroImageUrl: url, accentColor: null, showHero: false } });
    vi.mocked(findShopById).mockResolvedValue(off(null));
    await executeSetShopCoverImage(setReq, httpRequest);
    expect(updateShop).toHaveBeenLastCalledWith(
      expect.objectContaining({ branding: expect.objectContaining({ heroImageUrl: newUrl, showHero: false }) }),
    );
    vi.mocked(findShopById).mockResolvedValue(off(BASE + 'shops/shop-1/branding/old.jpg'));
    await executeRemoveShopCoverImage({ shopId: 'shop-1' }, httpRequest);
    expect(updateShop).toHaveBeenLastCalledWith(
      expect.objectContaining({ branding: expect.objectContaining({ heroImageUrl: null, showHero: false }) }),
    );
  });

  it('remove cover: no cover set is a no-op success', async () => {
    const r = await executeRemoveShopCoverImage({ shopId: 'shop-1' }, httpRequest);
    expect(r.ok).toBe(true);
    expect(updateShop).not.toHaveBeenCalled();
    expect(deleteBlob).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('remove cover: refuses a caller without manage_shop', async () => {
    vi.mocked(authorizeShopAction).mockResolvedValue(forbidden as any);
    const r = await executeRemoveShopCoverImage({ shopId: 'shop-1' }, httpRequest);
    expect(r).toEqual(forbidden);
    expect(updateShop).not.toHaveBeenCalled();
  });

  describe('exact pixel size', () => {
    const oldCover = BASE + 'shops/shop-1/branding/old.jpg';

    it('normalises the uploaded blob to 1920 x 384 and stores the result', async () => {
      const r = await executeSetShopCoverImage(setReq, httpRequest);
      expect(r.ok).toBe(true);
      expect(normalizeImage).toHaveBeenCalledWith(expect.anything(), { width: 1920, height: 384 }, { width: 1200, height: 240 }, 'jpg');
      expect(uploadBlob).toHaveBeenCalledWith('shops/shop-1/branding/img-1.jpg', Buffer.from('norm'), 'image/jpeg');
    });

    it('rejects a source below the minimum, deletes the new blob, leaves the shop unchanged', async () => {
      vi.mocked(findShopById).mockResolvedValue(withHero(oldCover));
      vi.mocked(normalizeImage).mockResolvedValue({ status: 'too_small' });
      const r = await executeSetShopCoverImage(setReq, httpRequest);
      expect(r).toMatchObject({ ok: false, code: 'COVER_IMAGE_WRONG_SIZE', error: 'Cover image source must be at least 1200 x 240 px', errorCode: 'COVER_IMAGE_WRONG_SIZE' });
      expect(deleteBlob).toHaveBeenCalledTimes(1);
      expect(deleteBlob).toHaveBeenCalledWith('shops/shop-1/branding/img-1.jpg');
      expect(updateShop).not.toHaveBeenCalled();
      expect(logAudit).not.toHaveBeenCalled();
    });

    it('rejects a file that cannot be decoded as an image', async () => {
      vi.mocked(normalizeImage).mockResolvedValue({ status: 'unsupported' });
      const r = await executeSetShopCoverImage(setReq, httpRequest);
      expect(r).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
      expect(deleteBlob).toHaveBeenCalledWith('shops/shop-1/branding/img-1.jpg');
      expect(updateShop).not.toHaveBeenCalled();
    });

    it('answers INVALID_INPUT when nothing was uploaded', async () => {
      vi.mocked(downloadBlob).mockResolvedValueOnce(null);
      const r = await executeSetShopCoverImage(setReq, httpRequest);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.code).toBe('INVALID_INPUT');
      expect(updateShop).not.toHaveBeenCalled();
    });
  });
});

describe('branding deletes stay inside this shop folder', () => {
  it('remove cover: never deletes another shop file', async () => {
    vi.mocked(findShopById).mockResolvedValue(withHero(BASE + 'shops/shop-2/branding/x.jpg'));
    const r = await executeRemoveShopCoverImage({ shopId: 'shop-1' }, httpRequest);
    expect(r.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledTimes(1);
    expect(deleteBlob).not.toHaveBeenCalled();
  });

  it('set cover: never deletes a foreign old cover', async () => {
    vi.mocked(findShopById).mockResolvedValue(withHero('https://evil.example/product-media/shops/shop-2/branding/x.jpg'));
    const r = await executeSetShopCoverImage(setReq, httpRequest);
    expect(r.ok).toBe(true);
    expect(deleteBlob).not.toHaveBeenCalled();
  });

  it('set logo: deletes an own old logo, never a foreign one', async () => {
    const logoReq = { shopId: 'shop-1', imageId: 'n', url: BASE + 'shops/shop-1/branding/n.png' };
    vi.mocked(findShopById).mockResolvedValue(makeShop());
    vi.mocked(getBlobProperties).mockResolvedValue({ contentLength: 50_000, contentType: 'image/png' });
    expect((await executeSetShopLogo(logoReq, httpRequest)).ok).toBe(true);
    expect(deleteBlob).toHaveBeenCalledWith('shops/shop-1/branding/logo.png');

    vi.mocked(deleteBlob).mockClear();
    vi.mocked(findShopById).mockResolvedValue(
      makeShop({ branding: { logoUrl: BASE + 'shops/shop-2/branding/logo.png', heroImageUrl: null, accentColor: null } }),
    );
    expect((await executeSetShopLogo(logoReq, httpRequest)).ok).toBe(true);
    expect(deleteBlob).not.toHaveBeenCalled();
  });
});
