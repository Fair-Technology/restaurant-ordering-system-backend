import { ShopSubscription } from '../../../domain/subscription/ShopSubscription';
import type { OverrideDuration } from '../../../domain/subscription/overrideDuration';

export type { OverrideDuration } from '../../../domain/subscription/overrideDuration';

export interface OverrideShopSubscriptionRequestDto {
  planId: string;
  overrideReason: string;
  duration: OverrideDuration;
}

export interface OverrideShopSubscriptionResultDto {
  subscription: ShopSubscription;
}
