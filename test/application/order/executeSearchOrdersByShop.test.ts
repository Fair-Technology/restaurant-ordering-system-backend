import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ACCEPTED_DELIVERY_ORDER, DELIVERY_SHOP } from '../../fixtures/orders';
import { anonymiseOrder } from '../../../src/domain/legal/erasure';

const m = vi.hoisted(() => ({
  authorizeShopAction: vi.fn(),
  findShopById: vi.fn(),
  findOrdersByShopIdForSearch: vi.fn(),
}));

vi.mock('../../../src/application/_shared/shopAccess', () => ({ authorizeShopAction: m.authorizeShopAction }));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: m.findShopById }));
vi.mock('../../../src/infrastructure/cosmos/order/CosmosOrderRepository', () => ({
  findOrdersByShopIdForSearch: m.findOrdersByShopIdForSearch,
}));

import { executeSearchOrdersByShop } from '../../../src/application/order/searchOrdersByShop/executeSearchOrdersByShop';

const OWNER = { ok: true, actor: { actorType: 'owner', actorId: 'u1', role: null }, permissions: [] };
const SHOP = DELIVERY_SHOP.id;

function row(over: Record<string, unknown> = {}) {
  return {
    id: 'o1',
    orderRef: 'ABC-123',
    state: 'COMPLETED',
    createdAt: '2026-11-01T10:00:00.000Z',
    customerName: 'Maria Schmidt',
    customerPhone: '+49 170 1234567',
    ...over,
  };
}

const search = (q: string, extra: Record<string, unknown> = {}) =>
  executeSearchOrdersByShop({ shopId: SHOP, q, ...extra }, {} as any);

async function ids(q: string) {
  const r = await search(q);
  if (!r.ok) throw new Error('expected ok');
  return r.data.orders.map((o) => o.id);
}

beforeEach(() => {
  vi.resetAllMocks();
  m.findShopById.mockResolvedValue(DELIVERY_SHOP);
  m.authorizeShopAction.mockResolvedValue(OWNER);
  m.findOrdersByShopIdForSearch.mockResolvedValue([row()]);
});

describe('executeSearchOrdersByShop validation', () => {
  it.each(['', '  ', 'ab', ' ab '])('rejects q %j with INVALID_INPUT and never reads orders', async (q) => {
    const r = await search(q);
    expect(r).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'q must be at least 3 characters' });
    expect(m.findOrdersByShopIdForSearch).not.toHaveBeenCalled();
  });

  it.each([{ page: 0 }, { page: 1.5 }, { pageSize: 0 }, { pageSize: 101 }])('rejects %j', async (extra) => {
    const r = await search('abc', extra);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.code).toBe('INVALID_INPUT');
    expect(m.findOrdersByShopIdForSearch).not.toHaveBeenCalled();
  });

  it('returns NOT_FOUND for an unknown shop', async () => {
    m.findShopById.mockResolvedValue(null);
    const r = await search('abc');
    expect(r.ok === false && r.code).toBe('NOT_FOUND');
    expect(m.findOrdersByShopIdForSearch).not.toHaveBeenCalled();
  });
});

describe('executeSearchOrdersByShop access', () => {
  it('uses the view_orders gate that allows superadmin and platform read', async () => {
    await search('abc');
    expect(m.authorizeShopAction).toHaveBeenCalledWith({}, DELIVERY_SHOP, 'view_orders', {
      allowSuperadmin: true,
      allowPlatformRead: true,
    });
  });

  it('refuses a staff member or owner of another shop and never reads orders', async () => {
    m.authorizeShopAction.mockResolvedValue({ ok: false, code: 'FORBIDDEN', error: 'Forbidden' });
    const r = await search('abc');
    expect(r.ok === false && r.code).toBe('FORBIDDEN');
    expect(m.findOrdersByShopIdForSearch).not.toHaveBeenCalled();
  });

  it.each(['superadmin', 'platform'])('lets a %s caller through', async (actorType) => {
    m.authorizeShopAction.mockResolvedValue({ ok: true, actor: { actorType, actorId: 'x', role: null }, permissions: [] });
    expect(await ids('abc123')).toEqual(['o1']);
  });

  it('maps an authentication failure to FORBIDDEN', async () => {
    m.authorizeShopAction.mockRejectedValue(new Error('Authentication required'));
    const r = await search('abc');
    expect(r.ok === false && r.code).toBe('FORBIDDEN');
  });

  it('maps an unexpected failure to INTERNAL_ERROR', async () => {
    m.findOrdersByShopIdForSearch.mockRejectedValue(new Error('boom'));
    const r = await search('abc');
    expect(r.ok === false && r.code).toBe('INTERNAL_ERROR');
  });
});

