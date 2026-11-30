import type { HttpRequest } from '@azure/functions';
import {
  countsAsUse,
  DISCOUNT_CODE_NOT_FOUND_ERROR,
  DISCOUNT_CODE_USED_ERROR,
} from '../../../domain/promotion/promotions';
import { findDiscountUseRows } from '../../../infrastructure/cosmos/order/CosmosOrderRepository';
import { findPromotionsWithEtag } from '../../../infrastructure/cosmos/promotion/CosmosPromotionRepository';
import { logAudit } from '../../_shared/auditHelpers';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import type { ApplicationResult } from '../../_shared/types';
import { authorizePromotions } from '../authorizePromotions';
import type { PromotionsDto } from '../dtos';
import { loadPromotionsDto } from '../loadPromotionsDto';
import { mutatePromotions } from '../mutatePromotions';

const NOT_FOUND = { ok: false, code: 'NOT_FOUND', error: DISCOUNT_CODE_NOT_FOUND_ERROR } as const;

/**
 * Deletes a discount code that was never used. The uses are counted fresh from the orders at delete time
 * (not from the list the owner is looking at); the check and the write are two steps, so a use landing in
 * between is not caught, the same small window the checkout limits have.
 */
export async function executeDeleteDiscountCode(
  input: { shopId: string; codeId?: string; now?: Date },
  httpRequest: HttpRequest,
): Promise<ApplicationResult<PromotionsDto>> {
  try {
    const auth = await authorizePromotions(input.shopId, httpRequest);
    if (!auth.ok) return auth;
    const now = input.now ?? new Date();
    const current = (await findPromotionsWithEtag(auth.shop.id))?.doc.codes.find((c) => c.id === input.codeId);
    if (!current) return NOT_FOUND;
    const used = (await findDiscountUseRows(auth.shop.id, current.code)).filter(countsAsUse);
    if (used.length > 0) {
      return { ok: false, code: 'CONFLICT', error: DISCOUNT_CODE_USED_ERROR, errorCode: 'DISCOUNT_CODE_USED' };
    }
    const result = await mutatePromotions(
      auth.shop.id,
      (doc) => {
        if (!doc.codes.some((c) => c.id === input.codeId)) return { error: NOT_FOUND };
        return { ...doc, codes: doc.codes.filter((c) => c.id !== input.codeId) };
      },
      now,
    );
    if (!result.ok) return result;
    await logAudit({
      shopId: auth.shop.id,
      ...auth.audit,
      action: 'promotion.code_delete',
      entityType: 'shop',
      entityId: auth.shop.id,
      entityName: auth.shop.name,
      changes: [{ field: 'code', from: current.code, to: null }],
    });
    return { ok: true, data: await loadPromotionsDto(auth.shop.id) };
  } catch (error) {
    logServiceFailure('deleteDiscountCode', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to delete discount code' };
  }
}
