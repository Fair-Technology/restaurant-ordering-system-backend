export interface AuditChange {
  field: string;
  from: unknown;
  to: unknown;
}

export type AuditActorType = 'owner' | 'staff' | 'superadmin' | 'system';

export interface AuditEntry {
  id: string;
  shopId: string; // 'platform' for platform-level entries
  timestamp: string;

  actorType: AuditActorType;
  actorId: string;

  action: string;
  entityType: string;
  entityId: string;
  entityName: string;
  entityDeleted?: boolean; // read-time only: true when entityName is a deleted staff
    // login's kept name (or the generic fallback) — set by resolveStaffTargetNames

  changes?: AuditChange[];
}

export type AuditInput = Omit<AuditEntry, 'id' | 'timestamp'>;
