import { describe, expect, it } from 'vitest';
import {
  berlinDateOf,
  dpaGrace,
  nextPlatformTermsAppliesFrom,
  platformTermsGrace,
  privacyNoticeGrace,
} from '../../src/domain/legal/legalGrace';
import { CURRENT_DPA, DPA_VERSIONS } from '../../src/domain/legal/platformDocuments';
import { DEFAULT_PLATFORM_TERMS, PlatformTerms, PlatformTermsVersion } from '../../src/domain/legal/platformTerms';
import { PRIVACY_TEMPLATE_VERSION } from '../../src/domain/legal/privacyNotice';

const v = (version: string, publishedAt: string): PlatformTermsVersion => ({
  version,
  text: { de: 'x', en: '' },
  publishedAt,
  publishedBy: 'a',
});
const terms = (...history: PlatformTermsVersion[]): PlatformTerms => ({
  ...DEFAULT_PLATFORM_TERMS,
  current: history[history.length - 1] ?? null,
  history,
});
const acc = (version: string | null) => (version === null ? null : ({ version } as any));

describe('berlinDateOf / nextPlatformTermsAppliesFrom', () => {
  it('uses the Europe/Berlin calendar date', () => {
    expect(berlinDateOf(new Date('2026-12-01T22:59:00Z'))).toBe('2026-12-01');
    expect(berlinDateOf(new Date('2026-12-01T23:00:00Z'))).toBe('2026-12-02'); // CET = UTC+1
    expect(berlinDateOf(new Date('2026-07-01T22:00:00Z'))).toBe('2026-07-02'); // CEST = UTC+2
  });
  it('adds 30 days to the Berlin date', () => {
    expect(nextPlatformTermsAppliesFrom(new Date('2026-12-01T23:30:00Z'))).toBe('2027-01-01');
  });
});

describe('dpaGrace', () => {
  const NOW = new Date('2026-12-01T12:00:00Z');
  const earlier = DPA_VERSIONS[DPA_VERSIONS.length - 2].version;

  it('blocks a shop that never accepted anything at once, whatever now is', () => {
    for (const now of [new Date('2020-01-01T00:00:00Z'), NOW, new Date('2030-01-01T00:00:00Z')]) {
      expect(dpaGrace({ dpaAcceptance: null }, now)).toEqual({ needsAcceptance: true, appliesFrom: null, blocking: true });
    }
  });
  it('needs nothing when the current version is accepted', () => {
    expect(dpaGrace({ dpaAcceptance: acc(CURRENT_DPA.version) }, NOW)).toEqual({
      needsAcceptance: false, appliesFrom: null, blocking: false,
    });
  });
  it('is in grace until the day 30 days after the next version, then blocks', () => {
    const shop = { dpaAcceptance: acc(earlier) };
    expect(CURRENT_DPA.publishedAt).toBe('2026-11-30');
    expect(dpaGrace(shop, NOW)).toEqual({ needsAcceptance: true, appliesFrom: '2026-12-30', blocking: false });
    expect(dpaGrace(shop, new Date('2026-12-29T22:00:00Z')).blocking).toBe(false); // still 29th in Berlin
    expect(dpaGrace(shop, new Date('2026-12-29T23:00:00Z')).blocking).toBe(true); // 30th in Berlin
    expect(dpaGrace(shop, new Date('2027-02-01T00:00:00Z')).blocking).toBe(true);
  });
  it('an unrecognised accepted version anchors on the oldest known version', () => {
    expect(dpaGrace({ dpaAcceptance: acc('1999-01-01') }, NOW).appliesFrom).toBe('2026-10-31');
  });
});

describe('privacyNoticeGrace', () => {
  it('follows the same rules', () => {
    expect(privacyNoticeGrace({ privacyNoticeAcceptance: null }, new Date())).toMatchObject({ blocking: true, appliesFrom: null });
    expect(privacyNoticeGrace({ privacyNoticeAcceptance: acc(PRIVACY_TEMPLATE_VERSION) }, new Date())).toMatchObject({
      needsAcceptance: false, blocking: false,
    });
    const old = { privacyNoticeAcceptance: acc('old') };
    expect(PRIVACY_TEMPLATE_VERSION).toBe('2026-11-30');
    expect(privacyNoticeGrace(old, new Date('2026-12-01T12:00:00Z'))).toEqual({
      needsAcceptance: true, appliesFrom: '2026-12-30', blocking: false,
    });
    expect(privacyNoticeGrace(old, new Date('2026-12-30T12:00:00Z')).blocking).toBe(true);
  });
});

describe('platformTermsGrace', () => {
  const v1 = v('v1', '2026-11-01T10:00:00Z');
  const v2 = v('v2', '2026-11-11T10:00:00Z');

  it('does not block when nothing is published', () => {
    expect(platformTermsGrace({ platformTermsAcceptance: null }, DEFAULT_PLATFORM_TERMS, new Date())).toEqual({
      needsAcceptance: false, appliesFrom: null, blocking: false,
    });
  });
  it('blocks never-accepted shops at once; accepted current is fine', () => {
    expect(platformTermsGrace({ platformTermsAcceptance: null }, terms(v1), new Date('2026-11-02T00:00:00Z'))).toMatchObject({
      blocking: true, appliesFrom: null,
    });
    expect(platformTermsGrace({ platformTermsAcceptance: acc('v1') }, terms(v1), new Date())).toMatchObject({ needsAcceptance: false });
  });
  it('an earlier accepted version gets 30 days from the next version', () => {
    const shop = { platformTermsAcceptance: acc('v1') };
    expect(platformTermsGrace(shop, terms(v1, v2), new Date('2026-11-12T00:00:00Z'))).toEqual({
      needsAcceptance: true, appliesFrom: '2026-12-11', blocking: false,
    });
    expect(platformTermsGrace(shop, terms(v1, v2), new Date('2026-12-11T12:00:00Z')).blocking).toBe(true);
  });
  it('two publishes in one window: deadline is pinned to the OLDEST unaccepted version', () => {
    const shop = { platformTermsAcceptance: acc('before-v1') }; // not in history
    const t = terms(v1, v2);
    const justAfterV2 = platformTermsGrace(shop, t, new Date('2026-11-11T12:00:00Z'));
    expect(justAfterV2).toEqual({ needsAcceptance: true, appliesFrom: '2026-12-01', blocking: false });
    // v1 + 30 days reached: blocking, although v2 is only 20 days old
    const atV1Plus30 = platformTermsGrace(shop, t, new Date('2026-12-01T12:00:00Z'));
    expect(atV1Plus30).toEqual({ needsAcceptance: true, appliesFrom: '2026-12-01', blocking: true });
  });
});
