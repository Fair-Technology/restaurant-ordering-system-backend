import { describe, it, expect, vi, beforeEach } from 'vitest';

// In-memory stand-in for audit_logs_v2 (partition key /shopId). Only the Cosmos edges are faked;
// runAuditLogRetention, the repository helpers and the domain cutoff are the real code.
const db = vi.hoisted(() => ({
  rows: new Map<string, { id: string; shopId: string; timestamp: string }>(), // key `${pk}/${id}`
  failDelete: new Map<string, number>(), // `${pk}/${id}` -> status code
  deleteCalls: [] as string[],
  queries: [] as Array<{ query: string; pk: string; cutoff: string }>,
  config: { auditLogRetentionDays: 1825 } as { auditLogRetentionDays: number },
  shops: [] as Array<{ id: string }>,
}));

vi.mock('../../../src/infrastructure/cosmos/cosmosClient', () => ({
  auditLogsContainer: {
    items: {
      query: (spec: any, opts: { partitionKey: string }) => ({
        fetchAll: async () => {
          const cutoff = spec.parameters.find((p: any) => p.name === '@cutoff').value;
          db.queries.push({ query: spec.query, pk: opts.partitionKey, cutoff });
          const hits = [...db.rows.values()].filter((r) => r.shopId === opts.partitionKey && r.timestamp < cutoff);
          return { resources: spec.query.includes('COUNT') ? [hits.length] : hits.map((r) => r.id) };
        },
      }),
    },
    item: (id: string, pk: string) => ({
      delete: async () => {
        const key = `${pk}/${id}`;
        db.deleteCalls.push(key);
        const code = db.failDelete.get(key);
        if (code) throw Object.assign(new Error('boom'), { code });
        if (!db.rows.delete(key)) throw Object.assign(new Error('nf'), { code: 404 });
      },
    }),
  },
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosSystemConfigRepository', () => ({
  getSystemConfig: vi.fn(async () => ({ ...db.config })),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findAllShopsIncludingDeleted: vi.fn(async () => db.shops),
}));
// Any order/invoice repository call in the sweep would hit these and fail the test.
const orderInvoice = vi.hoisted(() => ({ called: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/order/CosmosOrderRepository', () => new Proxy({}, { get: () => orderInvoice.called }));
vi.mock('../../../src/infrastructure/cosmos/invoice/CosmosInvoiceRepository', () => new Proxy({}, { get: () => orderInvoice.called }));

import { runAuditLogRetention } from '../../../src/application/audit/retention/runAuditLogRetention';
import { executePreviewAuditLogRetention } from '../../../src/application/systemConfig/previewAuditLogRetention/executePreviewAuditLogRetention';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-11-28T12:00:00.000Z');
const ago = (days: number, extraMs = 0) => new Date(NOW.getTime() - days * DAY - extraMs).toISOString();
const seed = (pk: string, id: string, timestamp: string) => db.rows.set(`${pk}/${id}`, { id, shopId: pk, timestamp });
const has = (pk: string, id: string) => db.rows.has(`${pk}/${id}`);

beforeEach(() => {
  db.rows.clear();
  db.failDelete.clear();
  db.deleteCalls.length = 0;
  db.queries.length = 0;
  db.config = { auditLogRetentionDays: 1825 };
  db.shops = [{ id: 'shop-a' }, { id: 'shop-b' }];
  orderInvoice.called.mockClear();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

describe('runAuditLogRetention', () => {
  it.each([90, 365])('boundary at %i days: exactly at the cutoff survives, one day older is deleted', async (days) => {
    db.config.auditLogRetentionDays = days;
    seed('shop-a', 'at-cutoff', ago(days));
    seed('shop-a', 'day-before', ago(days - 1));
    seed('shop-a', 'one-day-older', ago(days + 1));
    seed('shop-a', 'just-older', ago(days, 1));

    const r = await runAuditLogRetention({ now: NOW });
    expect(has('shop-a', 'at-cutoff')).toBe(true);
    expect(has('shop-a', 'day-before')).toBe(true);
    expect(has('shop-a', 'one-day-older')).toBe(false);
    expect(has('shop-a', 'just-older')).toBe(false);
    expect(r).toMatchObject({ deleted: 2, examined: 2, failures: 0, retentionDays: days });

    // One day later the boundary row is strictly older and goes; yesterday's "day-before" is now AT the cutoff and stays.
    const next = await runAuditLogRetention({ now: new Date(NOW.getTime() + DAY) });
    expect(next).toMatchObject({ deleted: 1, examined: 1 });
    expect(has('shop-a', 'at-cutoff')).toBe(false);
    expect(has('shop-a', 'day-before')).toBe(true);
  });

  it('sweeps every shop partition and the platform partition, each query scoped to its partition', async () => {
    db.config.auditLogRetentionDays = 90;
    seed('shop-a', 'a-old', ago(200));
    seed('shop-b', 'b-old', ago(200));
    seed('platform', 'p-old', ago(200));
    seed('platform', 'p-new', ago(10));
    const r = await runAuditLogRetention({ now: NOW });
    expect(r).toMatchObject({ deleted: 3, examined: 3, failures: 0, partitionsSwept: 3 });
    expect([...db.rows.keys()]).toEqual(['platform/p-new']);
    expect(db.queries.map((q) => q.pk).sort()).toEqual(['platform', 'shop-a', 'shop-b']);
  });

  it('onlyPartitionKeys restricts the sweep', async () => {
    db.config.auditLogRetentionDays = 90;
    seed('shop-a', 'a-old', ago(200));
    seed('shop-b', 'b-old', ago(200));
    const r = await runAuditLogRetention({ now: NOW, onlyPartitionKeys: ['shop-a'] });
    expect(r.deleted).toBe(1);
    expect(has('shop-b', 'b-old')).toBe(true);
  });

  it('unlimited deletes nothing and issues no query or delete call', async () => {
    db.config.auditLogRetentionDays = -1;
    seed('shop-a', 'ancient', ago(10000));
    const r = await runAuditLogRetention({ now: NOW });
    expect(r).toEqual({ deleted: 0, examined: 0, failures: 0, retentionDays: 'unlimited', partitionsSwept: 0 });
    expect(db.deleteCalls).toEqual([]);
    expect(db.queries).toEqual([]);
    expect(has('shop-a', 'ancient')).toBe(true);
  });

  it('a failing delete does not stop the rest, is counted, and is retried next run', async () => {
    db.config.auditLogRetentionDays = 90;
    seed('shop-a', 'a1', ago(200));
    seed('shop-a', 'a2', ago(200));
    seed('shop-a', 'a3', ago(200));
    seed('shop-b', 'b1', ago(200));
    db.failDelete.set('shop-a/a2', 500);

    const r = await runAuditLogRetention({ now: NOW });
    expect(r).toMatchObject({ deleted: 3, examined: 4, failures: 1 });
    expect(has('shop-a', 'a2')).toBe(true);
    expect(has('shop-a', 'a3')).toBe(false);
    expect(has('shop-b', 'b1')).toBe(false);
    expect(console.error).toHaveBeenCalledWith(
      '[retention] action=auditLog.delete.failed shopId=shop-a id=a2',
      expect.anything(),
    );

    db.failDelete.clear();
    expect(await runAuditLogRetention({ now: NOW })).toMatchObject({ deleted: 1, examined: 1, failures: 0 });
    expect(has('shop-a', 'a2')).toBe(false);
  });

  it('never deletes a row that is not strictly older than the cutoff, even when other deletes fail', async () => {
    db.config.auditLogRetentionDays = 90;
    seed('shop-a', 'old', ago(200));
    seed('shop-a', 'fresh', ago(5));
    db.failDelete.set('shop-a/old', 503);
    await runAuditLogRetention({ now: NOW });
    expect(db.deleteCalls).toEqual(['shop-a/old']);
    expect(has('shop-a', 'fresh')).toBe(true);
  });

  it('a 404 on delete (already gone) is not a failure and not counted as deleted', async () => {
    db.config.auditLogRetentionDays = 90;
    seed('shop-a', 'gone', ago(200));
    db.failDelete.set('shop-a/gone', 404);
    const r = await runAuditLogRetention({ now: NOW });
    expect(r).toMatchObject({ deleted: 0, examined: 1, failures: 0 });
  });

  it('never touches the order or invoice repositories', async () => {
    seed('shop-a', 'a-old', ago(2000));
    await runAuditLogRetention({ now: NOW });
    expect(orderInvoice.called).not.toHaveBeenCalled();
  });

  it('logs one summary line per run', async () => {
    seed('shop-a', 'a-old', ago(2000));
    await runAuditLogRetention({ now: NOW });
    expect(console.log).toHaveBeenCalledWith(
      '[retention] action=auditLog.sweep retentionDays=1825 partitions=3 deleted=1 examined=1 failures=0',
    );
  });
});
