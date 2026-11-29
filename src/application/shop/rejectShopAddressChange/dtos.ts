export interface RejectShopAddressChangeRequestDto {
  shopId: string;
  reason?: string;
}

export interface RejectShopAddressChangeResultDto {
  id: string;
  updatedAt: string;
}
