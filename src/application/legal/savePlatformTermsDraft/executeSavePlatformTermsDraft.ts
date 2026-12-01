import { HttpRequest } from '@azure/functions';
import {
  getPlatformTerms,
  savePlatformTerms,
} from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { PlatformTerms, validatePlatformTermsDraftInput } from '../../../domain/legal/platformTerms';
import { verifySuperAdminToken } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { PlatformTermsAdminDto } from '../dtos';
import { toPlatformTermsAdminDto } from '../toPlatformTermsAdminDto';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeSavePlatformTermsDraft(
  input: { body: unknown; now?: Date },
  httpRequest: HttpRequest,
): Promise<ApplicationResult<PlatformTermsAdminDto>> {
  try {
    const adminId = await verifySuperAdminToken(httpRequest);
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const draft = validatePlatformTermsDraftInput(input.body);
    if (typeof draft === 'string') {
      return { ok: false, code: 'INVALID_INPUT', error: draft };
    }

    const baseline = await getPlatformTerms();
    // Only the draft is touched — current and history are never altered by a save.
    const nowDate = input.now ?? new Date();
    const doc: PlatformTerms = {
      ...baseline,
      draft,
      updatedAt: nowDate.toISOString(),
      updatedBy: adminId,
    };
    await savePlatformTerms(doc);

    await logAudit({
      shopId: 'platform',
      actorType: 'superadmin',
      actorId: adminId,
      action: 'platform_terms.draft_save',
      entityType: 'platform_terms',
      entityId: doc.id,
      entityName: 'Platform terms and conditions',
      changes: [
        { field: 'draft.de', from: baseline.draft.de.length, to: draft.de.length },
        { field: 'draft.en', from: baseline.draft.en.length, to: draft.en.length },
      ],
    });

    return { ok: true, data: await toPlatformTermsAdminDto(doc, nowDate) };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('savePlatformTermsDraft', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to save platform terms draft' };
  }
}
