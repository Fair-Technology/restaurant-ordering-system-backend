export interface GetSystemConfigResultDto {
  maxShopsDefault: number;
  emailEnabled: boolean;
  scheduleHorizonDays: number;
  auditLogRetentionDays: number; // -1 = unlimited
  supportEmail: string; // empty when unset
  emailTransportConfigured: boolean; // read-only: true when the ACS transport is fully configured, whatever the switch says
}
