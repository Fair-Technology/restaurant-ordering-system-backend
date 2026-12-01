import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
  toAuditActor: (actor: any) => ({ actorType: actor.actorType, actorId: actor.actorId }),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
  updateShop: vi.fn(async (s: any) => s),
}));
vi.mock('../../../src/infrastructure/cosmos/product/CosmosProductRepository', () => ({
  findProductsByShopId: vi.fn(async () => []),
}));
vi.mock('../../../src/infrastructure/cosmos/category/CosmosCategoryRepository', () => ({
  findCategoriesByShopId: vi.fn(async () => []),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository', async () => {
  const { DEFAULT_PLATFORM_TERMS } = await import('../../../src/domain/legal/platformTerms');
  return { getPlatformTerms: vi.fn(async () => structuredClone(DEFAULT_PLATFORM_TERMS)), savePlatformTerms: vi.fn() };
});
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', async () => {
  const { COMPLETE_IDENTITY } = await import('../../fixtures/legal');
  return { getPlatformLegalIdentity: vi.fn(async () => COMPLETE_IDENTITY) };
});
vi.mock('../../../src/application/order/_shared/missedOrders', () => ({
  recordMissedOrder: vi.fn(async () => null),
  resetMissedOrderStreak: vi.fn(async () => undefined),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({
  logAudit: vi.fn(),
  diffFields: vi.fn(() => []),
}));

import { resetMissedOrderStreak } from '../../../src/application/order/_shared/missedOrders';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { findShopById, updateShop } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { findProductsByShopId } from '../../../src/infrastructure/cosmos/product/CosmosProductRepository';
import { findCategoriesByShopId } from '../../../src/infrastructure/cosmos/category/CosmosCategoryRepository';
import { ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_LEGAL, PUBLISHED_TERMS } from '../../fixtures/legal';
import { CURRENT_DPA, DPA_VERSIONS } from '../../../src/domain/legal/platformDocuments';
import { DEFAULT_PLATFORM_TERMS } from '../../../src/domain/legal/platformTerms';
import { getPlatformTerms } from '../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { GO_LIVE_TAX_ID_ERROR } from '../../../src/domain/order/orderErrors';
import { diffFields } from '../../../src/application/_shared/auditHelpers';
import { executeUpdateShop } from '../../../src/application/shop/updateShop/executeUpdateShop';
import { isOpenForAsapOrder } from '../../../src/domain/order/openingHours';
import { listSlots } from '../../../src/domain/order/scheduling';

const ownerAccess = {
  ok: true,
  actor: { actorType: 'owner', actorId: 'u1', role: 'owner' },
  permissions: ['manage_shop'],
};

function makeShop(overrides: any = {}) {
  return {
    id: 'shop-1',
    name: 'Pizzeria',
    slug: 'p',
    countryCode: 'DE',
    menuLanguages: ['de'],
    isPaused: true,
    address: {},
    openingHours: {},
    members: [],
    createdAt: 'x',
    updatedAt: 'x',
    isDeleted: false,
    ...overrides,
  };
}

describe('executeUpdateShop menu languages', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (findShopById as any).mockResolvedValue(makeShop());
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('saves an added menu language', async () => {
    const result = await executeUpdateShop({ shopId: 'shop-1', menuLanguages: ['de', 'en'] } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ menuLanguages: ['de', 'en'] }));
  });

  it('refuses to change the original language', async () => {
    const result = await executeUpdateShop({ shopId: 'shop-1', menuLanguages: ['en'] } as any, {} as any);

    expect(result).toEqual({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'The original menu language (de) cannot be changed',
    });
  });
});

describe('executeUpdateShop banner switch', () => {
  const branding = { logoUrl: null, heroImageUrl: 'https://cdn.example.com/h.jpg', accentColor: null };

  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('saves the switch and keeps the uploaded picture', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding }));
    const result = await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, showHero: false } } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(
      expect.objectContaining({ branding: { ...branding, showHero: false } }),
    );
  });

  it('refuses a non-boolean switch', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding }));
    const result = await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, showHero: 'no' } } as any, {} as any);

    expect(result).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'branding.showHero must be a boolean' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('logs turning the banner off, treating a missing switch as on', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding }));
    await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, showHero: false } } as any, {} as any);

    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'shop.update',
        changes: expect.arrayContaining([{ field: 'branding.showHero', from: true, to: false }]),
      }),
    );
  });

  it('logs nothing about the banner when an explicit true replaces a missing switch', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding }));
    await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, showHero: true } } as any, {} as any);

    const call = (logAudit as any).mock.calls[0][0];
    expect(call.changes.some((c: any) => c.field === 'branding.showHero')).toBe(false);
  });
});

