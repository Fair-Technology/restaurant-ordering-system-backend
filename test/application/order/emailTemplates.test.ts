import { describe, expect, it } from 'vitest';
import { buildOrderEmail } from '../../../src/application/order/notifications/emailTemplates';
import { ACCEPTED_CARD_ORDER, DISCOUNTED_ORDER, ACCEPTED_DELIVERY_ORDER, CARD_SHOP, LEGACY_CASH_ORDER, PLACED_CARD_ORDER, PLACED_DELIVERY_ORDER, PLACED_TABLE_ORDER, SCHEDULED_ORDER } from '../../fixtures/orders';

const customerOrderUrl = 'https://shop.example/shops/mapasta/orders/o1?t=TT';
const adminOrdersUrl = 'https://admin.example/shops/shop-1/orders';
const build = (kind: Parameters<typeof buildOrderEmail>[0]['kind'], order = PLACED_CARD_ORDER) =>
  buildOrderEmail({ kind, order, shop: CARD_SHOP, customerOrderUrl, adminOrdersUrl });

describe('order emails', () => {
  it('received email in German names the restaurant, total and cancel link', () => {
    const mail = build('order_received');
    expect(mail.subject).toBe('Ma Pasta: Bestellung AB3-K7P eingegangen');
    expect(mail.text).toContain('10,50 €');
    expect(mail.text).toContain('Betrag reserviert: 10,50 € – abgebucht wird erst, wenn Ma Pasta annimmt.');
    expect(mail.text).toContain('Bestellung ansehen oder stornieren: https://shop.example/shops/mapasta/orders/o1?t=TT');
    expect(mail.text).toContain('Anbieter: Ma Pasta GmbH');
  });

  it("English accepted email shows the ready time in the restaurant's time zone", () => {
    const mail = build('order_accepted', {
      ...PLACED_CARD_ORDER,
      language: 'en',
      state: 'ACCEPTED',
      readyAt: '2026-10-05T10:25:00.000Z',
    });
    expect(mail.subject).toBe('Ma Pasta: order AB3-K7P accepted – ready at 12:25');
  });

  it('escapes HTML in customer-typed text', () => {
    const mail = build('order_received', { ...PLACED_CARD_ORDER, customerName: '<b>x</b>' });
    expect(mail.html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>x</b>');
  });

  it('automatic decline explains itself', () => {
    const mail = build('order_rejected', {
      ...PLACED_CARD_ORDER,
      state: 'REJECTED',
      history: [
        ...PLACED_CARD_ORDER.history,
        { from: 'PLACED', to: 'REJECTED', at: '2026-10-05T10:10:00.000Z', actor: { type: 'system' }, reason: 'no_response' },
      ],
    });
    expect(mail.text).toContain('Das Restaurant hat Ihre Bestellung nicht rechtzeitig bestätigt.');
    expect(mail.text).toContain('Es wurde nichts abgebucht.');
  });

  it('accepted email mentions the attached invoice', () => {
    const mail = buildOrderEmail({
      kind: 'order_accepted',
      order: ACCEPTED_CARD_ORDER,
      shop: CARD_SHOP,
      customerOrderUrl,
      adminOrdersUrl,
      attachedDocument: { title: 'Rechnung', number: 'R-2026-00001' },
    });
    expect(mail.text).toContain('Ihre Rechnung R-2026-00001 finden Sie im Anhang.');
  });

  it('refund email names the amount and the correction invoice', () => {
    const mail = buildOrderEmail({
      kind: 'order_refunded',
      order: { ...ACCEPTED_CARD_ORDER, refunds: [{ id: 'r1', amountCents: 300, reason: 'x', at: 'x', actor: { type: 'system' }, stripeRefundId: 're_1' }] },
      shop: CARD_SHOP,
      customerOrderUrl,
      adminOrdersUrl,
      attachedDocument: { title: 'Rechnungskorrektur', number: 'R-2026-00002' },
    });
    expect(mail.subject).toBe('Ma Pasta: Erstattung für Bestellung AB3-K7P');
    expect(mail.text).toContain('Wir haben Ihnen 3,00 € erstattet.');
    expect(mail.text).toContain('Ihre Rechnungskorrektur R-2026-00002 finden Sie im Anhang.');
    expect(mail.text).not.toContain('beendet');
  });

  describe('staff cancel-order refund emails', () => {
    const cancelled = (reasonCode: 'other' | 'too_busy', language: 'de' | 'en') =>
      buildOrderEmail({
        kind: 'order_refunded',
        order: {
          ...ACCEPTED_CARD_ORDER,
          language,
          refunds: [{ id: 'r1', amountCents: 300, reason: reasonCode, reasonCode, at: 'x', actor: { type: 'staff', id: 's1' }, stripeRefundId: 're_1' }],
        },
        shop: CARD_SHOP,
        customerOrderUrl,
        adminOrdersUrl,
      });

    it("reason 'other' shows no reason sentence (en)", () => {
      const { text } = cancelled('other', 'en');
      expect(text).toContain('The restaurant has cancelled your order.');
      expect(text).not.toContain('cancelled your order:');
      expect(text).not.toContain('could not take your order');
    });

    it("reason 'other' shows no reason sentence (de)", () => {
      const { text } = cancelled('other', 'de');
      expect(text).toContain('Das Restaurant hat Ihre Bestellung storniert.');
      expect(text).not.toContain('storniert:');
      expect(text).not.toContain('konnte Ihre Bestellung nicht annehmen');
    });

    it("reason 'too_busy' still appends its sentence", () => {
      expect(cancelled('too_busy', 'en').text).toContain('cancelled your order: The restaurant is too busy right now.');
      expect(cancelled('too_busy', 'de').text).toContain('Bestellung storniert: Das Restaurant ist gerade zu ausgelastet.');
    });
  });

  it('a refund that ends the order says so', () => {
    const mail = build('order_refunded', {
      ...ACCEPTED_CARD_ORDER,
      state: 'REFUNDED',
      refunds: [{ id: 'r1', amountCents: 1050, reason: 'x', at: 'x', actor: { type: 'system' }, stripeRefundId: 're_1' }],
    });
    expect(mail.text).toContain(
      'Wir haben Ihnen 10,50 € erstattet. Die Gutschrift kann je nach Bank einige Tage dauern. Die Bestellung ist damit beendet.',
    );
  });

  it('tells the restaurant a refund was not carried out', () => {
    const mail = build('refund_failed', {
      ...ACCEPTED_CARD_ORDER,
      refunds: [
        { id: 'a', amountCents: 300, reason: 'x', at: 'x', actor: { type: 'system' }, stripeRefundId: 're_1' },
        { id: 'v', amountCents: -300, reason: 'stripe_refund_failed', at: 'x', actor: { type: 'system' }, stripeRefundId: 're_1', reversesIndex: 0 },
      ],
    });
    expect(mail.subject).toBe('Ma Pasta: Erstattung für Bestellung AB3-K7P wurde nicht ausgeführt');
    expect(mail.text).toContain('Stripe hat die Erstattung von 3,00 € für Bestellung AB3-K7P nicht ausgeführt.');
    expect(mail.text).toContain(adminOrdersUrl);
  });

  it('old pay-at-collection orders get no money sentence', () => {
    const rejected = {
      ...LEGACY_CASH_ORDER,
      state: 'REJECTED' as const,
      history: [
        ...PLACED_CARD_ORDER.history,
        { from: 'PLACED' as const, to: 'REJECTED' as const, at: '2026-10-05T10:10:00.000Z', actor: { type: 'system' as const }, reason: 'no_response' },
      ],
    };
    const mail = build('order_rejected', rejected);
    expect(mail.text).not.toContain('abgebucht');
    expect(mail.text).not.toContain('erstatten');
    expect(build('order_received', LEGACY_CASH_ORDER).text).not.toContain('Betrag reserviert');
  });

  it('a failed capture explains itself', () => {
    const mail = build('order_rejected', {
      ...PLACED_CARD_ORDER,
      state: 'REJECTED',
      history: [
        ...PLACED_CARD_ORDER.history,
        { from: 'PLACED', to: 'REJECTED', at: '2026-10-05T10:05:00.000Z', actor: { type: 'staff', id: 's1' }, reason: 'payment_failed' },
      ],
    });
    expect(mail.text).toContain('Die Zahlung konnte bei der Annahme nicht abgeschlossen werden.');
  });

  it('a decline because the shop stopped taking orders explains itself', () => {
    const mail = build('order_rejected', {
      ...PLACED_CARD_ORDER,
      state: 'REJECTED',
      history: [...PLACED_CARD_ORDER.history, { from: 'PLACED', to: 'REJECTED', at: '2026-10-05T10:00:30.000Z', actor: { type: 'system' }, reason: 'shop_unavailable' }],
    });
    expect(mail.text).toContain('Das Restaurant nimmt gerade keine Bestellungen an.');
  });

  it('a paid order that is declined promises a refund', () => {
    const mail = build('order_cancelled', { ...ACCEPTED_CARD_ORDER, state: 'CANCELLED' });
    expect(mail.text).toContain('Wir erstatten Ihnen den vollen Betrag von 10,50 €.');
  });

  it('tells the restaurant when a payment could not be released', () => {
    const mail = buildOrderEmail({
      kind: 'payment_release_failed',
      order: { ...PLACED_CARD_ORDER, releaseFailure: { at: 'x', message: 'API down', notifiedAt: null } },
      shop: CARD_SHOP,
      customerOrderUrl,
      adminOrdersUrl,
    });
    expect(mail.subject).toBe('Ma Pasta: Zahlung für Bestellung AB3-K7P konnte nicht freigegeben werden');
    expect(mail.text).toContain('Stripe meldet: API down.');
    expect(mail.text).toContain(adminOrdersUrl);
  });

  it('staff release/refund failure subjects carry the restaurant name in English too', () => {
    const englishShop = { ...CARD_SHOP, menuLanguages: ['en' as const] };
    const refundFailed = buildOrderEmail({
      kind: 'refund_failed',
      order: {
        ...ACCEPTED_CARD_ORDER,
        refunds: [
          { id: 'a', amountCents: 300, reason: 'x', at: 'x', actor: { type: 'system' }, stripeRefundId: 're_1' },
          { id: 'v', amountCents: -300, reason: 'stripe_refund_failed', at: 'x', actor: { type: 'system' }, stripeRefundId: 're_1', reversesIndex: 0 },
        ],
      },
      shop: englishShop,
      customerOrderUrl,
      adminOrdersUrl,
    });
    expect(refundFailed.subject).toBe('Ma Pasta: Refund for order AB3-K7P was not carried out');
    const releaseFailed = buildOrderEmail({
      kind: 'payment_release_failed',
      order: { ...PLACED_CARD_ORDER, releaseFailure: { at: 'x', message: 'API down', notifiedAt: null } },
      shop: englishShop,
      customerOrderUrl,
      adminOrdersUrl,
    });
    expect(releaseFailed.subject).toBe('Ma Pasta: Payment for order AB3-K7P could not be released');
  });

  it("a table order's email names the table and leaves out the pickup address", () => {
    const mail = build('order_received', PLACED_TABLE_ORDER);
    expect(mail.text).toContain('Tisch: 7');
    expect(mail.text).not.toContain('Abholung:');
    expect(build('order_received').text).toContain('Abholung:');
  });

  it("a table order's ready email says ready, not collect", () => {
    const mail = build('order_ready', { ...PLACED_TABLE_ORDER, state: 'READY' });
    expect(mail.subject).toBe('Ma Pasta: Bestellung AB3-K7P ist fertig');
    expect(mail.text).toContain('Ihre Bestellung ist fertig.');
    expect(mail.text).not.toContain('abholbereit');
  });

  it('the waiting-order email names the table', () => {
    expect(build('order_escalation', PLACED_TABLE_ORDER).text).toContain('Tisch: 7');
  });

  it('the waiting-order email subject starts with the restaurant name', () => {
    expect(build('order_escalation', PLACED_CARD_ORDER).subject).toBe(
      'Ma Pasta: Bestellung AB3-K7P wartet seit 3 Minuten auf Annahme',
    );
    expect(
      buildOrderEmail({
        kind: 'order_escalation',
        order: { ...PLACED_CARD_ORDER, language: 'en' },
        shop: { ...CARD_SHOP, menuLanguages: ['en'] },
        customerOrderUrl,
        adminOrdersUrl,
      }).subject,
    ).toBe('Ma Pasta: Order AB3-K7P has been waiting 3 minutes');
  });

  it('delivery accepted email gives the delivery time, fee and address', () => {
    const mail = build('order_accepted', ACCEPTED_DELIVERY_ORDER);
    expect(mail.subject).toBe('Ma Pasta: Bestellung AB3-K7P angenommen – Lieferung gegen 12:50');
    expect(mail.text).toContain('Liefergebühr — 2,50\u00a0€');
    expect(mail.text).toContain('Summe: 13,00\u00a0€');
    expect(mail.text).toContain('Lieferung an: Teststraße 1, 10115 Berlin');
    expect(mail.text).not.toContain('Abholung:');
  });

  it('out-for-delivery email', () => {
    const mail = build('order_out_for_delivery', { ...ACCEPTED_DELIVERY_ORDER, state: 'OUT_FOR_DELIVERY' });
    expect(mail.subject).toBe('Ma Pasta: Bestellung AB3-K7P ist unterwegs');
    expect(mail.text).toContain('Ihre Bestellung ist unterwegs zu Ihnen.');
    expect(mail.text).toContain('Bezahlt (online): 13,00\u00a0€');
  });

  it('escalation shows what the diner pays', () => {
    expect(build('order_escalation', PLACED_DELIVERY_ORDER).text).toContain('(13,00\u00a0€)');
  });

  it('received email of a scheduled order names the time', () => {
    const mail = build('order_received', SCHEDULED_ORDER);
    expect(mail.subject).toBe('Ma Pasta: Bestellung AB3-K7P für Montag, 5. Oktober, 18:00 eingegangen');
    expect(mail.text).toContain('Ihre Bestellung für Montag, 5. Oktober, 18:00 ist eingegangen. Ma Pasta bestätigt sie kurz vorher.');
    expect(build('order_received', { ...SCHEDULED_ORDER, language: 'en' }).subject).toBe(
      'Ma Pasta: order AB3-K7P for Monday, 5 October, 18:00 received',
    );
  });

  it('the waiting-order email says when a scheduled order is for', () => {
    const mail = build('order_escalation', {
      ...SCHEDULED_ORDER,
      queuedAt: '2026-10-05T15:40:00.000Z',
      autoRejectAt: '2026-10-05T15:50:00.000Z',
    });
    expect(mail.text).toContain('Vorbestellt für: Montag, 5. Oktober, 18:00');
  });

  it('order emails list the discount', () => {
    const de = build('order_accepted', DISCOUNTED_ORDER).text.replace(/\u00a0/g, ' ');
    expect(de).toContain('Rabatt WELCOME10 — -1,40 €');
    expect(de).toContain('Bezahlt (online): 12,60 €');
    const en = build('order_accepted', { ...DISCOUNTED_ORDER, language: 'en' }).text;
    expect(en).toContain('Discount WELCOME10 — -€1.40');
  });
  const HELD = { at: '2026-10-05T10:03:00.000Z', attempts: 1 };

  it('the waiting-order email says a platform-held payment needs no action', () => {
    const text = build('order_escalation', { ...PLACED_CARD_ORDER, captureConfigFailure: HELD }).text;
    expect(text).toContain('Sie müssen nichts tun');
    expect(text).not.toContain('Ohne Annahme');
  });

  it('the ordinary waiting-order email still asks the restaurant to accept', () => {
    expect(build('order_escalation', PLACED_CARD_ORDER).text).toContain('Ohne Annahme');
  });

  it('the English waiting-order email says a platform-held payment is only on hold', () => {
    // The escalation email is written in the restaurant's language (the shop's first menu language), not the diner's.
    const text = buildOrderEmail({
      kind: 'order_escalation',
      order: { ...PLACED_CARD_ORDER, language: 'en', captureConfigFailure: HELD },
      shop: { ...CARD_SHOP, menuLanguages: ['en'] },
      customerOrderUrl,
      adminOrdersUrl,
    }).text;
    expect(text).toContain('only on hold');
    expect(text).not.toContain('unless you accept it');
  });
});
