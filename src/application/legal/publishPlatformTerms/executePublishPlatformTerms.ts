import { HttpRequest } from '@azure/functions';
import {
  getPlatformTerms,
  savePlatformTerms,
} from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import {
  canPublishPlatformTerms,
  PlatformTerms,
  PlatformTermsVersion,
  PLATFORM_TERMS_MIN_CHARS,
} from '../../../domain/legal/platformTerms';
import { verifySuperAdminToken } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { PlatformTermsAdminDto } from '../dtos';
import { toPlatformTermsAdminDto } from '../toPlatformTermsAdminDto';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executePublishPlatformTerms(
  input: { now?: Date },
  httpRequest: HttpRequest,
): Promise<ApplicationResult<PlatformTermsAdminDto>> {
  try {
    const adminId = await verifySuperAdminToken(httpRequest);
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const baseline = await getPlatformTerms();
    if (!canPublishPlatformTerms(baseline.draft)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `German text must be at least ${PLATFORM_TERMS_MIN_CHARS} characters before publishing`,
      };
    }

    const version: PlatformTermsVersion = {
      version: crypto.randomUUID(),
      text: { de: baseline.draft.de, en: baseline.draft.en },
      publishedAt: (input.now ?? new Date()).toISOString(),
      publishedBy: adminId,
    };
    const doc: PlatformTerms = { ...baseline, current: version, history: [...baseline.history, version] };
    await savePlatformTerms(doc);

    await logAudit({
      shopId: 'platform',
      actorType: 'superadmin',
      actorId: adminId,
      action: 'platform_terms.publish',
      entityType: 'platform_terms',
      entityId: doc.id,
      entityName: 'Platform terms and conditions',
      changes: [{ field: 'currentVersion', from: baseline.current?.version ?? null, to: version.version }],
    });

    return { ok: true, data: await toPlatformTermsAdminDto(doc) };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('publishPlatformTerms', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to publish platform terms' };
  }
}
