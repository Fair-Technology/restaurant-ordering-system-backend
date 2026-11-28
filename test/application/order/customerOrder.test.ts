import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/usage/CosmosSlotPlacesRepository', () => ({
  findSlotPlacesWithEtag: vi.fn(async () => null),
  createSlotPlaces: vi.fn(async () => 'ok'),
  replaceSlotPlacesIfMatch: vi.fn(async () => 'ok'),
}));
vi.mock('../../../src/infrastructure/cosmos/shop/CosmosShopRepository', () => ({ findShopById: vi.fn() }));
vi.mock('../../../src/infrastructure/cosmos/order/CosmosCheckoutSessionRepository', () => ({
  findCheckoutSessionById: vi.fn(async () => null),
}));
vi.mock('../../../src/infrastructure/cosmos/order/CosmosOrderRepository', () => ({
  findOrderById: vi.fn(),
  findOrderWithEtag: vi.fn(),
  replaceOrderIfMatch: vi.fn(),
}));
vi.mock('../../../src/infrastructure/stripe/stripeClient', () => ({
  capturePaymentIntent: vi.fn(async () => undefined),
  releaseAuthorization: vi.fn(async () => 'canceled'),
  createRefund: vi.fn(async () => ({ id: 're_1' })),
  listPaymentRefunds: vi.fn(async () => []),
  isRetryableStripeError: (e: any) => ['StripeConnectionError', 'StripeAPIError', 'StripeRateLimitError'].includes(e?.type),
}));
vi.mock('../../../src/infrastructure/email/emailSender', () => ({
  sendEmail: vi.fn(async () => undefined),
  emailTransportName: () => 'log',
}));

vi.mock('../../../src/application/order/reconcile/reconcileCheckoutSession', () => ({ reconcileCheckoutSession: vi.fn() }));

import { reconcileCheckoutSession } from '../../../src/application/order/reconcile/reconcileCheckoutSession';
import { executeCancelCustomerOrder } from '../../../src/application/order/customer/executeCancelCustomerOrder';
import { executeGetCustomerOrder } from '../../../src/application/order/customer/executeGetCustomerOrder';
import { findCheckoutSessionById } from '../../../src/infrastructure/cosmos/order/CosmosCheckoutSessionRepository';
import {
  findOrderById,
  findOrderWithEtag,
  replaceOrderIfMatch,
} from '../../../src/infrastructure/cosmos/order/CosmosOrderRepository';
import { findShopById } from '../../../src/infrastructure/cosmos/shop/CosmosShopRepository';
import { sendEmail } from '../../../src/infrastructure/email/emailSender';
import { CANNOT_CANCEL_ERROR, ORDER_NOT_FOUND_ERROR, PAYMENT_CONFIRMING_ERROR } from '../../../src/domain/order/orderErrors';
import { releaseAuthorization } from '../../../src/infrastructure/stripe/stripeClient';
import { ACCEPTED_CARD_ORDER, CARD_SHOP, DELIVERY_ADDRESS, DISCOUNTED_ORDER, orderStore, PLACED_CARD_ORDER, PLACED_DELIVERY_ORDER, PLACED_TABLE_ORDER, SCHEDULED_ORDER, SLOT_1800 } from '../../fixtures/orders';

const TOKEN = 'T'.repeat(32);
const now = new Date('2026-10-05T10:05:00Z');

function stored(order = PLACED_CARD_ORDER) {
  const store = orderStore(order);
  (findOrderById as any).mockResolvedValue(order);
  (findOrderWithEtag as any).mockImplementation(store.findOrderWithEtag);
  (replaceOrderIfMatch as any).mockImplementation(store.replaceOrderIfMatch);
  return store;
}

