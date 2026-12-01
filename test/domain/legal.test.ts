import { describe, expect, it } from 'vitest';
import {
  buildImpressumLines,
  isImpressumComplete,
  missingImpressumFields,
  validateImpressumInput,
} from '../../src/domain/legal/impressum';
import { isInvoiceLegalExtrasEmpty, nextLegalText, validateInvoiceLegalExtrasInput } from '../../src/domain/legal/legalTexts';
import { canPublishPrivacyNotice, isLegalPackComplete, legalCriteria } from '../../src/domain/legal/legalReadiness';
import {
  DEFAULT_PLATFORM_LEGAL_IDENTITY,
  isPlatformIdentityComplete,
  validatePlatformIdentityInput,
} from '../../src/domain/legal/PlatformLegalIdentity';
import { anonymiseOrder } from '../../src/domain/legal/erasure';
import { ADDRESS, DELIVERY_ADDRESS } from '../fixtures/orders';
import { ACCEPTED_DPA, ACCEPTED_PRIVACY, ACCEPTED_TERMS, COMPLETE_GMBH, COMPLETE_IDENTITY, COMPLETE_INVOICE_EXTRAS, COMPLETE_LEGAL, PUBLISHED_VERSION } from '../fixtures/legal';
import { CURRENT_DPA } from '../../src/domain/legal/platformDocuments';
import { DEFAULT_PLATFORM_TERMS } from '../../src/domain/legal/platformTerms';

const L1 = COMPLETE_LEGAL.terms!;

describe('impressum', () => {
  it('complete GmbH impressum is complete', () => {
    expect(isImpressumComplete(COMPLETE_GMBH)).toBe(true);
  });

  it('GmbH without register number is incomplete', () => {
    expect(missingImpressumFields({ ...COMPLETE_GMBH, registerNumber: '' })).toEqual(['registerNumber']);
  });

  it('sole trader needs no representative or register', () => {
    const i = { ...COMPLETE_GMBH, legalForm: 'sole_trader' as const, representatives: '', registerCourt: '', registerNumber: '' };
    expect(isImpressumComplete(i)).toBe(true);
  });

  it('malformed email makes it incomplete', () => {
    expect(missingImpressumFields({ ...COMPLETE_GMBH, email: 'info@mapasta' })).toEqual(['email']);
  });

  it('a missing impressum lists the seven base fields', () => {
    expect(missingImpressumFields(null)).toHaveLength(7);
  });

  it('normalises a spaced German VAT id', () => {
    const r = validateImpressumInput({ ...COMPLETE_GMBH, vatId: 'de 123 456 789' }, 'DE');
    expect('errorCode' in r ? r.errorCode : r.vatId).toBe('DE123456789');
  });

  it('rejects a malformed German VAT id', () => {
    expect(validateImpressumInput({ ...COMPLETE_GMBH, vatId: 'DE12345' }, 'DE')).toEqual({
      error: 'impressum.vatId must look like DE followed by 9 digits',
      errorCode: 'IMPRESSUM_VAT_ID_INVALID',
      field: 'vatId',
    });
  });

  it('does not check the VAT id format outside Germany', () => {
    expect(typeof validateImpressumInput({ ...COMPLETE_GMBH, vatId: 'AU123' }, 'AU')).toBe('object');
  });

  it('rejects an unknown legal form', () => {
    expect(validateImpressumInput({ ...COMPLETE_GMBH, legalForm: 'llc' }, 'DE')).toEqual({
      error: 'impressum.legalForm must be one of sole_trader, ek, gbr, ohg, kg, gmbh, ug, other',
      errorCode: 'IMPRESSUM_LEGAL_FORM_INVALID',
      field: 'legalForm',
    });
  });

  it('rejects an invalid email with a translatable code', () => {
    expect(validateImpressumInput({ ...COMPLETE_GMBH, email: 'x@y' }, 'DE')).toEqual({
      error: 'impressum.email is not a valid email address',
      errorCode: 'IMPRESSUM_EMAIL_INVALID',
      field: 'email',
    });
  });

  it('rejects an overlong impressum field with field and max', () => {
    expect(validateImpressumInput({ ...COMPLETE_GMBH, city: 'x'.repeat(301) }, 'DE')).toEqual({
      error: 'impressum.city must be a string of at most 300 characters',
      errorCode: 'IMPRESSUM_FIELD_TOO_LONG',
      field: 'city',
      max: 300,
    });
  });

  it('rejects a non-object impressum', () => {
    expect(validateImpressumInput(null, 'DE')).toEqual({
      error: 'impressum must be an object',
      errorCode: 'IMPRESSUM_NOT_OBJECT',
    });
  });

  it('impressum lines in German', () => {
    expect(buildImpressumLines(COMPLETE_GMBH, 'de')).toEqual([
      { label: 'Anbieter', value: 'Ma Pasta GmbH' },
      { label: 'Anschrift', value: 'Gartenstraße 31, 60596 Frankfurt am Main, Deutschland' },
      { label: 'Vertreten durch', value: 'Giulia Rossi' },
      { label: 'Telefon', value: '069 1234567' },
      { label: 'E-Mail', value: 'info@mapasta.example' },
      { label: 'Registergericht', value: 'Amtsgericht Frankfurt am Main' },
      { label: 'Registernummer', value: 'HRB 123456' },
      { label: 'Umsatzsteuer-Identifikationsnummer', value: 'DE123456789' },
    ]);
  });
});

