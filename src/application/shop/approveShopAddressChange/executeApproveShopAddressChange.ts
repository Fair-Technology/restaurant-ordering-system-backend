import { HttpRequest } from '@azure/functions';
import { findShopById, updateShop } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { verifySuperAdminToken } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { ApproveShopAddressChangeRequestDto, ApproveShopAddressChangeResultDto } from './dtos';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeApproveShopAddressChange(
  request: ApproveShopAddressChangeRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<ApproveShopAddressChangeResultDto>> {
  if (!request.shopId || typeof request.shopId !== 'string' || request.shopId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  try {
    const adminId = await verifySuperAdminToken(httpRequest);
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const shop = await findShopById(request.shopId.trim());
    if (!shop) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }

    if (!shop.pendingAddressChange) {
      return { ok: false, code: 'NOT_FOUND', error: 'No pending address change request found' };
    }

    // Full replace: the request already carries the complete new address.
    const address = { ...shop.pendingAddressChange.requestedAddress };

    const result = await updateShop({
      ...shop,
      address,
      pendingAddressChange: null,
      updatedAt: new Date().toISOString(),
    });

    const keys = ['street', 'city', 'state', 'postcode', 'country'] as const;
    await logAudit({
      shopId: result.id,
      actorType: 'superadmin',
      actorId: adminId,
      action: 'shop.addressChange.approved',
      entityType: 'shop',
      entityId: result.id,
      entityName: result.name,
      changes: keys
        .filter((k) => (shop.address?.[k] ?? '').trim() !== (address[k] ?? '').trim())
        .map((k) => ({ field: `address.${k}`, from: shop.address?.[k] ?? null, to: address[k] ?? null })),
    });

    return { ok: true, data: { id: result.id, address: result.address, updatedAt: result.updatedAt } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('approveShopAddressChange', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to approve shop address change' };
  }
}
