import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/infrastructure/auth/superAdminAuthHelpers', () => ({
  verifySuperAdminToken: vi.fn(async () => 'admin-1'),
}));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosSystemConfigRepository', () => ({
  getSystemConfig: vi.fn(async () => ({ id: 'global', maxShopsDefault: 3, emailEnabled: false, scheduleHorizonDays: 4, auditLogRetentionDays: 1825, supportEmail: '' })),
  upsertSystemConfig: vi.fn(async (p: any) => ({ id: 'global', maxShopsDefault: 3, emailEnabled: false, scheduleHorizonDays: 4, auditLogRetentionDays: 1825, supportEmail: '', ...p })),
}));
vi.mock('../../../src/application/_shared/auditHelpers', () => ({ logAudit: vi.fn(async () => undefined) }));

import { verifySuperAdminToken } from '../../../src/infrastructure/auth/superAdminAuthHelpers';
import { getSystemConfig, upsertSystemConfig } from '../../../src/infrastructure/cosmos/system/CosmosSystemConfigRepository';
import { logAudit } from '../../../src/application/_shared/auditHelpers';
import { executeUpdateSystemConfig } from '../../../src/application/systemConfig/updateSystemConfig/executeUpdateSystemConfig';

describe('executeUpdateSystemConfig', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (verifySuperAdminToken as any).mockResolvedValue('admin-1');
  });

  it.each([
    ['a string', '3'],
    ['null', null],
  ])('rejects %s', async (_l, v) => {
    expect(await executeUpdateSystemConfig({ maxShopsDefault: v as any }, {} as any)).toMatchObject({
      ok: false, code: 'INVALID_INPUT',
    });
  });

  it.each([2.5, 0, -1, -5, NaN])('rejects %s', async (v) => {
    expect(await executeUpdateSystemConfig({ maxShopsDefault: v }, {} as any)).toMatchObject({
      ok: false, code: 'INVALID_INPUT', error: 'maxShopsDefault must be an integer >= 1',
    });
    expect(upsertSystemConfig).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('refuses non-superadmins', async () => {
    (verifySuperAdminToken as any).mockResolvedValueOnce(null);
    expect(await executeUpdateSystemConfig({ maxShopsDefault: 2 }, {} as any)).toMatchObject({
      ok: false, code: 'FORBIDDEN',
    });
    expect(upsertSystemConfig).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });

  it('accepts 1 and writes exactly one platform audit entry with old and new value', async () => {
    expect(await executeUpdateSystemConfig({ maxShopsDefault: 1 }, {} as any)).toEqual({
      ok: true, data: { maxShopsDefault: 1, emailEnabled: false, scheduleHorizonDays: 4, auditLogRetentionDays: 1825, supportEmail: '' },
    });
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: 'admin-1',
        action: 'config.maxShopsDefault.update',
        changes: [{ field: 'maxShopsDefault', from: 3, to: 1 }],
      }),
    );
  });

  it('maxShopsDefault alone sends a patch with only that field', async () => {
    await executeUpdateSystemConfig({ maxShopsDefault: 5 }, {} as any);
    expect(upsertSystemConfig).toHaveBeenCalledWith({ maxShopsDefault: 5 });
  });

  it('emailEnabled alone sends a patch with only that field and audits once', async () => {
    expect(await executeUpdateSystemConfig({ emailEnabled: true }, {} as any)).toEqual({
      ok: true, data: { maxShopsDefault: 3, emailEnabled: true, scheduleHorizonDays: 4, auditLogRetentionDays: 1825, supportEmail: '' },
    });
    expect(upsertSystemConfig).toHaveBeenCalledWith({ emailEnabled: true });
    expect(logAudit).toHaveBeenCalledTimes(1);
    expect(logAudit).toHaveBeenCalledWith(
      expect.objectContaining({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: 'admin-1',
        action: 'config.emailEnabled.update',
        entityType: 'systemConfig',
        entityId: 'global',
        changes: [{ field: 'emailEnabled', from: false, to: true }],
      }),
    );
  });

  it('both fields in one call write one patch and two audit entries', async () => {
    await executeUpdateSystemConfig({ maxShopsDefault: 4, emailEnabled: true }, {} as any);
    expect(upsertSystemConfig).toHaveBeenCalledTimes(1);
    expect(upsertSystemConfig).toHaveBeenCalledWith({ maxShopsDefault: 4, emailEnabled: true });
    expect(vi.mocked(logAudit).mock.calls.map((c) => c[0].action)).toEqual([
      'config.maxShopsDefault.update',
      'config.emailEnabled.update',
    ]);
  });

  it('does not audit a field that was sent but did not change', async () => {
    await executeUpdateSystemConfig({ emailEnabled: false }, {} as any);
    expect(logAudit).not.toHaveBeenCalled();
  });

  it.each([['a string', 'true'], ['a number', 1], ['null', null]])('rejects emailEnabled as %s', async (_l, v) => {
    expect(await executeUpdateSystemConfig({ emailEnabled: v as any }, {} as any)).toEqual({
      ok: false, code: 'INVALID_INPUT', error: 'emailEnabled must be a boolean',
    });
    expect(upsertSystemConfig).not.toHaveBeenCalled();
  });

  it('rejects a request with no fields', async () => {
    expect(await executeUpdateSystemConfig({}, {} as any)).toEqual({
      ok: false, code: 'INVALID_INPUT', error: 'No fields to update',
    });
  });

  it('refuses non-superadmins for an emailEnabled change too', async () => {
    (verifySuperAdminToken as any).mockResolvedValueOnce(null);
    expect(await executeUpdateSystemConfig({ emailEnabled: true }, {} as any)).toMatchObject({ ok: false, code: 'FORBIDDEN' });
    expect(upsertSystemConfig).not.toHaveBeenCalled();
  });

  describe('scheduleHorizonDays', () => {
    it.each([1, 6])('accepts %s, patches only that field and audits once', async (days) => {
      expect(await executeUpdateSystemConfig({ scheduleHorizonDays: days }, {} as any)).toEqual({
        ok: true, data: { maxShopsDefault: 3, emailEnabled: false, scheduleHorizonDays: days, auditLogRetentionDays: 1825, supportEmail: '' },
      });
      expect(upsertSystemConfig).toHaveBeenCalledWith({ scheduleHorizonDays: days });
      expect(logAudit).toHaveBeenCalledTimes(1);
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          shopId: 'platform',
          actorType: 'superadmin',
          actorId: 'admin-1',
          action: 'config.scheduleHorizonDays.update',
          entityType: 'systemConfig',
          entityId: 'global',
          changes: [{ field: 'scheduleHorizonDays', from: 4, to: days }],
        }),
      );
    });

    it.each([0, 7, 1.5, '4', null, NaN])('rejects %s', async (v) => {
      expect(await executeUpdateSystemConfig({ scheduleHorizonDays: v as any }, {} as any)).toMatchObject({
        ok: false, code: 'INVALID_INPUT',
      });
      expect(upsertSystemConfig).not.toHaveBeenCalled();
      expect(logAudit).not.toHaveBeenCalled();
    });

    it('does not audit an unchanged value', async () => {
      await executeUpdateSystemConfig({ scheduleHorizonDays: 4 }, {} as any);
      expect(logAudit).not.toHaveBeenCalled();
    });

    it('other fields leave it out of the patch, and it leaves theirs out', async () => {
      await executeUpdateSystemConfig({ maxShopsDefault: 5 }, {} as any);
      expect(upsertSystemConfig).toHaveBeenLastCalledWith({ maxShopsDefault: 5 });
      await executeUpdateSystemConfig({ emailEnabled: true }, {} as any);
      expect(upsertSystemConfig).toHaveBeenLastCalledWith({ emailEnabled: true });
    });

    it('still reports no fields for an empty request', async () => {
      expect(await executeUpdateSystemConfig({}, {} as any)).toMatchObject({ error: 'No fields to update' });
    });
  });

  describe('auditLogRetentionDays', () => {
    it.each([89, 0, 1, -2, 90.5, NaN, '90', null])('rejects %j and stores nothing', async (v) => {
      expect(await executeUpdateSystemConfig({ auditLogRetentionDays: v as any }, {} as any)).toMatchObject({
        ok: false, code: 'INVALID_INPUT', error: expect.stringContaining('-1'),
      });
      expect(upsertSystemConfig).not.toHaveBeenCalled();
      expect(logAudit).not.toHaveBeenCalled();
    });

    it.each([90, -1, 1825])('accepts %s, persists it and audits from/to once', async (v) => {
      (getSystemConfig as any).mockResolvedValueOnce({
        id: 'global', maxShopsDefault: 3, emailEnabled: false, scheduleHorizonDays: 4, auditLogRetentionDays: 365,
      });
      expect(await executeUpdateSystemConfig({ auditLogRetentionDays: v }, {} as any)).toMatchObject({
        ok: true, data: { auditLogRetentionDays: v },
      });
      expect(upsertSystemConfig).toHaveBeenCalledWith({ auditLogRetentionDays: v });
      expect(logAudit).toHaveBeenCalledTimes(1);
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          shopId: 'platform',
          actorType: 'superadmin',
          actorId: 'admin-1',
          action: 'config.auditLogRetentionDays.update',
          entityType: 'systemConfig',
          entityId: 'global',
          entityName: 'Activity log retention',
          changes: [{ field: 'auditLogRetentionDays', from: 365, to: v }],
        }),
      );
    });

    it('writes no audit entry when the value is unchanged', async () => {
      expect(await executeUpdateSystemConfig({ auditLogRetentionDays: 1825 }, {} as any)).toMatchObject({ ok: true });
      expect(logAudit).not.toHaveBeenCalled();
    });

    it('refuses non-superadmins', async () => {
      (verifySuperAdminToken as any).mockResolvedValueOnce(null);
      expect(await executeUpdateSystemConfig({ auditLogRetentionDays: 90 }, {} as any)).toMatchObject({
        ok: false, code: 'FORBIDDEN',
      });
      expect(upsertSystemConfig).not.toHaveBeenCalled();
    });
  });

  describe('supportEmail', () => {
    const withCurrent = (supportEmail: string) =>
      (getSystemConfig as any).mockResolvedValueOnce({
        id: 'global', maxShopsDefault: 3, emailEnabled: false, scheduleHorizonDays: 4, auditLogRetentionDays: 1825, supportEmail,
      });

    it('accepts a valid email, stores it trimmed and audits from/to once', async () => {
      expect(await executeUpdateSystemConfig({ supportEmail: '  help@example.com ' }, {} as any)).toMatchObject({
        ok: true, data: { supportEmail: 'help@example.com' },
      });
      expect(upsertSystemConfig).toHaveBeenCalledWith({ supportEmail: 'help@example.com' });
      expect(logAudit).toHaveBeenCalledTimes(1);
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({
          shopId: 'platform',
          actorType: 'superadmin',
          actorId: 'admin-1',
          action: 'config.supportEmail.update',
          entityType: 'systemConfig',
          entityId: 'global',
          entityName: 'Support email',
          changes: [{ field: 'supportEmail', from: '', to: 'help@example.com' }],
        }),
      );
    });

    it.each(['', '   '])('accepts %j to clear the value and audits the change', async (v) => {
      withCurrent('help@example.com');
      expect(await executeUpdateSystemConfig({ supportEmail: v }, {} as any)).toMatchObject({
        ok: true, data: { supportEmail: '' },
      });
      expect(upsertSystemConfig).toHaveBeenCalledWith({ supportEmail: '' });
      expect(logAudit).toHaveBeenCalledWith(
        expect.objectContaining({ changes: [{ field: 'supportEmail', from: 'help@example.com', to: '' }] }),
      );
    });

    it.each(['not-an-email', 'no-at-sign.com', 'a@b', 'a b@c.com', 5, null])('rejects %j and stores nothing', async (v) => {
      expect(await executeUpdateSystemConfig({ supportEmail: v as any }, {} as any)).toEqual({
        ok: false, code: 'INVALID_INPUT', error: 'supportEmail must be a valid email address or empty',
      });
      expect(upsertSystemConfig).not.toHaveBeenCalled();
      expect(logAudit).not.toHaveBeenCalled();
    });

    it('writes no audit entry when the value is unchanged', async () => {
      withCurrent('help@example.com');
      expect(await executeUpdateSystemConfig({ supportEmail: 'help@example.com' }, {} as any)).toMatchObject({ ok: true });
      expect(logAudit).not.toHaveBeenCalled();
    });

    it('refuses non-superadmins', async () => {
      (verifySuperAdminToken as any).mockResolvedValueOnce(null);
      expect(await executeUpdateSystemConfig({ supportEmail: 'help@example.com' }, {} as any)).toMatchObject({
        ok: false, code: 'FORBIDDEN',
      });
      expect(upsertSystemConfig).not.toHaveBeenCalled();
      expect(logAudit).not.toHaveBeenCalled();
    });
  });
});
