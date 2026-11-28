import { randomUUID } from 'node:crypto';
import { invoiceFileName, invoiceTitle } from '../../../domain/invoice/invoice';
import type { Order, RefundLine, StaffRejectReason } from '../../../domain/order/Order';
import { REFUND_FAILED_PREFIX, REFUND_STATE_ERROR } from '../../../domain/order/orderErrors';
import { endIfFullyRefunded } from '../../../domain/order/orderLifecycle';
import { paymentStatusAfterRefund, refundedCents } from '../../../domain/order/payment';
import type { Shop } from '../../../domain/shop/Shop';
import { findOrderWithEtag } from '../../../infrastructure/cosmos/order/CosmosOrderRepository';
import type { EmailAttachment } from '../../../infrastructure/email/emailSender';
import { renderInvoicePdf } from '../../../infrastructure/pdf/invoicePdf';
import { createRefund } from '../../../infrastructure/stripe/stripeClient';
import { logStripeFailure } from '../../../infrastructure/stripe/stripeErrorDiagnostics';
import { logAudit } from '../../_shared/auditHelpers';
import { errorBrief } from '../../_shared/errorBrief';
import type { ShopActor } from '../../_shared/shopAccess';
import { toAuditActor } from '../../_shared/shopAccess';
import type { ApplicationResult } from '../../_shared/types';
import type { OrderDto } from '../getOrdersByShop/dtos';
import { issueCorrectionForRefund } from '../invoices/issueInvoice';
import type { AttachedDocument } from '../notifications/emailTemplates';
import { notifyCustomer } from '../notifications/notifyOrder';
import { toOrderDto } from '../_shared/toOrderDto';
import { shopActorToOrderActor, transitionOrder } from '../_shared/transitionOrder';

const WRITE_ATTEMPTS = 3;

export interface PerformRefundParams {
  shop: Shop;
  order: Order;
  actor: ShopActor;
  amountCents: number;
  lines?: RefundLine[];
  reason: string;
  /** Guest-facing structured reason; only a cancellation sets it. */
  reasonCode?: StaffRejectReason;
  auditAction: 'order.refund' | 'order.cancel';
  now: Date;
}

/**
 * The shared tail of a validated refund: Stripe refund, retried write (ending the order on a full
 * refund), activity log, correction invoice and the customer email.
 */
export async function performRefund(params: PerformRefundParams): Promise<ApplicationResult<OrderDto>> {
  const { shop, order: o, actor, amountCents, lines, reason, reasonCode, auditAction, now } = params;
  const priorCount = (o.refunds ?? []).length;
  const connectAccountId = shop.stripe?.connectAccountId;
  const paymentIntentId = o.payment.stripePaymentIntentId;
  if (!connectAccountId || !paymentIntentId) {
    return { ok: false, code: 'INVALID_INPUT', error: `${REFUND_FAILED_PREFIX}Stripe is not connected`, errorCode: 'REFUND_FAILED' };
  }

  // The key names the refund's position and amount, so a double click or retry is the same refund at Stripe.
  let stripeRefundId: string;
  try {
    const refund = await createRefund({
      connectAccountId,
      paymentIntentId,
      orderId: o.id,
      amountCents,
      idempotencyKey: `refund-${o.id}-${priorCount}-${amountCents}`,
    });
    stripeRefundId = refund.id;
  } catch (err: unknown) {
    logStripeFailure('refund', err, { orderId: o.id, paymentIntentId });
    const message = err instanceof Error ? err.message : 'unknown error';
    return { ok: false, code: 'INVALID_INPUT', error: `${REFUND_FAILED_PREFIX}${message}`, errorCode: 'REFUND_FAILED' };
  }

  // Stripe has the money moving now, so the record is retried; the same Stripe refund is never added twice.
  let written: Order | null = null;
  let conflict: ApplicationResult<OrderDto> | null = null;
  for (let attempt = 0; attempt < WRITE_ATTEMPTS && !written; attempt++) {
    const moved = await transitionOrder({
      orderId: o.id,
      shopId: shop.id,
      change: (current) => {
        if ((current.refunds ?? []).some((r) => r.stripeRefundId === stripeRefundId)) {
          return { ok: true, order: current };
        }
        return {
          ok: true,
          order: endIfFullyRefunded(
            {
              ...current,
              payment: { ...current.payment, status: paymentStatusAfterRefund(current, amountCents) },
              refunds: [
                ...(current.refunds ?? []),
                {
                  id: randomUUID(),
                  amountCents,
                  reason,
                  ...(reasonCode ? { reasonCode } : {}),
                  at: now.toISOString(),
                  actor: shopActorToOrderActor(actor),
                  stripeRefundId,
                  ...(lines ? { lines } : {}),
                },
              ],
              updatedAt: now.toISOString(),
            },
            now.toISOString(),
            shopActorToOrderActor(actor),
          ),
        };
      },
    });
    if (moved.ok) written = moved.order;
    else conflict = moved;
  }
  if (!written) return conflict ?? { ok: false, code: 'CONFLICT', error: REFUND_STATE_ERROR, errorCode: 'REFUND_STATE_INVALID' };

  await logAudit({
    shopId: shop.id,
    ...toAuditActor(actor),
    action: auditAction,
    entityType: 'order',
    entityId: written.id,
    entityName: written.orderRef,
    changes: [
      { field: 'refundedCents', from: refundedCents(o), to: refundedCents(written) },
      ...(reasonCode ? [{ field: 'reason', from: null, to: reasonCode }] : []),
    ],
  });

  let attachments: EmailAttachment[] | undefined;
  let attachedDocument: AttachedDocument | undefined;
  try {
    const index = (written.refunds ?? []).findIndex((r) => r.stripeRefundId === stripeRefundId);
    const doc = await issueCorrectionForRefund(written, index, shop, now);
    if (doc) {
      const pdf = await renderInvoicePdf(doc);
      attachments = [
        {
          name: invoiceFileName(doc),
          contentType: 'application/pdf',
          contentInBase64: Buffer.from(pdf).toString('base64'),
        },
      ];
      attachedDocument = { title: invoiceTitle(doc.documentType, doc.language), number: doc.number };
    }
  } catch (err: unknown) {
    // The timer issues missing corrections later.
    console.error('[invoice:error] could not issue the correction invoice', written.id, errorBrief(err));
  }

  const latest = (await findOrderWithEtag(written.id))?.order ?? written;
  await notifyCustomer('order_refunded', latest, shop, { attachments, attachedDocument });
  return { ok: true, data: toOrderDto(latest, now) };
}