describe('executeSearchOrdersByShop matching', () => {
  it.each(['abc123', 'ABC-123', '#ABC123'])('finds by order number %s', async (q) => {
    expect(await ids(q)).toEqual(['o1']);
  });

  it('finds by name substring, case-insensitively', async () => {
    expect(await ids('SCHMIDT')).toEqual(['o1']);
  });

  it('finds by phone digits', async () => {
    expect(await ids('170 123')).toEqual(['o1']);
  });

  it('does not try the phone rule below 3 digits', async () => {
    m.findOrdersByShopIdForSearch.mockResolvedValue([row({ customerName: 'Zed', customerPhone: '12345', orderRef: 'QQQ-777' })]);
    expect(await ids('12x')).toEqual([]); // 2 digits only
    expect(await ids('123')).toEqual(['o1']);
  });

  it('does not find an erased customer by their old name or phone', async () => {
    const erased = anonymiseOrder(
      { ...ACCEPTED_DELIVERY_ORDER, customerName: 'Maria Schmidt', customerPhone: '+49 170 1234567' },
      '2026-11-20T00:00:00.000Z',
    );
    expect(erased.customerName).toBe('Deleted customer');
    m.findOrdersByShopIdForSearch.mockResolvedValue([
      {
        id: erased.id,
        orderRef: 'XYZ-789',
        state: erased.state,
        createdAt: erased.createdAt,
        customerName: erased.customerName,
        customerPhone: erased.customerPhone,
      },
    ]);
    expect(await ids('Schmidt')).toEqual([]);
    expect(await ids('1701234')).toEqual([]);
  });

  it('returns an empty result, not an error, when nothing matches', async () => {
    const r = await search('nomatch');
    expect(r).toEqual({ ok: true, data: { query: 'nomatch', total: 0, page: 1, pageSize: 20, orders: [] } });
  });

  it('returns only id, orderRef, createdAt, state and displayState per row', async () => {
    const r = await search(' abc123 ');
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.query).toBe('abc123');
    expect(r.data.orders[0]).toEqual({
      id: 'o1',
      orderRef: 'ABC-123',
      createdAt: '2026-11-01T10:00:00.000Z',
      state: 'COMPLETED',
      displayState: 'COMPLETED',
    });
  });

  it('derives IN_PREPARATION for an accepted order whose prep has started', async () => {
    const past = new Date(Date.now() + 10 * 60_000).toISOString();
    m.findOrdersByShopIdForSearch.mockResolvedValue([row({ state: 'ACCEPTED', readyAt: past, prepMinutes: 30 })]);
    const r = await search('abc123');
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.orders[0].displayState).toBe('IN_PREPARATION');
  });
});

describe('executeSearchOrdersByShop sorting and paging', () => {
  beforeEach(() => {
    // 25 matching rows in scrambled order, day 01..25; plus one non-match
    const rows = Array.from({ length: 25 }, (_, i) => {
      const day = String(((i * 7) % 25) + 1).padStart(2, '0');
      return row({ id: `o${day}`, orderRef: `K${day}-AAA`.slice(0, 7), createdAt: `2026-11-${day}T10:00:00.000Z`, customerName: 'Pat Lee' });
    });
    rows.push(row({ id: 'other', customerName: 'Someone Else', orderRef: 'ZZZ-000', customerPhone: '' }));
    m.findOrdersByShopIdForSearch.mockResolvedValue(rows);
  });

  it('sorts newest first and slices pages', async () => {
    const p1 = await search('pat lee');
    const p2 = await search('pat lee', { page: 2 });
    const p3 = await search('pat lee', { page: 3 });
    if (!p1.ok || !p2.ok || !p3.ok) throw new Error('expected ok');
    expect(p1.data.total).toBe(25);
    expect(p1.data.orders).toHaveLength(20);
    expect(p1.data.orders[0].id).toBe('o25');
    expect(p1.data.orders[19].id).toBe('o06');
    expect(p2.data.orders.map((o) => o.id)).toEqual(['o05', 'o04', 'o03', 'o02', 'o01']);
    expect(p3.data.orders).toEqual([]);
    expect(p3.data.total).toBe(25);
  });

  it('honours pageSize', async () => {
    const r = await search('pat lee', { page: 2, pageSize: 10 });
    if (!r.ok) throw new Error('expected ok');
    expect(r.data.orders.map((o) => o.id)).toEqual(Array.from({ length: 10 }, (_, i) => `o${String(15 - i).padStart(2, '0')}`));
  });
});
