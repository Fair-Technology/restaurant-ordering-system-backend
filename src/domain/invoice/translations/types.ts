/**
 * Every piece of wording in the V2 (`invoice-2026-11`) invoice renderer, for one language.
 * `translations/index.ts` indexes one of these per `MenuLanguage`, so a language that lacks a member does
 * not compile. Control flow (which line fires, what is concatenated, money/date formatting) stays in
 * `invoice.ts` and `invoicePdf.ts`; only the words live here. The frozen V1 renderer does not use these.
 */
export interface InvoiceV2Texts {
  // Document headings (shared single-language titles for plain invoices stay in `invoiceTitle`)
  /** Heading of a cancellation, or null to use the shared `invoiceTitle`. */
  cancellationTitle: string | null;
  /** Heading of a correction, or null to use the shared `invoiceTitle`. */
  correctionTitle: string | null;
  priceNote: string;

  // Meta grid
  invoiceNumber: string;
  invoiceDate: string;
  supplyDate: string;
  relatesTo: string;
  relatesToValue(number: string, date: string): string;
  reverses: string;
  /** "<title> <number> vom|of <date>" */
  reversesValue(title: string, number: string, date: string): string;
  refundNotExecuted: string;

  // Table columns
  columnPos: string;
  columnDescription: string;
  columnQuantity: string;
  columnUnit: string;
  columnRate: string;
  columnTotal: string;

  // Settlement
  badgePaid: string;
  badgeRefunded: string;
  paidNote(date: string, paymentIntentId: string): string;
  refundedNote(date: string, paymentIntentId: string): string;
  netAmount: string;
  totalGross: string;
  correctionTotalGross: string;
  taxLine(rate: string, base: string, tax: string): string;
  closing: string;

  // Footer
  managingDirector: string;
  commercialRegister: string;
  bankDetails: string;
  taxHeading: string;
  taxNumber: string;
  vatId: string;

  // Running page header
  page: string;
  pageOf: string;
}