describe('customer order page', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findShopById as any).mockResolvedValue(CARD_SHOP);
    (reconcileCheckoutSession as any).mockResolvedValue('not_paid');
    stored();
  });

  const full = { id: 'r1', amountCents: 1050, reason: 'Pizza kalt', at: '2026-10-05T10:30:00.000Z', actor: { type: 'staff' as const, id: 'm1' }, stripeRefundId: 're_1' };
  const rev = { id: 'reversal-re_1', amountCents: -1050, reason: 'stripe_refund_failed', at: '2026-10-05T10:40:00.000Z', actor: { type: 'system' as const }, stripeRefundId: 're_1', reversesIndex: 0 };

  it('the diner is told when a refund did not go through', async () => {
    stored({ ...ACCEPTED_CARD_ORDER, refunds: [full, rev] });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data).toMatchObject({ state: 'ACCEPTED', paymentStatus: 'paid', refundedCents: 0, refundFailed: true });
  });

  it('a refund made again after a failure is not shown as failed', async () => {
    stored({
      ...ACCEPTED_CARD_ORDER,
      payment: { ...ACCEPTED_CARD_ORDER.payment, status: 'partially_refunded' },
      refunds: [full, rev, { ...full, id: 'r3', amountCents: 300, stripeRefundId: 're_3' }],
    });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data).toMatchObject({ refundFailed: false, refundedCents: 300 });
  });

  it('an order still marked refunded after a failure says the refund failed', async () => {
    stored({ ...ACCEPTED_CARD_ORDER, state: 'REFUNDED', refunds: [full, rev] });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data).toMatchObject({ state: 'REFUNDED', refundFailed: true });
  });

  it('a shop-unavailable decline keeps its reason for the diner', async () => {
    stored({
      ...PLACED_CARD_ORDER,
      state: 'REJECTED',
      payment: { method: 'card', status: 'canceled', stripePaymentIntentId: 'pi_1' },
      history: [...PLACED_CARD_ORDER.history, { from: 'PLACED', to: 'REJECTED', at: '2026-10-05T10:00:30.000Z', actor: { type: 'system' }, reason: 'shop_unavailable' }],
    });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data.rejectionReason).toBe('shop_unavailable');
  });

  it('shows the reason of a cancellation refund to the diner', async () => {
    stored({
      ...PLACED_CARD_ORDER,
      state: 'REFUNDED',
      refunds: [{ id: 'r1', amountCents: 1050, reason: 'too_busy', reasonCode: 'too_busy', at: '2026-10-05T11:00:00.000Z', actor: { type: 'staff', id: 'm1' }, stripeRefundId: 're_1' }],
    });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data.cancellationReason).toBe('too_busy');
  });

  it('shows the order with the right token', async () => {
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data).toMatchObject({
      orderRef: 'AB3-K7P',
      shopName: 'Ma Pasta',
      shopSlug: 'mapasta',
      sellerPhone: '069 1234567',
      canCancel: true,
      rejectionReason: null,
      cancellationReason: null,
      paymentStatus: 'authorized',
      refundedCents: 0,
      refundFailed: false,
      documents: [],
    });
  });

  it('finds the order when Stripe confirms between the order and checkout reads', async () => {
    // first read: no order yet; meanwhile the order is written and the checkout deleted
    (findOrderById as any).mockResolvedValueOnce(null).mockResolvedValueOnce(PLACED_CARD_ORDER);
    (findCheckoutSessionById as any).mockResolvedValue(null);
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok).toBe(true);
    expect(findOrderById).toHaveBeenCalledTimes(2);
  });

  it('still says not found when neither the order nor the checkout exists', async () => {
    (findOrderById as any).mockResolvedValue(null);
    (findCheckoutSessionById as any).mockResolvedValue(null);
    expect(await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now })).toEqual({
      ok: false,
      code: 'NOT_FOUND',
      error: ORDER_NOT_FOUND_ERROR,
    });
  });

  it('says the payment is being confirmed while only the checkout exists', async () => {
    (findOrderById as any).mockResolvedValue(null);
    (findCheckoutSessionById as any).mockResolvedValue({ id: 'o1', customerAccessToken: TOKEN });
    expect(await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now })).toEqual({
      ok: false,
      code: 'NOT_FOUND',
      error: PAYMENT_CONFIRMING_ERROR,
    });
    expect(reconcileCheckoutSession).toHaveBeenCalledWith({ session: { id: 'o1', customerAccessToken: TOKEN }, now, source: 'order_page' });
    // a wrong token learns nothing about the checkout
    expect(await executeGetCustomerOrder({ orderId: 'o1', token: 'x'.repeat(32) }, { now })).toEqual({
      ok: false,
      code: 'NOT_FOUND',
      error: ORDER_NOT_FOUND_ERROR,
    });
    // a wrong token never reaches Stripe
    expect(reconcileCheckoutSession).toHaveBeenCalledTimes(1);
  });

  it('shows the order the moment the safety net builds it', async () => {
    (findOrderById as any).mockResolvedValueOnce(null).mockResolvedValueOnce(PLACED_CARD_ORDER);
    (findCheckoutSessionById as any).mockResolvedValue({ id: 'o1', customerAccessToken: TOKEN });
    (reconcileCheckoutSession as any).mockResolvedValue('created');
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok).toBe(true);
    expect((res as any).data.orderRef).toBe('AB3-K7P');
  });

  it('shows the order when the webhook got there first', async () => {
    (findOrderById as any).mockResolvedValueOnce(null).mockResolvedValueOnce(PLACED_CARD_ORDER);
    (findCheckoutSessionById as any).mockResolvedValue({ id: 'o1', customerAccessToken: TOKEN });
    (reconcileCheckoutSession as any).mockResolvedValue('duplicate');
    expect((await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now })).ok).toBe(true);
  });

  it('a safety-net failure still says confirming', async () => {
    (findOrderById as any).mockResolvedValue(null);
    (findCheckoutSessionById as any).mockResolvedValue({ id: 'o1', customerAccessToken: TOKEN });
    (reconcileCheckoutSession as any).mockRejectedValue(new Error('stripe down'));
    expect(await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now })).toEqual({ ok: false, code: 'NOT_FOUND', error: PAYMENT_CONFIRMING_ERROR });
  });

  it('a wrong token looks like a missing order', async () => {
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: 'X'.repeat(32) }, { now });
    expect(res).toEqual({ ok: false, code: 'NOT_FOUND', error: 'Order not found' });
  });

  it('an order without a token is never shown', async () => {
    stored({ ...PLACED_CARD_ORDER, customerAccessToken: undefined });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: '' }, { now });
    expect(res).toEqual({ ok: false, code: 'NOT_FOUND', error: 'Order not found' });
  });

  it('customer cancels before acceptance', async () => {
    const store = stored();
    const res = await executeCancelCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    const written = (replaceOrderIfMatch as any).mock.calls[0][0];
    expect(written.state).toBe('CANCELLED');
    expect(releaseAuthorization).toHaveBeenCalledWith(expect.objectContaining({ idempotencyKey: 'release-o1' }));
    expect(store.current.payment.status).toBe('canceled');
    expect(written.history.at(-1)).toMatchObject({ actor: { type: 'customer' }, reason: 'customer_cancelled' });
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: 'Ma Pasta: Bestellung AB3-K7P storniert',
        text: expect.stringContaining('Es wurde nichts abgebucht.'),
      }),
    );
    expect(res.ok && res.data.canCancel).toBe(false);
  });

  it('cannot cancel once accepted', async () => {
    stored({ ...PLACED_CARD_ORDER, state: 'ACCEPTED', readyAt: '2026-10-05T10:25:00.000Z', prepMinutes: 20 });
    const res = await executeCancelCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res).toEqual({ ok: false, code: 'CONFLICT', error: CANNOT_CANCEL_ERROR });
    expect(replaceOrderIfMatch).not.toHaveBeenCalled();
  });

  it('cannot cancel while the restaurant is taking the payment', async () => {
    stored({ ...PLACED_CARD_ORDER, captureStartedAt: '2026-10-05T10:04:30.000Z' });
    const res = await executeCancelCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res).toEqual({ ok: false, code: 'CONFLICT', error: CANNOT_CANCEL_ERROR });
    expect(replaceOrderIfMatch).not.toHaveBeenCalled();
    expect(releaseAuthorization).not.toHaveBeenCalled();
  });

  it('shows the table to the diner', async () => {
    stored(PLACED_TABLE_ORDER);
    const res = await executeGetCustomerOrder({ orderId: 'o2', token: TOKEN }, { now });
    expect(res.ok && res.data.table).toEqual({ label: '7' });
  });

  it('the diner sees the delivery address, fee and total', async () => {
    stored(PLACED_DELIVERY_ORDER);
    const res = await executeGetCustomerOrder({ orderId: 'o3', token: TOKEN }, { now });
    expect(res.ok && res.data).toMatchObject({
      fulfilmentMode: 'delivery',
      deliveryAddress: DELIVERY_ADDRESS,
      deliveryFeeCents: 250,
      totalCents: 1300,
    });
  });

  it('the diner sees the discount', async () => {
    stored({ ...DISCOUNTED_ORDER, customerAccessToken: TOKEN });
    const res = await executeGetCustomerOrder({ orderId: 'o5', token: TOKEN }, { now });
    expect(res.ok && res.data).toMatchObject({ discount: { kind: 'code', code: 'WELCOME10', cents: 140 }, totalCents: 1260 });
    stored();
    const plain = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(plain.ok && plain.data.discount).toBeNull();
  });

  it('the diner sees when a scheduled order is for', async () => {
    stored(SCHEDULED_ORDER);
    const res = await executeGetCustomerOrder({ orderId: 'o4', token: TOKEN }, { now });
    expect(res.ok && res.data).toMatchObject({ scheduledFor: SLOT_1800, canCancel: true });
  });
  const HELD = { at: '2026-10-05T10:03:00.000Z', attempts: 1 };

  it('a PLACED order held by a platform capture failure reports paymentHeld', async () => {
    stored({ ...PLACED_CARD_ORDER, captureConfigFailure: HELD });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data.paymentHeld).toBe(true);
  });

  it('an ordinary PLACED order does not report paymentHeld', async () => {
    stored(PLACED_CARD_ORDER);
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data.paymentHeld).toBe(false);
  });

  it('a declined order no longer reports paymentHeld even if the capture failure is still on the document', async () => {
    stored({
      ...PLACED_CARD_ORDER,
      state: 'REJECTED',
      captureConfigFailure: HELD,
      payment: { method: 'card', status: 'canceled', stripePaymentIntentId: 'pi_1' },
      history: [...PLACED_CARD_ORDER.history, { from: 'PLACED', to: 'REJECTED', at: '2026-10-05T10:04:00.000Z', actor: { type: 'system' }, reason: 'payment_unavailable' }],
    });
    const res = await executeGetCustomerOrder({ orderId: 'o1', token: TOKEN }, { now });
    expect(res.ok && res.data).toMatchObject({ state: 'REJECTED', paymentHeld: false });
  });
});
