import { HttpRequest } from '@azure/functions';
import { findShopById, updateShop } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { authorizeShopAction, toAuditActor } from '../../_shared/shopAccess';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { RejectShopAddressChangeRequestDto, RejectShopAddressChangeResultDto } from './dtos';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export const ADDRESS_CHANGE_REASON_MAX_CHARS = 500;

export async function executeRejectShopAddressChange(
  request: RejectShopAddressChangeRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<RejectShopAddressChangeResultDto>> {
  if (!request.shopId || typeof request.shopId !== 'string' || request.shopId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  let reason: string | undefined;
  if (request.reason !== undefined && request.reason !== null) {
    if (typeof request.reason !== 'string') {
      return { ok: false, code: 'INVALID_INPUT', error: 'reason must be a string' };
    }
    reason = request.reason.trim() || undefined;
    if (reason && reason.length > ADDRESS_CHANGE_REASON_MAX_CHARS) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `reason must be at most ${ADDRESS_CHANGE_REASON_MAX_CHARS} characters`,
      };
    }
  }

  try {
    const shop = await findShopById(request.shopId.trim());
    if (!shop) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }

    if (!shop.pendingAddressChange) {
      return { ok: false, code: 'NOT_FOUND', error: 'No pending address change request found' };
    }

    // Allow superadmin OR the owner who originally submitted the request
    const access = await authorizeShopAction(httpRequest, shop, 'manage_shop', { allowSuperadmin: true });
    if (!access.ok) return access;

    if (access.actor.actorType !== 'superadmin' && shop.pendingAddressChange.requestedBy !== access.actor.actorId) {
      return {
        ok: false,
        code: 'FORBIDDEN',
        error: 'Only the requesting owner or a superadmin can cancel this request',
      };
    }

    const a = shop.pendingAddressChange.requestedAddress;
    const summary = [a.street, a.city, a.state, a.postcode, a.country].filter(Boolean).join(', ');

    const result = await updateShop({ ...shop, pendingAddressChange: null, updatedAt: new Date().toISOString() });

    await logAudit({
      shopId: result.id,
      ...toAuditActor(access.actor),
      action: 'shop.addressChange.rejected',
      entityType: 'shop',
      entityId: result.id,
      entityName: result.name,
      changes: [
        { field: 'pendingAddressChange', from: summary, to: null },
        ...(reason ? [{ field: 'reason', from: null, to: reason }] : []),
      ],
    });

    return { ok: true, data: { id: result.id, updatedAt: result.updatedAt } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('rejectShopAddressChange', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to reject shop address change' };
  }
}
