/**
 * A cached display identity for a platform operator (our own staff, signed in through Entra).
 * Operators have no stored profile; this is captured from the access token when they act
 * and is only ever used to label ids at read time. Stored in the system_config container.
 */
export interface PlatformOperatorRecord {
  id: string; // `platform_operator_${operatorId}` — also the partition key in system_config
  operatorId: string; // Entra oid
  name: string; // display name, falls back to email, falls back to the oid, set at cache time
  email?: string;
  updatedAt: string; // ISO
}