describe('legal texts', () => {
  it('same text keeps the revision', () => {
    expect(nextLegalText(L1, '  ' + L1.text + ' ', 'n', 'u')).toEqual({ next: L1, archived: null });
  });

  it('changed text bumps the revision and archives the old one', () => {
    expect(nextLegalText(L1, 'X'.repeat(60), '2026-10-02T00:00:00Z', 'u2')).toEqual({
      next: { text: 'X'.repeat(60), revision: 2, updatedAt: '2026-10-02T00:00:00Z', updatedBy: 'u2' },
      archived: L1,
    });
  });

  it('empty text clears and archives', () => {
    expect(nextLegalText(L1, '', 'n', 'u')).toEqual({ next: null, archived: L1 });
  });
});

describe('platform identity', () => {
  it('default platform identity is incomplete', () => {
    expect(isPlatformIdentityComplete(DEFAULT_PLATFORM_LEGAL_IDENTITY)).toBe(false);
    expect(isPlatformIdentityComplete(COMPLETE_IDENTITY)).toBe(true);
  });

  it('treats an all-blank EU representative as none', () => {
    const r = validatePlatformIdentityInput({
      platformName: 'X',
      salesSiteUrl: null,
      operator: COMPLETE_IDENTITY.operator,
      euRepresentative: { name: '', address: '', email: '' },
    });
    expect(typeof r === 'object' && r.euRepresentative).toBeNull();
  });
});

// PRIVACY_TEMPLATE_VERSION is '2026-11-30', so an earlier acceptance is in grace until 2026-12-30 (Europe/Berlin).
const IN_GRACE = new Date('2026-12-01T12:00:00Z');
const GRACE_OVER = new Date('2026-12-30T12:00:00Z');

