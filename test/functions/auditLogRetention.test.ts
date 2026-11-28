import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { HttpRequest } from '@azure/functions';

// Same harness as deliveryAddressRetention.test.ts: Functions runtime and identity faked; the env
// gate, handler, auth decision and result mapping are real. The sweep and the preview's Cosmos
// reads are stubbed (covered in test/application/audit).
const m = vi.hoisted(() => ({
  timers: {} as Record<string, any>,
  http: {} as Record<string, any>,
  principal: null as unknown,
}));
vi.mock('@azure/functions', () => ({
  app: {
    timer: (name: string, o: any) => { m.timers[name] = o; },
    http: (name: string, o: any) => { m.http[name] = o; },
  },
}));
vi.mock('../../src/infrastructure/auth/principal', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/infrastructure/auth/principal')>()),
  authenticate: vi.fn(async () => {
    if (!m.principal) throw new Error('Authentication required');
    return m.principal;
  }),
}));
vi.mock('../../src/infrastructure/cosmos/cosmosClient');
vi.mock('../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findAllShopsIncludingDeleted: vi.fn(async () => [{ id: 'shop-a' }]),
}));
vi.mock('../../src/infrastructure/cosmos/audit/CosmosAuditRepository', () => ({
  countAuditEntriesOlderThan: vi.fn(async () => 7),
}));
vi.mock('../../src/application/audit/retention/runAuditLogRetention', () => ({
  runAuditLogRetention: vi.fn(async () => ({ deleted: 2, examined: 2, failures: 0, retentionDays: 90, partitionsSwept: 2 })),
}));

const SUPERADMIN = { kind: 'entra', userId: 'admin-1', issuer: 'platform', roles: ['Platform.Owner'] };
const READONLY_OPERATOR = { kind: 'entra', userId: 'ro-1', issuer: 'platform', roles: ['Platform.ReadOnly'] };
const RESTAURANT_OWNER = { kind: 'entra', userId: 'owner-1', issuer: 'customer', roles: [] };

const req = (body: unknown = { now: '2026-07-01T00:00:00.000Z' }, url = 'http://x/api') =>
  ({
    params: {},
    query: new URL(url).searchParams,
    headers: new Headers(m.principal ? { authorization: 'Bearer x' } : {}),
    json: async () => body,
  }) as unknown as HttpRequest;

async function load(path: string) {
  vi.resetModules();
  m.http = {};
  m.timers = {};
  const mod = await import(path);
  const { runAuditLogRetention } = await import('../../src/application/audit/retention/runAuditLogRetention');
  return { mod, runAuditLogRetention };
}

const ORIGINAL = process.env.ENABLE_TEST_CLOCK_ROUTES;
beforeEach(() => {
  m.principal = null;
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ENABLE_TEST_CLOCK_ROUTES;
  else process.env.ENABLE_TEST_CLOCK_ROUTES = ORIGINAL;
  vi.restoreAllMocks();
});

describe('auditLogRetention timer', () => {
  it('runs daily at an otherwise unused slot with the real clock', async () => {
    const { runAuditLogRetention } = await load('../../src/functions/audit/auditLogRetentionTimer/index');
    expect(m.timers.auditLogRetention.schedule).toBe('0 15 4 * * *');
    await m.timers.auditLogRetention.handler();
    expect(runAuditLogRetention).toHaveBeenCalledWith({ now: expect.any(Date) });
  });
});

describe('GET platform/config/audit-log-retention-preview', () => {
  const url = (days: string) => `http://x/api/platform/config/audit-log-retention-preview?days=${days}`;

  it('is a GET at the specified route', async () => {
    await load('../../src/functions/systemConfig/previewAuditLogRetention/index');
    expect(m.http.previewAuditLogRetention.methods).toEqual(['GET']);
    expect(m.http.previewAuditLogRetention.route).toBe('platform/config/audit-log-retention-preview');
  });

  it('no token → 403 (existing convention for the platform gate)', async () => {
    await load('../../src/functions/systemConfig/previewAuditLogRetention/index');
    expect((await m.http.previewAuditLogRetention.handler(req({}, url('90')))).status).toBe(403);
  });

  it('customer-tenant owner → 403', async () => {
    await load('../../src/functions/systemConfig/previewAuditLogRetention/index');
    m.principal = RESTAURANT_OWNER;
    expect((await m.http.previewAuditLogRetention.handler(req({}, url('90')))).status).toBe(403);
  });

  it('read-only platform operator → 200 with the count', async () => {
    await load('../../src/functions/systemConfig/previewAuditLogRetention/index');
    m.principal = READONLY_OPERATOR;
    const res = await m.http.previewAuditLogRetention.handler(req({}, url('90')));
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.jsonBody ?? res.body)).toContain('"wouldDeleteCount":7');
  });
});

