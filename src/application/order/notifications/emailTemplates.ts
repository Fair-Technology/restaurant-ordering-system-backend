import { buildImpressumLines } from '../../../domain/legal/impressum';
import { legalOf } from '../../../domain/legal/legalTexts';
import { menuLanguagesOf } from '../../../domain/menu/menuLanguage';
import { chargedCents, type Order, type RejectReason } from '../../../domain/order/Order';
import { displayPaymentStatus, isCaptured, refundedCents } from '../../../domain/order/payment';
import { SUPPORTED_MENU_LANGUAGES, type MenuLanguage } from '../../../domain/reference/ReferenceLists';
import type { LoyaltyVoucherDoc } from '../../../domain/promotion/promotions';
import type { Shop } from '../../../domain/shop/Shop';
import { EMAIL_TEXTS } from './translations';

export type OrderEmailKind =
  | 'order_received'
  | 'order_accepted'
  | 'order_ready'
  | 'order_out_for_delivery'
  | 'order_rejected'
  | 'order_cancelled'
  | 'order_escalation'
  | 'order_refunded'
  | 'payment_release_failed'
  | 'refund_failed';

/** A PDF attached to the email (the invoice or a correction); the text points to it. */
export interface AttachedDocument {
  title: string;
  number: string;
}

export interface OrderEmailContent {
  subject: string;
  text: string;
  html: string;
}

type Bilingual = Record<MenuLanguage, string>;

/** The reject-reason sentences, derived from the translation files (kept for callers that want both languages). */
export const REJECT_SENTENCES: Record<RejectReason, Bilingual> = Object.fromEntries(
  (Object.keys(EMAIL_TEXTS.de.rejectSentences) as RejectReason[]).map((reason) => [
    reason,
    Object.fromEntries(SUPPORTED_MENU_LANGUAGES.map((l) => [l, EMAIL_TEXTS[l].rejectSentences[reason]])),
  ]),
) as Record<RejectReason, Bilingual>;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function rejectionReasonOf(order: Order): RejectReason {
  const entry = [...order.history].reverse().find((h) => h.to === 'REJECTED');
  const reason = entry?.reason;
  return reason && reason in REJECT_SENTENCES ? (reason as RejectReason) : 'other';
}

type Block = { type: 'p'; text: string } | { type: 'items'; rows: string[] };

export function render(subject: string, blocks: Block[]): OrderEmailContent {
  const text = blocks.map((b) => (b.type === 'p' ? b.text : b.rows.join('\n'))).join('\n\n');
  const html = blocks
    .map((b) =>
      b.type === 'p'
        ? `<p>${escapeHtml(b.text).replace(/\n/g, '<br>')}</p>`
        : `<table>${b.rows.map((r) => `<tr><td>${escapeHtml(r)}</td></tr>`).join('')}</table>`,
    )
    .join('');
  return { subject, text, html };
}

/** The three-minute "order waiting" email goes to the restaurant, in the restaurant's own language. */
function buildEscalationEmail(order: Order, shop: Shop, adminOrdersUrl: string): OrderEmailContent {
  const lang = menuLanguagesOf(shop)[0];
  const t = EMAIL_TEXTS[lang];
  const f = formatters(lang, order.currency, shop.timezone);
  const until = order.autoRejectAt ? f.time(order.autoRejectAt) : '';
  const money = f.money(chargedCents(order));
  return render(t.escalationSubject(shop.name, order.orderRef), [
    {
      type: 'p',
      text: order.captureConfigFailure
        ? t.escalationBodyCaptureConfigFailure(order.orderRef, money, until)
        : t.escalationBody(order.orderRef, money, until),
    },
    ...(order.scheduledFor ? [{ type: 'p' as const, text: `${t.scheduledFor}: ${f.when(order.scheduledFor)}` }] : []),
    ...(order.table ? [{ type: 'p' as const, text: `${t.table}: ${order.table.label}` }] : []),
    { type: 'p', text: `${t.openOrders}: ${adminOrdersUrl}` },
  ]);
}

/** The owner is told (in the shop's own language) that missed orders paused ordering automatically. */
export function buildAutoPausedEmail(shop: Shop, missedOrders: number, shopStatusUrl: string): OrderEmailContent {
  const t = EMAIL_TEXTS[menuLanguagesOf(shop)[0]];
  return render(t.autoPausedSubject(shop.name, missedOrders), [
    { type: 'p', text: t.autoPausedBody(shop.name, missedOrders) },
    { type: 'p', text: `${t.openShopStatus}: ${shopStatusUrl}` },
  ]);
}

