import { AuditEntry } from '../../../domain/audit/AuditEntry';

export interface GetAuditEntriesRequestDto {
  shopId: string;
  page?: number;
  pageSize?: number;
  area?: string;
  actor?: string;
}

export interface GetAuditEntriesResultDto {
  entries: AuditEntry[];
  total: number;
  page: number;
  pageSize: number;
  actorLabels: Record<string, { label: string; deleted: boolean }>;
  actors: Array<{ key: string; label: string; deleted: boolean }>;
}
