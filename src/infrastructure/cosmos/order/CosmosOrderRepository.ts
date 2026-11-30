import { Order, OPEN_ORDER_STATES, StoredOrderState } from '../../../domain/order/Order';
import { orderContainer } from '../cosmosClient';
import type { OrderForRejectionStats } from '../../../domain/usage/rejectionStats';
import type { ReportOrderRow } from '../../../domain/report/salesReport';

export async function createOrder(order: Order): Promise<Order> {
  try {
    const { resource } = await orderContainer.items.create<Order>(order);
    return resource!;
  } catch (error) {
    throw error;
  }
}

export async function findOrderById(orderId: string): Promise<Order | null> {
  try {
    const { resource } = await orderContainer
      .item(orderId, orderId)
      .read<Order>();
    return resource || null;
  } catch (error: any) {
    if (error.code === 404) {
      return null;
    }
    throw error;
  }
}

export async function findOrderByStripePaymentIntentId(
  paymentIntentId: string,
): Promise<Order | null> {
  try {
    const querySpec = {
      query: 'SELECT * FROM c WHERE c.payment.stripePaymentIntentId = @paymentIntentId',
      parameters: [{ name: '@paymentIntentId', value: paymentIntentId }],
    };
    const { resources } = await orderContainer.items
      .query<Order>(querySpec)
      .fetchAll();
    return resources[0] ?? null;
  } catch (error) {
    throw error;
  }
}

export async function countOrdersInUsagePeriod(shopId: string, periodKey: string): Promise<number> {
  const querySpec = {
    query: 'SELECT VALUE COUNT(1) FROM c WHERE c.shopId = @shopId AND c.usagePeriodKey = @periodKey',
    parameters: [
      { name: '@shopId', value: shopId },
      { name: '@periodKey', value: periodKey },
    ],
  };
  const { resources } = await orderContainer.items.query<number>(querySpec).fetchAll();
  return resources[0] ?? 0;
}

export async function findOrdersByShopId(shopId: string): Promise<Order[]> {
  const querySpec = {
    query: 'SELECT * FROM c WHERE c.shopId = @shopId ORDER BY c.createdAt DESC',
    parameters: [{ name: '@shopId', value: shopId }],
  };
  const { resources } = await orderContainer.items
    .query<Order>(querySpec)
    .fetchAll();
  return resources;
}

export interface OrderSearchRow {
  id: string;
  orderRef: string;
  state: StoredOrderState;
  readyAt?: string;
  prepMinutes?: number;
  createdAt: string;
  customerName: string;
  customerPhone: string;
}

// NOTE: this reads every order this shop has ever placed (not windowed), because orders are
// partitioned by `/id` so a per-shop query is already a cross-partition fan-out, and there is
// no secondary index to search by name/phone/orderRef server-side; RU cost scales with the
// shop's total order count, unlike the date-windowed `getOrdersByShop` queries. This is a
// deliberate trade-off (no new Cosmos container); matching happens app-side after fetch.
export async function findOrdersByShopIdForSearch(shopId: string): Promise<OrderSearchRow[]> {
  const querySpec = {
    query:
      'SELECT c.id, c.orderRef, c.state, c.readyAt, c.prepMinutes, c.createdAt, c.customerName, c.customerPhone FROM c WHERE c.shopId = @shopId',
    parameters: [{ name: '@shopId', value: shopId }],
  };
  const { resources } = await orderContainer.items.query<OrderSearchRow>(querySpec).fetchAll();
  return resources;
}

/** WHERE clause + parameters for a shop's orders, optionally bounded on createdAt (from inclusive, to exclusive). */
function shopOrdersFilter(shopId: string, fromIso?: string, toIso?: string) {
  let where = 'c.shopId = @shopId';
  const parameters: Array<{ name: string; value: string }> = [{ name: '@shopId', value: shopId }];
  if (fromIso) {
    where += ' AND c.createdAt >= @from';
    parameters.push({ name: '@from', value: fromIso });
  }
  if (toIso) {
    where += ' AND c.createdAt < @to';
    parameters.push({ name: '@to', value: toIso });
  }
  return { where, parameters };
}

/** Window on when an order reached its CURRENT terminal state (from inclusive, to exclusive). */
export type FinishedWindow = { from?: string; to?: string };

const TERMINAL_STATES = ['COMPLETED', 'REJECTED', 'CANCELLED', 'REFUNDED'];

