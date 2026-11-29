export interface UpdateSystemConfigRequestDto {
  maxShopsDefault?: number;
  emailEnabled?: boolean;
  scheduleHorizonDays?: number;
  auditLogRetentionDays?: number; // -1 = unlimited, else an integer >= 90
  supportEmail?: string; // trimmed; empty clears it
}

export interface UpdateSystemConfigResultDto {
  maxShopsDefault: number;
  emailEnabled: boolean;
  scheduleHorizonDays: number;
  auditLogRetentionDays: number;
  supportEmail: string;
}
