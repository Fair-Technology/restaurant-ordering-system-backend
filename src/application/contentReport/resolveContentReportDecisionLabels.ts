import { ContentReport } from '../../domain/contentReport/ContentReport';
import { findPlatformOperatorById } from '../../infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';

export const DELETED_PLATFORM_OPERATOR_LABEL = 'Deleted account';

/** Mutates each report's `decision` in place with a read-time-only label. Never persisted. */
export async function resolveContentReportDecisionLabels(reports: ContentReport[]): Promise<void> {
  const ids = [...new Set(reports.filter((r) => r.decision).map((r) => r.decision!.decidedBy))];
  if (ids.length === 0) return;
  const entries = await Promise.all(
    ids.map(async (id): Promise<[string, string | null]> => {
      const op = await findPlatformOperatorById(id);
      return [id, op ? (op.name || op.email || null) : null];
    }),
  );
  const labels = new Map(entries);
  for (const r of reports) {
    if (!r.decision) continue;
    const label = labels.get(r.decision.decidedBy);
    r.decision.decidedByLabel = label ?? DELETED_PLATFORM_OPERATOR_LABEL;
    r.decision.decidedByDeleted = !label;
  }
}