describe('executeUpdateShop logoIncludesName', () => {
  const branding = { logoUrl: 'https://cdn.example.com/l.png', heroImageUrl: null, accentColor: null };
  const auditChanges = () => (logAudit as any).mock.calls[0][0].changes as any[];
  const logoNameLines = () => auditChanges().filter((c) => c.field === 'branding.logoIncludesName');

  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('refuses a non-boolean value', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding }));
    const result = await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, logoIncludesName: 'yes' } } as any, {} as any);
    expect(result).toEqual({ ok: false, code: 'INVALID_INPUT', error: 'branding.logoIncludesName must be a boolean' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('persists true and logs false → true', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding }));
    const result = await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, logoIncludesName: true } } as any, {} as any);
    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ branding: { ...branding, logoIncludesName: true } }));
    expect(logoNameLines()).toEqual([{ field: 'branding.logoIncludesName', from: false, to: true }]);
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'shop.update' }));
  });

  it('logs true → false when turned back off', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding: { ...branding, logoIncludesName: true } }));
    await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, logoIncludesName: false } } as any, {} as any);
    expect(logoNameLines()).toEqual([{ field: 'branding.logoIncludesName', from: true, to: false }]);
  });

  it('logs nothing about it when unchanged (absent equals false)', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding }));
    await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, accentColor: '#112233' } } as any, {} as any);
    expect(logoNameLines()).toEqual([]);
    (logAudit as any).mockClear();
    await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, logoIncludesName: false } } as any, {} as any);
    expect(logoNameLines()).toEqual([]);
  });

  it('does not reset it when the logo is removed', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding: { ...branding, logoIncludesName: true } }));
    await executeUpdateShop({ shopId: 'shop-1', branding: { ...branding, logoUrl: null, logoIncludesName: true } } as any, {} as any);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ branding: expect.objectContaining({ logoUrl: null, logoIncludesName: true }) }));
    expect(logoNameLines()).toEqual([]);
  });
});

describe('executeUpdateShop audit action key', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
    // clearAllMocks keeps unused mockReturnValueOnce values, so reset diffFields explicitly.
    (diffFields as any).mockReset();
    (diffFields as any).mockReturnValue([]);
    // An already-live shop, so the go-live gate does not apply to the isPaused: false calls.
    (findShopById as any).mockResolvedValue(makeShop({ isPaused: false }));
  });

  it('logs shop.online_toggle when isPaused changed', async () => {
    (diffFields as any).mockReturnValueOnce([{ field: 'isPaused', from: true, to: false }]);
    await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'shop.online_toggle',
        changes: expect.arrayContaining([{ field: 'isPaused', from: true, to: false }]),
      }),
    );
  });

  it('keeps shop.update for a settings save without an isPaused change', async () => {
    (diffFields as any).mockReturnValueOnce([{ field: 'pausedMessage', from: null, to: 'Back soon' }]);
    await executeUpdateShop({ shopId: 'shop-1', pausedMessage: 'Back soon' } as any, {} as any);

    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'shop.update' }));
  });

  it('logs shop.online_toggle and keeps every change when isPaused changes with another field', async () => {
    const changes = [
      { field: 'isPaused', from: true, to: false },
      { field: 'minOrderAmountCents', from: 500, to: 1000 },
    ];
    (diffFields as any).mockReturnValueOnce(changes);
    await executeUpdateShop({ shopId: 'shop-1', isPaused: false, minOrderAmountCents: 1000 } as any, {} as any);

    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'shop.online_toggle', changes: expect.arrayContaining(changes) }),
    );
  });
});

describe('executeUpdateShop audit action detail', () => {
  const now = new Date('2026-10-01T08:00:00Z');
  const closure = { id: 'c1', start: '2026-10-05T12:00:00+02:00', end: '2026-10-05T14:00:00+02:00', reason: 'Event' };

  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
    (diffFields as any).mockReset();
    (diffFields as any).mockReturnValue([]);
    (findShopById as any).mockResolvedValue(makeShop({ isPaused: false, closures: [] }));
  });

  it('pausing orders alone logs shop.orders_pause_toggle', async () => {
    (diffFields as any).mockReturnValueOnce([
      { field: 'ordersPaused', from: undefined, to: true },
      { field: 'ordersPausedUntil', from: undefined, to: null },
    ]);
    await executeUpdateShop({ shopId: 'shop-1', ordersPaused: true } as any, {} as any, { now });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'shop.orders_pause_toggle' }));
  });

  it('adding a closure alone logs shop.closures_update naming its date range', async () => {
    await executeUpdateShop({ shopId: 'shop-1', closures: [closure] } as any, {} as any, { now });
    const call = (logAudit as any).mock.calls[0][0];
    expect(call.action).toBe('shop.closures_update');
    expect(call.changes).toEqual(
      expect.arrayContaining([
        { field: 'closures', from: '0 closure(s)', to: '1 closure(s)' },
        { field: 'closures.added', from: null, to: `${closure.start}–${closure.end} (Event)` },
      ]),
    );
  });

  it('removing a closure is described too', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ isPaused: false, closures: [closure] }));
    await executeUpdateShop({ shopId: 'shop-1', closures: [] } as any, {} as any, { now });
    const call = (logAudit as any).mock.calls[0][0];
    expect(call.action).toBe('shop.closures_update');
    expect(call.changes).toEqual(
      expect.arrayContaining([{ field: 'closures.removed', from: `${closure.start}–${closure.end}`, to: null }]),
    );
  });

  it('a plain field update still logs shop.update', async () => {
    (diffFields as any).mockReturnValueOnce([{ field: 'minOrderAmountCents', from: 500, to: 1000 }]);
    await executeUpdateShop({ shopId: 'shop-1', minOrderAmountCents: 1000 } as any, {} as any, { now });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'shop.update' }));
  });
});

