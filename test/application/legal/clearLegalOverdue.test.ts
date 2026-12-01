import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
  toAuditActor: (a: any) => ({ actorType: a.actorType, actorId: a.actorId }),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findShopById: vi.fn(),
  updateShop: vi.fn(async (s: any) => s),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository', () => ({ getPlatformTerms: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', () => ({ getPlatformLegalIdentity: vi.fn() }));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(), diffFields: vi.fn(() => []) }));

import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { findShopById, updateShop } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { getPlatformLegalIdentity } from '../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { clearLegalOverdueIfResolved } from '../../../src/application/legal/clearLegalOverdueIfResolved';
import { executeAcceptDpa } from '../../../src/application/legal/acceptDpa/executeAcceptDpa';
import { executeAcceptPrivacyNotice } from '../../../src/application/legal/acceptPrivacyNotice/executeAcceptPrivacyNotice';
import { executeAcceptPlatformTerms } from '../../../src/application/legal/acceptPlatformTerms/executeAcceptPlatformTerms';
import { CURRENT_DPA, DPA_VERSIONS } from '../../../src/domain/legal/platformDocuments';
import { PRIVACY_TEMPLATE_VERSION } from '../../../src/domain/legal/privacyNotice';
import { ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_IDENTITY, PUBLISHED_TERMS, PUBLISHED_VERSION } from '../../fixtures/legal';
import { CARD_SHOP } from '../../fixtures/orders';

const now = new Date('2026-12-01T12:00:00Z');
const OVERDUE_DPA = { ...ACCEPTED_DPA, version: DPA_VERSIONS[0].version };
const OLD_PRIVACY = { ...ACCEPTED_PRIVACY, version: '2026-09-01' }; // due 2026-12-30: grace, not overdue
const OLD_TERMS = { ...ACCEPTED_TERMS, version: 'terms-v0' };
/** Offline for legal reasons; everything accepted except what the test overrides. */
const taken = (o: any = {}) => ({
  ...CARD_SHOP,
  isPaused: true,
  offlineLegalOverdue: true,
  offlineLegalOverdueAt: '2026-12-01T03:00:00.000Z',
  dpaAcceptance: ACCEPTED_DPA,
  privacyNoticeAcceptance: ACCEPTED_PRIVACY,
  platformTermsAcceptance: ACCEPTED_TERMS,
  ...o,
});

describe('clearLegalOverdueIfResolved', () => {
  it('clears the reason flag, keeps isPaused, reports the audit row', () => {
    const r = clearLegalOverdueIfResolved(taken(), COMPLETE_IDENTITY, PUBLISHED_TERMS, now);
    expect(r.shop.offlineLegalOverdue).toBeUndefined();
    expect('offlineLegalOverdueAt' in r.shop).toBe(false);
    expect(r.shop.isPaused).toBe(true);
    expect(r.changes).toEqual([{ field: 'offlineLegalOverdue', from: true, to: false }]);
  });
  it('does not clear while another of the three is still overdue', () => {
    const shop = taken({ dpaAcceptance: OVERDUE_DPA });
    const r = clearLegalOverdueIfResolved(shop, COMPLETE_IDENTITY, PUBLISHED_TERMS, now);
    expect(r.shop).toBe(shop);
    expect(r.changes).toEqual([]);
  });
  it('clears when what is left is only inside its own notice period', () => {
    const r = clearLegalOverdueIfResolved(taken({ privacyNoticeAcceptance: OLD_PRIVACY }), COMPLETE_IDENTITY, PUBLISHED_TERMS, now);
    expect(r.shop.offlineLegalOverdue).toBeUndefined();
  });
  it('never touches offlineBySuperadmin, and does nothing for a shop that was not taken down for legal reasons', () => {
    const both = clearLegalOverdueIfResolved(taken({ offlineBySuperadmin: true, offlineBySuperadminReason: 'x' }), COMPLETE_IDENTITY, PUBLISHED_TERMS, now);
    expect(both.shop).toMatchObject({ offlineBySuperadmin: true, offlineBySuperadminReason: 'x', isPaused: true });
    const plain = { ...CARD_SHOP, offlineBySuperadmin: true };
    expect(clearLegalOverdueIfResolved(plain, COMPLETE_IDENTITY, PUBLISHED_TERMS, now).shop).toBe(plain);
  });
});

describe('accepting an overdue document', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (authorizeShopAction as any).mockResolvedValue({ ok: true, actor: { actorType: 'owner', actorId: 'u1', role: 'owner' }, permissions: [] });
    (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
    (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
    (updateShop as any).mockImplementation(async (s: any) => s);
  });

  const cases = [
    ['DPA', 'dpaAcceptance', OVERDUE_DPA, (v: string) => executeAcceptDpa({ shopId: 'shop-1', version: v, now }, {} as any), CURRENT_DPA.version, 'shop.dpa_accept'],
    ['privacy notice', 'privacyNoticeAcceptance', { ...OLD_PRIVACY }, (v: string) => executeAcceptPrivacyNotice({ shopId: 'shop-1', version: v, now }, {} as any), PRIVACY_TEMPLATE_VERSION, 'shop.privacy_notice_accept'],
    ['platform terms', 'platformTermsAcceptance', OLD_TERMS, (v: string) => executeAcceptPlatformTerms({ shopId: 'shop-1', version: v, now }, {} as any), PUBLISHED_VERSION.version, 'shop.platform_terms_accept'],
  ] as const;

  it.each(cases)('accepting the %s lifts only the legal reason, in the same write, and audits it', async (_n, field, stale, run, version, action) => {
    // Overdue: the DPA (due 2026-11-12); the other two stale ones are accepted via the case's own override.
    const shop = field === 'dpaAcceptance' ? taken({ dpaAcceptance: stale }) : taken({ [field]: stale, dpaAcceptance: ACCEPTED_DPA });
    (findShopById as any).mockResolvedValue({ ...shop, offlineBySuperadmin: true });
    const r = await run(version);
    expect(r.ok).toBe(true);
    expect(updateShop).toHaveBeenCalledTimes(1);
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved[field].version).toBe(version);
    expect(saved.offlineLegalOverdue).toBeUndefined();
    expect(saved.offlineLegalOverdueAt).toBeUndefined();
    expect(saved.isPaused).toBe(true); // stays offline: the owner switches it on
    expect(saved.offlineBySuperadmin).toBe(true); // never touched
    const audit = (logAudit as any).mock.calls[0][0];
    expect(audit.action).toBe(action);
    expect(audit.changes).toContainEqual({ field: 'offlineLegalOverdue', from: true, to: false });
  });

  it('accepting one document keeps the flag while another is still overdue', async () => {
    (findShopById as any).mockResolvedValue(taken({ dpaAcceptance: OVERDUE_DPA, platformTermsAcceptance: { ...OLD_TERMS } }));
    // platform terms accepted now; the DPA (overdue 2026-11-12) remains
    // (terms-v0 is unknown to the history, so it is treated as the oldest known version)
    const r = await executeAcceptPlatformTerms({ shopId: 'shop-1', version: PUBLISHED_VERSION.version, now }, {} as any);
    expect(r.ok).toBe(true);
    const saved = (updateShop as any).mock.calls[0][0];
    expect(saved.offlineLegalOverdue).toBe(true);
    expect(saved.offlineLegalOverdueAt).toBe('2026-12-01T03:00:00.000Z');
    expect((logAudit as any).mock.calls[0][0].changes).toHaveLength(1);
  });
});
