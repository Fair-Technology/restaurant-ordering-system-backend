import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildInvoice } from '../../../src/domain/invoice/invoice';
import type { InvoiceDoc } from '../../../src/domain/invoice/invoice';
import type { Order } from '../../../src/domain/order/Order';
import { CANCEL_STATE_ERROR, REFUND_FAILED_PREFIX, REJECT_REASON_ERROR } from '../../../src/domain/order/orderErrors';
import { ACCEPTED_CARD_ORDER, CARD_SHOP, orderStore } from '../../fixtures/orders';

const m = vi.hoisted(() => ({
  authorizeShopAction: vi.fn(),
  findShopById: vi.fn(),
  createRefund: vi.fn(),
  findInvoiceById: vi.fn(),
  findInvoiceCounter: vi.fn(),
  commitInvoice: vi.fn(),
  sendEmail: vi.fn(),
  logAudit: vi.fn(),
  store: null as any,
}));

vi.mock('../../../src/application/_shared/shopAccess', () => ({
  authorizeShopAction: m.authorizeShopAction,
  toAuditActor: (a: any) => ({ actorType: a.actorType, actorId: a.actorId }),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: m.logAudit }));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: m.findShopById }));
vi.mock('../../../src/infrastructure/cosmos/order/CosmosOrderRepository', () => ({
  findOrderWithEtag: (...a: unknown[]) => m.store.findOrderWithEtag(...a),
  replaceOrderIfMatch: (...a: unknown[]) => m.store.replaceOrderIfMatch(...a),
}));
vi.mock('../../../src/infrastructure/cosmos/invoice/CosmosInvoiceRepository', () => ({
  findInvoiceById: m.findInvoiceById,
  findInvoiceCounter: m.findInvoiceCounter,
  commitInvoice: m.commitInvoice,
}));
vi.mock('../../../src/infrastructure/stripe/stripeClient', () => ({ createRefund: m.createRefund }));
vi.mock('../../../src/infrastructure/email/emailSender', () => ({
  sendEmail: m.sendEmail,
  emailTransportName: () => 'log',
}));

import { executeCancelOrder } from '../../../src/application/order/refunds/executeCancelOrder';

const http = {} as any;
const now = new Date('2026-10-05T12:00:00Z');
const ids = { shopId: 'shop-1', orderId: 'o1' };
const MANAGER = {
  ok: true,
  actor: { actorType: 'staff', actorId: 'm1', role: 'manager' },
  permissions: ['view_orders', 'refund_orders'],
};

const accepted: Order = { ...ACCEPTED_CARD_ORDER, invoiceNumber: 'R-2026-00001' };

function setup(order: Order) {
  m.store = orderStore(order);
  const original: InvoiceDoc = buildInvoice({ order, shop: CARD_SHOP, number: 'R-2026-00001', now: new Date('2026-10-05T10:05:00Z') });
  m.findInvoiceById.mockImplementation(async (_shop: string, id: string) => (id === order.id ? original : null));
}

beforeEach(() => {
  vi.resetAllMocks();
  m.authorizeShopAction.mockResolvedValue(MANAGER);
  m.findShopById.mockResolvedValue(CARD_SHOP);
  m.createRefund.mockResolvedValue({ id: 're_1' });
  m.findInvoiceCounter.mockResolvedValue({
    counter: { id: 'counter', shopId: 'shop-1', kind: 'counter', year: '2026', nextNumber: 2, updatedAt: 'x' },
    etag: 'c-1',
  });
  m.commitInvoice.mockResolvedValue('ok');
  m.sendEmail.mockResolvedValue(undefined);
  m.logAudit.mockResolvedValue(undefined);
});

