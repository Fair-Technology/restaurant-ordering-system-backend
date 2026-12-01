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
import { requirePlatformPrincipal } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { upsertPlatformOperator } from '../../../infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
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
    const principal = await requirePlatformPrincipal(httpRequest, 'write');
    if (!principal) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }
    const adminId = principal.userId;

    const baseline = await getPlatformTerms();
    if (!canPublishPlatformTerms(baseline.draft)) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `German text must be at least ${PLATFORM_TERMS_MIN_CHARS} characters before publishing`,
      };
    }

    const nowDate = input.now ?? new Date();
    const version: PlatformTermsVersion = {
      version: crypto.randomUUID(),
      text: { de: baseline.draft.de, en: baseline.draft.en },
      publishedAt: nowDate.toISOString(),
      publishedBy: adminId,
    };
    const doc: PlatformTerms = { ...baseline, current: version, history: [...baseline.history, version] };
    await savePlatformTerms(doc);

    // Cache the operator's display identity so the publisher can be labelled
    // at read time. Best-effort: a cache hiccup must never fail the publish.
    try {
      await upsertPlatformOperator(adminId, principal.name ?? principal.email ?? adminId, principal.email);
    } catch (error) {
      logServiceFailure('publishPlatformTerms.cacheOperator', error);
    }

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

    return { ok: true, data: await toPlatformTermsAdminDto(doc, nowDate) };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('publishPlatformTerms', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to publish platform terms' };
  }
}
