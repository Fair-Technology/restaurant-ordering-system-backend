import type {
  DeliveryAddress,
  FulfilmentMode,
  OrderDiscountKind,
  OrderState,
  DisplayPaymentStatus,
  RejectReason,
  StaffRejectReason,
  StoredOrderState,
} from '../../../domain/order/Order';
import type { OrderDocumentDto } from '../invoices/issueInvoice';
import type { MenuLanguage } from '../../../domain/reference/ReferenceLists';

export interface CustomerOrderTokenBody {
  token: string;
}

export interface CustomerOrderDto {
  orderId: string;
  orderRef: string;
  emailsEnabled: boolean; // true only when the platform email switch is on AND the ACS transport is configured
  shopSlug: string;
  shopName: string;
  sellerPhone: string | null;
  timezone: string;
  language: MenuLanguage;
  state: StoredOrderState;
  displayState: OrderState;
  fulfilmentMode: FulfilmentMode;
  table: { label: string } | null;
  scheduledFor: string | null; // the booked time; null = as soon as possible
  paymentStatus: DisplayPaymentStatus;
  refundedCents: number;
  refundFailed: boolean; // the newest refund entry is a reversal and the money is not fully back
  documents: OrderDocumentDto[];
  readyAt: string | null;
  items: Array<{
    productName: string;
    quantity: number;
    unitPriceCents: number;
    lineTotalCents: number;
    selectedVariantOptionName: string | null;
    selectedAddonOptionNames: string[];
    combo?: { line: number; productId: string; name: string } | null;
    ageRestricted: boolean;
  }>;
  subtotalCents: number;
  totalCents: number; // items plus delivery fee, minus discount
  deliveryFeeCents: number | null; // null = not a delivery order; 0 = free delivery
  deliveryAddress: DeliveryAddress | null;
  discount: { kind: OrderDiscountKind; code: string; cents: number } | null;
  currency: string;
  createdAt: string;
  canCancel: boolean; // state === 'PLACED'
  paymentHeld: boolean; // the order is still PLACED with a platform-caused capture failure: the card is only held, nothing charged, we keep retrying
  rejectionReason: RejectReason | null;
  cancellationReason: StaffRejectReason | null; // set when the restaurant cancelled an order it had accepted
}
