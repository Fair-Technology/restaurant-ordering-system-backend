import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository', () => ({
  findPlatformOperatorById: vi.fn(),
}));

import { findPlatformOperatorById } from '../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';
import { resolveSubscriptionOperatorLabels } from '../../src/application/_shared/resolveSubscriptionOperatorLabels';
import { defaultSubscription, type LimitOverride } from '../../src/domain/subscription/ShopSubscription';

const OPS: Record<string, { name?: string; email?: string }> = {
  named: { name: 'Ada Admin', email: 'ada@example.com' },
  noname: { email: 'bob@example.com' },
};

const limit = (setBy: string): LimitOverride => ({ limits: [], reason: 'r', expiresAt: null, setBy, setAt: 'x' });

describe('resolveSubscriptionOperatorLabels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (findPlatformOperatorById as any).mockImplementation(async (id: string) => (OPS[id] ? { id, ...OPS[id] } : null));
  });

  it('uses the operator name', async () => {
    const sub = { ...defaultSubscription('s', 'p', 'x'), overriddenBy: 'named' };
    await resolveSubscriptionOperatorLabels([sub]);
    expect(sub.overriddenByLabel).toBe('Ada Admin');
  });

  it('falls back to the email when there is no name', async () => {
    const sub = { ...defaultSubscription('s', 'p', 'x'), limitOverride: limit('noname') };
    await resolveSubscriptionOperatorLabels([sub]);
    expect(sub.limitOverride?.setByLabel).toBe('bob@example.com');
  });

  it('is null when the operator is not cached or deleted', async () => {
    const sub = { ...defaultSubscription('s', 'p', 'x'), overriddenBy: 'ghost', limitOverride: limit('ghost') };
    await resolveSubscriptionOperatorLabels([sub]);
    expect(sub.overriddenByLabel).toBeNull();
    expect(sub.limitOverride?.setByLabel).toBeNull();
  });

  it('is null and does no lookup when overriddenBy and setBy are null', async () => {
    const sub = defaultSubscription('s', 'p', 'x');
    await resolveSubscriptionOperatorLabels([sub]);
    expect(sub.overriddenByLabel).toBeNull();
    expect(sub.limitOverride).toBeNull();
    expect(findPlatformOperatorById).not.toHaveBeenCalled();
  });

  it('looks each distinct id up once across subscriptions', async () => {
    const a = { ...defaultSubscription('a', 'p', 'x'), overriddenBy: 'named', limitOverride: limit('named') };
    const b = { ...defaultSubscription('b', 'p', 'x'), overriddenBy: 'named' };
    await resolveSubscriptionOperatorLabels([a, b]);
    expect(findPlatformOperatorById).toHaveBeenCalledTimes(1);
    expect(b.overriddenByLabel).toBe('Ada Admin');
  });

  it('clones limitOverride instead of mutating the original nested object', async () => {
    const original = limit('named');
    const sub = { ...defaultSubscription('s', 'p', 'x'), limitOverride: original };
    await resolveSubscriptionOperatorLabels([sub]);
    expect(sub.limitOverride).not.toBe(original);
    expect(sub.limitOverride?.setByLabel).toBe('Ada Admin');
    expect(original).not.toHaveProperty('setByLabel');
  });
});