describe('legal readiness', () => {
  it('platform_terms_accepted: met while unpublished; once published needs the current version', () => {
    const met = (shop: any, terms: any) =>
      legalCriteria(shop, COMPLETE_IDENTITY, terms).find((c) => c.key === 'platform_terms_accepted')!.met;
    const published = { ...DEFAULT_PLATFORM_TERMS, current: PUBLISHED_VERSION, history: [PUBLISHED_VERSION] };
    expect(met({ id: 's' }, DEFAULT_PLATFORM_TERMS)).toBe(true);
    expect(met({ id: 's' }, published)).toBe(false);
    expect(met({ id: 's', platformTermsAcceptance: { ...ACCEPTED_TERMS, version: 'old' } }, published)).toBe(false);
    expect(met({ id: 's', platformTermsAcceptance: ACCEPTED_TERMS }, published)).toBe(true);
  });

  it('platform terms never gate checkout (isLegalPackComplete ignores them)', () => {
    expect(isLegalPackComplete({ legal: COMPLETE_LEGAL, dpaAcceptance: ACCEPTED_DPA } as any)).toBe(true);
  });

  it('legal criteria all unmet for an empty shop', () => {
    expect(legalCriteria({ id: 's' } as any, DEFAULT_PLATFORM_LEGAL_IDENTITY, DEFAULT_PLATFORM_TERMS).map((c) => [c.key, c.met])).toEqual([
      ['dpa_accepted', false],
      ['impressum', false],
      ['terms', false],
      ['withdrawal', false],
      ['privacy_notice', false],
      ['platform_terms_accepted', true], // nothing published → nothing to accept
    ]);
  });

  it('legal criteria all met', () => {
    const shop = { legal: COMPLETE_LEGAL, dpaAcceptance: ACCEPTED_DPA, privacyNoticeAcceptance: ACCEPTED_PRIVACY } as any;
    expect(legalCriteria(shop, COMPLETE_IDENTITY, DEFAULT_PLATFORM_TERMS).every((c) => c.met)).toBe(true);
  });

  it('privacy_notice criterion needs impressum, platform identity and the current agreed version', () => {
    const met = (shop: any, identity = COMPLETE_IDENTITY) =>
      legalCriteria(shop, identity, DEFAULT_PLATFORM_TERMS).find((c) => c.key === 'privacy_notice')!.met;
    const base = { legal: COMPLETE_LEGAL, privacyNoticeAcceptance: ACCEPTED_PRIVACY } as any;
    expect(met(base)).toBe(true);
    expect(met({ ...base, privacyNoticeAcceptance: null })).toBe(false);
    expect(met({ ...base, privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: 'old' } })).toBe(false);
    expect(met({ ...base, legal: { ...COMPLETE_LEGAL, impressum: null } })).toBe(false);
    expect(met(base, DEFAULT_PLATFORM_LEGAL_IDENTITY)).toBe(false);
  });

  it('canPublishPrivacyNotice: hidden for an unaccepted non-live shop, shown once accepted or when live', () => {
    const base = { legal: COMPLETE_LEGAL, isPaused: true } as any;
    expect(canPublishPrivacyNotice(base, COMPLETE_IDENTITY)).toBe(false);
    expect(canPublishPrivacyNotice({ ...base, isPaused: undefined }, COMPLETE_IDENTITY)).toBe(false);
    expect(canPublishPrivacyNotice({ ...base, privacyNoticeAcceptance: ACCEPTED_PRIVACY }, COMPLETE_IDENTITY)).toBe(true);
    expect(
      canPublishPrivacyNotice({ ...base, privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: 'old' } }, COMPLETE_IDENTITY, GRACE_OVER),
    ).toBe(false);
    expect(canPublishPrivacyNotice({ ...base, isPaused: false }, COMPLETE_IDENTITY)).toBe(true);
    expect(canPublishPrivacyNotice({ ...base, isPaused: false }, DEFAULT_PLATFORM_LEGAL_IDENTITY)).toBe(false);
    expect(canPublishPrivacyNotice({ ...base, isPaused: false, legal: { ...COMPLETE_LEGAL, impressum: null } }, COMPLETE_IDENTITY)).toBe(false);
  });

  it('canPublishPrivacyNotice: an offline shop inside its grace period keeps publishing, until the grace ends', () => {
    const shop = { legal: COMPLETE_LEGAL, isPaused: true, privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: 'old' } } as any;
    expect(canPublishPrivacyNotice(shop, COMPLETE_IDENTITY, IN_GRACE)).toBe(true);
    expect(canPublishPrivacyNotice(shop, COMPLETE_IDENTITY, GRACE_OVER)).toBe(false);
    // never accepted anything: no grace
    expect(canPublishPrivacyNotice({ ...shop, privacyNoticeAcceptance: null }, COMPLETE_IDENTITY, IN_GRACE)).toBe(false);
  });

  it('legalCriteria exposes blocking / needsAcceptance / appliesFrom next to the strict met', () => {
    const find = (shop: any, now: Date, key: string) =>
      legalCriteria(shop, COMPLETE_IDENTITY, DEFAULT_PLATFORM_TERMS, now).find((c) => c.key === key)!;
    const earlier = { legal: COMPLETE_LEGAL, dpaAcceptance: { ...ACCEPTED_DPA, version: '2026-10-13-draft' } } as any;
    // in grace: open on the checklist, not blocking; deadline = CURRENT_DPA.publishedAt + 30 days
    expect(find(earlier, IN_GRACE, 'dpa_accepted')).toMatchObject({
      met: false, needsAcceptance: true, blocking: false, appliesFrom: '2026-12-30',
    });
    expect(find(earlier, GRACE_OVER, 'dpa_accepted')).toMatchObject({ met: false, blocking: true, appliesFrom: '2026-12-30' });
    // never accepted: blocked at once
    expect(find({ ...earlier, dpaAcceptance: null }, IN_GRACE, 'dpa_accepted')).toMatchObject({
      met: false, needsAcceptance: true, blocking: true, appliesFrom: null,
    });
    // accepted current
    expect(find({ ...earlier, dpaAcceptance: ACCEPTED_DPA }, IN_GRACE, 'dpa_accepted')).toMatchObject({
      met: true, needsAcceptance: false, blocking: false, appliesFrom: null,
    });
    // privacy notice without a complete Impressum cannot be generated: immediate block
    const noImpressum = { legal: { ...COMPLETE_LEGAL, impressum: null }, privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: 'old' } };
    expect(find(noImpressum, IN_GRACE, 'privacy_notice')).toMatchObject({ blocking: true, appliesFrom: null });
    // plain criterion
    expect(find({ legal: { ...COMPLETE_LEGAL, terms: null } }, IN_GRACE, 'terms')).toMatchObject({
      met: false, needsAcceptance: true, blocking: true, appliesFrom: null,
    });
  });

  it('dpa criterion needs the current version', () => {
    const shop = { legal: COMPLETE_LEGAL, dpaAcceptance: { ...ACCEPTED_DPA, version: '2025-01-01' } } as any;
    expect(legalCriteria(shop, COMPLETE_IDENTITY, DEFAULT_PLATFORM_TERMS).find((c) => c.key === 'dpa_accepted')!.met).toBe(false);
    expect(isLegalPackComplete(shop)).toBe(true);
  });

  it('a live shop that accepted the previous DPA keeps running; go-live asks again only after a pause', () => {
    const shop = {
      legal: COMPLETE_LEGAL,
      isPaused: false,
      dpaAcceptance: { ...ACCEPTED_DPA, version: '2026-10-13-draft' },
      privacyNoticeAcceptance: { ...ACCEPTED_PRIVACY, version: '2026-11-24-draft' },
    } as any;
    expect(CURRENT_DPA.version).toBe('2026-11-30');
    expect(legalCriteria(shop, COMPLETE_IDENTITY, DEFAULT_PLATFORM_TERMS).find((c) => c.key === 'dpa_accepted')!.met).toBe(false);
    expect(isLegalPackComplete(shop)).toBe(true);
    expect(canPublishPrivacyNotice(shop, COMPLETE_IDENTITY)).toBe(true);
    expect(canPublishPrivacyNotice({ ...shop, isPaused: true }, COMPLETE_IDENTITY, GRACE_OVER)).toBe(false);
  });

  it('checkout pack needs a DPA acceptance, impressum, terms and withdrawal each', () => {
    const base = { legal: COMPLETE_LEGAL, dpaAcceptance: ACCEPTED_DPA } as any;
    expect(isLegalPackComplete(base)).toBe(true);
    expect(isLegalPackComplete({ ...base, dpaAcceptance: null })).toBe(false);
    expect(isLegalPackComplete({ ...base, dpaAcceptance: undefined })).toBe(false);
    expect(isLegalPackComplete({ ...base, legal: { ...COMPLETE_LEGAL, impressum: null } })).toBe(false);
    expect(isLegalPackComplete({ ...base, legal: { ...COMPLETE_LEGAL, terms: null } })).toBe(false);
    expect(isLegalPackComplete({ ...base, legal: { ...COMPLETE_LEGAL, withdrawal: null } })).toBe(false);
    expect(isLegalPackComplete({ id: 's' } as any)).toBe(false);
  });
});

