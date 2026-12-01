import { HttpRequest } from '@azure/functions';
import { findShopById, updateShop } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';
import { getPlatformLegalIdentity } from '../../../infrastructure/cosmos/system/CosmosPlatformLegalIdentityRepository';
import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { PLATFORM_TERMS_CHANGED_ERROR } from '../../../domain/legal/platformTerms';
import { PlatformTermsAcceptance } from '../../../domain/shop/Shop';
import { logAudit } from '../../_shared/auditHelpers';
import { authorizeShopAction, toAuditActor } from '../../_shared/shopAccess';
import { ApplicationResult } from '../../_shared/types';
import { ShopLegalSettingsDto } from '../dtos';
import { toShopLegalSettingsDto } from '../toShopLegalSettingsDto';
import { clearLegalOverdueIfResolved } from '../clearLegalOverdueIfResolved';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { OWNER_ONLY_ERROR } from '../acceptDpa/executeAcceptDpa';

export async function executeAcceptPlatformTerms(
  input: { shopId: string; version: string; now?: Date },
  httpRequest: HttpRequest,
): Promise<ApplicationResult<ShopLegalSettingsDto>> {
  if (!input.shopId || input.shopId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'shopId is required' };
  }

  try {
    const shop = await findShopById(input.shopId.trim());
    if (!shop || shop.isDeleted) {
      return { ok: false, code: 'NOT_FOUND', error: 'Shop not found' };
    }
    const access = await authorizeShopAction(httpRequest, shop, null);
    if (!access.ok) return access;
    if (access.actor.actorType !== 'owner') {
      return { ok: false, code: 'FORBIDDEN', error: OWNER_ONLY_ERROR };
    }

    // Nothing published (current === null) means there is nothing to accept.
    const terms = await getPlatformTerms();
    if (input.version !== terms.current?.version) {
      return { ok: false, code: 'INVALID_INPUT', error: PLATFORM_TERMS_CHANGED_ERROR };
    }

    const nowDate = input.now ?? new Date();
    const now = nowDate.toISOString();
    const acceptance: PlatformTermsAcceptance = {
      version: input.version,
      acceptedAt: now,
      acceptedByUserId: access.actor.actorId,
      shopNameAtAcceptance: shop.name,
    };
    const identity = await getPlatformLegalIdentity();
    // Accepting the last overdue document lifts the legal-overdue reason in the same write (the shop stays offline).
    const cleared = clearLegalOverdueIfResolved(
      {
        ...shop,
        platformTermsAcceptance: acceptance,
        platformTermsAcceptanceHistory: [...(shop.platformTermsAcceptanceHistory ?? []), acceptance],
        updatedAt: now,
      },
      identity,
      terms,
      nowDate,
    );
    const saved = await updateShop(cleared.shop);
    await logAudit({
      shopId: shop.id,
      ...toAuditActor(access.actor),
      action: 'shop.platform_terms_accept',
      entityType: 'shop',
      entityId: shop.id,
      entityName: shop.name,
      changes: [{ field: 'platformTermsVersion', from: shop.platformTermsAcceptance?.version ?? null, to: input.version }, ...cleared.changes],
    });

    return { ok: true, data: toShopLegalSettingsDto(saved, identity, terms, true, nowDate) };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('acceptPlatformTerms', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to record acceptance' };
  }
}
