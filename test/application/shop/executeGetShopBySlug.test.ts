import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopBySlug: vi.fn(),
  findShopByPreviousSlug: vi.fn(async () => null),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosCoverImageLibraryRepository', () => ({ getDefaultCoverLibraryImage: vi.fn(async () => null) }));
vi.mock('../../../src/application/usage/orderLimitStatus', () => ({
  loadOrderLimitStatus: vi.fn(async () => ({ periodKey: '2026-10', acceptedOrderCount: 0, limit: 30, warningLevel: 0, limitReached: false })),
}));

import { loadOrderLimitStatus } from '../../../src/application/usage/orderLimitStatus';
import { getDefaultCoverLibraryImage } from '../../../src/infrastructure/cosmos/system/CosmosCoverImageLibraryRepository';
import { executeGetShopBySlug } from '../../../src/application/shop/getShopBySlug/executeGetShopBySlug';
import { findShopBySlug, findShopByPreviousSlug } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { CARD_SHOP, DELIVERY_SHOP, DINE_IN_SHOP } from '../../fixtures/orders';

const LIB = { id: 'lib1', name: 'Default', imageUrl: 'https://cdn/def.jpg', cardImageUrl: 'https://cdn/def-card.jpg', createdAt: 'x', order: 0 };

describe('executeGetShopBySlug', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (getDefaultCoverLibraryImage as any).mockResolvedValue(null);
  });

  describe('platform default banner', () => {
    const run = async (branding: any, def: any = LIB) => {
      (getDefaultCoverLibraryImage as any).mockResolvedValue(def);
      (findShopBySlug as any).mockResolvedValue({ ...CARD_SHOP, branding });
      const res: any = await executeGetShopBySlug({ slug: 'mapasta' });
      return res.data.branding;
    };
    const base = { logoUrl: null, accentColor: null };
    it('a shop with its own cover gets no default fields', async () => {
      expect(await run({ ...base, heroImageUrl: 'https://own/h.jpg' })).toMatchObject({ heroImageUrl: 'https://own/h.jpg', defaultHeroImageUrl: null, defaultHeroCardImageUrl: null });
    });
    it('no own cover, showHero unset: the default is exposed, heroImageUrl untouched', async () => {
      expect(await run({ ...base, heroImageUrl: null })).toMatchObject({ heroImageUrl: null, defaultHeroImageUrl: LIB.imageUrl, defaultHeroCardImageUrl: LIB.cardImageUrl });
    });
    it('banner off: no default exposed', async () => {
      expect(await run({ ...base, heroImageUrl: null, showHero: false })).toMatchObject({ defaultHeroImageUrl: null, defaultHeroCardImageUrl: null });
    });
    it('no platform default configured: both null', async () => {
      expect(await run({ ...base, heroImageUrl: null }, null)).toMatchObject({ defaultHeroImageUrl: null, defaultHeroCardImageUrl: null });
    });
    it('a shop without a branding object still gets the default, and stays null when there is none', async () => {
      expect(await run(undefined)).toMatchObject({ heroImageUrl: null, defaultHeroImageUrl: LIB.imageUrl });
      expect(await run(undefined, null)).toBeNull();
    });
  });

  it('the public shop says when the order limit pauses ordering', async () => {
    (findShopBySlug as any).mockResolvedValue(CARD_SHOP);
    (loadOrderLimitStatus as any).mockResolvedValueOnce({ periodKey: '2026-10', acceptedOrderCount: 30, limit: 30, warningLevel: 100, limitReached: true });
    const res = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(res.ok && res.data.orderLimitReached).toBe(true);
  });

  it('a failing limit lookup keeps the shop open', async () => {
    (findShopBySlug as any).mockResolvedValue(CARD_SHOP);
    (loadOrderLimitStatus as any).mockRejectedValueOnce(new Error('x'));
    const res = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(res.ok && res.data.orderLimitReached).toBe(false);
  });

  it('a timed pause reaches the shop page with its end time', async () => {
    (findShopBySlug as any).mockResolvedValue({ ...CARD_SHOP, ordersPaused: true, ordersPausedUntil: '2026-10-05T10:30:00.000Z' });
    const during = await executeGetShopBySlug({ slug: 'mapasta' }, { now: new Date('2026-10-05T10:00:00Z') });
    expect(during.ok && during.data).toMatchObject({ ordersPaused: true, ordersPausedUntil: '2026-10-05T10:30:00.000Z' });
    const after = await executeGetShopBySlug({ slug: 'mapasta' }, { now: new Date('2026-10-05T10:30:00Z') });
    expect(after.ok && after.data).toMatchObject({ ordersPaused: false, ordersPausedUntil: null });
  });

  it('offers dine-in only when switched on', async () => {
    (findShopBySlug as any).mockResolvedValue(CARD_SHOP);
    const off = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(off.ok && off.data.fulfilment.modes).toEqual(['collection']);

    (findShopBySlug as any).mockResolvedValue(DINE_IN_SHOP);
    const on = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(on.ok && on.data.fulfilment.modes).toEqual(['collection', 'dine_in']);
    expect(on.ok && on.data.fulfilment.prepMinutes.dine_in).toBe(20);
  });

  it('the shop page estimate includes busy mode', async () => {
    (findShopBySlug as any).mockResolvedValue({
      ...CARD_SHOP,
      busyMode: { extraMinutes: 15, serviceDate: '2026-10-05', startedAt: '2026-10-05T09:00:00.000Z' },
    });
    const busy = await executeGetShopBySlug({ slug: 'mapasta' }, { now: new Date('2026-10-05T10:00:00Z') });
    expect(busy.ok && busy.data.fulfilment.prepMinutes).toEqual({ collection: 35, delivery: 60, dine_in: 35 });
    const next = await executeGetShopBySlug({ slug: 'mapasta' }, { now: new Date('2026-10-06T10:00:00Z') });
    expect(next.ok && next.data.fulfilment.prepMinutes.collection).toBe(20);
  });

  it('the shop page gets the phone from the legal notice, and null when it is missing', async () => {
    const impressum = { phone: ' 069 1234567 ' } as any;
    (findShopBySlug as any).mockResolvedValue({ ...CARD_SHOP, legal: { impressum, terms: null, withdrawal: null, privacyAddition: null, revisions: [] } });
    const res = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(res.ok && res.data.phone).toBe('069 1234567');
    (findShopBySlug as any).mockResolvedValue({ ...CARD_SHOP, legal: undefined });
    const none = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(none.ok && none.data.phone).toBeNull();
  });

  it('the shop page gets separate delivery hours when the restaurant set them', async () => {
    const deliveryHours = { mon: [{ open: '17:00', close: '21:00' }], tue: [], wed: [], thu: [], fri: [], sat: [], sun: [] };
    (findShopBySlug as any).mockResolvedValue({
      ...DELIVERY_SHOP,
      orderSettings: { ...(DELIVERY_SHOP as any).orderSettings, deliveryHours },
    });
    const res = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(res.ok && res.data.fulfilment.delivery?.hours).toEqual(deliveryHours);
  });

  it('the shop page lists delivery postcodes while delivery is on', async () => {
    (findShopBySlug as any).mockResolvedValue(DELIVERY_SHOP);
    const res = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(res.ok && res.data.fulfilment.modes).toEqual(['collection', 'delivery']);
    expect(res.ok && res.data.fulfilment.delivery).toEqual({ zones: [{ postcode: '10115', feeCents: 250, minOrderCents: 1500 }], hours: null });
    expect(res.ok && res.data.countryCode).toBe('DE');
    (findShopBySlug as any).mockResolvedValue(CARD_SHOP);
    const off = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(off.ok && off.data.fulfilment.delivery).toBeNull();
  });

  it('the public shop passes the banner switch through, and leaves it missing (on) when never set', async () => {
    const branding = { logoUrl: null, heroImageUrl: 'https://cdn.example.com/h.jpg', accentColor: null };
    (findShopBySlug as any).mockResolvedValue({ ...CARD_SHOP, branding: { ...branding, showHero: false } });
    const off = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(off.ok && off.data.branding?.showHero).toBe(false);
    expect(off.ok && off.data.branding?.heroImageUrl).toBe(branding.heroImageUrl);
    (findShopBySlug as any).mockResolvedValue({ ...CARD_SHOP, branding });
    const unset = await executeGetShopBySlug({ slug: 'mapasta' });
    expect(unset.ok && unset.data.branding?.showHero).toBeUndefined();
  });
  it('a retired slug resolves to the live shop, which reports its current slug', async () => {
    (findShopBySlug as any).mockResolvedValue(null);
    (findShopByPreviousSlug as any).mockResolvedValueOnce({ ...CARD_SHOP, slug: 'new-name', previousSlugs: ['old-name'] });
    const res = await executeGetShopBySlug({ slug: 'old-name' });
    expect(res.ok).toBe(true);
    expect(res.ok && res.data.slug).toBe('new-name');
  });

  it('an unknown slug is not found', async () => {
    (findShopBySlug as any).mockResolvedValue(null);
    (findShopByPreviousSlug as any).mockResolvedValue(null);
    const res = await executeGetShopBySlug({ slug: 'nope' });
    expect(res).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });
});