describe('erasure', () => {
  it('anonymises personal fields and removes the notes key', () => {
    const o = {
      id: 'o1',
      customerName: 'Anna',
      customerEmail: 'a@x.example',
      customerPhone: '1',
      customerNotes: 'no nuts',
      updatedAt: 'old',
    } as any;
    const r = anonymiseOrder(o, '2026-10-05T00:00:00.000Z');
    expect(r).toEqual({
      id: 'o1',
      customerName: 'Deleted customer',
      customerEmail: '',
      customerPhone: '',
      anonymisedAt: '2026-10-05T00:00:00.000Z',
      updatedAt: '2026-10-05T00:00:00.000Z',
    });
    expect('customerNotes' in r).toBe(false);
  });

  it('removes the order link token', () => {
    const r = anonymiseOrder(
      { id: 'o1', customerName: 'A', customerEmail: 'a@x', customerPhone: '1', customerAccessToken: 't', updatedAt: 'old' } as any,
      '2026-10-05T00:00:00.000Z',
    );
    expect('customerAccessToken' in r).toBe(false);
  });

  it('removes the billing address', () => {
    const r = anonymiseOrder(
      { id: 'o1', customerName: 'A', customerEmail: 'a@x', customerPhone: '1', customerAddress: ADDRESS, updatedAt: 'old' } as any,
      '2026-10-05T00:00:00.000Z',
    );
    expect('customerAddress' in r).toBe(false);
  });

  it('removes the delivery address', () => {
    const r = anonymiseOrder(
      { id: 'o1', customerName: 'A', customerEmail: 'a@x', customerPhone: '1', deliveryAddress: DELIVERY_ADDRESS, updatedAt: 'old' } as any,
      '2026-10-05T00:00:00.000Z',
    );
    expect('deliveryAddress' in r).toBe(false);
  });
});