describe('executeUpdateShop go-live', () => {
  function makeGoLiveReadyShop(overrides: any = {}) {
    return makeShop({
      name: 'Pizzeria',
      address: { street: 'Main St 1', city: 'Berlin', state: 'Berlin', postcode: '10115', country: 'Germany' },
      branding: { logoUrl: 'https://cdn.example.com/logo.png', heroImageUrl: null, accentColor: null },
      openingHours: { mon: [{ open: '09:00', close: '17:00' }] },
      stripe: { connectAccountId: 'acct_1', connectOnboardingStatus: 'complete' },
      legal: COMPLETE_LEGAL,
      dpaAcceptance: ACCEPTED_DPA,
      privacyNoticeAcceptance: ACCEPTED_PRIVACY,
      ...overrides,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  // CURRENT_DPA is the version right after '2026-10-13-draft': its own date + 30 days is the grace deadline.
  const EARLIER_DPA = '2026-10-13-draft';
  const GRACE_DEADLINE = '2026-12-30';
  const goLiveReadyMocks = () => {
    (findShopById as any).mockResolvedValue(
      makeGoLiveReadyShop({ dpaAcceptance: { ...ACCEPTED_DPA, version: EARLIER_DPA } }),
    );
    (findProductsByShopId as any).mockResolvedValue([
      { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
    ]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);
  };

  it('lets going live while an earlier DPA version is still inside its 30-day grace period', async () => {
    expect(CURRENT_DPA.version).toBe('2026-11-30');
    expect(DPA_VERSIONS.map((v) => v.version)).toContain(EARLIER_DPA);
    goLiveReadyMocks();

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any, {
      now: new Date('2026-12-29T12:00:00Z'),
    });

    expect(result.ok).toBe(true);
  });

  it('refuses to go live once the 30-day grace for an earlier DPA version has run out', async () => {
    expect(CURRENT_DPA.version).toBe('2026-11-30');
    goLiveReadyMocks();

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any, {
      now: new Date(`${GRACE_DEADLINE}T12:00:00Z`),
    });

    expect(result).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Accept the data processing agreement before going live',
    });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('lets an already-live shop save its status while only an outdated DPA version is accepted', async () => {
    (findShopById as any).mockResolvedValue(
      makeGoLiveReadyShop({ isPaused: false, dpaAcceptance: { ...ACCEPTED_DPA, version: '2025-01-01' } }),
    );

    const result = await executeUpdateShop(
      { shopId: 'shop-1', isPaused: false, pausedMessage: 'Back soon' } as any,
      {} as any,
    );

    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(
      expect.objectContaining({ isPaused: false, pausedMessage: 'Back soon' }),
    );
  });

  it('refuses to go live without an accepted DPA', async () => {
    (findShopById as any).mockResolvedValue(makeGoLiveReadyShop({ dpaAcceptance: null }));
    (findProductsByShopId as any).mockResolvedValue([
      { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
    ]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Accept the data processing agreement before going live',
    });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('refuses to go live until the owner has agreed to the current privacy notice', async () => {
    (findShopById as any).mockResolvedValue(makeGoLiveReadyShop({ privacyNoticeAcceptance: null }));
    (findProductsByShopId as any).mockResolvedValue([
      { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
    ]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Read and agree to the privacy notice before going live',
    });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('allows going live with no logo uploaded', async () => {
    (findShopById as any).mockResolvedValue(
      makeGoLiveReadyShop({ branding: { logoUrl: null, heroImageUrl: null, accentColor: null } }),
    );

    (findProductsByShopId as any).mockResolvedValue([
      { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
    ]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result.ok).toBe(true);
  });
  const READY_CATALOG = () => {
    (findProductsByShopId as any).mockResolvedValue([
      { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
    ]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);
  };

  it('refuses to go live while opening hours are unconfirmed', async () => {
    (findShopById as any).mockResolvedValue(makeGoLiveReadyShop({ openingHoursConfirmed: false }));
    READY_CATALOG();

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Opening hours must be configured for at least one day',
    });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('goes live when openingHoursConfirmed is absent (existing shop) or true', async () => {
    for (const overrides of [{}, { openingHoursConfirmed: true }]) {
      vi.clearAllMocks();
      (updateShop as any).mockImplementation(async (s: any) => s);
      (findShopById as any).mockResolvedValue(makeGoLiveReadyShop(overrides));
      READY_CATALOG();

      const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

      expect(result.ok).toBe(true);
    }
  });

  it('saving opening hours unchanged confirms them', async () => {
    const hours = { mon: [{ open: '09:00', close: '17:00' }] };
    (findShopById as any).mockResolvedValue(
      makeGoLiveReadyShop({ openingHours: hours, openingHoursConfirmed: false }),
    );

    const result = await executeUpdateShop({ shopId: 'shop-1', openingHours: hours } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ openingHoursConfirmed: true }));
  });

  it('a save without openingHours leaves openingHoursConfirmed alone', async () => {
    (findShopById as any).mockResolvedValue(makeGoLiveReadyShop({ openingHoursConfirmed: false }));

    await executeUpdateShop({ shopId: 'shop-1', minOrderAmountCents: 500 } as any, {} as any);

    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ openingHoursConfirmed: false }));
  });

  it('refuses to go live without completed Stripe onboarding', async () => {
    (findShopById as any).mockResolvedValue(makeGoLiveReadyShop({ stripe: null }));
    READY_CATALOG();

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Stripe payments onboarding is not complete',
    });
  });

  it('refuses to go live without a tax number or VAT ID', async () => {
    (findShopById as any).mockResolvedValue(
      makeGoLiveReadyShop({
        legal: { ...COMPLETE_LEGAL, impressum: { ...COMPLETE_LEGAL.impressum!, vatId: '' } },
      }),
    );
    READY_CATALOG();

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result).toMatchObject({ ok: false, code: 'INVALID_INPUT', error: GO_LIVE_TAX_ID_ERROR, errorCode: 'GO_LIVE_TAX_ID_REQUIRED' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('goes live with Stripe connected and a tax ID set', async () => {
    (findShopById as any).mockResolvedValue(
      makeGoLiveReadyShop({
        legal: { ...COMPLETE_LEGAL, impressum: { ...COMPLETE_LEGAL.impressum!, vatId: '' }, taxNumber: '045/123/45678' },
      }),
    );
    READY_CATALOG();

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ isPaused: false }));
  });

  it('ignores a paymentPolicy sent by an older admin', async () => {
    (findShopById as any).mockResolvedValue(makeGoLiveReadyShop());

    const result = await executeUpdateShop({ shopId: 'shop-1', paymentPolicy: 'bitcoin' } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.not.objectContaining({ paymentPolicy: expect.anything() }));
  });

  describe('address state per country', () => {
    const arrange = (address: any) => {
      (findShopById as any).mockResolvedValue(makeGoLiveReadyShop({ countryCode: 'DE', address }));
      (findProductsByShopId as any).mockResolvedValue([
        { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
      ]);
      (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);
    };
    const de = { street: 'Main St 1', city: 'München', postcode: '80331', country: 'Germany' };

    it('goes live with a complete German address including the state', async () => {
      arrange({ ...de, state: 'Bayern' });
      const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);
      expect(result.ok).toBe(true);
    });

    it('refuses to go live with a German address missing the state', async () => {
      arrange(de);
      const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.code).toBe('INVALID_INPUT');
      expect(updateShop).not.toHaveBeenCalled();
    });
  });
});

