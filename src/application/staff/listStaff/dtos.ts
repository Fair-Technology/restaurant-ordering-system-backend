import { ShopPermission } from '../../../domain/shop/Shop';
import { StaffAccountDto } from '../_shared';

export interface ListStaffRequestDto {
  shopId: string;
}

export interface ListStaffResultDto {
  staff: StaffAccountDto[];
  limit: number | null;
  activeCount: number;
  rolePermissions: { manager: ShopPermission[]; staff: ShopPermission[] };
}
