import type { RejectReason } from '../../../../domain/order/Order';

/**
 * Every piece of wording in the order emails, for one language. `translations/index.ts` indexes one
 * of these per `MenuLanguage`, so a language that lacks a member does not compile. Control flow (which
 * sentence fires, what is concatenated) stays in `emailTemplates.ts`; only the words live here.
 */
export interface EmailTexts {
  /** BCP-47 tag for `Intl` number/date formatting. */
  intlLocale: string;
  rejectSentences: Record<RejectReason, string>;

  // Small labels
  hello: string;
  table: string;
  scheduledFor: string;
  openOrders: string;
  openShopStatus: string;
  orderNow: string;
  total: string;
  voucher: string;
  discount: string;
  deliveryFee: string;
  deliverTo: string;
  collectFrom: string;
  viewOrder: string;
  viewOrCancelOrder: string;

  // Restaurant-facing emails
  escalationSubject(shopName: string, orderRef: string): string;
  escalationBody(orderRef: string, money: string, until: string): string;
  escalationBodyCaptureConfigFailure(orderRef: string, money: string, until: string): string;
  autoPausedSubject(shopName: string, missedOrders: number): string;
  autoPausedBody(shopName: string, missedOrders: number): string;
  releaseFailedSubject(shopName: string, orderRef: string): string;
  releaseFailedBody(money: string, orderRef: string, message: string): string;
  refundFailedSubject(shopName: string, orderRef: string): string;
  refundFailedBody(money: string, orderRef: string): string;

  // Diner-facing subjects
  orderReceivedSubject(shopName: string, orderRef: string, when: string | null): string;
  orderAcceptedSubject(shopName: string, orderRef: string, time: string, delivery: boolean, dineIn: boolean): string;
  orderOutForDeliverySubject(shopName: string, orderRef: string): string;
  orderReadySubject(shopName: string, orderRef: string, dineIn: boolean): string;
  orderRejectedSubject(shopName: string, orderRef: string): string;
  orderCancelledSubject(shopName: string, orderRef: string): string;
  orderRefundedSubject(shopName: string, orderRef: string): string;

  // Diner-facing body lines
  orderReceivedLine(shopName: string, when: string | null): string;
  orderAcceptedLine(time: string, delivery: boolean, dineIn: boolean): string;
  orderOutForDeliveryLine: string;
  orderReadyLine(dineIn: boolean): string;
  orderCancelledLine: string;
  /** Prefix before the reject sentence when the restaurant cancelled an order and refunded it. */
  refundCancelledByRestaurant(sentence: string | null): string;
  orderRefundedLine(amount: string, closesOrder: boolean): string;
  paymentReserved(total: string, shopName: string): string;
  paidOnline(total: string): string;
  notCharged: string;
  refundingFull(total: string): string;
  documentAttached(title: string, number: string): string;

  // Loyalty voucher email
  loyaltySubject(shopName: string, money: string): string;
  loyaltyThanks(orderCount: number, shopName: string, money: string): string;
  loyaltyCode(code: string): string;
  loyaltyValidity(expires: string): string;
  loyaltyReason(orderRef: string): string;
}
