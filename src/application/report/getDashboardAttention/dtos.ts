export interface NearOrderLimitRowDto {
  shopId: string;
  name: string;
  acceptedOrderCount: number;
  limit: number; // never null here — unlimited plans are excluded before this point
  warningLevel: 80 | 90 | 95 | 100;
}

export interface PaymentFailedRowDto {
  shopId: string;
  name: string;
  daysLeft: number; // 0..7, floored at 0 once the grace period has run out
  graceEndsAt: string; // ISO
  droppedForNonPayment: boolean; // true once grace is over and the shop has fallen back to the default plan
}

export interface CardPaymentsNotReadyRowDto {
  shopId: string;
  name: string;
  connectOnboardingStatus: 'not_started' | 'pending' | null;
}

export interface DashboardAttentionDto {
  nearOrderLimit: NearOrderLimitRowDto[]; // highest warningLevel first, then name
  paymentFailed: PaymentFailedRowDto[]; // fewest daysLeft first, then name
  cardPaymentsNotReady: CardPaymentsNotReadyRowDto[]; // name
}
