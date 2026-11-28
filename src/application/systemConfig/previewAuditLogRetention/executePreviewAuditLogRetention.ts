import { HttpRequest } from '@azure/functions';
import { ApplicationResult } from '../../_shared/types';
import { PreviewAuditLogRetentionResultDto } from './dtos';
import { requirePlatform } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import {
  AUDIT_LOG_RETENTION_RULE,
  AUDIT_LOG_RETENTION_UNLIMITED,
  auditLogCutoffIso,
  isValidAuditLogRetentionDays,
} from '../../../domain/audit/retention';
import { countAuditEntriesOlderThan } from '../../../infrastructure/cosmos/audit/CosmosAuditRepository';
import { allAuditPartitionKeys } from '../../audit/retention/auditPartitionKeys';

/** `days` is the raw query value: the literal `unlimited` or an integer string. Read-only. */
export async function executePreviewAuditLogRetention(
  days: string | null | undefined,
  httpRequest: HttpRequest,
  now: Date = new Date(),
): Promise<ApplicationResult<PreviewAuditLogRetentionResultDto>> {
  try {
    const adminId = await requirePlatform(httpRequest, 'read');
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const raw = (days ?? '').trim();
    const value = raw === 'unlimited' ? AUDIT_LOG_RETENTION_UNLIMITED : /^-?\d+$/.test(raw) ? Number(raw) : NaN;
    if (!isValidAuditLogRetentionDays(value)) {
      return { ok: false, code: 'INVALID_INPUT', error: `days must be "unlimited" or ${AUDIT_LOG_RETENTION_RULE}` };
    }
    if (value === AUDIT_LOG_RETENTION_UNLIMITED) {
      return { ok: true, data: { wouldDeleteCount: 0 } };
    }

    const partitions = await allAuditPartitionKeys();
    const wouldDeleteCount = await countAuditEntriesOlderThan(auditLogCutoffIso(now, value), partitions);
    return { ok: true, data: { wouldDeleteCount } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('previewAuditLogRetention', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to preview activity log retention' };
  }
}
