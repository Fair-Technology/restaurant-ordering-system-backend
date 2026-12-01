import { describe, expect, it } from 'vitest';
import { toShopLegalSummaryDto } from '../../../src/application/legal/toShopLegalSummaryDto';
import { CURRENT_DPA } from '../../../src/domain/legal/platformDocuments';
import { PRIVACY_TEMPLATE_VERSION } from '../../../src/domain/legal/privacyNotice';
import { DEFAULT_PLATFORM_TERMS, PlatformTerms } from '../../../src/domain/legal/platformTerms';
import {
  ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_IDENTITY, COMPLETE_LEGAL, PUBLISHED_TERMS, PUBLISHED_VERSION,
} from '../../fixtures/legal';

const NOW = new Date('2026-12-01T12:00:00Z');
const summary = (extra: any = {}, terms: PlatformTerms = DEFAULT_PLATFORM_TERMS, now = NOW, identity = COMPLETE_IDENTITY) =>
  toShopLegalSummaryDto({ id: 's', legal: COMPLETE_LEGAL, ...extra } as any, identity, terms, now);

describe('toShopLegalSummaryDto', () => {
  it('never accepted anything: blocked at once, no grace date, so no overdueSince (deliberate)', () => {
    const s = summary({}, PUBLISHED_TERMS);
    for (const d of [s.dpa, s.privacyNotice, s.platformTerms]) {
      expect(d).toMatchObject({
        acceptedVersion: null, acceptedAt: null, needsAcceptance: true, blocking: true, appliesFrom: null, overdueSince: null,
      });
    }
    expect(s.dpa.currentVersion).toBe(CURRENT_DPA.version);
    expect(s.privacyNotice.currentVersion).toBe(PRIVACY_TEMPLATE_VERSION);
    expect(s.platformTerms.currentVersion).toBe(PUBLISHED_VERSION.version);
    expect(s.hasOpenItems).toBe(true);
    expect(s.hasOverdueItems).toBe(true);
  });

  it('no platform terms published: nothing to accept', () => {
    const s = summary({ dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY });
    expect(s.platformTerms).toMatchObject({
      currentVersion: null, needsAcceptance: false, blocking: false, overdueSince: null,
    });
    expect(s.hasOpenItems).toBe(false);
    expect(s.hasOverdueItems).toBe(false);
  });

  it('fully accepted carries the accepted version and date', () => {
    const s = summary({ dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY, platformTermsAcceptance: ACCEPTED_TERMS }, PUBLISHED_TERMS);
    expect(s.dpa).toMatchObject({ acceptedVersion: CURRENT_DPA.version, acceptedAt: ACCEPTED_DPA.acceptedAt, needsAcceptance: false });
    expect(s.platformTerms).toMatchObject({ acceptedVersion: 'terms-v1', acceptedAt: ACCEPTED_TERMS.acceptedAt });
  });

  const OLD_DPA = { ...ACCEPTED_DPA, version: '2026-10-13-draft' };

  it('inside the 30 days: open, not blocking, future appliesFrom, no overdueSince', () => {
    const s = summary({ dpaAcceptance: OLD_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY });
    expect(s.dpa).toMatchObject({
      acceptedVersion: '2026-10-13-draft', needsAcceptance: true, blocking: false, appliesFrom: '2026-12-30', overdueSince: null,
    });
    expect(s.hasOpenItems).toBe(true);
    expect(s.hasOverdueItems).toBe(false);
  });

  it('past the 30 days: blocking, overdueSince equals appliesFrom', () => {
    const s = summary({ dpaAcceptance: OLD_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY }, DEFAULT_PLATFORM_TERMS, new Date('2026-12-30T12:00:00Z'));
    expect(s.dpa).toMatchObject({ blocking: true, appliesFrom: '2026-12-30', overdueSince: '2026-12-30' });
    expect(s.hasOverdueItems).toBe(true);
  });

  it('incomplete Impressum: notice unavailable, blocked at once with no date', () => {
    const s = summary({ legal: { ...COMPLETE_LEGAL, impressum: null }, privacyNoticeAcceptance: ACCEPTED_PRIVACY });
    expect(s.privacyNotice).toMatchObject({ unavailable: true, blocking: true, appliesFrom: null, overdueSince: null });
  });

  it('incomplete platform identity also makes the notice unavailable', () => {
    const s = summary({ privacyNoticeAcceptance: ACCEPTED_PRIVACY }, DEFAULT_PLATFORM_TERMS, NOW, { ...COMPLETE_IDENTITY, operator: { legalName: '', address: '', email: '' } } as any);
    expect(s.privacyNotice.unavailable).toBe(true);
  });

  it('complete Impressum but notice not agreed is distinguishable (available, grace-driven)', () => {
    const s = summary({ privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: '2026-10-01' } });
    expect(s.privacyNotice).toMatchObject({ unavailable: false, needsAcceptance: true, blocking: false, appliesFrom: '2026-12-30' });
    const never = summary({});
    expect(never.privacyNotice).toMatchObject({ unavailable: false, blocking: true, appliesFrom: null });
  });

  it('aggregates across documents in a mixed scenario', () => {
    // DPA current, privacy in grace, terms never accepted (blocking)
    const s = summary({ dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: '2026-10-01' } }, PUBLISHED_TERMS);
    expect([s.dpa.needsAcceptance, s.privacyNotice.needsAcceptance, s.platformTerms.needsAcceptance]).toEqual([false, true, true]);
    expect([s.dpa.blocking, s.privacyNotice.blocking, s.platformTerms.blocking]).toEqual([false, false, true]);
    expect(s.hasOpenItems).toBe(true);
    expect(s.hasOverdueItems).toBe(true);
    // Only grace items open: open but not overdue
    const g = summary({ dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: '2026-10-01' } });
    expect(g.hasOpenItems).toBe(true);
    expect(g.hasOverdueItems).toBe(false);
  });
});

