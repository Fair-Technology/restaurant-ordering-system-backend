import type { OrderState, StoredOrderState } from '../../../domain/order/Order';

export type SearchOrdersByShopRequestDto = {
  shopId: string;
  q: string;
  page?: number;
  pageSize?: number;
};

export type OrderSearchRowDto = {
  id: string;
  orderRef: string;
  createdAt: string;
  state: StoredOrderState;
  displayState: OrderState;
};

export type SearchOrdersByShopResultDto = {
  query: string; // the trimmed query that was searched
  total: number;
  page: number;
  pageSize: number;
  orders: OrderSearchRowDto[];
};