/** The restaurant is told (in its own language) that giving the diner's money back failed. */
function buildReleaseFailedEmail(order: Order, shop: Shop, adminOrdersUrl: string): OrderEmailContent {
  const lang = menuLanguagesOf(shop)[0];
  const t = EMAIL_TEXTS[lang];
  const money = formatters(lang, order.currency, shop.timezone).money(chargedCents(order));
  const ref = order.orderRef;
  const message = order.releaseFailure?.message ?? '';
  return render(t.releaseFailedSubject(shop.name, ref), [
    { type: 'p', text: t.releaseFailedBody(money, ref, message) },
    { type: 'p', text: `${t.openOrders}: ${adminOrdersUrl}` },
  ]);
}

/** The restaurant is told (in its own language) that Stripe did not carry out a refund; `refunds.at(-1)` is the reversal. */
function buildRefundFailedEmail(order: Order, shop: Shop, adminOrdersUrl: string): OrderEmailContent {
  const lang = menuLanguagesOf(shop)[0];
  const t = EMAIL_TEXTS[lang];
  const money = formatters(lang, order.currency, shop.timezone).money(-((order.refunds ?? []).at(-1)?.amountCents ?? 0));
  const ref = order.orderRef;
  return render(t.refundFailedSubject(shop.name, ref), [
    { type: 'p', text: t.refundFailedBody(money, ref) },
    { type: 'p', text: `${t.openOrders}: ${adminOrdersUrl}` },
  ]);
}

function formatters(lang: MenuLanguage, currency: string, timeZone: string) {
  const locale = EMAIL_TEXTS[lang].intlLocale;
  const money = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const time = new Intl.DateTimeFormat(locale, { timeZone, hour: '2-digit', minute: '2-digit' });
  const weekday = new Intl.DateTimeFormat(locale, { timeZone, weekday: 'long' });
  const dayMonth = new Intl.DateTimeFormat(locale, { timeZone, day: 'numeric', month: 'long' });
  return {
    money: (cents: number): string => money.format(cents / 100),
    time: (iso: string): string => time.format(new Date(iso)),
    when: (iso: string): string => {
      const d = new Date(iso);
      return `${weekday.format(d)}, ${dayMonth.format(d)}, ${time.format(d)}`;
    },
  };
}

