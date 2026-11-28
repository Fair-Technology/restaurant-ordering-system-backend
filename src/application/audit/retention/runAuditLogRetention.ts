import { errorBrief } from '../../_shared/errorBrief';
import {
  AUDIT_LOG_RETENTION_UNLIMITED,
  auditLogCutoffIso,
} from '../../../domain/audit/retention';
import { getSystemConfig } from '../../../infrastructure/cosmos/system/CosmosSystemConfigRepository';
import { deleteAuditEntry, findAuditEntryIdsOlderThan } from '../../../infrastructure/cosmos/audit/CosmosAuditRepository';
import { allAuditPartitionKeys } from './auditPartitionKeys';

export interface AuditRetentionResult {
  /** Entries deleted this run. */
  deleted: number;
  /** Entries found strictly older than the cutoff. */
  examined: number;
  /** Deletes that failed; the next run retries them. */
  failures: number;
  retentionDays: number | 'unlimited';
  partitionsSwept: number;
}

export interface AuditRetentionInput {
  now: Date;
  /** Restrict the run to these partitions (the injected-clock route). Omitted: every shop plus 'platform'. */
  onlyPartitionKeys?: string[];
}

/**
 * `runAuditLogRetention(now)` — the daily activity-log clean-up (SPECS §11 "Activity log retention").
 *
 * Deletes audit entries strictly older than `now - auditLogRetentionDays` (an entry exactly at the
 * cutoff is kept) and nothing else. Unlimited (-1) returns before any query or delete. Only the
 * audit container is touched, always one partition at a time; each delete has its own try/catch so
 * one failure never stops the rest and never widens the set of rows deleted. A 404 means already
 * gone and is not a failure. Never throws for a single row.
 */
export async function runAuditLogRetention(input: AuditRetentionInput): Promise<AuditRetentionResult> {
  const { now } = input;
  const { auditLogRetentionDays } = await getSystemConfig();

  if (auditLogRetentionDays === AUDIT_LOG_RETENTION_UNLIMITED) {
    const result: AuditRetentionResult = {
      deleted: 0, examined: 0, failures: 0, retentionDays: 'unlimited', partitionsSwept: 0,
    };
    logSummary(result);
    return result;
  }

  const cutoffIso = auditLogCutoffIso(now, auditLogRetentionDays);
  const partitions = input.onlyPartitionKeys ?? (await allAuditPartitionKeys());
  const result: AuditRetentionResult = {
    deleted: 0, examined: 0, failures: 0, retentionDays: auditLogRetentionDays, partitionsSwept: 0,
  };

  for (const pk of partitions) {
    let ids: string[];
    try {
      ids = await findAuditEntryIdsOlderThan(cutoffIso, pk);
    } catch (err) {
      result.failures++;
      console.error(`[retention:error] action=auditLog.query.failed shopId=${pk}`, errorBrief(err));
      continue;
    }
    result.partitionsSwept++;
    result.examined += ids.length;
    for (const id of ids) {
      try {
        if (await deleteAuditEntry(pk, id)) result.deleted++;
      } catch (err) {
        result.failures++;
        console.error(`[retention] action=auditLog.delete.failed shopId=${pk} id=${id}`, errorBrief(err));
      }
    }
  }

  logSummary(result);
  return result;
}

function logSummary(r: AuditRetentionResult): void {
  console.log(
    `[retention] action=auditLog.sweep retentionDays=${r.retentionDays} partitions=${r.partitionsSwept} deleted=${r.deleted} examined=${r.examined} failures=${r.failures}`,
  );
}