describe('executeUpdateShop pausing orders', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (findShopById as any).mockResolvedValue(makeShop({ isPaused: false }));
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('saves ordersPaused with a trimmed message, then clears it', async () => {
    const on = await executeUpdateShop(
      { shopId: 'shop-1', ordersPaused: true, ordersPausedMessage: '  Back at 7  ' } as any,
      {} as any,
    );
    expect(on.ok).toBe(true);
    expect(updateShop).toHaveBeenLastCalledWith(
      expect.objectContaining({ ordersPaused: true, ordersPausedMessage: 'Back at 7' }),
    );

    const off = await executeUpdateShop(
      { shopId: 'shop-1', ordersPaused: false, ordersPausedMessage: '   ' } as any,
      {} as any,
    );
    expect(off.ok).toBe(true);
    const saved = (updateShop as any).mock.calls.at(-1)[0];
    expect(saved.ordersPaused).toBe(false);
    expect(saved.ordersPausedMessage).toBeUndefined();
  });

  it('rejects a bad ordersPaused and an over-long message', async () => {
    expect(await executeUpdateShop({ shopId: 'shop-1', ordersPaused: 'yes' } as any, {} as any)).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
    });
    expect(
      await executeUpdateShop({ shopId: 'shop-1', ordersPausedMessage: 'x'.repeat(281) } as any, {} as any),
    ).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('ignores superadmin fields sent by the owner', async () => {
    await executeUpdateShop({ shopId: 'shop-1', offlineBySuperadmin: true, ordersPaused: true } as any, {} as any);
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.offlineBySuperadmin).toBeUndefined();
  });

  it('refuses to bring the shop online while the platform has it offline', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ isPaused: true, offlineBySuperadmin: true }));
    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);
    expect(result).toMatchObject({ ok: false, code: 'SHOP_OFFLINE_BY_SUPERADMIN' });
    expect(updateShop).not.toHaveBeenCalled();
  });
});

