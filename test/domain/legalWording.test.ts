import { describe, expect, it } from 'vitest';
import {
  buildPrivacyNotice,
  PRIVACY_IS_DRAFT,
  PRIVACY_TEMPLATE_VERSION,
} from '../../src/domain/legal/privacyNotice';
import {
  CURRENT_DPA,
  DPA_VERSIONS,
} from '../../src/domain/legal/platformDocuments';
import { DINER_PAYMENT_METHOD_TYPES } from '../../src/infrastructure/stripe/stripeClient';
import { COMPLETE_GMBH, COMPLETE_IDENTITY } from '../fixtures/legal';

const notice = (lang: 'de' | 'en', privacyAddition: string | null = null) =>
  buildPrivacyNotice({
    lang,
    impressum: COMPLETE_GMBH,
    identity: COMPLETE_IDENTITY,
    privacyAddition,
  });
const all = (lang: 'de' | 'en') =>
  notice(lang)
    .sections.flatMap((s) => [s.heading, ...s.paragraphs])
    .join(' ');
const dpaText = (lang: 'de' | 'en') =>
  [
    CURRENT_DPA.title[lang],
    ...CURRENT_DPA.sections[lang].flatMap((s) => [s.heading, ...s.paragraphs]),
  ].join(' ');

describe('legal wording', () => {
  it('no current legal text mentions PayPal', () => {
    for (const lang of ['de', 'en'] as const) {
      expect(all(lang)).not.toMatch(/paypal/i);
      expect(dpaText(lang)).not.toMatch(/paypal/i);
    }
  });

  it('privacy notice names card, Apple Pay and Google Pay', () => {
    const de = all('de');
    const en = all('en');
    expect(de).toContain('Karte, Apple Pay oder Google Pay');
    expect(en).toContain('card, Apple Pay or Google Pay');
    expect(CURRENT_DPA.sections.en[13].heading).toBe('Payments (Stripe)');
    expect(CURRENT_DPA.sections.de[13].paragraphs[0]).toContain(
      'Karte, Apple Pay oder Google Pay',
    );
  });

  it('privacy notice no longer promises saved details', () => {
    expect(all('de')).not.toContain('Angaben für die nächste Bestellung');
    expect(all('en')).not.toContain('details for next time');
    expect(all('de')).toContain('nicht für spätere Bestellungen gespeichert');
    expect(all('en')).toContain('not saved for later orders');
  });

  it('privacy notice describes browser storage', () => {
    for (const t of [
      'localStorage',
      'sessionStorage',
      'Tischnummer',
      'Postleitzahl',
      'Vorschau',
    ])
      expect(all('de')).toContain(t);
    for (const t of [
      'localStorage',
      'sessionStorage',
      'table number',
      'postcode',
      'preview',
    ])
      expect(all('en')).toContain(t);
  });

  it('privacy notice says Stripe.js and its cookies are on the payment step only', () => {
    for (const t of [
      'Stripe.js',
      'im Zahlungsschritt',
      '__stripe_mid',
      '__stripe_sid',
      '§ 25 Abs. 2 Nr. 2 TDDDG',
    ])
      expect(all('de')).toContain(t);
    for (const t of [
      'Stripe.js',
      'at the payment step',
      '__stripe_mid',
      '__stripe_sid',
    ])
      expect(all('en')).toContain(t);
  });

  it('privacy notice is published (no longer draft) at version 2026-11-30', () => {
    expect(PRIVACY_TEMPLATE_VERSION).toBe('2026-11-30');
    expect(notice('de').isDraft).toBe(false);
    expect(notice('en').isDraft).toBe(false);
    expect(PRIVACY_IS_DRAFT).toBe(false);
  });

  it('DE and EN have the same shape', () => {
    const shape = (lang: 'de' | 'en', a: string | null) =>
      notice(lang, a).sections.map((s) => s.paragraphs.length);
    for (const a of [null, 'Eins\n\nZwei'])
      expect(shape('de', a)).toEqual(shape('en', a));
    expect(shape('de', null)).toEqual([3, 4, 2, 3, 5, 3, 2, 2]);
    for (const d of DPA_VERSIONS) {
      expect(d.sections.de.map((s) => s.paragraphs.length)).toEqual(
        d.sections.en.map((s) => s.paragraphs.length),
      );
    }
  });

  it('DPA: new version appended, old one kept', () => {
    expect(DPA_VERSIONS.map((d) => d.version)).toEqual([
      '2026-10-01-draft',
      '2026-10-13-draft',
      '2026-11-30',
    ]);
    expect(CURRENT_DPA).toBe(DPA_VERSIONS[2]);
    expect(CURRENT_DPA.isDraft).toBe(false);
    expect(CURRENT_DPA.publishedAt).toBe('2026-11-30');
  });

  it('DPA: current version has no placeholder text; the frozen drafts still do', () => {
    const text = (d: (typeof DPA_VERSIONS)[number]) =>
      JSON.stringify([d.sections.de, d.sections.en]);
    expect(text(CURRENT_DPA)).not.toContain('[Placeholder');
    expect(text(CURRENT_DPA)).not.toContain('[Platzhalter');
    for (const d of [DPA_VERSIONS[0], DPA_VERSIONS[1]]) {
      expect(text(d)).toContain('[Placeholder');
      expect(text(d)).toContain('[Platzhalter');
    }
  });

  it('DPA 2026-10-01 text is unchanged', () => {
    expect(DPA_VERSIONS[0].sections.en[13]).toEqual({
      heading: 'Card payments (Stripe)',
      paragraphs: [
        '[Placeholder – the reviewed clause is inserted after the lawyer review.]',
        'Stripe is an independent controller for card and PayPal payment data. It is not a sub-processor of the platform.',
      ],
    });
    expect(DPA_VERSIONS[0].sections.de[13].heading).toBe(
      'Kartenzahlungen (Stripe)',
    );
    expect(DPA_VERSIONS[0].sections.de[13].paragraphs[1]).toBe(
      'Stripe ist für Karten- und PayPal-Zahlungsdaten ein eigenständiger Verantwortlicher. Stripe ist kein Unterauftragsverarbeiter der Plattform.',
    );
  });

  it('DPA clause 14 names card, Apple Pay and Google Pay', () => {
    expect(CURRENT_DPA.sections.de[13].heading).toBe('Zahlungen (Stripe)');
    expect(CURRENT_DPA.sections.en[13]).toEqual({
      heading: 'Payments (Stripe)',
      paragraphs: [
        "Stripe is an independent controller for the payment data of diners who pay by card, Apple Pay or Google Pay. It is not a sub-processor of the Platform. Card and payment details go directly from the diner's browser to Stripe and do not pass through the Platform.",
      ],
    });
    expect(CURRENT_DPA.sections.de[13]).toEqual({
      heading: 'Zahlungen (Stripe)',
      paragraphs: [
        'Stripe ist für die Zahlungsdaten der Gäste, die per Karte, Apple Pay oder Google Pay bezahlen, ein eigenständiger Verantwortlicher. Stripe ist kein Unterauftragsverarbeiter der Plattform. Karten- und Zahlungsdaten gehen direkt vom Browser des Gastes an Stripe und laufen nicht über die Plattform.',
      ],
    });
  });

  it('diners can pay by card only (Apple Pay and Google Pay ride on card)', () => {
    expect(
      [...DINER_PAYMENT_METHOD_TYPES],
      'adding a payment method: rewrite privacyNotice.ts payment section and add a DPA version',
    ).toEqual(['card']);
  });
});
