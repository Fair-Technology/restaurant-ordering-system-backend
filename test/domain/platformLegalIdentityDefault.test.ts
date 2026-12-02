import { describe, expect, it } from 'vitest';
import { DEFAULT_PLATFORM_LEGAL_IDENTITY } from '../../src/domain/legal/PlatformLegalIdentity';

describe('DEFAULT_PLATFORM_LEGAL_IDENTITY', () => {
  it('defaults the platform name to Speiseland', () => {
    expect(DEFAULT_PLATFORM_LEGAL_IDENTITY.platformName).toBe('Speiseland');
  });
});
