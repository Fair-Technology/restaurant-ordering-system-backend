import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => ({ shops: new Map<string, any>(), failWriteFor: new Set<string>() }));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({
  findAllShops: vi.fn(async () => [...store.shops.values()].map((s) => structuredClone(s))),
  findShopById: vi.fn(async (id: string) => structuredClone(store.shops.get(id) ?? null)),
  updateShop: vi.fn(async (s: any) => {
    if (store.failWriteFor.has(s.id)) throw new Error('cosmos down');
    store.shops.set(s.id, structuredClone(s));
    return s;
  }),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository', () => ({ getPlatformLegalIdentity: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository', () => ({ getPlatformTerms: vi.fn() }));
vi.mock('../../../src/infrastructure/email/emailSender', () => ({ sendEmail: vi.fn(async () => undefined) }));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock('../../../src/application/usage/orderLimitWarnings', () => ({ ownerRecipients: vi.fn(async () => ['owner@example.com']) }));
vi.mock('../../../src/application/order/_shared/declineWaitingOrders', () => ({ declineWaitingOrdersForShop: vi.fn(async () => 2) }));

import { executeLegalTakedown } from '../../../src/application/legal/legalTakedown/executeLegalTakedown';
import { buildLegalAppearedEmail, buildLegalReminderEmail, buildLegalTakedownEmail } from '../../../src/application/legal/legalTakedown/legalTakedownEmail';
import { declineWaitingOrdersForShop } from '../../../src/application/order/_shared/declineWaitingOrders';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { sendEmail } from '../../../src/infrastructure/email/emailSender';
import { updateShop } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { getPlatformLegalIdentity } from '../../../src/infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../src/infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { DEFAULT_PLATFORM_LEGAL_IDENTITY } from '../../../src/domain/legal/PlatformLegalIdentity';
import { DPA_VERSIONS } from '../../../src/domain/legal/platformDocuments';
import { shopRefusalForPaidCheckout } from '../../../src/domain/order/shopAvailability';
import { isShopOffline } from '../../../src/domain/shop/Shop';
import { ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_IDENTITY, COMPLETE_LEGAL, PUBLISHED_TERMS } from '../../fixtures/legal';
import { CARD_SHOP } from '../../fixtures/orders';

const at = (iso: string) => new Date(iso);
/** Fully accepted, running shop. */
const COMPLIANT = { ...CARD_SHOP, dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY, platformTermsAcceptance: ACCEPTED_TERMS };
/** Accepted the 2026-10-13 DPA: the 2026-11-30 version is due 2026-12-30. */
const OLD_DPA = { ...ACCEPTED_DPA, version: DPA_VERSIONS[1].version };
/** Accepted the first DPA draft: the 2026-10-13 version was due 2026-11-12, so it is overdue on 2026-12-01. */
const OVERDUE_DPA = { ...ACCEPTED_DPA, version: DPA_VERSIONS[0].version };

const put = (shop: any) => store.shops.set(shop.id, structuredClone(shop));
const get = (id = 'shop-1') => store.shops.get(id);
const tags = () => (sendEmail as any).mock.calls.map((c: any[]) => c[0].tag);

beforeEach(() => {
  vi.clearAllMocks();
  store.shops.clear();
  store.failWriteFor.clear();
  (sendEmail as any).mockResolvedValue(undefined);
  (getPlatformLegalIdentity as any).mockResolvedValue(COMPLETE_IDENTITY);
  (getPlatformTerms as any).mockResolvedValue(PUBLISHED_TERMS);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('executeLegalTakedown: the takedown', () => {
  it('takes a running shop offline once a document is overdue, with flags, audit, declines and an email', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA });
    const now = at('2026-12-01T12:00:00Z');
    const res = await executeLegalTakedown({ now });
    expect(res).toMatchObject({ shopsTakenOffline: 1, ordersDeclined: 2, failures: 0 });
    expect(get()).toMatchObject({ isPaused: true, offlineLegalOverdue: true, offlineLegalOverdueAt: now.toISOString() });
    expect(get().offlineBySuperadmin).toBeUndefined();
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith({
      shopId: 'shop-1',
      actorType: 'system',
      actorId: 'legalTakedown',
      action: 'shop.legal_takedown',
      entityType: 'shop',
      entityId: 'shop-1',
      entityName: 'Ma Pasta',
      changes: [
        { field: 'isPaused', from: false, to: true },
        { field: 'offlineLegalOverdue', from: false, to: true },
      ],
    });
    expect(declineWaitingOrdersForShop).toHaveBeenCalledWith(expect.objectContaining({ id: 'shop-1', isPaused: true }), now);
    expect(tags()).toEqual(['legal_overdue_takedown']);
    expect((sendEmail as any).mock.calls[0][0].text).toContain('/shops/shop-1/legal');
    expect((sendEmail as any).mock.calls[0][0].to).toEqual(['owner@example.com']);
  });

  it('leaves a compliant shop alone: no write, no email', async () => {
    put(COMPLIANT);
    const res = await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(res).toEqual({ shopsTakenOffline: 0, ordersDeclined: 0, emailsSent: 0, failures: 0 });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it('grandfathers a running shop that never accepted: not before 2026-12-31 Berlin, taken down on it', async () => {
    put({ ...COMPLIANT, platformTermsAcceptance: null });
    await executeLegalTakedown({ now: at('2026-12-30T22:59:00Z') }); // 30 Dec Berlin
    expect(get().isPaused).toBe(false);
    await executeLegalTakedown({ now: at('2026-12-30T23:00:00Z') }); // 31 Dec Berlin, still 30 Dec UTC
    expect(get()).toMatchObject({ isPaused: true, offlineLegalOverdue: true });
  });

  it('two versions of one document in one window: the oldest deadline wins', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA });
    await executeLegalTakedown({ now: at('2026-11-11T12:00:00Z') });
    expect(get().isPaused).toBe(false); // 2026-10-13 + 30 = 2026-11-12 not yet
    await executeLegalTakedown({ now: at('2026-11-12T12:00:00Z') });
    expect(get().isPaused).toBe(true); // not 2026-11-30 + 30
  });

  it('with different deadlines the earliest takes the shop down; the others keep their own warnings', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA, platformTermsAcceptance: null });
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(get()).toMatchObject({ isPaused: true, offlineLegalOverdue: true });
    expect(tags().sort()).toEqual(['legal_overdue_appeared', 'legal_overdue_takedown']);
    expect((sendEmail as any).mock.calls.find((c: any[]) => c[0].tag === 'legal_overdue_takedown')[0].text).toContain('Auftragsverarbeitungsvertrag');

    // The shop is offline now but still tracked: platform terms (grandfathered to 31 Dec) reach day 14.
    (sendEmail as any).mockClear();
    await executeLegalTakedown({ now: at('2026-12-17T12:00:00Z') });
    expect(tags()).toEqual(['legal_overdue_14d']);
    expect(logAudit).toHaveBeenCalledTimes(1); // no second takedown
  });

  it('a self-paused shop is left alone, with no flag, audit or email', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA, isPaused: true, pausedMessage: 'Holiday' });
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(get().offlineLegalOverdue).toBeUndefined();
    expect(get().pausedMessage).toBe('Holiday');
    expect(updateShop).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('a deleted shop is skipped', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA, isDeleted: true });
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(updateShop).not.toHaveBeenCalled();
  });

  it.each([
    ['platform identity', DEFAULT_PLATFORM_LEGAL_IDENTITY, COMPLETE_LEGAL],
    ['Impressum', COMPLETE_IDENTITY, { ...COMPLETE_LEGAL, impressum: null }],
  ])('never takes down or emails for the privacy notice while the %s is incomplete', async (_n, identity, legal) => {
    (getPlatformLegalIdentity as any).mockResolvedValue(identity);
    put({ ...COMPLIANT, legal, privacyNoticeAcceptance: null });
    for (const iso of ['2026-12-01T12:00:00Z', '2026-12-31T12:00:00Z', '2027-06-01T12:00:00Z']) {
      await executeLegalTakedown({ now: at(iso) });
    }
    expect(get().isPaused).toBe(false);
    expect(get().offlineLegalOverdue).toBeUndefined();
    expect(updateShop).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('a superadmin takedown and a legal-overdue takedown can both apply, in either order', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA, offlineBySuperadmin: true, offlineBySuperadminReason: 'abuse' });
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(get()).toMatchObject({ isPaused: true, offlineLegalOverdue: true, offlineBySuperadmin: true, offlineBySuperadminReason: 'abuse' });
    expect(isShopOffline(get())).toBe(true);
    // Lifting the superadmin reason later leaves the legal one standing, and vice versa.
    const { offlineBySuperadmin: _a, ...withoutSuperadmin } = get();
    expect(isShopOffline(withoutSuperadmin)).toBe(true);
    expect(withoutSuperadmin.offlineLegalOverdue).toBe(true);
  });

  it('is fully idempotent: the same run twice writes, audits and emails once', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA, platformTermsAcceptance: null });
    const now = at('2026-12-01T12:00:00Z');
    await executeLegalTakedown({ now });
    const writes = (updateShop as any).mock.calls.length;
    const mails = (sendEmail as any).mock.calls.length;
    const second = await executeLegalTakedown({ now });
    expect(second).toEqual({ shopsTakenOffline: 0, ordersDeclined: 0, emailsSent: 0, failures: 0 });
    expect((updateShop as any).mock.calls.length).toBe(writes);
    expect((sendEmail as any).mock.calls.length).toBe(mails);
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(declineWaitingOrdersForShop).toHaveBeenCalledTimes(1);
  });

  it("one shop's failure does not stop the others", async () => {
    put({ ...COMPLIANT, id: 'bad', dpaAcceptance: OVERDUE_DPA });
    put({ ...COMPLIANT, id: 'good', dpaAcceptance: OVERDUE_DPA });
    store.failWriteFor.add('bad');
    const res = await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(res).toMatchObject({ shopsTakenOffline: 1, failures: 1 });
    expect(get('good').isPaused).toBe(true);
    expect(get('bad').isPaused).toBe(false);
  });

  it('a failing email never blocks the takedown or the loop', async () => {
    (sendEmail as any).mockRejectedValue(new Error('acs down'));
    put({ ...COMPLIANT, id: 'a', dpaAcceptance: OVERDUE_DPA });
    put({ ...COMPLIANT, id: 'b', dpaAcceptance: OVERDUE_DPA });
    const res = await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(res).toMatchObject({ shopsTakenOffline: 2, emailsSent: 0, failures: 0 });
  });
});

