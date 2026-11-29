import { describe, it, expect } from 'vitest';
import { buildAuditEntry, resolveActorLabels, resolveStaffTargetNames, StaffLookupInfo } from '../../src/application/_shared/buildAuditEntry';
import { AuditEntry, AuditInput } from '../../src/domain/audit/AuditEntry';

describe('buildAuditEntry', () => {
  it('builds a permanent entry', () => {
    const input: AuditInput = {
      shopId: 's1',
      actorType: 'staff',
      actorId: 'st-1',
      action: 'product.update',
      entityType: 'product',
      entityId: 'p1',
      entityName: 'Margherita',
    };
    const now = new Date('2026-09-25T10:00:00Z');

    expect(buildAuditEntry(input, now, 'a-1')).toEqual({
      id: 'a-1',
      timestamp: '2026-09-25T10:00:00.000Z',
      ...input,
    });
  });

  it('drops personal and expiring fields', () => {
    const input = {
      shopId: 's1',
      actorType: 'owner',
      actorId: 'u1',
      action: 'shop.update',
      entityType: 'shop',
      entityId: 's1',
      entityName: 'Pizzeria Kreuzberg',
      actorEmail: 'x@y.de',
      ipAddress: '1.2.3.4',
      ttl: 90,
    } as unknown as AuditInput;

    const result = buildAuditEntry(input, new Date('2026-09-25T10:00:00Z'), 'a-2');

    for (const field of ['ttl', 'actorEmail', 'actorName', 'ipAddress', 'userAgent']) {
      expect(result).not.toHaveProperty(field);
    }
  });
});

describe('resolveActorLabels', () => {
  const owners = new Map([['u1', 'Maria Rossi']]);
  const base = [
    { actorType: 'owner' as const, actorId: 'u1' },
    { actorType: 'superadmin' as const, actorId: 'u2' },
    { actorType: 'system' as const, actorId: 'system' },
  ];

  it('owners, superadmin and system are never deleted', () => {
    expect(resolveActorLabels(base, { owners, staff: new Map() })).toEqual({
      'owner:u1': { label: 'Maria Rossi', deleted: false },
      'superadmin:u2': { label: 'Platform', deleted: false },
      'system:system': { label: 'System', deleted: false },
    });
  });

  it('resolves a deleted staff actor to its kept name', () => {
    const staff = new Map<string, StaffLookupInfo>([['st-1', { name: 'Anna Müller', deleted: true }]]);
    expect(resolveActorLabels([{ actorType: 'staff', actorId: 'st-1' }], { owners, staff })).toEqual({
      'staff:st-1': { label: 'Anna Müller', deleted: true },
    });
  });

  it('resolves an active staff actor', () => {
    const staff = new Map<string, StaffLookupInfo>([['st-1', { name: 'Kitchen', deleted: false }]]);
    expect(resolveActorLabels([{ actorType: 'staff', actorId: 'st-1' }], { owners, staff })).toEqual({
      'staff:st-1': { label: 'Kitchen', deleted: false },
    });
  });

  it('falls back for a staff actor missing from the map or null', () => {
    const staff = new Map<string, StaffLookupInfo>([['st-2', null]]);
    expect(
      resolveActorLabels(
        [{ actorType: 'staff', actorId: 'st-9' }, { actorType: 'staff', actorId: 'st-2' }],
        { owners, staff },
      ),
    ).toEqual({
      'staff:st-9': { label: 'Deleted staff account', deleted: true },
      'staff:st-2': { label: 'Deleted staff account', deleted: true },
    });
  });
});

describe('resolveStaffTargetNames', () => {
  const entry = (entityType: AuditEntry['entityType'], entityId: string, entityName: string): AuditEntry => ({
    id: `a-${entityId}`,
    shopId: 's1',
    timestamp: '2026-11-15T10:00:00.000Z',
    actorType: 'owner',
    actorId: 'u1',
    action: `${entityType}.update`,
    entityType,
    entityId,
    entityName,
  }) as AuditEntry;

  it('uses the name of an active staff target', () => {
    const entries = [entry('staff', 'st-1', 'st-1')];
    resolveStaffTargetNames(entries, new Map<string, StaffLookupInfo>([['st-1', { name: 'Anna K.', deleted: false }]]));
    expect(entries[0].entityName).toBe('Anna K.');
    expect(entries[0].entityDeleted).toBe(false);
  });

  it('uses the kept name of a deleted staff target', () => {
    const entries = [entry('staff', 'st-1', 'st-1')];
    resolveStaffTargetNames(entries, new Map<string, StaffLookupInfo>([['st-1', { name: 'Anna Müller', deleted: true }]]));
    expect(entries[0]).toMatchObject({ entityName: 'Anna Müller', entityDeleted: true });
  });

  it('labels a staff target with no kept name or unknown', () => {
    const entries = [entry('staff', 'st-3', 'st-3'), entry('staff', 'st-4', 'st-4')];
    resolveStaffTargetNames(entries, new Map<string, StaffLookupInfo>([['st-4', null]]));
    expect(entries.map((e) => e.entityName)).toEqual(['Deleted staff account', 'Deleted staff account']);
    expect(entries.map((e) => e.entityDeleted)).toEqual([true, true]);
  });

  it('leaves non-staff entities untouched', () => {
    const entries = [entry('product', 'p1', 'Margherita')];
    resolveStaffTargetNames(entries, new Map<string, StaffLookupInfo>([['p1', { name: 'Should not be used', deleted: false }]]));
    expect(entries[0].entityName).toBe('Margherita');
    expect('entityDeleted' in entries[0]).toBe(false);
  });

  it('does not change entityId', () => {
    const entries = [entry('staff', 'st-1', 'st-1')];
    resolveStaffTargetNames(entries, new Map<string, StaffLookupInfo>([['st-1', { name: 'Anna K.', deleted: false }]]));
    expect(entries[0].entityId).toBe('st-1');
  });
});