describe('executeUpdateShop pause durations', () => {
  const berlin = (o: any = {}) => makeShop({ isPaused: false, timezone: 'Europe/Berlin', ...o });
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (findShopById as any).mockResolvedValue(berlin());
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('30 minutes stores the end time and starts the count again', async () => {
    const now = new Date('2026-10-17T12:00:00Z');
    const res = await executeUpdateShop({ shopId: 'shop-1', ordersPaused: true, ordersPausedFor: 'minutes_30' }, {} as any, { now });
    expect(res.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(
      expect.objectContaining({ ordersPaused: true, ordersPausedUntil: '2026-10-17T12:30:00.000Z', ordersAutoPaused: null }),
    );
    expect(resetMissedOrderStreak).toHaveBeenCalledWith('shop-1', now);
  });

  it('rest of today ends at 04:00 local', async () => {
    await executeUpdateShop({ shopId: 'shop-1', ordersPaused: true, ordersPausedFor: 'rest_of_day' }, {} as any, {
      now: new Date('2026-10-17T20:00:00Z'),
    });
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ ordersPausedUntil: '2026-10-18T02:00:00.000Z' }));
  });

  it('no duration (older admin) pauses until switched back', async () => {
    await executeUpdateShop({ shopId: 'shop-1', ordersPaused: true }, {} as any, { now: new Date('2026-10-17T12:00:00Z') });
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ ordersPaused: true, ordersPausedUntil: null }));
  });

  it('switching off clears the end time and the automatic mark', async () => {
    (findShopById as any).mockResolvedValue(
      berlin({ ordersPaused: true, ordersPausedUntil: '2026-10-17T12:30:00.000Z', ordersAutoPaused: { missedOrders: 3, at: 'x' } }),
    );
    await executeUpdateShop({ shopId: 'shop-1', ordersPaused: false }, {} as any, { now: new Date('2026-10-17T12:10:00Z') });
    expect(updateShop).toHaveBeenCalledWith(
      expect.objectContaining({ ordersPaused: false, ordersPausedUntil: null, ordersAutoPaused: null }),
    );
  });

  it.each([
    [{ ordersPausedFor: 'minutes_30' }],
    [{ ordersPaused: false, ordersPausedFor: 'minutes_30' }],
    [{ ordersPaused: true, ordersPausedFor: '1h' }],
  ])('a duration needs ordersPaused: true (%j)', async (body) => {
    const res = await executeUpdateShop({ shopId: 'shop-1', ...body } as any, {} as any);
    expect(res).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('saving only the message leaves the count alone', async () => {
    await executeUpdateShop({ shopId: 'shop-1', ordersPausedMessage: 'x' }, {} as any);
    expect(resetMissedOrderStreak).not.toHaveBeenCalled();
  });
});

describe('executeUpdateShop opening hours', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (findShopById as any).mockResolvedValue(makeShop());
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('rejects a window whose open equals close (would read as 24 hours)', async () => {
    const res = await executeUpdateShop(
      { shopId: 'shop-1', openingHours: { mon: [{ open: '11:00', close: '11:00' }] } } as any,
      {} as any,
    );
    expect(res).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('keeps 00:00–00:00 valid for open all day', async () => {
    const openingHours = { mon: [{ open: '00:00', close: '00:00' }] };
    const res = await executeUpdateShop({ shopId: 'shop-1', openingHours } as any, {} as any);
    expect(res.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ openingHours }));
  });

  it('still allows an overnight window', async () => {
    const res = await executeUpdateShop(
      { shopId: 'shop-1', openingHours: { sat: [{ open: '22:00', close: '02:00' }] } } as any,
      {} as any,
    );
    expect(res.ok).toBe(true);
  });

  it('allows several windows per day', async () => {
    const res = await executeUpdateShop(
      {
        shopId: 'shop-1',
        openingHours: { mon: [{ open: '11:00', close: '14:30' }, { open: '17:00', close: '22:00' }] },
      } as any,
      {} as any,
    );
    expect(res.ok).toBe(true);
  });
});

