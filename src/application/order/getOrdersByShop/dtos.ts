import {
  CustomerAddress,
  DeliveryAddress,
  DisplayPaymentStatus,
  FulfilmentMode,
  OrderDiscountKind,
  OrderHistoryEntry,
  OrderState,
  StoredOrderState,
  StaffRejectReason,
  TaxBreakdownEntry,
} from '../../../domain/order/Order';
import type { OrderDocumentDto } from '../invoices/issueInvoice';

export type GetOrdersByShopRequestDto = {
  shopId: string;
  page?: number;
  pageSize?: number;
  from?: string; // inclusive lower bound on createdAt, ISO-8601 UTC instant
  to?: string; // exclusive upper bound on createdAt, ISO-8601 UTC instant
  finishedFrom?: string; // inclusive lower bound on the history entry that moved the order into its current terminal state, ISO-8601 UTC instant
  finishedTo?: string; // exclusive upper bound on same, ISO-8601 UTC instant
};

export type OrderItemDto = {
  productId: string;
  productName: string;
  quantity: number;
  unitPriceCents: number;
  selectedVariantOptionId?: string | null;
  selectedVariantOptionName?: string | null;
  selectedAddonOptionIds?: string[] | null;
  selectedAddonOptionNames?: string[] | null;
  lineTotalCents: number;
  discountCents: number; // this line's share of the order discount; 0 when none
  combo: { line: number; productId: string; name: string } | null; // lines sharing `line` are one combo; null = a dish
  ageRestricted: boolean; // snapshot at order time
};

export type OrderDto = {
  id: string;
  orderRef: string;
  state: StoredOrderState;
  displayState: OrderState;
  fulfilmentMode: FulfilmentMode;
  table: { label: string } | null;
  scheduledFor: string | null; // the booked time; null = as soon as possible
  paymentStatus: DisplayPaymentStatus;
  readyAt: string | null;
  items: OrderItemDto[];
  subtotalCents: number;
  totalCents: number; // items plus delivery fee, minus discount
  deliveryFeeCents: number | null; // null = not a delivery order; 0 = free delivery
  deliveryAddress: DeliveryAddress | null;
  discount: { kind: OrderDiscountKind; code: string; cents: number } | null;
  loyaltyVoucherSent: boolean; // the voucher code itself is never sent to the restaurant's screens
  currency: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  customerNotes?: string;
  history: OrderHistoryEntry[];
  createdAt: string;
  autoRejectAt: string | null;
  acceptedAt: string | null;
  prepMinutes: number | null;
  taxBreakdown: TaxBreakdownEntry[];
  rejectionNote: string | null;
  customerAddress: CustomerAddress | null;
  refundedCents: number;
  refunds: Array<{
    amountCents: number;
    reason: string;
    reasonCode: StaffRejectReason | null; // set only on a cancellation: the reason the guest was told
    at: string;
    lines: Array<{ lineIndex: number; quantity: number }>;
    reversal: boolean; // this entry cancels an earlier refund
    reversed: boolean; // a later entry cancels this one
  }>;
  releaseFailure: { at: string; message: string } | null;
  documents: OrderDocumentDto[];
  autoAccepted: boolean;
};

export type GetOrdersByShopResultDto = {
  orders: OrderDto[];
  total: number;
  stateCounts: Record<string, number>; // orders in the window per stored state; the sales report counts only accepted, captured ones
  page: number;
  pageSize: number;
};
