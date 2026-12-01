import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findAllShopsIncludingDeleted: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/user/CosmosUserRepository', () => ({ findUserById: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', () => ({ getPlatformLegalIdentity: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository', () => ({ getPlatformTerms: vi.fn() }));
vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({ requirePlatform: vi.fn() }));

import { executeGetAllShops } from '../../../src/application/shop/getAllShops/executeGetAllShops';
import { findAllShopsIncludingDeleted } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { findUserById } from '../../../src/infrastructure/cosmos/user/CosmosUserRepository';
import { requirePlatform } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { getPlatformLegalIdentity } from '../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { CARD_SHOP } from '../../fixtures/orders';
import { ACCEPTED_DPA, COMPLETE_IDENTITY, PUBLISHED_TERMS } from '../../fixtures/legal';

describe('executeGetAllShops change-request labels', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    (requirePlatform as any).mockResolvedValue('admin');
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
  });

  it('carries resolved requestedBy labels into the DTO', async () => {
    (findAllShopsIncludingDeleted as any).mockResolvedValue([
      {
        ...CARD_SHOP,
        pendingNameChange: { requestedName: 'N', requestedSlug: 'n', requestedBy: 'u1', requestedAt: 't' },
        pendingAddressChange: { requestedAddress: { street: 's', city: 'c', postcode: 'p', country: 'x' }, requestedBy: 'gone', requestedAt: 't' },
      },
    ]);
    (findUserById as any).mockImplementation(async (id: string) => (id === 'u1' ? { name: 'Ada' } : null));
    const result = await executeGetAllShops({}, {} as any);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const dto = result.data.shops[0];
    expect(dto.pendingNameChange).toMatchObject({ requestedBy: 'u1', requestedByLabel: 'Ada', requestedByDeleted: false });
    expect(dto.pendingAddressChange).toMatchObject({ requestedBy: 'gone', requestedByDeleted: true });
    expect(dto.pendingAddressChange?.requestedByLabel).toBeUndefined();
  });

  it('keeps null when there are no pending changes', async () => {
    (findAllShopsIncludingDeleted as any).mockResolvedValue([{ ...CARD_SHOP }]);
    const result = await executeGetAllShops({}, {} as any);
    expect(result.ok && result.data.shops[0].pendingNameChange).toBeNull();
  });
});

describe('executeGetAllShops legalSummary', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    (requirePlatform as any).mockResolvedValue('admin');
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
    (findUserById as any).mockResolvedValue(null);
  });

  it('adds a legalSummary per shop and reads platform identity and terms exactly once', async () => {
    (findAllShopsIncludingDeleted as any).mockResolvedValue([
      { ...CARD_SHOP, id: 'a', dpaAcceptance: ACCEPTED_DPA },
      { ...CARD_SHOP, id: 'b', dpaAcceptance: undefined },
      { ...CARD_SHOP, id: 'c' },
    ]);
    const result = await executeGetAllShops({}, {} as any);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.shops).toHaveLength(3);
    expect(result.data.shops[0].legalSummary.dpa).toMatchObject({ needsAcceptance: false, acceptedVersion: ACCEPTED_DPA.version });
    expect(result.data.shops[1].legalSummary.dpa).toMatchObject({ needsAcceptance: true, appliesFrom: '2026-12-31', acceptedVersion: null }); // takedown view: running shop is grandfathered (blocking depends on the wall clock, so not asserted)
    expect(result.data.shops[1].legalSummary).toMatchObject({ hasOpenItems: true });
    expect(result.data.shops[0].legalSummary.platformTerms.currentVersion).toBe('terms-v1');
    expect(getPlatformLegalIdentity).toHaveBeenCalledTimes(1);
    expect(getPlatformTerms).toHaveBeenCalledTimes(1);
  });
});

describe('executeGetAllShops offlineLegalOverdue', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    (requirePlatform as any).mockResolvedValue('admin');
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
    (findUserById as any).mockResolvedValue(null);
  });

  async function list(shops: any[]) {
    (findAllShopsIncludingDeleted as any).mockResolvedValue(shops);
    const result = await executeGetAllShops({}, {} as any);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('unreachable');
    return result.data.shops;
  }

  it('passes the takedown flag and moment through', async () => {
    const at = '2026-12-01T10:00:00.000Z';
    const [s] = await list([{ ...CARD_SHOP, offlineLegalOverdue: true, offlineLegalOverdueAt: at }]);
    expect(s.offlineLegalOverdue).toBe(true);
    expect(s.offlineLegalOverdueAt).toBe(at);
  });

  it('defaults to false / undefined on rows without the field', async () => {
    const [s] = await list([{ ...CARD_SHOP }]);
    expect(s.offlineLegalOverdue).toBe(false);
    expect(s.offlineLegalOverdueAt).toBeUndefined();
  });

  it('returns both booleans when a platform takedown and a legal takedown are set', async () => {
    const [s] = await list([{ ...CARD_SHOP, offlineBySuperadmin: true, offlineLegalOverdue: true }]);
    expect(s.offlineBySuperadmin).toBe(true);
    expect(s.offlineLegalOverdue).toBe(true);
  });

  it('still passes the flag through for a deleted shop', async () => {
    const [s] = await list([{ ...CARD_SHOP, isDeleted: true, offlineLegalOverdue: true }]);
    expect(s.offlineLegalOverdue).toBe(true);
  });
});

describe('executeGetAllShops ownerId', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    (requirePlatform as any).mockResolvedValue('admin');
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
    (findUserById as any).mockResolvedValue(null);
  });

  async function list(shops: any[]) {
    (findAllShopsIncludingDeleted as any).mockResolvedValue(shops);
    const result = await executeGetAllShops({}, {} as any);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error('unreachable');
    return result.data.shops;
  }

  it('returns the active owner member userId', async () => {
    const [s] = await list([{ ...CARD_SHOP, members: [{ userId: 'owner-1', role: 'owner', isActive: true }] }]);
    expect(s.ownerId).toBe('owner-1');
  });

  it('returns null when the shop has no owner record', async () => {
    const [s] = await list([{ ...CARD_SHOP, members: [] }]);
    expect(s.ownerId).toBeNull();
  });

  it('returns null when the owner member is inactive', async () => {
    const [s] = await list([{ ...CARD_SHOP, members: [{ userId: 'owner-1', role: 'owner', isActive: false }] }]);
    expect(s.ownerId).toBeNull();
  });
});