describe('toShopLegalSummaryDto takedown view (t_4fb0a46f)', () => {
  const running = { isPaused: false };
  const onlyDpaMissing = { privacyNoticeAcceptance: ACCEPTED_PRIVACY, platformTermsAcceptance: ACCEPTED_TERMS };

  it('RUNNING never-accepted DPA: grandfathered to 2026-12-31, not blocking (Ma Pasta case)', () => {
    const s = summary({ ...running, ...onlyDpaMissing }, PUBLISHED_TERMS);
    expect(s.dpa).toMatchObject({ needsAcceptance: true, appliesFrom: '2026-12-31', blocking: false, overdueSince: null });
    expect(s.hasOpenItems).toBe(true);
    expect(s.hasOverdueItems).toBe(false);
  });

  it('RUNNING never-accepted platform terms: same grandfathering', () => {
    const s = summary({ ...running, dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY }, PUBLISHED_TERMS);
    expect(s.platformTerms).toMatchObject({ needsAcceptance: true, appliesFrom: '2026-12-31', blocking: false, overdueSince: null });
  });

  it('RUNNING never-accepted, past 2026-12-31: blocking with overdueSince', () => {
    const s = summary({ ...running, ...onlyDpaMissing }, PUBLISHED_TERMS, new Date('2027-01-01T12:00:00Z'));
    expect(s.dpa).toMatchObject({ blocking: true, appliesFrom: '2026-12-31', overdueSince: '2026-12-31' });
  });

  it('PAUSED never-accepted: unchanged, blocking at once, no date', () => {
    const s = summary({ isPaused: true, ...onlyDpaMissing }, PUBLISHED_TERMS);
    expect(s.dpa).toMatchObject({ needsAcceptance: true, appliesFrom: null, blocking: true, overdueSince: null });
  });

  it('shop taken down by this rule keeps the grandfathered date for another unaccepted document', () => {
    const s = summary({ isPaused: true, offlineLegalOverdue: true, ...onlyDpaMissing }, PUBLISHED_TERMS);
    expect(s.dpa).toMatchObject({ needsAcceptance: true, appliesFrom: '2026-12-31', blocking: false });
  });

  it('privacy notice unavailable on a RUNNING shop: still blocked at once, not grandfathered', () => {
    const s = summary({ ...running, legal: { ...COMPLETE_LEGAL, impressum: null } });
    expect(s.privacyNotice).toMatchObject({ unavailable: true, needsAcceptance: true, appliesFrom: null, blocking: true });
  });

  it('no platform terms published on a RUNNING shop: nothing to accept', () => {
    const s = summary({ ...running });
    expect(s.platformTerms).toMatchObject({ needsAcceptance: false, blocking: false, appliesFrom: null, overdueSince: null });
  });
});
