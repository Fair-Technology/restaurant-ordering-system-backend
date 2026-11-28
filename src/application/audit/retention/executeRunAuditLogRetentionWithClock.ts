import { HttpRequest } from '@azure/functions';
import { authenticate } from '../../../infrastructure/auth/principal';
import { isSuperAdminPrincipal } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { ApplicationResult } from '../../_shared/types';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { AuditRetentionResult, runAuditLogRetention } from './runAuditLogRetention';

export interface RunAuditLogRetentionWithClockRequestDto {
  /** ISO timestamp the sweep runs "as of". */
  now: unknown;
  /** Optional: restrict the sweep to these partitions (shop ids or 'platform'). Omitted: all. */
  onlyPartitionKeys?: unknown;
}

/**
 * Superadmin (platform write) only. Runs the activity-log sweep with a supplied clock so it can be
 * fired in dev without waiting real days. The HTTP layer hides it unless test-clock routes are enabled.
 */
export async function executeRunAuditLogRetentionWithClock(
  request: RunAuditLogRetentionWithClockRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<AuditRetentionResult>> {
  let principal;
  try {
    principal = await authenticate(httpRequest);
  } catch {
    return { ok: false, code: 'UNAUTHORIZED', error: 'Authentication required' };
  }
  if (!(await isSuperAdminPrincipal(principal))) {
    return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
  }
  const adminId = principal.kind === 'entra' ? principal.userId : '';

  if (typeof request.now !== 'string' || Number.isNaN(Date.parse(request.now))) {
    return { ok: false, code: 'INVALID_INPUT', error: 'now must be an ISO date-time string' };
  }
  let onlyPartitionKeys: string[] | undefined;
  if (request.onlyPartitionKeys !== undefined) {
    const keys = request.onlyPartitionKeys;
    if (!Array.isArray(keys) || keys.some((k) => typeof k !== 'string' || k.trim() === '')) {
      return { ok: false, code: 'INVALID_INPUT', error: 'onlyPartitionKeys must be an array of non-empty strings when supplied' };
    }
    onlyPartitionKeys = (keys as string[]).map((k) => k.trim());
  }

  try {
    const now = new Date(request.now);
    const data = await runAuditLogRetention({ now, onlyPartitionKeys });
    console.log(
      `[retention] action=auditLog.run.injectedClock adminId=${adminId} now=${now.toISOString()} partitions=${onlyPartitionKeys?.length ?? 'all'} deleted=${data.deleted}`,
    );
    return { ok: true, data };
  } catch (error) {
    logServiceFailure('runAuditLogRetentionWithClock', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to run the activity log sweep' };
  }
}
