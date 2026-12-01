export const OVERRIDE_DURATIONS = ['1_month', '3_months', 'unlimited'] as const;
export type OverrideDuration = (typeof OVERRIDE_DURATIONS)[number];

/** Null = unlimited (no expiry). Uses UTC month arithmetic; a day-of-month that doesn't exist in the
 *  target month (e.g. Jan 31 + 1 month) rolls forward per native Date.setUTCMonth semantics. */
export function overrideDurationToExpiresAt(duration: OverrideDuration, now: Date): string | null {
  if (duration === 'unlimited') return null;
  const months = duration === '1_month' ? 1 : 3;
  const d = new Date(now.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString();
}
