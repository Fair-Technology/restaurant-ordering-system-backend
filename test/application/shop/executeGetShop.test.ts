import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosCoverImageLibraryRepository', () => ({ getDefaultCoverLibraryImage: vi.fn(async () => null) }));
vi.mock('../../../src/infrastructure/cosmos/user/CosmosUserRepository', () => ({ findUserById: vi.fn() }));
vi.mock('../../../src/infrastructure/auth/principal', () => ({ authenticate: vi.fn() }));
vi.mock('../../../src/application/_shared/shopAccess', () => ({
  realDeps: {},
  resolveShopAccess: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosSystemConfigRepository', () => ({
  getSystemConfig: vi.fn(),
}));

vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', () => ({ getPlatformLegalIdentity: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository', () => ({ getPlatformTerms: vi.fn() }));

import { executeGetShop } from '../../../src/application/shop/getShop/executeGetShop';
import { findShopById } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { getDefaultCoverLibraryImage } from '../../../src/infrastructure/cosmos/system/CosmosCoverImageLibraryRepository';
import { findUserById } from '../../../src/infrastructure/cosmos/user/CosmosUserRepository';
import { authenticate } from '../../../src/infrastructure/auth/principal';
import { resolveShopAccess } from '../../../src/application/_shared/shopAccess';
import { getSystemConfig } from '../../../src/infrastructure/cosmos/system/CosmosSystemConfigRepository';
import { getPlatformLegalIdentity } from '../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { CARD_SHOP } from '../../fixtures/orders';
import { COMPLETE_IDENTITY, PUBLISHED_TERMS } from '../../fixtures/legal';

const http = {} as any;

describe('executeGetShop scheduleHorizonDays', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authenticate as any).mockResolvedValue({ kind: 'staff', shopId: CARD_SHOP.id });
    (findShopById as any).mockResolvedValue(CARD_SHOP);
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role: 'owner' }, permissions: [] });
  });

  it('returns the platform scheduleHorizonDays', async () => {
    (getSystemConfig as any).mockResolvedValue({ id: 'global', scheduleHorizonDays: 6 });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.scheduleHorizonDays).toBe(6);
  });

  it('falls back to the default (4) when the setting is unset', async () => {
    (getSystemConfig as any).mockResolvedValue({ id: 'global' });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok && result.data.scheduleHorizonDays).toBe(4);
  });

  it('still returns the shop when the config cannot be read', async () => {
    (getSystemConfig as any).mockRejectedValue(new Error('cosmos down'));
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok && result.data.scheduleHorizonDays).toBe(4);
  });
});

describe('executeGetShop addressLocked', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authenticate as any).mockResolvedValue({ kind: 'staff', shopId: CARD_SHOP.id });
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role: 'owner' }, permissions: [] });
    (getSystemConfig as any).mockResolvedValue({ id: 'global' });
  });

  it('is true for a complete address and false for an incomplete one', async () => {
    const full = { street: 'A 1', city: 'B', state: 'Bayern', postcode: '1', country: 'Germany' };
    (findShopById as any).mockResolvedValue({ ...CARD_SHOP, countryCode: 'DE', address: full });
    const locked = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(locked.ok && locked.data.addressLocked).toBe(true);

    (findShopById as any).mockResolvedValue({ ...CARD_SHOP, countryCode: 'DE', address: { city: 'B' } });
    const open = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(open.ok && open.data.addressLocked).toBe(false);
  });
});

describe('executeGetShop platform default banner (admin preview)', () => {
  const LIB = { id: 'lib1', name: 'Default', imageUrl: 'https://cdn/def.jpg', cardImageUrl: 'https://cdn/def-card.jpg', createdAt: 'x', order: 0 };
  const run = async (branding: any) => {
    (findShopById as any).mockResolvedValue({ ...CARD_SHOP, branding });
    const r: any = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    return r.data.branding;
  };
  beforeEach(() => {
    vi.clearAllMocks();
    (authenticate as any).mockResolvedValue({ kind: 'staff', shopId: CARD_SHOP.id });
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role: 'owner' }, permissions: [] });
    (getSystemConfig as any).mockResolvedValue({ id: 'global' });
    (getDefaultCoverLibraryImage as any).mockResolvedValue(LIB);
  });

  it('shows the default even while the banner switch is off', async () => {
    expect(await run({ logoUrl: null, accentColor: null, heroImageUrl: null, showHero: false })).toMatchObject({
      heroImageUrl: null, defaultHeroImageUrl: LIB.imageUrl, defaultHeroCardImageUrl: LIB.cardImageUrl,
    });
  });
  it('a shop with its own cover gets no default fields, whatever showHero says', async () => {
    for (const showHero of [true, false]) {
      expect(await run({ logoUrl: null, accentColor: null, heroImageUrl: 'https://own/h.jpg', showHero })).toMatchObject({
        defaultHeroImageUrl: null, defaultHeroCardImageUrl: null,
      });
    }
  });
  it('no platform default: both null', async () => {
    (getDefaultCoverLibraryImage as any).mockResolvedValue(null);
    expect(await run({ logoUrl: null, accentColor: null, heroImageUrl: null })).toMatchObject({ defaultHeroImageUrl: null, defaultHeroCardImageUrl: null });
  });
});

