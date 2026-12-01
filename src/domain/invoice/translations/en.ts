import type { InvoiceV2Texts } from './types';

export const en: InvoiceV2Texts = {
  // English correction/cancellation headings carry the German legal term first (German tax audit).
  cancellationTitle: 'Stornorechnung / Cancellation invoice',
  correctionTitle: 'Rechnungskorrektur / Invoice correction',
  priceNote: 'All unit prices include VAT.',

  invoiceNumber: 'Invoice number',
  invoiceDate: 'Invoice date',
  supplyDate: 'Date of supply',
  relatesTo: 'Relates to',
  relatesToValue: (number, date) => `Invoice ${number} of ${date}`,
  reverses: 'Reverses',
  reversesValue: (title, number, date) => `${title} ${number} of ${date}`,
  refundNotExecuted: 'Stripe did not carry out the refund.',

  columnPos: 'No.',
  columnDescription: 'Description',
  columnQuantity: 'Qty',
  columnUnit: 'Unit price',
  columnRate: 'VAT',
  columnTotal: 'Amount',

  badgePaid: 'Paid',
  badgeRefunded: 'Refunded',
  paidNote: (date, pi) =>
    `Paid on ${date} by online payment (Stripe, transaction ${pi}).`,
  refundedNote: (date, pi) =>
    `Refunded on ${date} to the original payment method (Stripe, transaction ${pi}).`,
  netAmount: 'Net amount',
  totalGross: 'Total (gross)',
  correctionTotalGross: 'Correction total (gross)',
  taxLine: (rate, base, tax) => `plus ${rate} VAT on ${base}: ${tax}`,
  closing: 'Thank you for your order.',

  managingDirector: 'Managing director',
  commercialRegister: 'Commercial register',
  bankDetails: 'Bank details',
  taxHeading: 'Steuern / Taxes',
  // English tax-id labels carry the German legal term first, for a German tax audit.
  taxNumber: 'Steuernummer / Tax ID',
  vatId: 'USt-IdNr. / VAT ID',

  page: 'Page',
  pageOf: 'of',
};
