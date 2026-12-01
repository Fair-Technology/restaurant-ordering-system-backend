import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
  patchShopPath: vi.fn(async () => undefined),
}));
const stripeMock = vi.hoisted(() => ({ retrieve: vi.fn() }));
vi.mock('../../../src/infrastructure/stripe/stripeClient', () => ({
  createStripeClient: () => ({ accounts: { retrieve: stripeMock.retrieve } }),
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

import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { findProductsByShopId } from '../../../src/infrastructure/cosmos/product/CosmosProductRepository';
import { findCategoriesByShopId } from '../../../src/infrastructure/cosmos/category/CosmosCategoryRepository';
import { findShopById, patchShopPath } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { getPlatformLegalIdentity } from '../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { DEFAULT_PLATFORM_LEGAL_IDENTITY } from '../../../src/domain/legal/PlatformLegalIdentity';
import { ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_LEGAL, PUBLISHED_TERMS } from '../../fixtures/legal';
import { DEFAULT_PLATFORM_TERMS } from '../../../src/domain/legal/platformTerms';
import { getPlatformTerms } from '../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { executeGetGoLiveStatus } from '../../../src/application/shop/getGoLiveStatus/executeGetGoLiveStatus';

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
    address: {},
    openingHours: {},
    branding: null,
    stripe: null,
    createdAt: 'x',
    updatedAt: 'x',
    ...overrides,
  };
}

describe('executeGetGoLiveStatus stripe_connected criterion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('stripe is required: unmet without completed onboarding', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ stripe: null }));

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) {
      const criterion = result.data.criteria.find((c) => c.key === 'stripe_connected');
      expect(criterion?.met).toBe(false);
      expect(criterion?.description).toBe('Connect Stripe — every order is paid online');
    }
  });

  it('stripe is met with completed onboarding', async () => {
    (findShopById as any).mockResolvedValue(
      makeShop({ stripe: { connectAccountId: 'acct_1', connectOnboardingStatus: 'complete' } }),
    );

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.criteria.find((c) => c.key === 'stripe_connected')?.met).toBe(true);
    }
  });

  it('a tax number or VAT ID is a criterion', async () => {
    const noVat = { ...COMPLETE_LEGAL, impressum: { ...COMPLETE_LEGAL.impressum!, vatId: '' } };
    const met = async (shop: any) => {
      (findShopById as any).mockResolvedValue(shop);
      const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);
      if (!result.ok) throw new Error('expected ok');
      return result.data.criteria.find((c) => c.key === 'invoice_tax_id')?.met;
    };

    expect(await met(makeShop({ legal: COMPLETE_LEGAL }))).toBe(true);
    expect(await met(makeShop({ legal: { ...noVat, taxNumber: '045/123/45678' } }))).toBe(true);
    expect(await met(makeShop({ legal: noVat }))).toBe(false);
    expect(await met(makeShop())).toBe(false);
  });

  it('opening_hours is met only once the hours are confirmed (absent = confirmed)', async () => {
    const hours = { mon: [{ open: '09:00', close: '17:00' }] };
    const met = async (shop: any) => {
      (findShopById as any).mockResolvedValue(shop);
      const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);
      if (!result.ok) throw new Error('expected ok');
      return result.data.criteria.find((c) => c.key === 'opening_hours')?.met;
    };

    expect(await met(makeShop({ openingHours: hours, openingHoursConfirmed: false }))).toBe(false);
    expect(await met(makeShop({ openingHours: hours }))).toBe(true);
    expect(await met(makeShop({ openingHours: hours, openingHoursConfirmed: true }))).toBe(true);
    expect(await met(makeShop({ openingHours: {}, openingHoursConfirmed: true }))).toBe(false);
  });

  it('all met only when a tax ID is set too', async () => {
    (findProductsByShopId as any).mockResolvedValue([
      { isAvailable: true, isDeleted: false, allergenIds: [], additiveIds: [] },
    ]);
    (findCategoriesByShopId as any).mockResolvedValue([{ isDeleted: false }]);
    const noVat = { ...COMPLETE_LEGAL, impressum: { ...COMPLETE_LEGAL.impressum!, vatId: '' } };
    const ready = (legal: any) =>
      makeShop({
        legal,
        dpaAcceptance: ACCEPTED_DPA,
        privacyNoticeAcceptance: ACCEPTED_PRIVACY,
        stripe: { connectAccountId: 'acct_1', connectOnboardingStatus: 'complete' },
        address: { street: 'S 1', city: 'Berlin', state: 'Berlin', postcode: '10115', country: 'Germany' },
        openingHours: { mon: [{ open: '09:00', close: '17:00' }] },
      });
    const allMet = async (shop: any) => {
      (findShopById as any).mockResolvedValue(shop);
      const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);
      if (!result.ok) throw new Error('expected ok');
      return result.data.allMet;
    };

    expect(await allMet(ready(COMPLETE_LEGAL))).toBe(true);
    expect(await allMet(ready(noVat))).toBe(false);
  });
});

