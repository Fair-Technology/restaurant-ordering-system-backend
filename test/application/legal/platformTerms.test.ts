import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({
  verifySuperAdminToken: vi.fn(async () => 'admin-1'),
  requirePlatformPrincipal: vi.fn(async () => ({ userId: 'admin-1', name: undefined, email: undefined })),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository', () => ({
  getPlatformTerms: vi.fn(),
  savePlatformTerms: vi.fn(async (d: any) => d),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', async () => {
  const { COMPLETE_IDENTITY } = await import('../../fixtures/legal');
  return { getPlatformLegalIdentity: vi.fn(async () => COMPLETE_IDENTITY) };
});
vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
  toAuditActor: (a: any) => ({ actorType: a.actorType, actorId: a.actorId }),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
  updateShop: vi.fn(async (s: any) => s),
}));
vi.mock('../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository', () => ({
  findPlatformOperatorById: vi.fn(async () => null),
  upsertPlatformOperator: vi.fn(async () => undefined),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(), diffFields: vi.fn(() => []) }));

import { verifySuperAdminToken, requirePlatformPrincipal } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { getPlatformTerms, savePlatformTerms } from '../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { findPlatformOperatorById, upsertPlatformOperator } from '../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { findShopById, updateShop } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { DEFAULT_PLATFORM_TERMS } from '../../../src/domain/legal/platformTerms';
import { executeGetPlatformTermsAdmin } from '../../../src/application/legal/getPlatformTermsAdmin/executeGetPlatformTermsAdmin';
import { executeSavePlatformTermsDraft } from '../../../src/application/legal/savePlatformTermsDraft/executeSavePlatformTermsDraft';
import { executePublishPlatformTerms } from '../../../src/application/legal/publishPlatformTerms/executePublishPlatformTerms';
import { executeGetPlatformTermsDocument } from '../../../src/application/legal/getPlatformTermsDocument/executeGetPlatformTermsDocument';
import { executeAcceptPlatformTerms } from '../../../src/application/legal/acceptPlatformTerms/executeAcceptPlatformTerms';
import { ACCEPTED_TERMS, PUBLISHED_TERMS, PUBLISHED_VERSION } from '../../fixtures/legal';

const LONG_DE = 'D'.repeat(60);
const empty = () => structuredClone(DEFAULT_PLATFORM_TERMS);

beforeEach(() => {
  vi.clearAllMocks();
  (verifySuperAdminToken as any).mockResolvedValue('admin-1');
  (requirePlatformPrincipal as any).mockResolvedValue({ userId: 'admin-1', name: undefined, email: undefined });
  (getPlatformTerms as any).mockImplementation(async () => empty());
  (savePlatformTerms as any).mockImplementation(async (d: any) => d);
  (findPlatformOperatorById as any).mockImplementation(async () => null);
});

describe('executeGetPlatformTermsAdmin', () => {
  it('refuses non-superadmins', async () => {
    (verifySuperAdminToken as any).mockResolvedValueOnce(null);
    expect(await executeGetPlatformTermsAdmin({} as any)).toEqual({
      ok: false,
      code: 'FORBIDDEN',
      error: 'Superadmin access required',
    });
  });

  it('returns draft, current and history', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...PUBLISHED_TERMS, draft: { de: 'next', en: '' } });
    const r: any = await executeGetPlatformTermsAdmin({} as any);
    expect(r.ok).toBe(true);
    expect(r.data.draft).toEqual({ de: 'next', en: '' });
    expect(r.data.current.version).toBe(PUBLISHED_VERSION.version);
    expect(r.data.history).toHaveLength(1);
    expect(r.data).not.toHaveProperty('id');
  });

  it('publishedByLabel: operator name', async () => {
    (findPlatformOperatorById as any).mockResolvedValueOnce({ id: 'admin-1', name: 'Ada Admin', email: 'ada@x.io' });
    (getPlatformTerms as any).mockResolvedValueOnce(structuredClone(PUBLISHED_TERMS));
    const r: any = await executeGetPlatformTermsAdmin({} as any);
    expect(r.data.current.publishedByLabel).toBe('Ada Admin');
    expect(r.data.current.publishedBy).toBe('admin-1');
  });

  it('publishedByLabel: falls back to email when there is no name', async () => {
    (findPlatformOperatorById as any).mockResolvedValueOnce({ id: 'admin-1', name: '', email: 'ada@x.io' });
    (getPlatformTerms as any).mockResolvedValueOnce(structuredClone(PUBLISHED_TERMS));
    const r: any = await executeGetPlatformTermsAdmin({} as any);
    expect(r.data.current.publishedByLabel).toBe('ada@x.io');
  });

  it('publishedByLabel: unresolved operator -> "Platform operator"', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce(structuredClone(PUBLISHED_TERMS));
    const r: any = await executeGetPlatformTermsAdmin({} as any);
    expect(r.data.current.publishedByLabel).toBe('Platform operator');
    expect(r.data.history[0].publishedByLabel).toBe('Platform operator');
  });

  it('versionLabel: ordinals follow publish order and one read per unique operator', async () => {
    const v2 = { ...PUBLISHED_VERSION, version: 'terms-v2' };
    const v3 = { ...PUBLISHED_VERSION, version: 'terms-v3', publishedBy: 'admin-2' };
    (getPlatformTerms as any).mockResolvedValueOnce({ ...PUBLISHED_TERMS, current: v3, history: [PUBLISHED_VERSION, v2, v3] });
    const r: any = await executeGetPlatformTermsAdmin({} as any);
    expect(r.data.history.map((h: any) => h.versionLabel)).toEqual(['Version 1', 'Version 2', 'Version 3']);
    expect(r.data.current.versionLabel).toBe('Version 3');
    expect(findPlatformOperatorById).toHaveBeenCalledTimes(2);
  });
});

