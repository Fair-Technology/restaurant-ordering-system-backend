import type { Shop } from '../../../domain/shop/Shop';

export interface ApproveShopAddressChangeRequestDto {
  shopId: string;
}

export interface ApproveShopAddressChangeResultDto {
  id: string;
  address: Shop['address'];
  updatedAt: string;
}
