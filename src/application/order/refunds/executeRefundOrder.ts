import type { HttpRequest } from '@azure/functions';
import type { RefundLine } from '../../../domain/order/Order';
import {
  REFUND_AMOUNT_ERROR,
  REFUND_FAILED_PREFIX,
  refundItemsErrorCode,
  REFUND_MODE_ERROR,
  REFUND_RATE_EXCEEDED_ERROR,
  REFUND_REASON_ERROR,
  REFUND_STATE_ERROR,
} from '../../../domain/order/orderErrors';
import { buildTaxBreakdown } from '../../../domain/order/tax';
import {
  isCaptured,
  MANUAL_REFUND_STATES,
  refundableCents,
  validateRefundAmount,
} from '../../../domain/order/payment';
import { baseByRate, buildItemRefundLines, remainingByRate } from '../../../domain/order/refundAllocation';
import { findShopById } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { findOrderWithEtag } from '../../../infrastructure/cosmos/order/CosmosOrderRepository';
import { authorizeShopAction } from '../../_shared/shopAccess';
import type { ApplicationResult } from '../../_shared/types';
import type { OrderDto } from '../getOrdersByShop/dtos';
import type { RefundOrderBody } from './dtos';
import { performRefund } from './performRefund';
import { errorBrief } from '../../_shared/errorBrief';
import { logServiceFailure } from '../../_shared/logServiceFailure';

const MAX_REASON_CHARS = 200;

/**
 * Checked before Stripe is called: an amount above what is still refundable fails fast with both
 * figures (integer cents), so the client never has to parse Stripe's own sentence.
 */
function refundAmountRejection(o: Parameters<typeof refundableCents>[0], amountCents: unknown): ApplicationResult<never> | null {
  if (!validateRefundAmount(o, amountCents)) return null;
  const availableCents = refundableCents(o);
  if (typeof amountCents === 'number' && Number.isInteger(amountCents) && amountCents > availableCents) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: REFUND_AMOUNT_ERROR,
      errorCode: 'REFUND_EXCEEDS_UNREFUNDED',
      requestedCents: amountCents,
      availableCents,
    };
  }
  return { ok: false, code: 'INVALID_INPUT', error: REFUND_AMOUNT_ERROR, errorCode: 'REFUND_AMOUNT_INVALID' };
}

/**
 * Gives part or all of the money of an accepted, ready or completed card order back. Either ticked items
 * (refunded at their own VAT rate) or a free amount. Stripe is asked first, then the refund is recorded,
 * then a correction invoice is issued and emailed with the refund email.
 */
export async function executeRefundOrder(
  request: { shopId: string; orderId: string } & Partial<RefundOrderBody>,
  httpRequest: HttpRequest,
  options: { now?: Date } = {},
): Promise<ApplicationResult<OrderDto>> {
  try {
    const now = options.now ?? new Date();
    const shop = request.shopId ? await findShopById(request.shopId) : null;
    if (!shop || shop.isDeleted) return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    const access = await authorizeShopAction(httpRequest, shop, 'refund_orders');
    if (!access.ok) return access;

    const reason = typeof request.reason === 'string' ? request.reason.trim() : '';
    if (reason.length < 1 || reason.length > MAX_REASON_CHARS) {
      return { ok: false, code: 'INVALID_INPUT', error: REFUND_REASON_ERROR, errorCode: 'REFUND_REASON_INVALID', field: 'reason' };
    }
    const hasItems = request.items !== undefined;
    const hasAmount = request.amountCents !== undefined;
    if (hasItems === hasAmount) return { ok: false, code: 'INVALID_INPUT', error: REFUND_MODE_ERROR, errorCode: 'REFUND_MODE_INVALID' };

    const found = await findOrderWithEtag(request.orderId);
    if (!found || found.order.shopId !== shop.id) return { ok: false, code: 'NOT_FOUND', error: 'Order not found' };
    const o = found.order;
    if (!MANUAL_REFUND_STATES.includes(o.state) || !isCaptured(o) || o.payment.status === 'refunded') {
      return { ok: false, code: 'CONFLICT', error: REFUND_STATE_ERROR, errorCode: 'REFUND_STATE_INVALID' };
    }

    const prior = (o.refunds ?? []).map((r) => ({ amountCents: r.amountCents, lines: r.lines, reversesIndex: r.reversesIndex }));
    const base = baseByRate(o.taxBreakdown ?? buildTaxBreakdown(o.items));

    let amount: number;
    let lines: RefundLine[] | undefined;
    if (hasItems) {
      const built = buildItemRefundLines(o.items, prior, request.items);
      if (typeof built === 'string') return { ok: false, code: 'INVALID_INPUT', error: built, errorCode: refundItemsErrorCode(built) };
      amount = built.reduce((sum, l) => sum + l.grossCents, 0);
      const rejected = refundAmountRejection(o, amount);
      if (rejected) return rejected;
      const left = remainingByRate(base, prior);
      for (const l of built) {
        const atRate = built.filter((x) => x.taxRateBasisPoints === l.taxRateBasisPoints);
        const wanted = atRate.reduce((sum, x) => sum + x.grossCents, 0);
        const available = left.find((r) => r.rateBasisPoints === l.taxRateBasisPoints)?.grossCents ?? 0;
        if (wanted > available) return { ok: false, code: 'INVALID_INPUT', error: REFUND_RATE_EXCEEDED_ERROR, errorCode: 'REFUND_RATE_EXCEEDED' };
      }
      lines = built;
    } else {
      const rejected = refundAmountRejection(o, request.amountCents);
      if (rejected) return rejected;
      amount = request.amountCents as number;
    }

    return performRefund({ shop, order: o, actor: access.actor, amountCents: amount, lines, reason, auditAction: 'order.refund', now });
  } catch (err: unknown) {
    console.error('[refund:error] unexpected failure', errorBrief(err));
    logServiceFailure('refundOrder', err);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to refund order' };
  }
}
