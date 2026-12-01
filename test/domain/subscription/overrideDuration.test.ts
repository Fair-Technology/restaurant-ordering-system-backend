import { describe, it, expect } from 'vitest';
import { overrideDurationToExpiresAt } from '../../../src/domain/subscription/overrideDuration';

describe('overrideDurationToExpiresAt', () => {
  it('adds one month', () => {
    expect(overrideDurationToExpiresAt('1_month', new Date('2026-03-10T12:00:00.000Z'))).toBe('2026-04-10T12:00:00.000Z');
  });
  it('adds three months across a year boundary', () => {
    expect(overrideDurationToExpiresAt('3_months', new Date('2026-11-15T08:30:00.000Z'))).toBe('2027-02-15T08:30:00.000Z');
  });
  it('returns null for unlimited', () => {
    expect(overrideDurationToExpiresAt('unlimited', new Date('2026-03-10T12:00:00.000Z'))).toBeNull();
  });
});
