import { nextPlatformTermsAppliesFrom } from '../../domain/legal/legalGrace';
import { PlatformTerms, PlatformTermsVersion } from '../../domain/legal/platformTerms';
import { findPlatformOperatorById } from '../../infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
import { UNRESOLVED_PLATFORM_OPERATOR_LABEL } from '../contentReport/resolveContentReportDecisionLabels';
import { PlatformTermsAdminDto, PlatformTermsVersionDto } from './dtos';

/** Read-time only: never persisted. */
export function toPlatformTermsVersionDto(
  v: PlatformTermsVersion,
  versionLabel: string,
  publishedByLabel: string,
): PlatformTermsVersionDto {
  return {
    version: v.version,
    text: { ...v.text },
    publishedAt: v.publishedAt,
    publishedBy: v.publishedBy,
    publishedByLabel,
    versionLabel,
  };
}

/** 1-based publish order; `history` is oldest-first. */
export function platformTermsVersionOrdinal(history: PlatformTermsVersion[], version: string): number {
  const idx = history.findIndex((h) => h.version === version);
  return idx === -1 ? history.length + 1 : idx + 1; // defensive fallback, should not happen
}

export function platformTermsVersionLabel(history: PlatformTermsVersion[], version: string): string {
  return `Version ${platformTermsVersionOrdinal(history, version)}`;
}

/** One Cosmos read per unique operator id. */
export async function resolvePlatformOperatorLabels(ids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  const entries = await Promise.all(
    unique.map(async (id): Promise<[string, string]> => {
      const op = await findPlatformOperatorById(id);
      return [id, (op && (op.name || op.email)) || UNRESOLVED_PLATFORM_OPERATOR_LABEL];
    }),
  );
  return new Map(entries);
}

export async function toPlatformTermsAdminDto(t: PlatformTerms, now: Date = new Date()): Promise<PlatformTermsAdminDto> {
  const ids = t.history.map((h) => h.publishedBy);
  if (t.current) ids.push(t.current.publishedBy);
  const labels = await resolvePlatformOperatorLabels(ids);
  const toDto = (v: PlatformTermsVersion) =>
    toPlatformTermsVersionDto(
      v,
      platformTermsVersionLabel(t.history, v.version),
      labels.get(v.publishedBy) ?? UNRESOLVED_PLATFORM_OPERATOR_LABEL,
    );
  return {
    draft: { ...t.draft },
    current: t.current ? toDto(t.current) : null,
    history: t.history.map(toDto),
    updatedAt: t.updatedAt,
    updatedBy: t.updatedBy,
    nextAppliesFrom: nextPlatformTermsAppliesFrom(now),
  };
}