describe('executeUpdateShop closures', () => {
  const now = new Date('2026-10-01T08:00:00Z');
  // Monday 2026-10-05, 12:00–14:00 in Berlin (UTC+2)
  const closure = { id: 'c1', start: '2026-10-05T12:00:00+02:00', end: '2026-10-05T14:00:00+02:00', reason: 'Event' };
  const run = (closures: unknown) => executeUpdateShop({ shopId: 'shop-1', closures } as any, {} as any, { now });

  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (findShopById as any).mockResolvedValue(
      makeShop({ closures: [{ id: 'old', start: '2026-12-01T00:00:00Z', end: '2026-12-02T00:00:00Z' }] }),
    );
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('saves a list, replacing what the shop had', async () => {
    const result = await run([closure]);
    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ closures: [closure] }));
  });

  it('clears every closure with []', async () => {
    const result = await run([]);
    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ closures: [] }));
  });

  it('leaves closures untouched when absent', async () => {
    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: true } as any, {} as any, { now });
    expect(result.ok).toBe(true);
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.closures).toHaveLength(1);
    expect(saved.closures[0].id).toBe('old');
  });

  it('does not write a closures key it was not given', async () => {
    (findShopById as any).mockResolvedValue(makeShop());
    await executeUpdateShop({ shopId: 'shop-1', isPaused: true } as any, {} as any, { now });
    expect(updateShop).toHaveBeenCalledWith(expect.not.objectContaining({ closures: expect.anything() }));
  });

  it.each([
    ['non-array', 'x'],
    ['too many entries', Array(51).fill({ start: closure.start, end: closure.end })],
    ['non-object entry', [null]],
    ['date-only start', [{ start: '2026-10-05', end: closure.end }]],
    ['bad end', [{ start: closure.start, end: 'soon' }]],
    ['end not after start', [{ start: closure.start, end: closure.start }]],
    ['end in the past', [{ start: '2026-09-01T10:00:00Z', end: '2026-09-01T12:00:00Z' }]],
    ['non-string reason', [{ ...closure, reason: 7 }]],
    ['over-long reason', [{ ...closure, reason: 'a'.repeat(201) }]],
    ['non-string id', [{ ...closure, id: 7 }]],
  ])('rejects %s', async (_name, closures) => {
    const result = await run(closures);
    expect(result).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('fills a missing or blank id and keeps a provided one', async () => {
    await run([{ start: closure.start, end: closure.end }, { ...closure, id: '' }, closure]);
    const saved = (updateShop as any).mock.calls[0][0].closures;
    expect(saved[0].id).toBeTruthy();
    expect(saved[1].id).toBeTruthy();
    expect(saved[2].id).toBe('c1');
  });

  it('is honoured by the real ordering and slot logic', async () => {
    (findShopById as any).mockResolvedValue(
      makeShop({
        timezone: 'Europe/Berlin',
        orderSettings: { scheduledOrders: true },
        openingHours: { mon: [{ open: '09:00', close: '17:00' }] },
      }),
    );
    await run([closure]);
    const saved = (updateShop as any).mock.calls[0][0];

    const during = new Date('2026-10-05T10:30:00Z'); // 12:30 Berlin, inside the closure
    const outside = new Date('2026-10-05T12:30:00Z'); // 14:30 Berlin, after it
    expect(isOpenForAsapOrder(saved.openingHours, saved.closures, saved.timezone, during, 0)).toBe(false);
    expect(isOpenForAsapOrder(saved.openingHours, saved.closures, saved.timezone, outside, 0)).toBe(true);

    const slots = listSlots(saved, 'collection', new Date('2026-10-05T05:00:00Z'));
    expect(slots).not.toContain('2026-10-05T10:30:00.000Z');
    expect(slots).toContain('2026-10-05T12:30:00.000Z');
  });
});

