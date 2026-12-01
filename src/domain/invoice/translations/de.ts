import type { InvoiceV2Texts } from './types';

export const de: InvoiceV2Texts = {
  cancellationTitle: null,
  correctionTitle: null,
  priceNote: 'Alle Einzelpreise inklusive Mehrwertsteuer.',

  invoiceNumber: 'Rechnungsnummer',
  invoiceDate: 'Rechnungsdatum',
  supplyDate: 'Leistungsdatum',
  relatesTo: 'Bezieht sich auf',
  relatesToValue: (number, date) => `Rechnung ${number} vom ${date}`,
  reverses: 'Hebt auf',
  reversesValue: (title, number, date) => `${title} ${number} vom ${date}`,
  refundNotExecuted: 'Die Erstattung wurde von Stripe nicht ausgeführt.',

  columnPos: 'Pos.',
  columnDescription: 'Beschreibung',
  columnQuantity: 'Menge',
  columnUnit: 'Einzelpreis',
  columnRate: 'MwSt.',
  columnTotal: 'Betrag',

  badgePaid: 'Bezahlt',
  badgeRefunded: 'Erstattet',
  paidNote: (date, pi) =>
    `Bezahlt am ${date} per Online-Zahlung (Stripe, Transaktion ${pi}).`,
  refundedNote: (date, pi) =>
    `Erstattet am ${date} auf die ursprüngliche Zahlungsart (Stripe, Transaktion ${pi}).`,
  netAmount: 'Nettobetrag',
  totalGross: 'Gesamtbetrag (brutto)',
  correctionTotalGross: 'Korrekturbetrag (brutto)',
  taxLine: (rate, base, tax) => `zzgl. ${rate} MwSt. auf ${base}: ${tax}`,
  closing: 'Vielen Dank für Ihre Bestellung.',

  managingDirector: 'Geschäftsführer',
  commercialRegister: 'Handelsregister',
  bankDetails: 'Bankverbindung',
  taxHeading: 'Steuern',
  taxNumber: 'Steuernummer',
  vatId: 'USt-IdNr.',

  page: 'Seite',
  pageOf: 'von',
};
