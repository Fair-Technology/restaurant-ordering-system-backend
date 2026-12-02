import type { EmailTexts } from './types';

export const en: EmailTexts = {
  intlLocale: 'en-GB',
  rejectSentences: {
    too_busy: 'The restaurant is too busy right now.',
    item_unavailable: 'An item in your order is no longer available.',
    closing_soon: 'The restaurant is about to close.',
    other: 'The restaurant could not take your order.',
    no_response: 'The restaurant did not confirm your order in time.',
    payment_failed: 'The payment could not be completed when the restaurant accepted.',
    payment_unavailable:
      'The payment could not be completed because of a technical problem. This is not the restaurant and not your card.',
    shop_unavailable: 'The restaurant is not taking orders right now.',
  },

  hello: 'Hello',
  table: 'Table',
  scheduledFor: 'Scheduled for',
  openOrders: 'Open orders',
  openShopStatus: 'Open shop status',
  orderNow: 'Order now',
  total: 'Total',
  voucher: 'Voucher',
  discount: 'Discount',
  deliveryFee: 'Delivery fee',
  deliverTo: 'Deliver to',
  collectFrom: 'Collect from',
  viewOrder: 'View your order',
  viewOrCancelOrder: 'View or cancel your order',

  escalationSubject: (shopName, orderRef) => `${shopName}: Order ${orderRef} has been waiting 3 minutes`,
  escalationBody: (orderRef, money, until) =>
    `Order ${orderRef} (${money}) has been waiting 3 minutes. It will be declined automatically at ${until} unless you accept it.`,
  escalationBodyCaptureConfigFailure: (orderRef, money, until) =>
    `Order ${orderRef} (${money}) has been waiting 3 minutes. The payment cannot be completed right now because of a technical problem on our side. The diner's card is only on hold; nothing has been charged. You don't need to do anything — the order will be declined automatically at ${until} and the hold released. We are looking into the problem.`,
  autoPausedSubject: (shopName, n) =>
    n === 1
      ? `${shopName}: Orders paused: 1 order was not accepted in time`
      : `${shopName}: Orders paused: ${n} orders in a row were not accepted in time`,
  autoPausedBody: (shopName, n) =>
    `${shopName}: ${n === 1 ? 'An order was' : `${n} orders in a row were`} declined because nobody accepted ${n === 1 ? 'it' : 'them'} in time, so we have paused new orders. Diners still see your menu but cannot order until you switch ordering back on.`,
  releaseFailedSubject: (shopName, orderRef) => `${shopName}: Payment for order ${orderRef} could not be released`,
  releaseFailedBody: (money, orderRef, message) =>
    `Releasing or refunding ${money} for order ${orderRef} failed. Stripe says: ${message}. We retry every 15 minutes. Please check your Stripe account.`,
  refundFailedSubject: (shopName, orderRef) => `${shopName}: Refund for order ${orderRef} was not carried out`,
  refundFailedBody: (money, orderRef) =>
    `Stripe did not carry out the refund of ${money} for order ${orderRef}. The money did not reach the guest. We have taken the refund off the order and issued a correction invoice for it. Please refund it again or settle it with the guest directly.`,

  orderReceivedSubject: (shopName, orderRef, when) =>
    when ? `${shopName}: order ${orderRef} for ${when} received` : `${shopName}: order ${orderRef} received`,
  orderAcceptedSubject: (shopName, orderRef, time, delivery) =>
    delivery
      ? `${shopName}: order ${orderRef} accepted – delivery around ${time}`
      : `${shopName}: order ${orderRef} accepted – ready at ${time}`,
  orderOutForDeliverySubject: (shopName, orderRef) => `${shopName}: order ${orderRef} is on its way`,
  orderReadySubject: (shopName, orderRef, dineIn) =>
    dineIn ? `${shopName}: order ${orderRef} is ready` : `${shopName}: order ${orderRef} is ready to collect`,
  orderRejectedSubject: (shopName, orderRef) => `${shopName}: order ${orderRef} declined`,
  orderCancelledSubject: (shopName, orderRef) => `${shopName}: order ${orderRef} cancelled`,
  orderRefundedSubject: (shopName, orderRef) => `${shopName}: refund for order ${orderRef}`,

  orderReceivedLine: (shopName, when) =>
    when
      ? `Your order for ${when} has been received. ${shopName} will confirm it shortly before.`
      : `Your order has been received. ${shopName} will confirm it shortly.`,
  orderAcceptedLine: (time, delivery) =>
    delivery
      ? `Your order has been accepted and will be delivered around ${time}.`
      : `Your order has been accepted and will be ready at ${time}.`,
  orderOutForDeliveryLine: 'Your order is on its way.',
  orderReadyLine: (dineIn) => (dineIn ? 'Your order is ready.' : 'Your order is ready to collect.'),
  orderCancelledLine: 'You cancelled your order.',
  refundCancelledByRestaurant: (sentence) => (sentence ? `The restaurant has cancelled your order: ${sentence} ` : 'The restaurant has cancelled your order. '),
  orderRefundedLine: (amount, closesOrder) =>
    `We have refunded ${amount} to you. It can take a few days to appear, depending on your bank.${closesOrder ? ' This closes your order.' : ''}`,
  paymentReserved: (total, shopName) => `Amount reserved: ${total} – you are only charged when ${shopName} accepts.`,
  paidOnline: (total) => `Paid (online): ${total}`,
  notCharged:
    'You have not been charged. The reservation on your card is being released; your bank may show it for a few more days.',
  refundingFull: (total) =>
    `We are refunding the full amount of ${total}. It can take a few days to appear, depending on your bank.`,
  documentAttached: (title, number) => `Your ${title.toLowerCase()} ${number} is attached.`,

  loyaltySubject: (shopName, money) => `${shopName}: your voucher for ${money}`,
  loyaltyThanks: (orderCount, shopName, money) =>
    `Thank you for your order number ${orderCount} at ${shopName}! As a thank-you, here is ${money} off your next order.`,
  loyaltyCode: (code) => `Your voucher code: ${code}`,
  loyaltyValidity: (expires) =>
    `Valid until ${expires} inclusive. Single use, cannot be combined with other codes. Enter it at checkout under "Discount code".`,
  loyaltyReason: (orderRef) =>
    `You are receiving this email because you asked for vouchers by email with your order ${orderRef}.`,
};
