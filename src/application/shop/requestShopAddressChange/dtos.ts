import type { Shop } from '../../../domain/shop/Shop';

export interface RequestShopAddressChangeRequestDto {
  shopId: string;
  street: string;
  city: string;
  state?: string;
  postcode: string;
  country: string;
}

export interface RequestShopAddressChangeResultDto {
  id: string;
  pendingAddressChange: NonNullable<Shop['pendingAddressChange']>;
}
