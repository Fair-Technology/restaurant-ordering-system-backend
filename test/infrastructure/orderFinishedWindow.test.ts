import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/infrastructure/cosmos/cosmosClient', () => ({
  orderContainer: { items: { query: vi.fn() } },
}));

import { orderContainer } from '../../src/infrastructure/cosmos/cosmosClient';
import {
  countOrdersByShopId,
  countOrdersByShopIdByState,
  finishedAtOf,
  findOrdersByShopIdPaginated,
} from '../../src/infrastructure/cosmos/order/CosmosOrderRepository';

const query = orderContainer.items.query as unknown as ReturnType<typeof vi.fn>;
const FROM = '2026-11-28T00:00:00.000Z';
const TO = '2026-11-29T00:00:00.000Z';
const shop = { name: '@shopId', value: 'shop-1' };
const STATES = "c.state IN ('COMPLETED','REJECTED','CANCELLED','REFUNDED')";
const exists = (inner: string) =>
  `c.shopId = @shopId AND ${STATES} AND EXISTS (SELECT VALUE h FROM h IN c.history WHERE ${inner})`;

const cases = [
  ['both', { from: FROM, to: TO }, 'h.to = c.state AND h.at >= @finishedFrom AND h.at < @finishedTo',
    [shop, { name: '@finishedFrom', value: FROM }, { name: '@finishedTo', value: TO }]],
  ['from only', { from: FROM }, 'h.to = c.state AND h.at >= @finishedFrom', [shop, { name: '@finishedFrom', value: FROM }]],
  ['to only', { to: TO }, 'h.to = c.state AND h.at < @finishedTo', [shop, { name: '@finishedTo', value: TO }]],
] as const;

const entry = (to: string, at: string) => ({ from: null, to, at, actor: { type: 'system' } });
function mk(id: string, createdAt: string, state: string, history: any[]) {
  return { id, createdAt, state, history };
}

describe('order finished-window queries', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(cases)('count query, %s', async (_n, w, inner, parameters) => {
    query.mockReturnValueOnce({ fetchAll: async () => ({ resources: [3] }) });
    expect(await countOrdersByShopId('shop-1', undefined, undefined, w)).toBe(3);
    expect(query).toHaveBeenCalledWith({ query: `SELECT VALUE COUNT(1) FROM c WHERE ${exists(inner)}`, parameters });
  });

  it('state-count query shares the same WHERE', async () => {
    query.mockReturnValueOnce({ fetchAll: async () => ({ resources: ['COMPLETED', 'REFUNDED', 'COMPLETED'] }) });
    const counts = await countOrdersByShopIdByState('shop-1', undefined, undefined, { from: FROM, to: TO });
    expect(counts).toEqual({ COMPLETED: 2, REFUNDED: 1 });
    expect(query.mock.calls[0][0].query).toBe(`SELECT VALUE c.state FROM c WHERE ${exists(cases[0][2])}`);
  });

  it.each(cases)('page query has no ORDER BY/OFFSET/LIMIT, %s', async (_n, w, inner, parameters) => {
    query.mockReturnValueOnce({ fetchAll: async () => ({ resources: [] }) });
    await findOrdersByShopIdPaginated('shop-1', 1, 10, undefined, undefined, w);
    expect(query).toHaveBeenCalledWith({ query: `SELECT * FROM c WHERE ${exists(inner)}`, parameters });
  });

  it('createdAt mode is unchanged when no finished window is given', async () => {
    query.mockReturnValueOnce({ fetchAll: async () => ({ resources: [] }) });
    await findOrdersByShopIdPaginated('shop-1', 2, 10, FROM, TO);
    expect(query.mock.calls[0][0].query).toBe(
      'SELECT * FROM c WHERE c.shopId = @shopId AND c.createdAt >= @from AND c.createdAt < @to ORDER BY c.createdAt DESC OFFSET 10 LIMIT 10',
    );
  });

  it('sorts newest-finished-first (not by createdAt) and pages in memory', async () => {
    const a = mk('a', '2026-11-27T10:00:00.000Z', 'COMPLETED', [entry('PLACED', '2026-11-27T10:00:00.000Z'), entry('COMPLETED', '2026-11-28T09:00:00.000Z')]);
    const b = mk('b', '2026-11-20T10:00:00.000Z', 'COMPLETED', [entry('COMPLETED', '2026-11-28T15:00:00.000Z')]);
    const c = mk('c', '2026-11-28T08:00:00.000Z', 'REJECTED', [entry('REJECTED', '2026-11-28T12:00:00.000Z')]);
    const run = async (page: number) => {
      query.mockReturnValueOnce({ fetchAll: async () => ({ resources: [a, b, c] }) });
      return (await findOrdersByShopIdPaginated('shop-1', page, 2, undefined, undefined, { from: FROM, to: TO })).map((o: any) => o.id);
    };
    expect(await run(1)).toEqual(['b', 'c']);
    expect(await run(2)).toEqual(['a']);
  });
});

describe('finishedAtOf (history entry into the current state)', () => {
  const refunded = {
    state: 'REFUNDED',
    history: [entry('PLACED', '2026-11-26T10:00:00.000Z'), entry('COMPLETED', '2026-11-27T20:00:00.000Z'), entry('REFUNDED', '2026-11-28T10:00:00.000Z')],
  } as any;

  it('uses the REFUNDED entry for a refunded order, so a window on the COMPLETED time does not match', () => {
    const at = finishedAtOf(refunded);
    expect(at).toBe('2026-11-28T10:00:00.000Z');
    const inWindow = (from: string, to: string) => at >= from && at < to;
    expect(inWindow(FROM, TO)).toBe(true); // brackets REFUNDED
    expect(inWindow('2026-11-27T00:00:00.000Z', FROM)).toBe(false); // brackets COMPLETED only
  });

  it('takes the latest when several entries target the current state, and "" when none', () => {
    expect(finishedAtOf({ state: 'COMPLETED', history: [entry('COMPLETED', '2026-11-28T01:00:00.000Z'), entry('COMPLETED', '2026-11-28T05:00:00.000Z')] } as any)).toBe('2026-11-28T05:00:00.000Z');
    expect(finishedAtOf({ state: 'COMPLETED', history: [] } as any)).toBe('');
  });
});
