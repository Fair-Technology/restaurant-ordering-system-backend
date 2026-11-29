import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../src/infrastructure/auth/authHelpers', () => ({ getUserIdFromAuth: vi.fn(async () => 'user-1') }));
vi.mock('../../../src/infrastructure/cosmos/system/CosmosSystemConfigRepository', () => ({ getSystemConfig: vi.fn() }));
vi.mock('../../../src/application/_shared/logServiceFailure', () => ({ logServiceFailure: vi.fn() }));

import { getUserIdFromAuth } from '../../../src/infrastructure/auth/authHelpers';
import { getSystemConfig } from '../../../src/infrastructure/cosmos/system/CosmosSystemConfigRepository';
import { executeGetPlatformSupportEmail } from '../../../src/application/platform/getPlatformSupportEmail/executeGetPlatformSupportEmail';

describe('executeGetPlatformSupportEmail', () => {
  beforeEach(() => vi.clearAllMocks());

  it.each(['help@example.com', ''])('returns %j to a signed-in user', async (supportEmail) => {
    vi.mocked(getSystemConfig).mockResolvedValue({ supportEmail } as any);
    expect(await executeGetPlatformSupportEmail({} as any)).toEqual({ ok: true, data: { supportEmail } });
  });

  it('maps a missing or invalid token to FORBIDDEN and reads nothing', async () => {
    vi.mocked(getUserIdFromAuth).mockRejectedValueOnce(new Error('Authentication required'));
    expect(await executeGetPlatformSupportEmail({} as any)).toEqual({
      ok: false, code: 'FORBIDDEN', error: 'Authentication required',
    });
    expect(getSystemConfig).not.toHaveBeenCalled();
  });

  it('maps a repository error to INTERNAL_ERROR', async () => {
    vi.mocked(getSystemConfig).mockRejectedValue(new Error('cosmos down'));
    expect(await executeGetPlatformSupportEmail({} as any)).toEqual({
      ok: false, code: 'INTERNAL_ERROR', error: 'Failed to get support email',
    });
  });
});