describe('executeSavePlatformTermsDraft', () => {
  it('refuses non-superadmins without saving', async () => {
    (verifySuperAdminToken as any).mockResolvedValueOnce(null);
    const r = await executeSavePlatformTermsDraft({ body: { de: 'x' } }, {} as any);
    expect(r).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(savePlatformTerms).not.toHaveBeenCalled();
  });

  it('rejects an invalid body', async () => {
    const r = await executeSavePlatformTermsDraft({ body: { de: 3 } }, {} as any);
    expect(r).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(savePlatformTerms).not.toHaveBeenCalled();
  });

  it('saves a short draft without touching current/history, and audits', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce(structuredClone(PUBLISHED_TERMS));
    const r: any = await executeSavePlatformTermsDraft(
      { body: { de: ' kurz ' }, now: new Date('2026-11-05T10:00:00Z') },
      {} as any,
    );
    expect(r.ok).toBe(true);
    const saved = (savePlatformTerms as any).mock.calls[0][0];
    expect(saved.draft).toEqual({ de: 'kurz', en: '' });
    expect(saved.updatedAt).toBe('2026-11-05T10:00:00.000Z');
    expect(saved.updatedBy).toBe('admin-1');
    expect(saved.current).toEqual(PUBLISHED_TERMS.current);
    expect(saved.history).toEqual(PUBLISHED_TERMS.history);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: 'admin-1',
        action: 'platform_terms.draft_save',
        entityType: 'platform_terms',
        entityId: 'platform_terms',
        entityName: 'Platform terms and conditions',
      }),
    );
  });

  it('an empty draft stays unpublished — nothing changes for restaurants', async () => {
    const r: any = await executeSavePlatformTermsDraft({ body: { de: '' } }, {} as any);
    expect(r.ok).toBe(true);
    expect(r.data.current).toBeNull();
    expect(r.data.history).toEqual([]);
  });
});

