import { HttpRequest } from '@azure/functions';
import { findOrdersByShopIdForSearch } from '../../../infrastructure/cosmos/order/CosmosOrderRepository';
import { findShopById } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { authorizeShopAction } from '../../_shared/shopAccess';
import { matchesOrderSearch } from '../../../domain/order/orderSearchMatch';
import { deriveDisplayState } from '../../../domain/order/orderLifecycle';
import { SearchOrdersByShopRequestDto, SearchOrdersByShopResultDto } from './dtos';
import { ApplicationResult } from '../../_shared/types';
import { logServiceFailure } from '../../_shared/logServiceFailure';

const MIN_QUERY_LENGTH = 3;

export async function executeSearchOrdersByShop(
  request: SearchOrdersByShopRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<SearchOrdersByShopResultDto>> {
  if (!request.shopId || typeof request.shopId !== 'string' || request.shopId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required and must be a non-empty string' };
  }

  const q = typeof request.q === 'string' ? request.q.trim() : '';
  if (q.length < MIN_QUERY_LENGTH) {
    return { ok: false, code: 'INVALID_INPUT', error: 'q must be at least 3 characters' };
  }

  const page = request.page ?? 1;
  const pageSize = request.pageSize ?? 20;
  if (!Number.isInteger(page) || page < 1) {
    return { ok: false, code: 'INVALID_INPUT', error: 'page must be a positive integer' };
  }
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return { ok: false, code: 'INVALID_INPUT', error: 'pageSize must be a positive integer no greater than 100' };
  }

  try {
    const shopId = request.shopId.trim();

    const shop = await findShopById(shopId);
    if (!shop) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }

    const access = await authorizeShopAction(httpRequest, shop, 'view_orders', { allowSuperadmin: true, allowPlatformRead: true });
    if (!access.ok) return access;

    const rows = await findOrdersByShopIdForSearch(shopId);
    const matches = rows
      .filter((row) => matchesOrderSearch(row, q))
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));

    const now = new Date();
    const start = (page - 1) * pageSize;
    const orders = matches.slice(start, start + pageSize).map((row) => ({
      id: row.id,
      orderRef: row.orderRef,
      createdAt: row.createdAt,
      state: row.state,
      displayState: deriveDisplayState({ state: row.state, readyAt: row.readyAt, prepMinutes: row.prepMinutes }, now),
    }));

    return { ok: true, data: { query: q, total: matches.length, page, pageSize, orders } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('searchOrdersByShop', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to search orders' };
  }
}