describe('executeLegalTakedown: owner accepts between runs', () => {
  it('an acceptance before the deadline means the next run does not take the shop down', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA });
    await executeLegalTakedown({ now: at('2026-11-11T12:00:00Z') });
    expect(get().isPaused).toBe(false);
    put({ ...get(), dpaAcceptance: ACCEPTED_DPA }); // the owner accepts the current version
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(get().isPaused).toBe(false);
    expect(tags()).not.toContain('legal_overdue_takedown');
  });
});

describe('executeLegalTakedown: what happens to orders and checkout', () => {
  it('declines only through the PLACED-only helper and the shop it is handed is already paused', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA });
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    const handed = (declineWaitingOrdersForShop as any).mock.calls[0][0];
    expect(handed.isPaused).toBe(true);
  });

  it('a checkout session created before the takedown is refused afterwards, by the same check as a superadmin takedown', async () => {
    const session = { createdAt: '2026-12-01T08:00:00Z', scheduledFor: null, fulfilmentMode: 'collection' } as any;
    expect(shopRefusalForPaidCheckout(COMPLIANT as any, session, at('2026-12-01T09:00:00Z'))).not.toBe('offline');
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA });
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(isShopOffline(get())).toBe(true); // what checkout and quote check for a NEW order
    expect(shopRefusalForPaidCheckout(get(), session, at('2026-12-01T12:05:00Z'))).toBe('offline'); // what a paid-but-unconfirmed session meets
    expect(shopRefusalForPaidCheckout({ ...COMPLIANT, offlineBySuperadmin: true } as any, session, at('2026-12-01T12:05:00Z'))).toBe('offline_by_superadmin');
  });
});

