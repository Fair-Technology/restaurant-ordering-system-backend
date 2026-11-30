import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: vi.fn(),
  toAuditActor: (a: { actorType: string; actorId: string }) => ({ actorType: a.actorType, actorId: a.actorId }),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(async () => undefined) }));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/promotion/CosmosPromotionRepository', () => ({
  findPromotions: vi.fn(),
  findPromotionsWithEtag: vi.fn(),
  createPromotions: vi.fn(),
  replacePromotionsIfMatch: vi.fn(),
}));
vi.mock('../../../src/infrastructure/cosmos/order/CosmosOrderRepository', () => ({ listDiscountUseRows: vi.fn(), findDiscountUseRows: vi.fn() }));

import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { authorizeShopAction } from '../../../src/application/_shared/shopAccess';
import { executeCreateDiscountCode } from '../../../src/application/promotion/createDiscountCode/executeCreateDiscountCode';
import { executeDeleteDiscountCode } from '../../../src/application/promotion/deleteDiscountCode/executeDeleteDiscountCode';
import { executeGetPromotions } from '../../../src/application/promotion/getPromotions/executeGetPromotions';
import { executeSetDiscountCodeActive } from '../../../src/application/promotion/setDiscountCodeActive/executeSetDiscountCodeActive';
import { executeUpdateLoyalty } from '../../../src/application/promotion/updateLoyalty/executeUpdateLoyalty';
import {
  DISCOUNT_CODE_EXISTS_ERROR,
  DISCOUNT_CODE_LIMIT_ERROR,
  DISCOUNT_CODE_NOT_FOUND_ERROR,
  DISCOUNT_CODE_USED_ERROR,
} from '../../../src/domain/promotion/promotions';
import { findDiscountUseRows, listDiscountUseRows } from '../../../src/infrastructure/cosmos/order/CosmosOrderRepository';
import {
  createPromotions,
  findPromotions,
  findPromotionsWithEtag,
  replacePromotionsIfMatch,
} from '../../../src/infrastructure/cosmos/promotion/CosmosPromotionRepository';
import { findShopById } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { CARD_SHOP, PROMOTIONS, PROMO_CODE } from '../../fixtures/orders';

const http = {} as any;
const now = new Date('2026-10-09T10:00:00Z');
const OWNER = { ok: true, actor: { actorType: 'owner', actorId: 'u1', role: 'owner' }, permissions: ['manage_shop'] };
const withDoc = (doc: unknown) => (findPromotionsWithEtag as any).mockResolvedValue({ doc, etag: 'e1' });