/** WHERE clause for orders whose current state is terminal and whose entry into that state falls in the window. */
function finishedOrdersFilter(shopId: string, window: FinishedWindow) {
  const parameters: Array<{ name: string; value: string }> = [{ name: '@shopId', value: shopId }];
  let inner = 'h.to = c.state';
  if (window.from) {
    inner += ' AND h.at >= @finishedFrom';
    parameters.push({ name: '@finishedFrom', value: window.from });
  }
  if (window.to) {
    inner += ' AND h.at < @finishedTo';
    parameters.push({ name: '@finishedTo', value: window.to });
  }
  const states = TERMINAL_STATES.map((s) => `'${s}'`).join(',');
  const where = `c.shopId = @shopId AND c.state IN (${states}) AND EXISTS (SELECT VALUE h FROM h IN c.history WHERE ${inner})`;
  return { where, parameters };
}

/** Latest `at` of the history entry that moved the order into its current state ('' when none). */
export function finishedAtOf(order: Pick<Order, 'state' | 'history'>): string {
  let latest = '';
  for (const h of order.history ?? []) {
    if (h.to === order.state && h.at > latest) latest = h.at;
  }
  return latest;
}

function listFilter(shopId: string, fromIso?: string, toIso?: string, finished?: FinishedWindow) {
  return finished ? finishedOrdersFilter(shopId, finished) : shopOrdersFilter(shopId, fromIso, toIso);
}

export async function countOrdersByShopId(
  shopId: string,
  fromIso?: string,
  toIso?: string,
  finished?: FinishedWindow,
): Promise<number> {
  const { where, parameters } = listFilter(shopId, fromIso, toIso, finished);
  const querySpec = {
    query: `SELECT VALUE COUNT(1) FROM c WHERE ${where}`,
    parameters,
  };
  const { resources } = await orderContainer.items.query<number>(querySpec).fetchAll();
  return resources[0] ?? 0;
}

/** Same window as countOrdersByShopId, tallied per stored order state. */
export async function countOrdersByShopIdByState(
  shopId: string,
  fromIso?: string,
  toIso?: string,
  finished?: FinishedWindow,
): Promise<Record<string, number>> {
  const { where, parameters } = listFilter(shopId, fromIso, toIso, finished);
  const { resources } = await orderContainer.items
    .query<string>({ query: `SELECT VALUE c.state FROM c WHERE ${where}`, parameters })
    .fetchAll();
  const counts: Record<string, number> = {};
  for (const state of resources) counts[state] = (counts[state] ?? 0) + 1;
  return counts;
}