describe('executeCancelOrder', () => {
  it.each(['ACCEPTED', 'READY', 'OUT_FOR_DELIVERY'] as const)('cancels a %s order with a full refund', async (state) => {
    setup({ ...accepted, state });
    const res = await executeCancelOrder({ ...ids, reason: 'item_unavailable' }, http, { now });
    expect(res.ok).toBe(true);
    expect(m.authorizeShopAction).toHaveBeenCalledWith(http, CARD_SHOP, 'refund_orders');
    expect(m.createRefund).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 1050, orderId: 'o1' }));
    const stored = m.store.current as Order;
    expect(stored.state).toBe('REFUNDED');
    expect(stored.payment.status).toBe('refunded');
    expect(stored.refunds).toHaveLength(1);
    expect(stored.refunds![0]).toEqual(
      expect.objectContaining({ amountCents: 1050, reason: 'item_unavailable', reasonCode: 'item_unavailable', stripeRefundId: 're_1' }),
    );
    expect(stored.refunds![0]).not.toHaveProperty('lines');
    if (res.ok) expect(res.data.refunds[0].reasonCode).toBe('item_unavailable');
  });

  it('refunds only what is still unrefunded', async () => {
    setup({
      ...accepted,
      payment: { ...accepted.payment, status: 'partially_refunded' },
      refunds: [{ id: 'r0', amountCents: 300, reason: 'earlier', at: '2026-10-05T11:00:00.000Z', actor: { type: 'staff', id: 'm1' }, stripeRefundId: 're_0' }],
    });
    const res = await executeCancelOrder({ ...ids, reason: 'too_busy' }, http, { now });
    expect(res.ok).toBe(true);
    expect(m.createRefund).toHaveBeenCalledWith(expect.objectContaining({ amountCents: 750 }));
    expect((m.store.current as Order).state).toBe('REFUNDED');
  });

  it('is refused without the refund_orders permission', async () => {
    setup(accepted);
    const denied = { ok: false, code: 'FORBIDDEN', error: 'no' };
    m.authorizeShopAction.mockResolvedValue(denied);
    const res = await executeCancelOrder({ ...ids, reason: 'too_busy' }, http, { now });
    expect(res).toEqual(denied);
    expect(m.createRefund).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'bored', 42])('rejects the reason %s', async (reason) => {
    setup(accepted);
    const res = await executeCancelOrder({ ...ids, reason: reason as any }, http, { now });
    expect(res).toEqual({ ok: false, code: 'INVALID_INPUT', error: REJECT_REASON_ERROR, errorCode: 'CANCEL_REASON_INVALID', field: 'reason' });
    expect(m.createRefund).not.toHaveBeenCalled();
  });

  it.each(['PLACED', 'COMPLETED', 'REJECTED', 'CANCELLED', 'REFUNDED'] as const)('rejects a %s order', async (state) => {
    setup({ ...accepted, state });
    const res = await executeCancelOrder({ ...ids, reason: 'too_busy' }, http, { now });
    expect(res).toEqual({ ok: false, code: 'CONFLICT', error: CANCEL_STATE_ERROR, errorCode: 'CANCEL_STATE_INVALID' });
    expect(m.createRefund).not.toHaveBeenCalled();
  });

  it('rejects an order whose payment is already fully refunded', async () => {
    setup({ ...accepted, payment: { ...accepted.payment, status: 'refunded' } });
    const res = await executeCancelOrder({ ...ids, reason: 'too_busy' }, http, { now });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT', errorCode: 'CANCEL_STATE_INVALID' });
    expect(m.createRefund).not.toHaveBeenCalled();
  });

  it('rejects an order that was never captured', async () => {
    setup({ ...accepted, payment: { ...accepted.payment, status: 'authorized' } });
    const res = await executeCancelOrder({ ...ids, reason: 'too_busy' }, http, { now });
    expect(res).toMatchObject({ ok: false, code: 'CONFLICT', errorCode: 'CANCEL_STATE_INVALID' });
  });

  it('fails like a refund when Stripe throws, leaving the order untouched', async () => {
    setup(accepted);
    m.createRefund.mockRejectedValue(new Error('card network down'));
    const res = await executeCancelOrder({ ...ids, reason: 'too_busy' }, http, { now });
    expect(res).toEqual({ ok: false, code: 'INVALID_INPUT', error: `${REFUND_FAILED_PREFIX}card network down`, errorCode: 'REFUND_FAILED' });
    expect(m.store.current).toEqual(accepted);
    expect(m.logAudit).not.toHaveBeenCalled();
  });

  it('logs the audit entry as order.cancel with the reason', async () => {
    setup(accepted);
    await executeCancelOrder({ ...ids, reason: 'item_unavailable' }, http, { now });
    expect(m.logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'order.cancel',
        entityId: 'o1',
        changes: [
          { field: 'refundedCents', from: 0, to: 1050 },
          { field: 'reason', from: null, to: 'item_unavailable' },
        ],
      }),
    );
  });

  it.each([
    ['de', 'Das Restaurant hat Ihre Bestellung storniert: Ein Artikel Ihrer Bestellung ist nicht mehr verfügbar.'],
    ['en', 'The restaurant has cancelled your order: An item in your order is no longer available.'],
  ] as const)('tells the guest the reason in %s', async (language, sentence) => {
    setup({ ...accepted, language } as Order);
    await executeCancelOrder({ ...ids, reason: 'item_unavailable' }, http, { now });
    expect(m.sendEmail).toHaveBeenCalled();
    const mail = m.sendEmail.mock.calls[0][0];
    expect(mail.text).toContain(sentence);
  });
});