describe('invoice legal extras', () => {
  const BLANK = { managingDirector: '', court: '', registerNumber: '', iban: '', bic: '' };

  it('all fields blank is valid', () => {
    expect(validateInvoiceLegalExtrasInput(BLANK)).toEqual(BLANK);
  });

  it('a fully filled valid input round-trips trimmed', () => {
    const padded = Object.fromEntries(Object.entries(COMPLETE_INVOICE_EXTRAS).map(([k, v]) => [k, `  ${v}  `]));
    expect(validateInvoiceLegalExtrasInput(padded)).toEqual(COMPLETE_INVOICE_EXTRAS);
  });

  it('normalises spaces and case in IBAN and BIC', () => {
    const r = validateInvoiceLegalExtrasInput({ ...BLANK, iban: 'de89 3704 0044 0532 0130 00', bic: 'cobadeffxxx' });
    expect(r).toEqual({ ...BLANK, iban: 'DE89370400440532013000', bic: 'COBADEFFXXX' });
  });

  it('rejects an invalid IBAN', () => {
    expect(validateInvoiceLegalExtrasInput({ ...BLANK, iban: 'nope' })).toEqual({
      error: 'invoiceLegalExtras.iban is not a valid IBAN',
      errorCode: 'INVOICE_EXTRAS_IBAN_INVALID',
      field: 'iban',
    });
  });

  it('rejects an invalid BIC', () => {
    expect(validateInvoiceLegalExtrasInput({ ...BLANK, bic: '123' })).toEqual({
      error: 'invoiceLegalExtras.bic is not a valid BIC',
      errorCode: 'INVOICE_EXTRAS_BIC_INVALID',
      field: 'bic',
    });
  });

  it('rejects an overlong field', () => {
    expect(validateInvoiceLegalExtrasInput({ ...BLANK, court: 'x'.repeat(301) })).toEqual({
      error: 'invoiceLegalExtras.court must be a string of at most 300 characters',
      errorCode: 'INVOICE_EXTRAS_FIELD_TOO_LONG',
      field: 'court',
      max: 300,
    });
  });

  it('isInvoiceLegalExtrasEmpty is true only when every field is blank', () => {
    expect(isInvoiceLegalExtrasEmpty(BLANK)).toBe(true);
    expect(isInvoiceLegalExtrasEmpty({ ...BLANK, bic: 'COBADEFFXXX' })).toBe(false);
  });

  it('has no effect on Impressum or legal-pack completeness', () => {
    const before = { ...COMPLETE_GMBH, registerNumber: '' };
    const shopA: any = { id: 's', dpaAcceptance: ACCEPTED_DPA, legal: COMPLETE_LEGAL };
    const shopB: any = { ...shopA, legal: { ...COMPLETE_LEGAL, invoiceLegalExtras: COMPLETE_INVOICE_EXTRAS } };
    expect(isImpressumComplete(shopB.legal.impressum)).toBe(isImpressumComplete(shopA.legal.impressum));
    expect(missingImpressumFields(shopB.legal.impressum)).toEqual(missingImpressumFields(shopA.legal.impressum));
    expect(missingImpressumFields(before)).toEqual(['registerNumber']);
    expect(legalCriteria(shopB, COMPLETE_IDENTITY, DEFAULT_PLATFORM_TERMS)).toEqual(
      legalCriteria(shopA, COMPLETE_IDENTITY, DEFAULT_PLATFORM_TERMS),
    );
    expect(isLegalPackComplete(shopB)).toBe(isLegalPackComplete(shopA));
  });
});