describe('executeUpdateShop address lock', () => {
  const FULL = { street: 'Main St 1', city: 'Berlin', state: 'Berlin', postcode: '10115', country: 'Germany' };
  const superadminAccess = {
    ok: true,
    actor: { actorType: 'superadmin', actorId: 'sa1', role: null },
    permissions: ['manage_shop'],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    (diffFields as any).mockReset();
    (diffFields as any).mockReturnValue([]);
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  it('lets the owner enter a full address while incomplete', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ address: { country: 'Germany' } }));
    const r = await executeUpdateShop({ shopId: 'shop-1', address: FULL } as any, {} as any);
    expect(r.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ address: FULL }));
  });

  it('allows the save that completes the address', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ address: { street: 'Main St 1', country: 'Germany' } }));
    const r = await executeUpdateShop(
      { shopId: 'shop-1', address: { city: 'Berlin', state: 'BE', postcode: '10115' } } as any,
      {} as any,
    );
    expect(r.ok).toBe(true);
  });

  it('accepts an unchanged address on a locked shop (whitespace aside)', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ address: FULL }));
    const r = await executeUpdateShop(
      { shopId: 'shop-1', address: { ...FULL, street: '  Main St 1 ' } } as any,
      {} as any,
    );
    expect(r.ok).toBe(true);
  });

  it('refuses an owner change on a locked address', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ address: FULL }));
    const r = await executeUpdateShop({ shopId: 'shop-1', address: { street: 'Other 2' } } as any, {} as any);
    expect(r).toMatchObject({ ok: false, code: 'SHOP_ADDRESS_LOCKED' });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it.each([{ address: {} }, { address: FULL }])('never lets the country change', async ({ address }) => {
    (findShopById as any).mockResolvedValue(makeShop({ address }));
    const r = await executeUpdateShop({ shopId: 'shop-1', address: { country: 'France' } } as any, {} as any);
    expect(r).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it('lets a superadmin change a locked address and audits real values', async () => {
    (authorizeShopAction as any).mockResolvedValue(superadminAccess);
    (findShopById as any).mockResolvedValue(makeShop({ address: FULL }));
    const r = await executeUpdateShop({ shopId: 'shop-1', address: { street: 'New 9' } } as any, {} as any);
    expect(r.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(
      expect.objectContaining({ address: expect.objectContaining({ street: 'New 9' }) }),
    );
    expect(authorizeShopAction).toHaveBeenCalledWith(expect.anything(), expect.anything(), 'manage_shop', {
      allowSuperadmin: true,
    });
    const call = (logAudit as any).mock.calls[0][0];
    expect(call.action).toBe('shop.address_override_by_superadmin');
    expect(call.changes).toEqual([
      {
        field: 'address',
        from: JSON.stringify(FULL),
        to: JSON.stringify({ ...FULL, street: 'New 9' }),
      },
    ]);
  });

  it('refuses a superadmin change that leaves the address incomplete', async () => {
    (authorizeShopAction as any).mockResolvedValue(superadminAccess);
    (findShopById as any).mockResolvedValue(makeShop({ address: FULL }));
    const r = await executeUpdateShop({ shopId: 'shop-1', address: { street: '' } } as any, {} as any);
    expect(r).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
  });

  it.each([
    ['DE', 'Germany'],
    ['AU', 'Australia'],
    ['US', 'United States'],
  ])('validates a new %s state against the country subdivisions', async (cc, country) => {
    (findShopById as any).mockResolvedValue(
      makeShop({ countryCode: cc, address: { country } }),
    );
    const bad = await executeUpdateShop({ shopId: 'shop-1', address: { state: 'Atlantis' } } as any, {} as any);
    expect(bad).toMatchObject({ ok: false, code: 'INVALID_INPUT' });
    const good = {
      DE: 'bAyErN',
      AU: 'nsw',
      US: 'california',
    }[cc];
    const ok = await executeUpdateShop({ shopId: 'shop-1', address: { state: good } } as any, {} as any);
    expect(ok.ok).toBe(true);
  });
});

describe('executeUpdateShop go-live: platform terms', () => {
  const unpublished = async () => structuredClone(DEFAULT_PLATFORM_TERMS);
  function readyShop(overrides: any = {}) {
    return makeShop({
      name: 'Pizzeria',
      address: { street: 'Main St 1', city: 'Berlin', state: 'Berlin', postcode: '10115', country: 'Germany' },
      branding: { logoUrl: 'https://cdn.example.com/logo.png', heroImageUrl: null, accentColor: null },
      openingHours: { mon: [{ open: '09:00', close: '17:00' }] },
      stripe: { connectAccountId: 'acct_1', connectOnboardingStatus: 'complete' },
      legal: COMPLETE_LEGAL,
      dpaAcceptance: ACCEPTED_DPA,
      privacyNoticeAcceptance: ACCEPTED_PRIVACY,
      ...overrides,
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    (getPlatformTerms as any).mockImplementation(unpublished);
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
    (findProductsByShopId as any).mockResolvedValue([
      { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
    ]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);
  });

  it('blocks a not-yet-live shop from going live until the published terms are accepted', async () => {
    (findShopById as any).mockResolvedValue(readyShop());
    (getPlatformTerms as any).mockResolvedValueOnce(PUBLISHED_TERMS);

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result).toMatchObject({
      ok: false,
      code: 'INVALID_INPUT',
      error: 'Accept the platform terms and conditions before going live',
      errorCode: 'GO_LIVE_PLATFORM_TERMS_REQUIRED',
    });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('blocks when only an outdated version was accepted', async () => {
    (findShopById as any).mockResolvedValue(
      readyShop({ platformTermsAcceptance: { ...ACCEPTED_TERMS, version: 'older' } }),
    );
    (getPlatformTerms as any).mockResolvedValueOnce(PUBLISHED_TERMS);

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result).toMatchObject({ ok: false, errorCode: 'GO_LIVE_PLATFORM_TERMS_REQUIRED' });
  });

  it('goes live once the current version is accepted', async () => {
    (findShopById as any).mockResolvedValue(readyShop({ platformTermsAcceptance: ACCEPTED_TERMS }));
    (getPlatformTerms as any).mockResolvedValueOnce(PUBLISHED_TERMS);

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result.ok).toBe(true);
  });

  it('goes live without acceptance while nothing has been published', async () => {
    (findShopById as any).mockResolvedValue(readyShop());

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result.ok).toBe(true);
  });

  it('never knocks an already-live shop offline: resending isPaused:false still passes after a new version', async () => {
    (findShopById as any).mockResolvedValue(readyShop({ isPaused: false }));
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);

    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledWith(expect.objectContaining({ isPaused: false }));
  });
});