describe('executeGetShop logoIncludesName', () => {
  const run = async (branding: any) => {
    (findShopById as any).mockResolvedValue({ ...CARD_SHOP, branding });
    const r: any = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    return r.data.branding;
  };
  beforeEach(() => {
    vi.clearAllMocks();
    (authenticate as any).mockResolvedValue({ kind: 'staff', shopId: CARD_SHOP.id });
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role: 'owner' }, permissions: [] });
    (getSystemConfig as any).mockResolvedValue({ id: 'global' });
    (getDefaultCoverLibraryImage as any).mockResolvedValue(null);
  });
  it('returns the stored value, even with no logo', async () => {
    expect(await run({ logoUrl: null, accentColor: null, heroImageUrl: null, logoIncludesName: true })).toMatchObject({ logoIncludesName: true });
  });
  it('absent on a stored branding object stays absent (reads as false)', async () => {
    expect((await run({ logoUrl: null, accentColor: null, heroImageUrl: null })).logoIncludesName).not.toBe(true);
  });
});

describe('executeGetShop legalSummary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authenticate as any).mockResolvedValue({ kind: 'staff', shopId: CARD_SHOP.id });
    (findShopById as any).mockResolvedValue(CARD_SHOP);
    (getSystemConfig as any).mockResolvedValue({ id: 'global' });
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
  });

  it('is present for a superadmin / platform operator caller', async () => {
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'superadmin' }, permissions: [] });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.legalSummary).toMatchObject({ hasOpenItems: true }); // overdue depends on the wall clock (takedown grace to 2026-12-31)
    expect(result.data.legalSummary?.platformTerms.currentVersion).toBe('terms-v1');
  });

  it('is absent for an owner or staff caller (they get the minimal legalWarning instead)', async () => {
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role: 'owner' }, permissions: [] });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.legalSummary).toBeUndefined();
    expect('legalSummary' in result.data).toBe(false);
  });
});

describe('executeGetShop legalWarning', () => {
  const http = {} as any;
  beforeEach(() => {
    vi.clearAllMocks();
    (authenticate as any).mockResolvedValue({ kind: 'staff', shopId: CARD_SHOP.id });
    (findShopById as any).mockResolvedValue(CARD_SHOP);
    (getSystemConfig as any).mockResolvedValue({ id: 'global' });
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
  });

  it.each(['owner', 'manager', 'staff'])('reaches a %s caller, with names, dates and the blocking flag only', async (role) => {
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role }, permissions: [] });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.legalWarning?.offlineReason).toBeNull();
    for (const item of result.data.legalWarning!.items) {
      expect(Object.keys(item).sort()).toEqual(['appliesFrom', 'blocking', 'document', 'name']);
    }
    expect(result.data.legalWarning!.items.map((i) => i.document)).toContain('platform_terms');
  });

  it('shows the offline reason once the shop was taken down for overdue documents', async () => {
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role: 'staff' }, permissions: [] });
    (findShopById as any).mockResolvedValue({ ...CARD_SHOP, isPaused: true, offlineLegalOverdue: true });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    if (!result.ok) throw new Error('expected ok');
    expect(result.data.legalWarning?.offlineReason).toBe('legal_overdue');
    expect(result.data.offlineLegalOverdue).toBe(true);
  });

  it('is absent when access does not resolve', async () => {
    (resolveShopAccess as any).mockResolvedValue(null);
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    if (!result.ok) return;
    expect('legalWarning' in result.data).toBe(false);
  });
});

describe('executeGetShop ownerName/ownerEmail', () => {
  const SUPER = { actor: { actorType: 'superadmin' }, permissions: [] };
  beforeEach(() => {
    vi.clearAllMocks();
    (authenticate as any).mockResolvedValue({ kind: 'staff', shopId: CARD_SHOP.id });
    (findShopById as any).mockResolvedValue(CARD_SHOP);
    (getSystemConfig as any).mockResolvedValue({ id: 'global' });
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
    (findUserById as any).mockResolvedValue({ id: 'u1', name: 'Olga Owner', email: 'olga@example.com' });
  });

  it('superadmin gets the owner name and email', async () => {
    (resolveShopAccess as any).mockResolvedValue(SUPER);
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(findUserById).toHaveBeenCalledWith('u1');
    expect(result.data.ownerName).toBe('Olga Owner');
    expect(result.data.ownerEmail).toBe('olga@example.com');
  });

  it('is null/null and does no lookup when the shop has no owner member', async () => {
    (findShopById as any).mockResolvedValue({ ...CARD_SHOP, members: [] });
    (resolveShopAccess as any).mockResolvedValue(SUPER);
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.ownerName).toBeNull();
    expect(result.data.ownerEmail).toBeNull();
    expect(findUserById).toHaveBeenCalledTimes(0);
  });

  it('is null/null when the owner user was deleted', async () => {
    (findUserById as any).mockResolvedValue(null);
    (resolveShopAccess as any).mockResolvedValue(SUPER);
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.ownerName).toBeNull();
    expect(result.data.ownerEmail).toBeNull();
  });

  it('is not returned at all to an owner or staff caller', async () => {
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'staff', role: 'owner' }, permissions: [] });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect('ownerName' in result.data).toBe(false);
    expect('ownerEmail' in result.data).toBe(false);
    expect(findUserById).toHaveBeenCalledTimes(0);
  });

  it('a Platform.ReadOnly operator (actorType superadmin) resolves the same as superadmin', async () => {
    (resolveShopAccess as any).mockResolvedValue({ actor: { actorType: 'superadmin' }, permissions: [] });
    const result = await executeGetShop({ shopId: CARD_SHOP.id }, http);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.ownerName).toBe('Olga Owner');
    expect(result.data.ownerEmail).toBe('olga@example.com');
  });
});