describe('executeGetGoLiveStatus profile_address per country', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (findProductsByShopId as any).mockResolvedValue([]);
    (findCategoriesByShopId as any).mockResolvedValue([]);
  });

  const addressMet = async (shop: any) => {
    (findShopById as any).mockResolvedValue(shop);
    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);
    if (!result.ok) throw new Error('expected ok');
    return result.data.criteria.find((c) => c.key === 'profile_address')!.met;
  };
  const addr = { street: 'S 1', city: 'München', postcode: '80331', country: 'Germany' };

  it('is met for a German shop with a Bundesland', async () => {
    expect(await addressMet(makeShop({ countryCode: 'DE', address: { ...addr, state: 'Bayern' } }))).toBe(true);
  });

  it('is not met for a German shop without a state', async () => {
    expect(await addressMet(makeShop({ countryCode: 'DE', address: addr }))).toBe(false);
  });
});

describe('executeGetGoLiveStatus logo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('does not list a logo as a go-live criterion — the storefront shows initials instead', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ branding: null }));

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.criteria.map((c) => c.key)).not.toContain('profile_logo');
    }
  });
});

describe('executeGetGoLiveStatus legal criteria', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    delete process.env.STRIPE_SECRET_KEY;
  });

  it('lists the legal criteria after the existing six, then the invoice tax id', async () => {
    (findShopById as any).mockResolvedValue(makeShop());

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.criteria.map((c) => c.key)).toEqual([
        'stripe_connected',
        'has_products',
        'has_categories',
        'profile_name',
        'profile_address',
        'opening_hours',
        'dpa_accepted',
        'impressum',
        'terms',
        'withdrawal',
        'privacy_notice',
        'platform_terms_accepted',
        'invoice_tax_id',
      ]);
    }
  });

  it('privacy_notice is unmet while the platform identity is incomplete', async () => {
    (findShopById as any).mockResolvedValue(makeShop({ legal: COMPLETE_LEGAL }));
    (getPlatformLegalIdentity as any).mockResolvedValueOnce(DEFAULT_PLATFORM_LEGAL_IDENTITY);

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) {
      const byKey = Object.fromEntries(result.data.criteria.map((c) => [c.key, c.met]));
      expect(byKey.privacy_notice).toBe(false);
      expect(byKey.impressum).toBe(true);
    }
  });
});

describe('executeGetGoLiveStatus grace fields', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    delete process.env.STRIPE_SECRET_KEY;
  });

  const run = async (shop: any, now: Date) => {
    (findShopById as any).mockResolvedValue(shop);
    const r = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any, { now });
    if (!r.ok) throw new Error('expected ok');
    return Object.fromEntries(r.data.criteria.map((c) => [c.key, c]));
  };

  it('an item inside its 30-day grace is open but not blocking', async () => {
    const byKey = await run(
      makeShop({ legal: COMPLETE_LEGAL, dpaAcceptance: { ...ACCEPTED_DPA, version: '2026-10-13-draft' } }),
      new Date('2026-12-01T12:00:00Z'),
    );
    expect(byKey.dpa_accepted).toMatchObject({
      met: false, blocking: false, needsAcceptance: true, appliesFrom: '2026-12-30',
    });
  });

  it('the same item blocks once the grace has run out; a never-accepted one blocks at once', async () => {
    const earlier = makeShop({ legal: COMPLETE_LEGAL, dpaAcceptance: { ...ACCEPTED_DPA, version: '2026-10-13-draft' } });
    expect((await run(earlier, new Date('2026-12-30T12:00:00Z'))).dpa_accepted).toMatchObject({ blocking: true });
    const never = await run(makeShop({ legal: COMPLETE_LEGAL, dpaAcceptance: null }), new Date('2026-12-01T12:00:00Z'));
    expect(never.dpa_accepted).toMatchObject({ met: false, blocking: true, needsAcceptance: true, appliesFrom: null });
  });

  it('a fully accepted item and a never-published item do not block or need acceptance', async () => {
    const byKey = await run(
      makeShop({ legal: COMPLETE_LEGAL, dpaAcceptance: ACCEPTED_DPA }),
      new Date('2026-12-01T12:00:00Z'),
    );
    expect(byKey.dpa_accepted).toMatchObject({ met: true, blocking: false, needsAcceptance: false, appliesFrom: null });
    // DEFAULT_PLATFORM_TERMS is mocked: nothing published
    expect(byKey.platform_terms_accepted).toMatchObject({ met: true, blocking: false, needsAcceptance: false, appliesFrom: null });
  });
});

