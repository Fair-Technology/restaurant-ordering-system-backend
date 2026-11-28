/**
 * SPECS §11 "Activity log retention" — how long platform-wide activity (audit) log entries are kept.
 * Platform setting `auditLogRetentionDays` (system config).
 */

/** Sentinel for "keep forever", the same convention `maxShopsDefault` uses for "no limit". */
export const AUDIT_LOG_RETENTION_UNLIMITED = -1;

/** Used when the setting has never been saved or is unreadable. Decision 2026-11-28: 5 years. */
export const DEFAULT_AUDIT_LOG_RETENTION_DAYS = 1825;

/** Smallest finite window a superadmin may set. */
export const MIN_AUDIT_LOG_RETENTION_DAYS = 90;

export const AUDIT_LOG_RETENTION_RULE =
  `an integer ${AUDIT_LOG_RETENTION_UNLIMITED} (unlimited) or an integer >= ${MIN_AUDIT_LOG_RETENTION_DAYS}`;

export const DAY_MS = 24 * 60 * 60 * 1000;

/** Integer, and either -1 (unlimited) or at least 90. */
export function isValidAuditLogRetentionDays(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    (value === AUDIT_LOG_RETENTION_UNLIMITED || value >= MIN_AUDIT_LOG_RETENTION_DAYS)
  );
}

/** Entries strictly older than this instant are expired; one exactly at it is kept. */
export function auditLogCutoffIso(now: Date, retentionDays: number): string {
  return new Date(now.getTime() - retentionDays * DAY_MS).toISOString();
}