/** Delivery orders old enough for the retention sweep to consider: address still present, created at or before the cutoff. */
export async function findOrdersWithDeliveryAddressCreatedBefore(cutoffIso: string): Promise<Order[]> {
  const querySpec = {
    query: 'SELECT * FROM c WHERE IS_DEFINED(c.deliveryAddress) AND c.createdAt <= @cutoff',
    parameters: [{ name: '@cutoff', value: cutoffIso }],
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

export async function findOrdersByShopIdPaginated(
  shopId: string,
  page: number,
  pageSize: number,
  fromIso?: string,
  toIso?: string,
  finished?: FinishedWindow,
): Promise<Order[]> {
  const offset = (page - 1) * pageSize;
  if (finished) {
    // Cosmos cannot ORDER BY a value derived from a subquery: fetch the window, sort and page in memory.
    const { where, parameters } = finishedOrdersFilter(shopId, finished);
    const { resources } = await orderContainer.items
      .query<Order>({ query: `SELECT * FROM c WHERE ${where}`, parameters })
      .fetchAll();
    return resources
      .map((order) => ({ order, at: finishedAtOf(order) }))
      .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
      .slice(offset, offset + pageSize)
      .map((x) => x.order);
  }
  const { where, parameters } = shopOrdersFilter(shopId, fromIso, toIso);
  const querySpec = {
    query: `SELECT * FROM c WHERE ${where} ORDER BY c.createdAt DESC OFFSET ${offset} LIMIT ${pageSize}`,
    parameters,
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

export async function findOrdersByShopIdAndCustomerEmail(shopId: string, emailLower: string): Promise<Order[]> {
  const querySpec = {
    query: 'SELECT * FROM c WHERE c.shopId = @shopId AND LOWER(c.customerEmail) = @email',
    parameters: [
      { name: '@shopId', value: shopId },
      { name: '@email', value: emailLower },
    ],
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

export async function replaceOrder(order: Order): Promise<Order> {
  const { resource } = await orderContainer.item(order.id, order.id).replace<Order>(order);
  return resource!;
}

export async function findOrderWithEtag(orderId: string): Promise<{ order: Order; etag: string } | null> {
  try {
    const { resource, etag } = await orderContainer.item(orderId, orderId).read<Order>();
    return resource && etag ? { order: resource, etag } : null;
  } catch (error: any) {
    if (error.code === 404) return null;
    throw error;
  }
}

/** Replaces the order only if nobody changed it since it was read; 'conflict' means someone did. */
export async function replaceOrderIfMatch(order: Order, etag: string): Promise<'ok' | 'conflict'> {
  try {
    await orderContainer.item(order.id, order.id).replace<Order>(order, {
      accessCondition: { type: 'IfMatch', condition: etag },
    });
    return 'ok';
  } catch (error: any) {
    if (error.code === 412) return 'conflict';
    throw error;
  }
}

export async function findOrdersByShopIdAndStates(shopId: string, states: StoredOrderState[]): Promise<Order[]> {
  const querySpec = {
    query: 'SELECT * FROM c WHERE c.shopId = @shopId AND ARRAY_CONTAINS(@states, c.state) ORDER BY c.createdAt ASC',
    parameters: [
      { name: '@shopId', value: shopId },
      { name: '@states', value: states },
    ],
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

export async function findPlacedOrdersCreatedBefore(cutoffIso: string): Promise<Order[]> {
  const querySpec = {
    query: "SELECT * FROM c WHERE c.state = 'PLACED' AND c.createdAt <= @cutoff",
    parameters: [{ name: '@cutoff', value: cutoffIso }],
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

export async function findOrdersInState(state: StoredOrderState): Promise<Order[]> {
  const querySpec = {
    query: 'SELECT * FROM c WHERE c.state = @state',
    parameters: [{ name: '@state', value: state }],
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

/** Declined or cancelled card orders whose reservation (or money) has not been given back yet. */
export async function findOrdersAwaitingRelease(): Promise<Order[]> {
  const querySpec = {
    query:
      "SELECT * FROM c WHERE c.payment.method = 'card' AND ARRAY_CONTAINS(['REJECTED', 'CANCELLED'], c.state) AND ARRAY_CONTAINS(['authorized', 'paid', 'partially_refunded'], c.payment.status) AND NOT EXISTS(SELECT VALUE r FROM r IN c.refunds WHERE IS_DEFINED(r.reversesIndex))",
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

/** Accepted card orders from the given time on that have no invoice number yet. */
export async function findOrdersMissingInvoice(sinceIso: string): Promise<Order[]> {
  const querySpec = {
    query:
      "SELECT * FROM c WHERE c.payment.method = 'card' AND ARRAY_CONTAINS(['ACCEPTED', 'READY', 'OUT_FOR_DELIVERY', 'COMPLETED', 'REFUNDED'], c.state) AND c.acceptedAt >= @since AND NOT IS_DEFINED(c.invoiceNumber)",
    parameters: [{ name: '@since', value: sinceIso }],
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

/** Invoiced card orders changed since the given time that have at least one refund (the timer checks each has its correction invoice). */
export async function findInvoicedOrdersWithRefunds(sinceIso: string): Promise<Order[]> {
  const querySpec = {
    query:
      "SELECT * FROM c WHERE c.payment.method = 'card' AND IS_DEFINED(c.invoiceNumber) AND ARRAY_LENGTH(c.refunds) > 0 AND c.updatedAt >= @since",
    parameters: [{ name: '@since', value: sinceIso }],
  };
  const { resources } = await orderContainer.items.query<Order>(querySpec).fetchAll();
  return resources;
}

/** Only what the decline statistics need: no customer fields (history holds actor ids, not names). */
export async function findOrdersForRejectionStats(shopId: string, sinceIso: string): Promise<OrderForRejectionStats[]> {
  const querySpec = {
    query: 'SELECT c.createdAt, c.acceptedAt, c.history FROM c WHERE c.shopId = @shopId AND c.createdAt >= @since',
    parameters: [
      { name: '@shopId', value: shopId },
      { name: '@since', value: sinceIso },
    ],
  };
  const { resources } = await orderContainer.items.query<OrderForRejectionStats>(querySpec).fetchAll();
  return resources ?? [];
}

/**
 * One cross-partition query for every shop's orders in the window (orders is partitioned on /id, so a
 * per-shop query is a fan-out anyway; N of them is the slow path). Callers group by shopId in memory.
 */
export async function findOrdersForRejectionStatsAllShops(
  sinceIso: string,
): Promise<(OrderForRejectionStats & { shopId: string })[]> {
  const querySpec = {
    query: 'SELECT c.shopId, c.createdAt, c.acceptedAt, c.history FROM c WHERE c.createdAt >= @since',
    parameters: [{ name: '@since', value: sinceIso }],
  };
  const { resources } = await orderContainer.items
    .query<OrderForRejectionStats & { shopId: string }>(querySpec)
    .fetchAll();
  return resources ?? [];
}

export interface DiscountUseRow {
  state: StoredOrderState;
  acceptedAt?: string;
  customerEmail: string;
}

/** Orders of this restaurant that carry this code. */
export async function findDiscountUseRows(shopId: string, code: string): Promise<DiscountUseRow[]> {
  const querySpec = {
    query: 'SELECT c.state, c.acceptedAt, c.customerEmail FROM c WHERE c.shopId = @shopId AND c.discount.code = @code',
    parameters: [
      { name: '@shopId', value: shopId },
      { name: '@code', value: code },
    ],
  };
  const { resources } = await orderContainer.items.query<DiscountUseRow>(querySpec).fetchAll();
  return resources;
}

/** Every order of this restaurant that carries a code (for the owner's use counts). */
export async function listDiscountUseRows(
  shopId: string,
): Promise<Array<{ code: string; state: StoredOrderState; acceptedAt?: string }>> {
  const querySpec = {
    query: 'SELECT c.discount.code AS code, c.state, c.acceptedAt FROM c WHERE c.shopId = @shopId AND IS_DEFINED(c.discount)',
    parameters: [{ name: '@shopId', value: shopId }],
  };
  const { resources } = await orderContainer.items
    .query<{ code: string; state: StoredOrderState; acceptedAt?: string }>(querySpec)
    .fetchAll();
  return resources;
}

/** Accepted orders of this diner at this restaurant since `sinceIso` (the loyalty count). */
export async function countLoyaltyOrders(shopId: string, emailLower: string, sinceIso: string): Promise<number> {
  const querySpec = {
    query:
      'SELECT VALUE COUNT(1) FROM c WHERE c.shopId = @shopId AND LOWER(c.customerEmail) = @email AND IS_DEFINED(c.acceptedAt) AND c.acceptedAt >= @since',
    parameters: [
      { name: '@shopId', value: shopId },
      { name: '@email', value: emailLower },
      { name: '@since', value: sinceIso },
    ],
  };
  const { resources } = await orderContainer.items.query<number>(querySpec).fetchAll();
  return resources[0] ?? 0;
}

/** What a report reads of an order. Deliberately no customer fields, notes, addresses, tokens or history. */
export const REPORT_ROW_SELECT =
  'SELECT c.id, c.state, c.createdAt, c.acceptedAt, c.scheduledFor, c.fulfilmentMode, c.payment, c.subtotalCents, c.totalCents, ' +
  'c.charges, c.discount.cents AS discountCents, c.taxBreakdown, ' +
  'ARRAY(SELECT i.productId, i.productName, i.quantity, i.unitPriceCents, i.lineTotalCents, i.taxRateBasisPoints, i.taxCents, i.discountCents, i.combo FROM i IN c.items) AS items, ' +
  'ARRAY(SELECT r.amountCents, r.at, r.lines, r.reversesIndex FROM r IN c.refunds) AS refunds ' +
  'FROM c';

/** Orders of this shop accepted in the window, plus orders refunded in the window (they may repeat). */
export async function findReportRows(
  shopId: string,
  fromIso: string,
  toIso: string,
): Promise<{ rows: ReportOrderRow[]; requestCharge: number }> {
  const parameters = [
    { name: '@shopId', value: shopId },
    { name: '@from', value: fromIso },
    { name: '@to', value: toIso },
  ];
  const run = (where: string) =>
    orderContainer.items.query<ReportOrderRow>({ query: `${REPORT_ROW_SELECT} WHERE ${where}`, parameters }).fetchAll();
  const [accepted, refunded] = await Promise.all([
    run('c.shopId = @shopId AND c.acceptedAt >= @from AND c.acceptedAt < @to'),
    run('c.shopId = @shopId AND EXISTS(SELECT VALUE r FROM r IN c.refunds WHERE r.at >= @from AND r.at < @to)'),
  ]);
  return {
    rows: [...accepted.resources, ...refunded.resources],
    requestCharge: accepted.requestCharge + refunded.requestCharge,
  };
}

/** Orders of a shop that are not finished (placed, accepted, ready, out for delivery; booked orders included). */
export async function countOpenOrdersByShopId(shopId: string): Promise<number> {
  const querySpec = {
    query: 'SELECT VALUE COUNT(1) FROM c WHERE c.shopId = @shopId AND ARRAY_CONTAINS(@states, c.state)',
    parameters: [
      { name: '@shopId', value: shopId },
      { name: '@states', value: [...OPEN_ORDER_STATES] },
    ],
  };
  const { resources } = await orderContainer.items.query<number>(querySpec).fetchAll();
  return resources[0] ?? 0;
}

/** Orders waiting for staff now (booked orders still under Upcoming excluded). */
export async function countWaitingOrders(shopId: string): Promise<number> {
  const querySpec = {
    query:
      "SELECT VALUE COUNT(1) FROM c WHERE c.shopId = @shopId AND c.state = 'PLACED' AND (NOT IS_DEFINED(c.scheduledFor) OR IS_DEFINED(c.queuedAt))",
    parameters: [{ name: '@shopId', value: shopId }],
  };
  const { resources } = await orderContainer.items.query<number>(querySpec).fetchAll();
  return resources[0] ?? 0;
}