describe('executeLegalTakedown: warning emails', () => {
  const DEADLINE_30_DEC = { ...COMPLIANT, dpaAcceptance: OLD_DPA }; // deadline 2026-12-30

  it('sends appeared, then 14 days, then 3 days, each once', async () => {
    put(DEADLINE_30_DEC);
    await executeLegalTakedown({ now: at('2026-12-02T12:00:00Z') });
    await executeLegalTakedown({ now: at('2026-12-03T12:00:00Z') });
    expect(tags()).toEqual(['legal_overdue_appeared']);
    await executeLegalTakedown({ now: at('2026-12-15T12:00:00Z') }); // 15 days left
    expect(tags()).toEqual(['legal_overdue_appeared']);
    await executeLegalTakedown({ now: at('2026-12-16T12:00:00Z') }); // exactly 14
    await executeLegalTakedown({ now: at('2026-12-17T12:00:00Z') });
    expect(tags()).toEqual(['legal_overdue_appeared', 'legal_overdue_14d']);
    await executeLegalTakedown({ now: at('2026-12-27T12:00:00Z') }); // exactly 3
    await executeLegalTakedown({ now: at('2026-12-28T12:00:00Z') });
    expect(tags()).toEqual(['legal_overdue_appeared', 'legal_overdue_14d', 'legal_overdue_3d']);
    expect(get().isPaused).toBe(false);
  });

  it('a missed run still sends the due warning exactly once (the latest one), never twice', async () => {
    put(DEADLINE_30_DEC);
    await executeLegalTakedown({ now: at('2026-12-28T12:00:00Z') }); // first ever run, 2 days left
    await executeLegalTakedown({ now: at('2026-12-28T18:00:00Z') });
    await executeLegalTakedown({ now: at('2026-12-29T12:00:00Z') });
    expect(tags()).toEqual(['legal_overdue_3d']);
    expect(get().legalOverdueNotices.dpa).toEqual({ version: expect.any(String), appeared: true, day14: true, day3: true });
  });

  it('a new version of the document re-arms all three flags', async () => {
    put({ ...DEADLINE_30_DEC, legalOverdueNotices: { dpa: { version: 'older-version', appeared: true, day14: true, day3: true } } });
    await executeLegalTakedown({ now: at('2026-12-02T12:00:00Z') });
    expect(tags()).toEqual(['legal_overdue_appeared']);
    expect(get().legalOverdueNotices.dpa.version).toBe(DPA_VERSIONS[DPA_VERSIONS.length - 1].version);
  });

  it('a version already overdue the first time it is seen sends only the takedown email', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OVERDUE_DPA });
    await executeLegalTakedown({ now: at('2026-12-01T12:00:00Z') });
    expect(tags()).toEqual(['legal_overdue_takedown']);
    expect(get().legalOverdueNotices.dpa).toMatchObject({ appeared: true, day14: true, day3: true });
  });

  it('only owners are written to, and one email per document per run', async () => {
    put({ ...COMPLIANT, dpaAcceptance: OLD_DPA, platformTermsAcceptance: null, privacyNoticeAcceptance: null });
    await executeLegalTakedown({ now: at('2026-12-02T12:00:00Z') });
    expect(sendEmail).toHaveBeenCalledTimes(3);
    for (const c of (sendEmail as any).mock.calls) expect(c[0].to).toEqual(['owner@example.com']);
  });
});

describe('legal-overdue email wording', () => {
  const de = { name: 'Ma Pasta', menuLanguages: ['de'] } as any;
  const en = { name: 'Ma Pasta', menuLanguages: ['en'] } as any;
  const url = 'https://admin.example/shops/shop-1/legal';

  it('names the document and the date, links the Legal page, in the shop language', () => {
    const a = buildLegalAppearedEmail({ shop: en, document: 'dpa', deadline: '2026-12-30', url });
    expect(a.subject).toContain('data processing agreement');
    expect(a.text).toContain('30 Dec 2026');
    expect(a.text).toContain(url);
    const r = buildLegalReminderEmail({ shop: de, document: 'privacy_notice', deadline: '2026-12-30', days: 3, url });
    expect(r.subject).toContain('Datenschutzerklärung');
    expect(r.subject).toContain('3 Tage');
    expect(r.text).toContain('30.12.2026');
    const t = buildLegalTakedownEmail({ shop: en, documents: ['dpa', 'platform_terms'], date: '2026-12-31', url });
    expect(t.text).toContain('data processing agreement (DPA) and platform terms and conditions');
    expect(t.text).toContain('31 Dec 2026');
  });
});
