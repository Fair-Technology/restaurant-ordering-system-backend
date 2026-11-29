import { AuditEntry, AuditInput } from '../../domain/audit/AuditEntry';

export function buildAuditEntry(input: AuditInput, now: Date, id: string): AuditEntry {
  return {
    id,
    shopId: input.shopId,
    timestamp: now.toISOString(),
    actorType: input.actorType,
    actorId: input.actorId,
    action: input.action,
    entityType: input.entityType,
    entityId: input.entityId,
    entityName: input.entityName,
    ...(input.changes ? { changes: input.changes } : {}), // explicit whitelist: smuggled fields never persist
  };
}

export type StaffLookupInfo = { name: string; deleted: boolean } | null;
// null = unknown / no kept name -> caller shows the generic "Deleted staff account" fallback

export function resolveActorLabels(
  entries: Array<Pick<AuditEntry, 'actorType' | 'actorId'>>,
  lookups: { owners: Map<string, string | null>; staff: Map<string, StaffLookupInfo> },
): Record<string, { label: string; deleted: boolean }> {
  const out: Record<string, { label: string; deleted: boolean }> = {};
  for (const e of entries) {
    const key = `${e.actorType}:${e.actorId}`;
    if (key in out) continue;
    if (e.actorType === 'owner') {
      out[key] = { label: lookups.owners.get(e.actorId) ?? 'Owner', deleted: false };
    } else if (e.actorType === 'staff') {
      const info = lookups.staff.get(e.actorId);
      out[key] = info ? { label: info.name, deleted: info.deleted } : { label: 'Deleted staff account', deleted: true };
    } else if (e.actorType === 'superadmin') {
      out[key] = { label: 'Platform', deleted: false };
    } else {
      out[key] = { label: 'System', deleted: false };
    }
  }
  return out;
}

export function resolveStaffTargetNames(
  entries: AuditEntry[],
  staff: Map<string, StaffLookupInfo>,
): void {
  for (const e of entries) {
    if (e.entityType !== 'staff') continue;
    const info = staff.get(e.entityId);
    if (info) {
      e.entityName = info.name;
      e.entityDeleted = info.deleted;
    } else {
      e.entityName = 'Deleted staff account';
      e.entityDeleted = true;
    }
  }
}