describe('executePublishPlatformTerms', () => {
  it('refuses non-superadmins', async () => {
    (requirePlatformPrincipal as any).mockResolvedValueOnce(null);
    expect(await executePublishPlatformTerms({}, {} as any)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(savePlatformTerms).not.toHaveBeenCalled();
  });

  it('does not cache anything when the caller is not a superadmin', async () => {
    (requirePlatformPrincipal as any).mockResolvedValueOnce(null);
    await executePublishPlatformTerms({}, {} as any);
    expect(upsertPlatformOperator).not.toHaveBeenCalled();
  });

  it("caches the publisher's display identity (name ?? email ?? id) after a successful publish", async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...empty(), draft: { de: LONG_DE, en: '' } });
    (requirePlatformPrincipal as any).mockResolvedValueOnce({ userId: 'admin-1', name: 'Ada Admin', email: 'ada@x.io' });
    const r: any = await executePublishPlatformTerms({}, {} as any);
    expect(r.ok).toBe(true);
    expect(upsertPlatformOperator).toHaveBeenCalledWith('admin-1', 'Ada Admin', 'ada@x.io');
  });

  it('falls back to email, then to the id, when the principal has no name', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...empty(), draft: { de: LONG_DE, en: '' } });
    (requirePlatformPrincipal as any).mockResolvedValueOnce({ userId: 'admin-1', name: undefined, email: 'ada@x.io' });
    await executePublishPlatformTerms({}, {} as any);
    expect(upsertPlatformOperator).toHaveBeenLastCalledWith('admin-1', 'ada@x.io', 'ada@x.io');

    (getPlatformTerms as any).mockResolvedValueOnce({ ...empty(), draft: { de: LONG_DE, en: '' } });
    (requirePlatformPrincipal as any).mockResolvedValueOnce({ userId: 'admin-1', name: undefined, email: undefined });
    await executePublishPlatformTerms({}, {} as any);
    expect(upsertPlatformOperator).toHaveBeenLastCalledWith('admin-1', 'admin-1', undefined);
  });

  it('a failed operator-cache upsert does not fail the publish', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...empty(), draft: { de: LONG_DE, en: '' } });
    (upsertPlatformOperator as any).mockRejectedValueOnce(new Error('boom'));
    const r: any = await executePublishPlatformTerms({}, {} as any);
    expect(r.ok).toBe(true);
    const saved = (savePlatformTerms as any).mock.calls[0][0];
    expect(saved.current.text.de).toBe(LONG_DE);
  });

  it('refuses when the German draft is under 50 characters, even with a long English one', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...empty(), draft: { de: 'zu kurz', en: 'E'.repeat(500) } });
    const r = await executePublishPlatformTerms({}, {} as any);
    expect(r).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'German text must be at least 50 characters before publishing',
    });
    expect(savePlatformTerms).not.toHaveBeenCalled();
  });

  it('publishes with empty English, creating the first immutable version', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...empty(), draft: { de: LONG_DE, en: '' } });
    const r: any = await executePublishPlatformTerms({ now: new Date('2026-11-06T08:00:00Z') }, {} as any);
    expect(r.ok).toBe(true);
    const saved = (savePlatformTerms as any).mock.calls[0][0];
    expect(saved.current.version).toMatch(/^[0-9a-f-]{36}$/);
    expect(saved.current).toMatchObject({
      text: { de: LONG_DE, en: '' },
      publishedAt: '2026-11-06T08:00:00.000Z',
      publishedBy: 'admin-1',
    });
    expect(saved.history).toEqual([saved.current]);
    expect(r.data.current.version).toBe(saved.current.version);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'platform_terms.publish',
        shopId: 'platform',
        changes: [{ field: 'currentVersion', from: null, to: saved.current.version }],
      }),
    );
  });

  it('a second publish appends a new version and keeps the old one unchanged', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...structuredClone(PUBLISHED_TERMS), draft: { de: LONG_DE + 'v2', en: 'en' } });
    await executePublishPlatformTerms({}, {} as any);
    const saved = (savePlatformTerms as any).mock.calls[0][0];
    expect(saved.history).toHaveLength(2);
    expect(saved.history[0]).toEqual(PUBLISHED_VERSION);
    expect(saved.current).toBe(saved.history[1]);
    expect(saved.current.version).not.toBe(PUBLISHED_VERSION.version);
    expect(saved.current.text.de).toBe(LONG_DE + 'v2');
  });

  it('the published snapshot is independent of later draft edits', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...empty(), draft: { de: LONG_DE, en: '' } });
    await executePublishPlatformTerms({}, {} as any);
    const saved = (savePlatformTerms as any).mock.calls[0][0];
    expect(saved.current.text).not.toBe(saved.draft);
  });
});