describe('PATCH platform/config auth', () => {
  it('read-only operator and unauthenticated callers cannot write the setting', async () => {
    await load('../../src/functions/systemConfig/updateSystemConfig/index');
    for (const principal of [null, READONLY_OPERATOR, RESTAURANT_OWNER]) {
      m.principal = principal;
      const res = await m.http.updateSystemConfig.handler(req({ auditLogRetentionDays: 90 }));
      expect(res.status).toBe(403);
    }
  });
});

describe('injected-clock audit-log retention route', () => {
  const route = '../../src/functions/audit/runAuditLogRetentionWithClock/index';

  it('is absent (bare 404) unless ENABLE_TEST_CLOCK_ROUTES is exactly "true"', async () => {
    for (const value of [undefined, '', 'false', 'TRUE', '1']) {
      if (value === undefined) delete process.env.ENABLE_TEST_CLOCK_ROUTES;
      else process.env.ENABLE_TEST_CLOCK_ROUTES = value;
      const { mod, runAuditLogRetention } = await load(route);
      expect(m.http.runAuditLogRetentionWithClock).toBeUndefined();
      m.principal = SUPERADMIN;
      expect(await mod.runAuditLogRetentionWithClockHandler(req())).toEqual({ status: 404 });
      expect(runAuditLogRetention).not.toHaveBeenCalled();
    }
  });

  describe('dev (ENABLE_TEST_CLOCK_ROUTES = "true")', () => {
    beforeEach(() => {
      process.env.ENABLE_TEST_CLOCK_ROUTES = 'true';
    });

    it('is registered as a POST under platform/test-clock', async () => {
      await load(route);
      expect(m.http.runAuditLogRetentionWithClock.methods).toEqual(['POST']);
      expect(m.http.runAuditLogRetentionWithClock.route).toBe('platform/test-clock/retention/audit-logs');
    });

    it('no token → 401', async () => {
      const { runAuditLogRetention } = await load(route);
      expect((await m.http.runAuditLogRetentionWithClock.handler(req())).status).toBe(401);
      expect(runAuditLogRetention).not.toHaveBeenCalled();
    });

    for (const [label, principal] of [['restaurant owner', RESTAURANT_OWNER], ['read-only operator', READONLY_OPERATOR]] as const) {
      it(`${label} → 403`, async () => {
        const { runAuditLogRetention } = await load(route);
        m.principal = principal;
        expect((await m.http.runAuditLogRetentionWithClock.handler(req())).status).toBe(403);
        expect(runAuditLogRetention).not.toHaveBeenCalled();
      });
    }

    it('superadmin → 200, runs with the supplied clock and partitions', async () => {
      const { runAuditLogRetention } = await load(route);
      m.principal = SUPERADMIN;
      const res = await m.http.runAuditLogRetentionWithClock.handler(
        req({ now: '2026-07-01T00:00:00.000Z', onlyPartitionKeys: ['shop-a'] }),
      );
      expect(res.status).toBe(200);
      expect(runAuditLogRetention).toHaveBeenCalledWith({
        now: new Date('2026-07-01T00:00:00.000Z'),
        onlyPartitionKeys: ['shop-a'],
      });
    });

    it('rejects a bad now or partition list with 400', async () => {
      const { runAuditLogRetention } = await load(route);
      m.principal = SUPERADMIN;
      for (const body of [{ now: 'nope' }, { now: '2026-07-01T00:00:00Z', onlyPartitionKeys: 'shop-a' }, { now: '2026-07-01T00:00:00Z', onlyPartitionKeys: [''] }]) {
        expect((await m.http.runAuditLogRetentionWithClock.handler(req(body))).status).toBe(400);
      }
      expect(runAuditLogRetention).not.toHaveBeenCalled();
    });
  });
});
