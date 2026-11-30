import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository', () => ({
  findPlatformOperatorById: vi.fn(),
}));

import { findPlatformOperatorById } from '../../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
import {
  resolveContentReportDecisionLabels,
  UNRESOLVED_PLATFORM_OPERATOR_LABEL,
} from '../../../src/application/contentReport/resolveContentReportDecisionLabels';

const withDecision = (decidedBy: string): any => ({ id: `r-${decidedBy}`, decision: { decidedBy } });

describe('resolveContentReportDecisionLabels', () => {
  beforeEach(() => vi.resetAllMocks());

  it('uses the cached name', async () => {
    (findPlatformOperatorById as any).mockResolvedValue({ name: 'Ada', email: 'a@x.com' });
    const [r] = [withDecision('o1')];
    await resolveContentReportDecisionLabels([r]);
    expect(r.decision).toMatchObject({ decidedBy: 'o1', decidedByLabel: 'Ada', decidedByDeleted: false });
  });

  it('falls back to email when the name is empty', async () => {
    (findPlatformOperatorById as any).mockResolvedValue({ name: '', email: 'a@x.com' });
    const r = withDecision('o1');
    await resolveContentReportDecisionLabels([r]);
    expect(r.decision.decidedByLabel).toBe('a@x.com');
  });

  it("labels an unresolved operator as 'Platform operator'", async () => {
    (findPlatformOperatorById as any).mockResolvedValue(null);
    const r = withDecision('o1');
    await resolveContentReportDecisionLabels([r]);
    expect(r.decision).toMatchObject({ decidedByLabel: UNRESOLVED_PLATFORM_OPERATOR_LABEL, decidedByDeleted: false });
    expect(UNRESOLVED_PLATFORM_OPERATOR_LABEL).toBe('Platform operator');
  });

  it('looks each distinct id up once', async () => {
    (findPlatformOperatorById as any).mockResolvedValue({ name: 'Ada' });
    await resolveContentReportDecisionLabels([withDecision('o1'), withDecision('o1'), withDecision('o2')]);
    expect(findPlatformOperatorById).toHaveBeenCalledTimes(2);
  });

  it('does nothing when no report has a decision', async () => {
    const r: any = { id: 'r1' };
    await resolveContentReportDecisionLabels([r]);
    await resolveContentReportDecisionLabels([]);
    expect(findPlatformOperatorById).not.toHaveBeenCalled();
    expect(r.decision).toBeUndefined();
  });
});