describe('executeGetPlatformTermsDocument', () => {
  it('returns null with ok when nothing is published', async () => {
    expect(await executeGetPlatformTermsDocument({})).toEqual({ ok: true, data: null });
  });

  it('returns the current version, or a specific one from history', async () => {
    const v2 = { ...PUBLISHED_VERSION, version: 'terms-v2' };
    (getPlatformTerms as any).mockImplementation(async () => ({ ...PUBLISHED_TERMS, current: v2, history: [PUBLISHED_VERSION, v2] }));
    expect(await executeGetPlatformTermsDocument({ version: null })).toMatchObject({ ok: true, data: { version: 'terms-v2' } });
    expect(await executeGetPlatformTermsDocument({ version: 'terms-v1' })).toMatchObject({ ok: true, data: { version: 'terms-v1' } });
  });

  it('labels the right ordinal for current and for an old version', async () => {
    (findPlatformOperatorById as any).mockResolvedValue({ id: 'admin-1', name: 'Ada Admin' });
    const v2 = { ...PUBLISHED_VERSION, version: 'terms-v2' };
    (getPlatformTerms as any).mockImplementation(async () => ({ ...PUBLISHED_TERMS, current: v2, history: [PUBLISHED_VERSION, v2] }));
    expect(await executeGetPlatformTermsDocument({})).toMatchObject({
      data: { version: 'terms-v2', versionLabel: 'Version 2', publishedByLabel: 'Ada Admin' },
    });
    expect(await executeGetPlatformTermsDocument({ version: 'terms-v1' })).toMatchObject({
      data: { version: 'terms-v1', versionLabel: 'Version 1', publishedByLabel: 'Ada Admin' },
    });
  });

  it('NOT_FOUND for an unknown version', async () => {
    expect(await executeGetPlatformTermsDocument({ version: 'nope' })).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('never leaks the draft', async () => {
    (getPlatformTerms as any).mockResolvedValueOnce({ ...PUBLISHED_TERMS, draft: { de: 'SECRET DRAFT', en: '' } });
    expect(JSON.stringify(await executeGetPlatformTermsDocument({}))).not.toContain('SECRET DRAFT');
  });
});

describe('executeAcceptPlatformTerms', () => {
  const CHANGED = 'The platform terms and conditions have changed — reload and accept the current version';
  beforeEach(() => {
    (authorizeShopAction as any).mockResolvedValue({
      ok: true,
      actor: { actorType: 'owner', actorId: 'u1', role: 'owner' },
      permissions: [],
    });
    (findShopById as any).mockResolvedValue({ id: 'shop-1', name: 'Pizzeria', isDeleted: false, members: [] });
    (getPlatformTerms as any).mockImplementation(async () => structuredClone(PUBLISHED_TERMS));
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('refuses a non-owner', async () => {
    (authorizeShopAction as any).mockResolvedValue({
      ok: true,
      actor: { actorType: 'staff', actorId: 's1', role: 'manager' },
      permissions: ['manage_shop'],
    });
    const r = await executeAcceptPlatformTerms({ shopId: 'shop-1', version: PUBLISHED_VERSION.version }, {} as any);
    expect(r).toEqual({ ok: false, code: 'FORBIDDEN', error: 'Only the restaurant owner can do this' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('refuses an unknown shop', async () => {
    (findShopById as any).mockResolvedValue(null);
    expect(await executeAcceptPlatformTerms({ shopId: 'x', version: 'v' }, {} as any)).toMatchObject({ code: 'NOT_FOUND' });
  });

  it('refuses a stale version', async () => {
    const r = await executeAcceptPlatformTerms({ shopId: 'shop-1', version: 'old' }, {} as any);
    expect(r).toEqual({ ok: false, code: 'INVALID_INPUT', error: CHANGED });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('refuses any version while nothing is published', async () => {
    (getPlatformTerms as any).mockImplementation(async () => empty());
    const r = await executeAcceptPlatformTerms({ shopId: 'shop-1', version: 'anything' }, {} as any);
    expect(r).toEqual({ ok: false, code: 'INVALID_INPUT', error: CHANGED });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('records acceptance, appends to history, audits, and reports it in the DTO', async () => {
    const older = { ...ACCEPTED_TERMS, version: 'older' };
    (findShopById as any).mockResolvedValue({
      id: 'shop-1', name: 'Pizzeria', isDeleted: false, members: [],
      platformTermsAcceptance: older, platformTermsAcceptanceHistory: [older],
    });
    const r: any = await executeAcceptPlatformTerms(
      { shopId: 'shop-1', version: PUBLISHED_VERSION.version, now: new Date('2026-11-07T09:00:00Z') },
      {} as any,
    );
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.platformTermsAcceptance).toEqual({
      version: PUBLISHED_VERSION.version,
      acceptedAt: '2026-11-07T09:00:00.000Z',
      acceptedByUserId: 'u1',
      shopNameAtAcceptance: 'Pizzeria',
    });
    expect(saved.platformTermsAcceptanceHistory).toEqual([older, saved.platformTermsAcceptance]);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'shop.platform_terms_accept',
        shopId: 'shop-1',
        changes: [{ field: 'platformTermsVersion', from: 'older', to: PUBLISHED_VERSION.version }],
      }),
    );
    expect(r.ok).toBe(true);
    expect(r.data.platformTerms).toEqual({
      currentVersion: PUBLISHED_VERSION.version,
      currentVersionLabel: 'Version 1',
      accepted: saved.platformTermsAcceptance,
      needsAcceptance: false,
      appliesFrom: null,
      blocking: false,
    });
    expect(r.data.completeness.platformTermsAccepted).toBe(true);
  });
});
