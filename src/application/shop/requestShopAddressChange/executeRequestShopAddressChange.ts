import { HttpRequest } from '@azure/functions';
import { findShopById, updateShop } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { authorizeShopAction, toAuditActor } from '../../_shared/shopAccess';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { isShopAddressComplete, validateRequestedAddress } from '../../../domain/shop/addressReadiness';
import { RequestShopAddressChangeRequestDto, RequestShopAddressChangeResultDto } from './dtos';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeRequestShopAddressChange(
  request: RequestShopAddressChangeRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<RequestShopAddressChangeResultDto>> {
  if (!request.shopId || typeof request.shopId !== 'string' || request.shopId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  try {
    const shop = await findShopById(request.shopId.trim());
    if (!shop) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }

    const access = await authorizeShopAction(httpRequest, shop, 'manage_shop');
    if (!access.ok) return access;
    const userId = access.actor.actorId;

    if (shop.pendingAddressChange) {
      return {
        ok: false,
        code: 'CONFLICT',
        error: 'An address change request is already pending',
        errorCode: 'SHOP_ADDRESS_CHANGE_PENDING',
      };
    }

    if (!isShopAddressComplete(shop.address, shop.countryCode)) {
      return {
        ok: false,
        code: 'CONFLICT',
        error: 'The address is not locked yet; update it directly with the normal shop update instead',
        errorCode: 'SHOP_ADDRESS_NOT_LOCKED',
      };
    }

    const { shopId: _shopId, ...addressInput } = request;
    const validated = validateRequestedAddress(addressInput, shop.countryCode, shop.address?.country);
    if (!('value' in validated)) {
      return { ok: false, code: 'INVALID_INPUT', ...validated };
    }

    const now = new Date().toISOString();
    const pendingAddressChange = {
      requestedAddress: validated.value,
      requestedBy: userId,
      requestedAt: now,
    };

    const result = await updateShop({ ...shop, pendingAddressChange, updatedAt: now });

    const keys = ['street', 'city', 'state', 'postcode', 'country'] as const;
    await logAudit({
      shopId: result.id,
      ...toAuditActor(access.actor),
      action: 'shop.addressChange.requested',
      entityType: 'shop',
      entityId: result.id,
      entityName: result.name,
      changes: keys
        .filter((k) => (shop.address?.[k] ?? '').trim() !== (validated.value[k] ?? '').trim())
        .map((k) => ({ field: `address.${k}`, from: shop.address?.[k] ?? null, to: validated.value[k] ?? null })),
    });

    return { ok: true, data: { id: result.id, pendingAddressChange: result.pendingAddressChange! } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('requestShopAddressChange', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to request shop address change' };
  }
}
