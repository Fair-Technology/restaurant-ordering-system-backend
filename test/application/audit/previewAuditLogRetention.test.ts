import { describe, it, expect, vi, beforeEach } from 'vitest';

const m = vi.hoisted(() => ({
  admin: 'admin-1' as string | null,
  counts: {} as Record<string, number>, // pk -> rows older than any finite cutoff we ask for
  queries: [] as Array<{ pk: string; cutoff: string }>,
}));
vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({
  requirePlatform: vi.fn(async () => m.admin),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findAllShopsIncludingDeleted: vi.fn(async () => [{ id: 'shop-a' }, { id: 'shop-b', isDeleted: true }]),
}));
vi.mock('../../../src/infrastructure/cosmos/cosmosClient', () => ({
  auditLogsContainer: {
    items: {
      query: (spec: any, opts: { partitionKey: string }) => ({
        fetchAll: async () => {
          const cutoff = spec.parameters[0].value;
          m.queries.push({ pk: opts.partitionKey, cutoff });
          expect(spec.query).toBe('SELECT VALUE COUNT(1) FROM c WHERE c.timestamp < @cutoff');
          return { resources: [m.counts[opts.partitionKey] ?? 0] };
        },
      }),
    },
  },
}));

import { requirePlatform } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { executePreviewAuditLogRetention } from '../../../src/application/systemConfig/previewAuditLogRetention/executePreviewAuditLogRetention';

const NOW = new Date('2026-11-28T12:00:00.000Z');
const req = {} as any;

beforeEach(() => {
  m.admin = 'admin-1';
  m.counts = {};
  m.queries.length = 0;
  vi.clearAllMocks();
});

describe('executePreviewAuditLogRetention', () => {
  it('unlimited returns 0 without querying anything', async () => {
    m.counts = { 'shop-a': 5 };
    for (const v of ['unlimited', '-1']) {
      expect(await executePreviewAuditLogRetention(v, req, NOW)).toEqual({ ok: true, data: { wouldDeleteCount: 0 } });
    }
    expect(m.queries).toEqual([]);
  });

  it('sums across every shop (deleted included) and the platform partition, each partition-scoped', async () => {
    m.counts = { 'shop-a': 3, 'shop-b': 4, platform: 5 };
    const res = await executePreviewAuditLogRetention('90', req, NOW);
    expect(res).toEqual({ ok: true, data: { wouldDeleteCount: 12 } });
    expect(m.queries.map((q) => q.pk).sort()).toEqual(['platform', 'shop-a', 'shop-b']);
    expect(m.queries.every((q) => q.cutoff === '2026-08-30T12:00:00.000Z')).toBe(true);
  });

  it.each(['', 'abc', '89', '0', '1', '-5', '90.5', '1e3', undefined, null])('rejects %j', async (v) => {
    expect(await executePreviewAuditLogRetention(v as any, req, NOW)).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(m.queries).toEqual([]);
  });

  it('requires platform read access', async () => {
    m.admin = null;
    expect(await executePreviewAuditLogRetention('90', req, NOW)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(requirePlatform).toHaveBeenCalledWith(req, 'read');
    expect(m.queries).toEqual([]);
  });
});
