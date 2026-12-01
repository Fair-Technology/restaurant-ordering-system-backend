import { describe, it, expect } from 'vitest';
import { buildPaymentGraceEmail } from '../../../src/application/subscription/timers/paymentGraceEmail';

// Literal wording as it was before the translation-file migration.
const url = 'https://admin.example/shops/s1/subscription';
const build = (menuLanguages: any, n: 1 | 2 | 3, defaultOrderLimit: number | null) =>
  buildPaymentGraceEmail({
    shop: { name: 'Ma Pasta', menuLanguages, timezone: 'Europe/Berlin' },
    n,
    graceEndsAt: '2026-12-15T12:00:00.000Z',
    defaultPlanName: 'Free',
    defaultOrderLimit,
    url,
  });

describe('payment-grace email wording is unchanged', () => {
  it('English, first reminder, limited default plan', () => {
    const m = build(['en'], 1, 30);
    expect(m.subject).toBe('Ma Pasta: Payment failed – please update by 15 Dec 2026');
    expect(m.text).toContain(
      'Your last plan payment failed. If it is not paid by 15 Dec 2026, your shop moves to Free (30 orders a month). Nothing is deleted; everything comes back the moment you pay.',
    );
    expect(m.text).toContain(`Update payment: ${url}`);
  });
  it('English, final reminder, unlimited default plan', () => {
    const m = build(['en'], 3, null);
    expect(m.subject).toBe('Final reminder: Ma Pasta: Payment failed – please update by 15 Dec 2026');
    expect(m.text).toContain('your shop moves to Free. Nothing is deleted;');
  });
  it('German, second reminder, limited default plan', () => {
    const m = build(['de'], 2, 30);
    expect(m.subject).toBe('Ma Pasta: Zahlung fehlgeschlagen – bitte bis 15.12.2026 aktualisieren');
    expect(m.text).toContain(
      'Die letzte Zahlung für Ihren Tarif ist fehlgeschlagen. Wenn bis 15.12.2026 nicht gezahlt wird, wechselt Ihr Shop auf Free (30 Bestellungen pro Monat). Es wird nichts gelöscht; nach der Zahlung ist alles sofort wieder da.',
    );
    expect(m.text).toContain(`Zahlung aktualisieren: ${url}`);
  });
  it('German, final reminder, unlimited default plan', () => {
    const m = build(['de'], 3, null);
    expect(m.subject).toBe('Letzte Erinnerung: Ma Pasta: Zahlung fehlgeschlagen – bitte bis 15.12.2026 aktualisieren');
    expect(m.text).toContain('wechselt Ihr Shop auf Free. Es wird nichts gelöscht;');
  });
  it('falls back to English without a language', () => {
    expect(build(undefined, 1, null).subject).toBe('Ma Pasta: Payment failed – please update by 15 Dec 2026');
  });
});
