import type { EmailTexts } from './types';

export const de: EmailTexts = {
  intlLocale: 'de-DE',
  rejectSentences: {
    too_busy: 'Das Restaurant ist gerade zu ausgelastet.',
    item_unavailable: 'Ein Artikel Ihrer Bestellung ist nicht mehr verfügbar.',
    closing_soon: 'Das Restaurant schließt in Kürze.',
    other: 'Das Restaurant konnte Ihre Bestellung nicht annehmen.',
    no_response: 'Das Restaurant hat Ihre Bestellung nicht rechtzeitig bestätigt.',
    payment_failed: 'Die Zahlung konnte bei der Annahme nicht abgeschlossen werden.',
    payment_unavailable:
      'Die Zahlung konnte wegen eines technischen Problems nicht abgeschlossen werden. Das liegt nicht am Restaurant und nicht an Ihrer Karte.',
    shop_unavailable: 'Das Restaurant nimmt gerade keine Bestellungen an.',
  },

  hello: 'Hallo',
  table: 'Tisch',
  scheduledFor: 'Vorbestellt für',
  openOrders: 'Zu den Bestellungen',
  openShopStatus: 'Zum Shop-Status',
  orderNow: 'Jetzt bestellen',
  total: 'Summe',
  voucher: 'Gutschein',
  discount: 'Rabatt',
  deliveryFee: 'Liefergebühr',
  deliverTo: 'Lieferung an',
  collectFrom: 'Abholung',
  viewOrder: 'Bestellung ansehen',
  viewOrCancelOrder: 'Bestellung ansehen oder stornieren',

  escalationSubject: (shopName, orderRef) =>
    `${shopName}: Bestellung ${orderRef} wartet seit 3 Minuten auf Annahme`,
  escalationBody: (orderRef, money, until) =>
    `Bestellung ${orderRef} (${money}) wartet seit 3 Minuten. Ohne Annahme wird sie um ${until} automatisch abgelehnt.`,
  escalationBodyCaptureConfigFailure: (orderRef, money, until) =>
    `Bestellung ${orderRef} (${money}) wartet seit 3 Minuten. Die Zahlung kann derzeit wegen eines technischen Problems auf unserer Seite nicht abgeschlossen werden. Die Karte des Gastes ist nur reserviert; es wurde nichts abgebucht. Sie müssen nichts tun — die Bestellung wird um ${until} automatisch abgelehnt und die Reservierung freigegeben. Wir kümmern uns um das Problem.`,
  autoPausedSubject: (shopName, n) =>
    n === 1
      ? `${shopName}: Bestellungen pausiert: 1 Bestellung nicht rechtzeitig angenommen`
      : `${shopName}: Bestellungen pausiert: ${n} Bestellungen in Folge nicht rechtzeitig angenommen`,
  autoPausedBody: (shopName, n) =>
    `${shopName}: ${n === 1 ? 'Eine Bestellung wurde' : `${n} Bestellungen in Folge wurden`} abgelehnt, weil niemand sie rechtzeitig angenommen hat. Wir haben neue Bestellungen deshalb pausiert. Gäste sehen weiterhin Ihre Speisekarte, können aber nicht bestellen, bis Sie Bestellungen wieder einschalten.`,
  releaseFailedSubject: (shopName, orderRef) =>
    `${shopName}: Zahlung für Bestellung ${orderRef} konnte nicht freigegeben werden`,
  releaseFailedBody: (money, orderRef, message) =>
    `Die Reservierung bzw. Erstattung von ${money} für Bestellung ${orderRef} ist fehlgeschlagen. Stripe meldet: ${message}. Wir versuchen es alle 15 Minuten erneut. Bitte prüfen Sie Ihr Stripe-Konto.`,
  refundFailedSubject: (shopName, orderRef) =>
    `${shopName}: Erstattung für Bestellung ${orderRef} wurde nicht ausgeführt`,
  refundFailedBody: (money, orderRef) =>
    `Stripe hat die Erstattung von ${money} für Bestellung ${orderRef} nicht ausgeführt. Das Geld ist nicht beim Gast angekommen. Wir haben die Erstattung in der Bestellung zurückgenommen und eine Rechnungskorrektur dazu erstellt. Bitte erstatten Sie den Betrag erneut oder klären Sie es direkt mit dem Gast.`,

  orderReceivedSubject: (shopName, orderRef, when) =>
    when
      ? `${shopName}: Bestellung ${orderRef} für ${when} eingegangen`
      : `${shopName}: Bestellung ${orderRef} eingegangen`,
  orderAcceptedSubject: (shopName, orderRef, time, delivery, dineIn) =>
    delivery
      ? `${shopName}: Bestellung ${orderRef} angenommen – Lieferung gegen ${time}`
      : dineIn
        ? `${shopName}: Bestellung ${orderRef} angenommen – fertig um ${time}`
        : `${shopName}: Bestellung ${orderRef} angenommen – abholbereit um ${time}`,
  orderOutForDeliverySubject: (shopName, orderRef) => `${shopName}: Bestellung ${orderRef} ist unterwegs`,
  orderReadySubject: (shopName, orderRef, dineIn) =>
    dineIn ? `${shopName}: Bestellung ${orderRef} ist fertig` : `${shopName}: Bestellung ${orderRef} ist abholbereit`,
  orderRejectedSubject: (shopName, orderRef) => `${shopName}: Bestellung ${orderRef} abgelehnt`,
  orderCancelledSubject: (shopName, orderRef) => `${shopName}: Bestellung ${orderRef} storniert`,
  orderRefundedSubject: (shopName, orderRef) => `${shopName}: Erstattung für Bestellung ${orderRef}`,

  orderReceivedLine: (shopName, when) =>
    when
      ? `Ihre Bestellung für ${when} ist eingegangen. ${shopName} bestätigt sie kurz vorher.`
      : `Ihre Bestellung ist eingegangen. ${shopName} bestätigt sie in Kürze.`,
  orderAcceptedLine: (time, delivery, dineIn) =>
    delivery
      ? `Ihre Bestellung wurde angenommen und wird gegen ${time} geliefert.`
      : `Ihre Bestellung wurde angenommen und ist um ${time} ${dineIn ? 'fertig' : 'abholbereit'}.`,
  orderOutForDeliveryLine: 'Ihre Bestellung ist unterwegs zu Ihnen.',
  orderReadyLine: (dineIn) => (dineIn ? 'Ihre Bestellung ist fertig.' : 'Ihre Bestellung ist abholbereit.'),
  orderCancelledLine: 'Sie haben Ihre Bestellung storniert.',
  refundCancelledByRestaurant: (sentence) => (sentence ? `Das Restaurant hat Ihre Bestellung storniert: ${sentence} ` : 'Das Restaurant hat Ihre Bestellung storniert. '),
  orderRefundedLine: (amount, closesOrder) =>
    `Wir haben Ihnen ${amount} erstattet. Die Gutschrift kann je nach Bank einige Tage dauern.${closesOrder ? ' Die Bestellung ist damit beendet.' : ''}`,
  paymentReserved: (total, shopName) => `Betrag reserviert: ${total} – abgebucht wird erst, wenn ${shopName} annimmt.`,
  paidOnline: (total) => `Bezahlt (online): ${total}`,
  notCharged:
    'Es wurde nichts abgebucht. Die Reservierung auf Ihrer Karte wird aufgehoben; je nach Bank kann sie noch einige Tage angezeigt werden.',
  refundingFull: (total) =>
    `Wir erstatten Ihnen den vollen Betrag von ${total}. Die Gutschrift kann je nach Bank einige Tage dauern.`,
  documentAttached: (title, number) => `Ihre ${title} ${number} finden Sie im Anhang.`,

  loyaltySubject: (shopName, money) => `${shopName}: Ihr Gutschein über ${money}`,
  loyaltyThanks: (orderCount, shopName, money) =>
    `danke für Ihre ${orderCount}. Bestellung bei ${shopName}! Als Dankeschön erhalten Sie ${money} Rabatt auf Ihre nächste Bestellung.`,
  loyaltyCode: (code) => `Ihr Gutscheincode: ${code}`,
  loyaltyValidity: (expires) =>
    `Gültig bis einschließlich ${expires}. Einmal einlösbar, nicht mit anderen Codes kombinierbar. Geben Sie den Code an der Kasse unter „Rabattcode“ ein.`,
  loyaltyReason: (orderRef) =>
    `Sie erhalten diese E-Mail, weil Sie bei Ihrer Bestellung ${orderRef} zugestimmt haben, Gutscheine per E-Mail zu bekommen.`,
};