describe('executeUpdateShop: shop taken offline for overdue legal documents', () => {
  const now = new Date('2026-12-01T12:00:00Z');
  const OVERDUE = { ...ACCEPTED_DPA, version: DPA_VERSIONS[0].version }; // due 2026-11-12
  function legalOfflineShop(overrides: any = {}) {
    return makeShop({
      name: 'Pizzeria',
      address: { street: 'Main St 1', city: 'Berlin', state: 'Berlin', postcode: '10115', country: 'Germany' },
      branding: { logoUrl: 'https://cdn.example.com/logo.png', heroImageUrl: null, accentColor: null },
      openingHours: { mon: [{ open: '09:00', close: '17:00' }] },
      stripe: { connectAccountId: 'acct_1', connectOnboardingStatus: 'complete' },
      legal: COMPLETE_LEGAL,
      dpaAcceptance: OVERDUE,
      privacyNoticeAcceptance: ACCEPTED_PRIVACY,
      isPaused: true,
      offlineLegalOverdue: true,
      offlineLegalOverdueAt: '2026-12-01T03:00:00.000Z',
      ...overrides,
    });
  }
  beforeEach(() => {
    vi.clearAllMocks();
    (getPlatformTerms as any).mockImplementation(async () => structuredClone(DEFAULT_PLATFORM_TERMS));
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (updateShop as any).mockImplementation(async (s: any) => s);
    (findProductsByShopId as any).mockResolvedValue([{ isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] }]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);
  });

  it('refuses to switch on while a document is still overdue', async () => {
    (findShopById as any).mockResolvedValue(legalOfflineShop());
    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any, { now });
    expect(result).toMatchObject({ ok: false, code: 'SHOP_LEGAL_OVERDUE', errorCode: 'SHOP_LEGAL_OVERDUE' });
    expect((result as any).error).toContain('Open the Legal page');
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('does not let the stale flag block a switch-on once everything is accepted, and drops it', async () => {
    (findShopById as any).mockResolvedValue(legalOfflineShop({ dpaAcceptance: ACCEPTED_DPA }));
    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any, { now });
    expect(result.ok).toBe(true);
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.isPaused).toBe(false);
    expect(saved.offlineLegalOverdue).toBeUndefined();
    expect(saved.offlineLegalOverdueAt).toBeUndefined();
  });

  it('still applies the ordinary go-live gate after the legal check passes', async () => {
    (findShopById as any).mockResolvedValue(legalOfflineShop({ dpaAcceptance: ACCEPTED_DPA, stripe: undefined }));
    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any, { now });
    expect(result).toMatchObject({ ok: false, errorCode: 'GO_LIVE_STRIPE_REQUIRED' });
  });

  it('refuses while the superadmin reason stands, with the superadmin code first', async () => {
    (findShopById as any).mockResolvedValue(legalOfflineShop({ dpaAcceptance: ACCEPTED_DPA, offlineBySuperadmin: true }));
    const result = await executeUpdateShop({ shopId: 'shop-1', isPaused: false } as any, {} as any, { now });
    expect(result).toMatchObject({ ok: false, code: 'SHOP_OFFLINE_BY_SUPERADMIN' });
  });

  it('does not block other edits while the shop stays offline', async () => {
    (findShopById as any).mockResolvedValue(legalOfflineShop());
    const result = await executeUpdateShop({ shopId: 'shop-1', minOrderAmountCents: 500 } as any, {} as any, { now });
    expect(result.ok).toBe(true);
    expect((updateShop as any).mock.calls[0][0].offlineLegalOverdue).toBe(true);
  });
});
