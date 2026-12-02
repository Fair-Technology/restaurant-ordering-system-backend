import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopBySlug: vi.fn(),
  findShopByPreviousSlug: vi.fn(async () => null),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosCoverImageLibraryRepository', () => ({ getDefaultCoverLibraryImage: vi.fn(async () => null) }));
vi.mock('../../../src/application/usage/orderLimitStatus', () => ({
  loadOrderLimitStatus: vi.fn(async () => ({ periodKey: '2026-12', acceptedOrderCount: 0, limit: 30, warningLevel: 0, limitReached: false })),
}));

import { executeGetShopBySlug } from '../../../src/application/shop/getShopBySlug/executeGetShopBySlug';
import { findShopBySlug } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { CARD_SHOP } from '../../fixtures/orders';

const NOW = new Date('2026-12-02T12:00:00Z');
const minutes = async (orderSettings: any): Promise<number> => {
  (findShopBySlug as any).mockResolvedValue({ ...CARD_SHOP, orderSettings });
  const res: any = await executeGetShopBySlug({ slug: 'mapasta' }, { now: NOW });
  return res.data.fulfilment.lastOrdersMinutes;
};

describe('executeGetShopBySlug fulfilment.lastOrdersMinutes', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses an explicit lastOrdersMinutes regardless of prep minutes', async () => {
    expect(await minutes({ lastOrdersMinutes: 15, prepMinutes: { collection: 40, delivery: 50, dine_in: 60 } })).toBe(15);
  });

  it('falls back to the collection prep time when unset and only collection is offered', async () => {
    expect(await minutes({ lastOrdersMinutes: null, prepMinutes: { collection: 25, delivery: 5, dine_in: 5 } })).toBe(25);
  });

  it('keeps an explicit 0', async () => {
    expect(await minutes({ lastOrdersMinutes: 0, prepMinutes: { collection: 25, delivery: 30, dine_in: 35 } })).toBe(0);
  });

  it('takes the smallest prep among offered modes only', async () => {
    const zones = [{ postcode: '10115', feeCents: 300, minOrderCents: 1000 }];
    // dine-in is not offered and has the smallest prep: it must be ignored
    expect(await minutes({ prepMinutes: { collection: 30, delivery: 45, dine_in: 5 }, delivery: true, deliveryZones: zones, dineIn: false })).toBe(30);
    // delivery offered and smallest
    expect(await minutes({ prepMinutes: { collection: 30, delivery: 20, dine_in: 5 }, delivery: true, deliveryZones: zones, dineIn: false })).toBe(20);
    // dine-in offered too
    expect(await minutes({ prepMinutes: { collection: 30, delivery: 20, dine_in: 12 }, delivery: true, deliveryZones: zones, dineIn: true })).toBe(12);
  });
});