describe('executeGetGoLiveStatus hasAnyProducts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    (findShopById as any).mockResolvedValue(makeShop());
  });

  it('is false when the shop has no products', async () => {
    (findProductsByShopId as any).mockResolvedValue([]);

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.hasAnyProducts).toBe(false);
  });

  it('is false when every product is deleted', async () => {
    (findProductsByShopId as any).mockResolvedValue([
      { isDeleted: true, isAvailable: true, allergenIds: [], additiveIds: [] },
    ]);

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.hasAnyProducts).toBe(false);
  });

  it('is true for a non-deleted product that is not on the menu (undeclared allergens/additives)', async () => {
    (findProductsByShopId as any).mockResolvedValue([{ isDeleted: false, isAvailable: true }]);

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.hasAnyProducts).toBe(true);
      expect(result.data.criteria.find((c) => c.key === 'has_products')!.met).toBe(false);
    }
  });
});

describe('executeGetGoLiveStatus onboarding status sync', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
    process.env.STRIPE_SECRET_KEY = 'sk_test_x';
  });

  it('corrects a stale pending down to not_started when nothing was submitted', async () => {
    (findShopById as any).mockResolvedValue(
      makeShop({ stripe: { connectAccountId: 'acct_1', connectOnboardingStatus: 'pending' } }),
    );
    stripeMock.retrieve.mockResolvedValue({ charges_enabled: false, details_submitted: false });

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(patchShopPath).toHaveBeenCalledWith('shop-1', '/stripe/connectOnboardingStatus', 'not_started');
  });

  it('never downgrades complete, even if the live account says otherwise', async () => {
    (findShopById as any).mockResolvedValue(
      makeShop({ stripe: { connectAccountId: 'acct_1', connectOnboardingStatus: 'complete' } }),
    );
    stripeMock.retrieve.mockResolvedValue({ charges_enabled: false, details_submitted: true });

    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);

    expect(result.ok).toBe(true);
    expect(patchShopPath).not.toHaveBeenCalled();
    if (result.ok) {
      expect(result.data.criteria.find((c) => c.key === 'stripe_connected')?.met).toBe(true);
    }
  });
});

describe('executeGetGoLiveStatus platform terms criterion', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue(ownerAccess);
  });

  async function termsCriterion(shop: any, terms: any) {
    (findShopById as any).mockResolvedValue(shop);
    (getPlatformTerms as any).mockResolvedValueOnce(terms);
    const result = await executeGetGoLiveStatus({ shopId: 'shop-1' } as any, {} as any);
    if (!result.ok) throw new Error('expected ok');
    return result.data.criteria.find((c) => c.key === 'platform_terms_accepted')!;
  }

  it('is met while nothing is published', async () => {
    expect((await termsCriterion(makeShop(), DEFAULT_PLATFORM_TERMS)).met).toBe(true);
  });

  it('is unmet once published and not yet accepted', async () => {
    expect((await termsCriterion(makeShop(), PUBLISHED_TERMS)).met).toBe(false);
  });

  it('is met once the current version is accepted', async () => {
    const shop = makeShop({ platformTermsAcceptance: ACCEPTED_TERMS });
    expect((await termsCriterion(shop, PUBLISHED_TERMS)).met).toBe(true);
  });
});
