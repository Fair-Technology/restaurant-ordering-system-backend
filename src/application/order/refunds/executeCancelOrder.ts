import type { HttpRequest } from '@azure/functions';
import { REJECT_REASON_CODES, StaffRejectReason } from '../../../domain/order/Order';
import { CANCEL_STATE_ERROR, REJECT_REASON_ERROR } from '../../../domain/order/orderErrors';
import { REFUND_ENDS_STATES } from '../../../domain/order/orderLifecycle';
import { isCaptured, refundableCents } from '../../../domain/order/payment';
import { findOrderWithEtag } from '../../../infrastructure/cosmos/order/CosmosOrderRepository';
import { findShopById } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { authorizeShopAction } from '../../_shared/shopAccess';
import type { ApplicationResult } from '../../_shared/types';
import { errorBrief } from '../../_shared/errorBrief';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import type { OrderDto } from '../getOrdersByShop/dtos';
import type { CancelOrderBody } from './dtos';
import { performRefund } from './performRefund';

const STATE_CONFLICT = { ok: false, code: 'CONFLICT', error: CANCEL_STATE_ERROR, errorCode: 'CANCEL_STATE_INVALID' } as const;

/**
 * Cancels an accepted, ready or out-for-delivery card order: a full refund of everything still unrefunded,
 * with one of the decline reasons that the guest is told. Goes through the same path as any refund.
 */
export async function executeCancelOrder(
  request: { shopId: string; orderId: string } & Partial<CancelOrderBody>,
  httpRequest: HttpRequest,
  options: { now?: Date } = {},
): Promise<ApplicationResult<OrderDto>> {
  try {
    const now = options.now ?? new Date();
    const shop = request.shopId ? await findShopById(request.shopId) : null;
    if (!shop || shop.isDeleted) return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    const access = await authorizeShopAction(httpRequest, shop, 'refund_orders');
    if (!access.ok) return access;

    const reason = request.reason;
    if (typeof reason !== 'string' || !(REJECT_REASON_CODES as readonly string[]).includes(reason)) {
      return { ok: false, code: 'INVALID_INPUT', error: REJECT_REASON_ERROR, errorCode: 'CANCEL_REASON_INVALID', field: 'reason' };
    }
    const reasonCode = reason as StaffRejectReason;

    const found = await findOrderWithEtag(request.orderId);
    if (!found || found.order.shopId !== shop.id) return { ok: false, code: 'NOT_FOUND', error: 'Order not found' };
    const o = found.order;
    if (!REFUND_ENDS_STATES.includes(o.state) || !isCaptured(o) || o.payment.status === 'refunded') return STATE_CONFLICT;

    const amountCents = refundableCents(o);
    if (amountCents <= 0) return STATE_CONFLICT;

    return performRefund({ shop, order: o, actor: access.actor, amountCents, reason: reasonCode, reasonCode, auditAction: 'order.cancel', now });
  } catch (err: unknown) {
    console.error('[cancel:error] unexpected failure', errorBrief(err));
    logServiceFailure('cancelOrder', err);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to cancel order' };
  }
}
