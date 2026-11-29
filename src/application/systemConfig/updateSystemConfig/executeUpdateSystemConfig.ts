import { HttpRequest } from '@azure/functions';
import { getSystemConfig, upsertSystemConfig } from '../../../infrastructure/cosmos/system/CosmosSystemConfigRepository';
import { ApplicationResult } from '../../_shared/types';
import { UpdateSystemConfigRequestDto, UpdateSystemConfigResultDto } from './dtos';
import { verifySuperAdminToken } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { MAX_SCHEDULE_HORIZON_DAYS, MIN_SCHEDULE_HORIZON_DAYS } from '../../../domain/order/scheduling';
import { AUDIT_LOG_RETENTION_RULE, isValidAuditLogRetentionDays } from '../../../domain/audit/retention';
import { EMAIL_PATTERN } from '../../../domain/legal/impressum';
import { logAudit } from '../../_shared/auditHelpers';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeUpdateSystemConfig(
  request: UpdateSystemConfigRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<UpdateSystemConfigResultDto>> {
  if (request.maxShopsDefault !== undefined) {
    if (typeof request.maxShopsDefault !== 'number') {
      return { ok: false, code: 'INVALID_INPUT', error: 'maxShopsDefault must be a number' };
    }
    if (!Number.isInteger(request.maxShopsDefault) || request.maxShopsDefault < 1) {
      return { ok: false, code: 'INVALID_INPUT', error: 'maxShopsDefault must be an integer >= 1' };
    }
  }
  if (request.emailEnabled !== undefined && typeof request.emailEnabled !== 'boolean') {
    return { ok: false, code: 'INVALID_INPUT', error: 'emailEnabled must be a boolean' };
  }
  if (request.scheduleHorizonDays !== undefined) {
    const d = request.scheduleHorizonDays;
    if (typeof d !== 'number' || !Number.isInteger(d) || d < MIN_SCHEDULE_HORIZON_DAYS || d > MAX_SCHEDULE_HORIZON_DAYS) {
      return {
        ok: false,
        code: 'INVALID_INPUT',
        error: `scheduleHorizonDays must be a whole number from ${MIN_SCHEDULE_HORIZON_DAYS} to ${MAX_SCHEDULE_HORIZON_DAYS}`,
      };
    }
  }
  if (request.auditLogRetentionDays !== undefined && !isValidAuditLogRetentionDays(request.auditLogRetentionDays)) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      error: `auditLogRetentionDays must be ${AUDIT_LOG_RETENTION_RULE}`,
    };
  }
  if (request.supportEmail !== undefined) {
    const v = request.supportEmail;
    if (typeof v !== 'string' || (v.trim() !== '' && !EMAIL_PATTERN.test(v.trim()))) {
      return { ok: false, code: 'INVALID_INPUT', error: 'supportEmail must be a valid email address or empty' };
    }
  }
  if (
    request.maxShopsDefault === undefined &&
    request.emailEnabled === undefined &&
    request.scheduleHorizonDays === undefined &&
    request.auditLogRetentionDays === undefined &&
    request.supportEmail === undefined
  ) {
    return { ok: false, code: 'INVALID_INPUT', error: 'No fields to update' };
  }

  try {
    const adminId = await verifySuperAdminToken(httpRequest);
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }

    const previousConfig = await getSystemConfig();
    const patch: { maxShopsDefault?: number; emailEnabled?: boolean; scheduleHorizonDays?: number; auditLogRetentionDays?: number; supportEmail?: string } = {};
    if (request.maxShopsDefault !== undefined) patch.maxShopsDefault = request.maxShopsDefault;
    if (request.emailEnabled !== undefined) patch.emailEnabled = request.emailEnabled;
    if (request.scheduleHorizonDays !== undefined) patch.scheduleHorizonDays = request.scheduleHorizonDays;
    if (request.auditLogRetentionDays !== undefined) patch.auditLogRetentionDays = request.auditLogRetentionDays;
    if (request.supportEmail !== undefined) patch.supportEmail = request.supportEmail.trim();
    const updated = await upsertSystemConfig(patch);

    if (patch.maxShopsDefault !== undefined && previousConfig.maxShopsDefault !== updated.maxShopsDefault) {
      await logAudit({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: adminId,
        action: 'config.maxShopsDefault.update',
        entityType: 'systemConfig',
        entityId: 'global',
        entityName: 'Global shop limit default',
        changes: [{ field: 'maxShopsDefault', from: previousConfig.maxShopsDefault, to: updated.maxShopsDefault }],
      });
    }
    if (patch.emailEnabled !== undefined && previousConfig.emailEnabled !== updated.emailEnabled) {
      await logAudit({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: adminId,
        action: 'config.emailEnabled.update',
        entityType: 'systemConfig',
        entityId: 'global',
        entityName: 'Platform order email',
        changes: [{ field: 'emailEnabled', from: previousConfig.emailEnabled === true, to: updated.emailEnabled }],
      });
    }
    if (patch.scheduleHorizonDays !== undefined && previousConfig.scheduleHorizonDays !== updated.scheduleHorizonDays) {
      await logAudit({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: adminId,
        action: 'config.scheduleHorizonDays.update',
        entityType: 'systemConfig',
        entityId: 'global',
        entityName: 'Booking-ahead limit',
        changes: [{ field: 'scheduleHorizonDays', from: previousConfig.scheduleHorizonDays, to: updated.scheduleHorizonDays }],
      });
    }
    if (
      patch.auditLogRetentionDays !== undefined &&
      previousConfig.auditLogRetentionDays !== updated.auditLogRetentionDays
    ) {
      await logAudit({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: adminId,
        action: 'config.auditLogRetentionDays.update',
        entityType: 'systemConfig',
        entityId: 'global',
        entityName: 'Activity log retention',
        changes: [
          { field: 'auditLogRetentionDays', from: previousConfig.auditLogRetentionDays, to: updated.auditLogRetentionDays },
        ],
      });
    }

    if (patch.supportEmail !== undefined && previousConfig.supportEmail !== updated.supportEmail) {
      await logAudit({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: adminId,
        action: 'config.supportEmail.update',
        entityType: 'systemConfig',
        entityId: 'global',
        entityName: 'Support email',
        changes: [{ field: 'supportEmail', from: previousConfig.supportEmail, to: updated.supportEmail }],
      });
    }

    return {
      ok: true,
      data: {
        maxShopsDefault: updated.maxShopsDefault,
        emailEnabled: updated.emailEnabled === true,
        scheduleHorizonDays: updated.scheduleHorizonDays,
        auditLogRetentionDays: updated.auditLogRetentionDays,
        supportEmail: updated.supportEmail,
      },
    };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('updateSystemConfig', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to update system config' };
  }
}