describe('promotion endpoints', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findShopById as any).mockResolvedValue(CARD_SHOP);
    (authorizeShopAction as any).mockResolvedValue(OWNER);
    (findPromotionsWithEtag as any).mockResolvedValue(null);
    (findPromotions as any).mockResolvedValue(null);
    (createPromotions as any).mockResolvedValue('ok');
    (replacePromotionsIfMatch as any).mockResolvedValue('ok');
    (listDiscountUseRows as any).mockResolvedValue([]);
    (findDiscountUseRows as any).mockResolvedValue([]);
  });

  it('an owner creates a code', async () => {
    const res = await executeCreateDiscountCode(
      { shopId: 'shop-1', body: { code: 'welcome10', kind: 'percent', percent: 10 }, now },
      http,
    );
    expect(res.ok).toBe(true);
    expect(authorizeShopAction).toHaveBeenCalledWith(http, CARD_SHOP, 'manage_shop', {});
    expect(createPromotions).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'promotions_shop-1',
        kind: 'shop_promotions',
        shopId: 'shop-1',
        loyalty: null,
        codes: [expect.objectContaining({ code: 'WELCOME10', percent: 10, perEmailLimit: 1, active: true })],
      }),
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'promotion.code_create', changes: [{ field: 'code', from: null, to: 'WELCOME10' }] }),
    );
  });

  it('a code name is used only once per restaurant', async () => {
    withDoc({ ...PROMOTIONS, codes: [{ ...PROMO_CODE, active: false }] });
    const res = await executeCreateDiscountCode(
      { shopId: 'shop-1', body: { code: 'WELCOME10', kind: 'percent', percent: 5 }, now },
      http,
    );
    expect(res).toEqual({ ok: false, code: 'CONFLICT', error: DISCOUNT_CODE_EXISTS_ERROR, errorCode: 'DISCOUNT_CODE_EXISTS', field: 'code' });
  });

  it('at most 50 codes', async () => {
    withDoc({
      ...PROMOTIONS,
      codes: Array.from({ length: 50 }, (_, i) => ({ ...PROMO_CODE, id: `c${i}`, code: `CODE${i}` })),
    });
    const res = await executeCreateDiscountCode(
      { shopId: 'shop-1', body: { code: 'EXTRA', kind: 'percent', percent: 5 }, now },
      http,
    );
    expect(res).toEqual({ ok: false, code: 'INVALID_INPUT', error: DISCOUNT_CODE_LIMIT_ERROR, errorCode: 'DISCOUNT_CODE_MAX_REACHED', max: 50 });
  });

  it('a code is switched off and nothing else changes', async () => {
    withDoc(PROMOTIONS);
    const res = await executeSetDiscountCodeActive({ shopId: 'shop-1', codeId: 'code-1', body: { active: false }, now }, http);
    expect(res.ok).toBe(true);
    expect(replacePromotionsIfMatch).toHaveBeenCalledWith(
      { ...PROMOTIONS, codes: [{ ...PROMO_CODE, active: false }], updatedAt: '2026-10-09T10:00:00.000Z' },
      'e1',
    );
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'promotion.code_update',
        changes: [{ field: 'WELCOME10 active', from: true, to: false }],
      }),
    );
  });

  it('an unknown code id is not found', async () => {
    withDoc(PROMOTIONS);
    const res = await executeSetDiscountCodeActive({ shopId: 'shop-1', codeId: 'nope', body: { active: false }, now }, http);
    expect(res).toEqual({ ok: false, code: 'NOT_FOUND', error: DISCOUNT_CODE_NOT_FOUND_ERROR });
  });

  it('a clash with another save is retried', async () => {
    withDoc(PROMOTIONS);
    (replacePromotionsIfMatch as any).mockResolvedValueOnce('conflict').mockResolvedValueOnce('ok');
    const res = await executeSetDiscountCodeActive({ shopId: 'shop-1', codeId: 'code-1', body: { active: false }, now }, http);
    expect(res.ok).toBe(true);
    expect(findPromotionsWithEtag).toHaveBeenCalledTimes(2);
  });

  it('a bad loyalty value carries a stable errorCode and its field', async () => {
    withDoc({ ...PROMOTIONS, loyalty: null });
    const res = await executeUpdateLoyalty({ shopId: 'shop-1', body: { everyOrders: 1 }, now }, http);
    expect(res).toMatchObject({ ok: false, code: 'INVALID_INPUT', errorCode: 'LOYALTY_EVERY_ORDERS_INVALID', field: 'everyOrders' });
  });

  it('loyalty is saved and restarts its count when switched on', async () => {
    withDoc({ ...PROMOTIONS, loyalty: null });
    const res = await executeUpdateLoyalty(
      { shopId: 'shop-1', body: { enabled: true, everyOrders: 5, rewardCents: 500 }, now },
      http,
    );
    expect(res.ok).toBe(true);
    expect((replacePromotionsIfMatch as any).mock.calls[0][0].loyalty).toEqual({
      enabled: true,
      everyOrders: 5,
      rewardCents: 500,
      validDays: 90,
      since: '2026-10-09T10:00:00.000Z',
    });
    expect(logAudit).toHaveBeenCalledWith(expect.objectContaining({ action: 'promotion.loyalty_update' }));
  });

  it('only people who manage the shop', async () => {
    const refusal = { ok: false, code: 'FORBIDDEN', error: 'Forbidden' };
    (authorizeShopAction as any).mockResolvedValue(refusal);
    const res = await executeCreateDiscountCode(
      { shopId: 'shop-1', body: { code: 'WELCOME10', kind: 'percent', percent: 10 }, now },
      http,
    );
    expect(res).toEqual(refusal);
    expect(createPromotions).not.toHaveBeenCalled();
  });

  it('lists codes with how often they were used', async () => {
    (findPromotions as any).mockResolvedValue(PROMOTIONS);
    (listDiscountUseRows as any).mockResolvedValue([
      { code: 'WELCOME10', state: 'COMPLETED', acceptedAt: 'x' },
      { code: 'WELCOME10', state: 'REJECTED' },
      { code: 'L-ABCD2345', state: 'PLACED' },
    ]);
    const res = await executeGetPromotions({ shopId: 'shop-1' }, http);
    expect(res.ok && res.data.codes[0].uses).toBe(1);
    expect(res.ok && res.data.loyalty.since).toBe('2026-10-01T00:00:00.000Z');
  });

  it('a restaurant without discounts gets empty defaults', async () => {
    const res = await executeGetPromotions({ shopId: 'shop-1' }, http);
    expect(res.ok && res.data).toEqual({
      codes: [],
      loyalty: { enabled: false, everyOrders: 5, rewardCents: 500, validDays: 90, since: null },
    });
  });

  describe('deleting a code', () => {
    const del = () => executeDeleteDiscountCode({ shopId: 'shop-1', codeId: 'code-1', now }, http);
    const refusedAsUsed = { ok: false, code: 'CONFLICT', errorCode: 'DISCOUNT_CODE_USED', error: DISCOUNT_CODE_USED_ERROR };

    it('removes a code with no uses and audits it', async () => {
      withDoc(PROMOTIONS);
      (findPromotions as any).mockResolvedValue({ ...PROMOTIONS, codes: [] });
      const res = await del();
      expect(res.ok).toBe(true);
      expect(findDiscountUseRows).toHaveBeenCalledWith('shop-1', 'WELCOME10');
      expect(authorizeShopAction).toHaveBeenCalledWith(http, CARD_SHOP, 'manage_shop', {});
      expect(replacePromotionsIfMatch).toHaveBeenCalledWith(expect.objectContaining({ codes: [] }), 'e1');
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'promotion.code_delete',
          entityType: 'shop',
          entityId: 'shop-1',
          changes: [{ field: 'code', from: 'WELCOME10', to: null }],
        }),
      );
      if (res.ok) expect(res.data.codes).toEqual([]);
    });

    it('refuses a code that has been used and leaves the document alone', async () => {
      withDoc(PROMOTIONS);
      (findDiscountUseRows as any).mockResolvedValue([{ state: 'COMPLETED', acceptedAt: '2026-10-05T10:00:00Z', customerEmail: 'a@b.de' }]);
      expect(await del()).toEqual(refusedAsUsed);
      expect(replacePromotionsIfMatch).not.toHaveBeenCalled();
      expect(createPromotions).not.toHaveBeenCalled();
      expect(logAudit).not.toHaveBeenCalled();
    });

    it('refuses a code held by an unfinished order (placed, not yet accepted)', async () => {
      withDoc(PROMOTIONS);
      (findDiscountUseRows as any).mockResolvedValue([{ state: 'PLACED', acceptedAt: null, customerEmail: 'a@b.de' }]);
      expect(await del()).toEqual(refusedAsUsed);
      expect(replacePromotionsIfMatch).not.toHaveBeenCalled();
    });

    it('rejected and cancelled never-accepted orders do not block the delete', async () => {
      withDoc(PROMOTIONS);
      (findDiscountUseRows as any).mockResolvedValue([
        { state: 'REJECTED', acceptedAt: null, customerEmail: 'a@b.de' },
        { state: 'CANCELLED', customerEmail: 'c@d.de' },
      ]);
      expect((await del()).ok).toBe(true);
      expect(replacePromotionsIfMatch).toHaveBeenCalledWith(expect.objectContaining({ codes: [] }), 'e1');
    });

    it('an unknown code id is not found', async () => {
      withDoc(PROMOTIONS);
      const res = await executeDeleteDiscountCode({ shopId: 'shop-1', codeId: 'nope', now }, http);
      expect(res).toEqual({ ok: false, code: 'NOT_FOUND', error: DISCOUNT_CODE_NOT_FOUND_ERROR });
      expect(findDiscountUseRows).not.toHaveBeenCalled();
      expect(replacePromotionsIfMatch).not.toHaveBeenCalled();
    });

    it('a code deleted by someone else between the check and the write is not found', async () => {
      (findPromotionsWithEtag as any)
        .mockResolvedValueOnce({ doc: PROMOTIONS, etag: 'e1' })
        .mockResolvedValueOnce({ doc: { ...PROMOTIONS, codes: [] }, etag: 'e2' });
      expect(await del()).toEqual({ ok: false, code: 'NOT_FOUND', error: DISCOUNT_CODE_NOT_FOUND_ERROR });
      expect(replacePromotionsIfMatch).not.toHaveBeenCalled();
    });

    it('only people who manage the shop', async () => {
      const refusal = { ok: false, code: 'FORBIDDEN', error: 'Forbidden' };
      (authorizeShopAction as any).mockResolvedValue(refusal);
      expect(await del()).toEqual(refusal);
      expect(findPromotionsWithEtag).not.toHaveBeenCalled();
      expect(replacePromotionsIfMatch).not.toHaveBeenCalled();
    });

    it('frees a slot in the 50-code limit and the same code can be created again', async () => {
      const fifty = Array.from({ length: 50 }, (_, i) => ({ ...PROMO_CODE, id: `c${i}`, code: `CODE${i}` }));
      withDoc({ ...PROMOTIONS, codes: fifty });
      const res = await executeDeleteDiscountCode({ shopId: 'shop-1', codeId: 'c7', now }, http);
      expect(res.ok).toBe(true);
      const written = (replacePromotionsIfMatch as any).mock.calls[0][0];
      expect(written.codes).toHaveLength(49);
      withDoc(written);
      const again = await executeCreateDiscountCode(
        { shopId: 'shop-1', body: { code: 'code7', kind: 'percent', percent: 10 }, now },
        http,
      );
      expect(again.ok).toBe(true);
      expect((replacePromotionsIfMatch as any).mock.calls[1][0].codes).toHaveLength(50);
    });
  });
});
