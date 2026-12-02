import { describe, expect, it } from 'vitest';
import { toPublicShopSummary } from '../../../src/application/shop/getPublicShops/executeGetPublicShops';
import { CARD_SHOP } from '../../fixtures/orders';

const NOW = new Date('2026-12-02T12:00:00Z');
const shopWith = (orderSettings: any): any => ({ ...CARD_SHOP, orderSettings });
const minutes = (orderSettings: any) => toPublicShopSummary(shopWith(orderSettings), NOW).lastOrdersMinutes;

describe('toPublicShopSummary lastOrdersMinutes', () => {
  it('uses an explicit lastOrdersMinutes regardless of prep minutes', () => {
    expect(minutes({ lastOrdersMinutes: 15, prepMinutes: { collection: 40, delivery: 50, dine_in: 60 } })).toBe(15);
  });

  it('falls back to the collection prep time when unset and only collection is offered', () => {
    expect(minutes({ lastOrdersMinutes: null, prepMinutes: { collection: 25, delivery: 5, dine_in: 5 } })).toBe(25);
  });

  it('keeps an explicit 0', () => {
    expect(minutes({ lastOrdersMinutes: 0, prepMinutes: { collection: 25, delivery: 30, dine_in: 35 } })).toBe(0);
  });

  it('takes the smallest prep among offered modes only', () => {
    const zones = [{ postcode: '10115', feeCents: 300, minOrderCents: 1000 }];
    // dine-in is not offered and has the smallest prep: it must be ignored
    expect(minutes({ prepMinutes: { collection: 30, delivery: 45, dine_in: 5 }, delivery: true, deliveryZones: zones, dineIn: false })).toBe(30);
    // delivery offered and smallest
    expect(minutes({ prepMinutes: { collection: 30, delivery: 20, dine_in: 5 }, delivery: true, deliveryZones: zones, dineIn: false })).toBe(20);
    // delivery switched on without a zone is not offered
    expect(minutes({ prepMinutes: { collection: 30, delivery: 10, dine_in: 5 }, delivery: true, deliveryZones: [], dineIn: false })).toBe(30);
    // dine-in offered too
    expect(minutes({ prepMinutes: { collection: 30, delivery: 20, dine_in: 12 }, delivery: true, deliveryZones: zones, dineIn: true })).toBe(12);
  });

  it('does not expose orderSettings', () => {
    expect(toPublicShopSummary(shopWith({ lastOrdersMinutes: 15 }), NOW)).not.toHaveProperty('orderSettings');
  });
});