export function buildOrderEmail(input: {
  kind: OrderEmailKind;
  order: Order;
  shop: Shop;
  customerOrderUrl: string;
  adminOrdersUrl: string;
  attachedDocument?: AttachedDocument;
}): OrderEmailContent {
  const { kind, order, shop } = input;
  if (kind === 'order_escalation') return buildEscalationEmail(order, shop, input.adminOrdersUrl);
  if (kind === 'payment_release_failed') return buildReleaseFailedEmail(order, shop, input.adminOrdersUrl);
  if (kind === 'refund_failed') return buildRefundFailedEmail(order, shop, input.adminOrdersUrl);

  const lang = order.language ?? menuLanguagesOf(shop)[0];
  const t = EMAIL_TEXTS[lang];
  const f = formatters(lang, order.currency, shop.timezone);
  const ref = order.orderRef;
  const time = order.readyAt ? f.time(order.readyAt) : '';
  const when = order.scheduledFor ? f.when(order.scheduledFor) : null;
  const name = shop.name;
  const dineIn = order.fulfilmentMode === 'dine_in';
  const delivery = order.fulfilmentMode === 'delivery';

  const subjects: Record<Exclude<OrderEmailKind, 'order_escalation' | 'payment_release_failed' | 'refund_failed'>, string> = {
    order_received: t.orderReceivedSubject(name, ref, when),
    order_accepted: t.orderAcceptedSubject(name, ref, time, delivery, dineIn),
    order_out_for_delivery: t.orderOutForDeliverySubject(name, ref),
    order_ready: t.orderReadySubject(name, ref, dineIn),
    order_rejected: t.orderRejectedSubject(name, ref),
    order_cancelled: t.orderCancelledSubject(name, ref),
    order_refunded: t.orderRefundedSubject(name, ref),
  };

  let kindLine: string;
  switch (kind) {
    case 'order_received':
      kindLine = t.orderReceivedLine(name, when);
      break;
    case 'order_accepted':
      kindLine = t.orderAcceptedLine(time, delivery, dineIn);
      break;
    case 'order_out_for_delivery':
      kindLine = t.orderOutForDeliveryLine;
      break;
    case 'order_ready':
      kindLine = t.orderReadyLine(dineIn);
      break;
    case 'order_rejected':
      kindLine = t.rejectSentences[rejectionReasonOf(order)];
      break;
    case 'order_cancelled':
      kindLine = t.orderCancelledLine;
      break;
    case 'order_refunded': {
      const lastRefund = (order.refunds ?? []).at(-1);
      const last = f.money(lastRefund?.amountCents ?? 0);
      const cancelled = lastRefund?.reasonCode ? t.refundCancelledByRestaurant(lastRefund.reasonCode === 'other' ? null : t.rejectSentences[lastRefund.reasonCode]) : '';
      const closes = order.state === 'REFUNDED' && refundedCents(order) >= chargedCents(order);
      kindLine = cancelled + t.orderRefundedLine(last, closes);
      break;
    }
  }

  const itemRows = order.items.map((i) => {
    const variant = i.selectedVariantOptionName ? ` (${i.selectedVariantOptionName})` : '';
    const addons = i.selectedAddonOptionNames?.length ? ` + ${i.selectedAddonOptionNames.join(', ')}` : '';
    return `${i.quantity} × ${i.productName}${variant}${addons} — ${f.money(i.lineTotalCents)}`;
  });
  if (order.discount) {
    itemRows.push(`${order.discount.kind === 'voucher' ? t.voucher : t.discount} ${order.discount.code} — ${f.money(-order.discount.cents)}`);
  }
  for (const c of order.charges ?? []) {
    itemRows.push(`${t.deliveryFee} — ${f.money(c.grossCents)}`);
  }

  const linkLine =
    kind === 'order_received'
      ? `${t.viewOrCancelOrder}: ${input.customerOrderUrl}`
      : `${t.viewOrder}: ${input.customerOrderUrl}`;

  const impressum = legalOf(shop).impressum;
  const total = f.money(chargedCents(order));
  const status = displayPaymentStatus(order);
  let paymentLine: string | null = null;
  if (kind === 'order_received' || kind === 'order_accepted' || kind === 'order_ready' || kind === 'order_out_for_delivery') {
    if (status === 'authorized') {
      paymentLine = t.paymentReserved(total, name);
    } else if (isCaptured(order)) {
      paymentLine = t.paidOnline(total);
    }
  }
  let moneyLine: string | null = null;
  if (kind === 'order_rejected' || kind === 'order_cancelled') {
    if (status === 'canceled' || status === 'authorized') {
      moneyLine = t.notCharged;
    } else if (status === 'refunded' || status === 'paid') {
      moneyLine = t.refundingFull(total);
    }
  }
  const doc = input.attachedDocument;

  const blocks: Block[] = [
    { type: 'p', text: `${t.hello} ${order.customerName},` },
    { type: 'p', text: kindLine },
  ];
  if (order.table) blocks.push({ type: 'p', text: `${t.table}: ${order.table.label}` });
  if (moneyLine) blocks.push({ type: 'p', text: moneyLine });
  if (doc) {
    blocks.push({ type: 'p', text: t.documentAttached(doc.title, doc.number) });
  }
  blocks.push(
    { type: 'items', rows: itemRows },
    { type: 'p', text: `${t.total}: ${total}` },
  );
  if (paymentLine) blocks.push({ type: 'p', text: paymentLine });
  blocks.push({ type: 'p', text: linkLine });
  if (impressum) {
    if (delivery && order.deliveryAddress) {
      const a = order.deliveryAddress;
      blocks.push({ type: 'p', text: `${t.deliverTo}: ${a.street}, ${a.postcode} ${a.city}` });
    } else if (!dineIn) {
      blocks.push({
        type: 'p',
        text: `${t.collectFrom}: ${impressum.street}, ${impressum.postcode} ${impressum.city}`,
      });
    }
    blocks.push({
      type: 'p',
      text: buildImpressumLines(impressum, lang)
        .map((l) => `${l.label}: ${l.value}`)
        .join('\n'),
    });
  }
  return render(subjects[kind], blocks);
}

/** The "thank you, here is a voucher" email: advertising, so only sent for an order that ticked the box. */
export function buildLoyaltyVoucherEmail(input: {
  order: Order;
  shop: Shop;
  voucher: LoyaltyVoucherDoc;
  orderCount: number;
  shopUrl: string;
}): OrderEmailContent {
  const { order, shop, voucher, orderCount } = input;
  const lang = order.language ?? menuLanguagesOf(shop)[0];
  const t = EMAIL_TEXTS[lang];
  const money = formatters(lang, order.currency, shop.timezone).money(voucher.amountCents);
  const expires = new Intl.DateTimeFormat(t.intlLocale, { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(
    new Date(`${voucher.expiresOn}T12:00:00Z`),
  );
  const blocks: Block[] = [
    { type: 'p', text: `${t.hello} ${order.customerName},` },
    { type: 'p', text: t.loyaltyThanks(orderCount, shop.name, money) },
    { type: 'p', text: t.loyaltyCode(voucher.code) },
    { type: 'p', text: t.loyaltyValidity(expires) },
    { type: 'p', text: `${t.orderNow}: ${input.shopUrl}` },
    { type: 'p', text: t.loyaltyReason(order.orderRef) },
  ];
  const impressum = legalOf(shop).impressum;
  if (impressum) {
    blocks.push({
      type: 'p',
      text: buildImpressumLines(impressum, lang)
        .map((l) => `${l.label}: ${l.value}`)
        .join('\n'),
    });
  }
  return render(t.loyaltySubject(shop.name, money), blocks);
}
