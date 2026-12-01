import type { LegalTakedownDocument } from '../../../domain/legal/legalTakedown';
import { menuLanguagesOf } from '../../../domain/menu/menuLanguage';
import type { Shop } from '../../../domain/shop/Shop';
import { render } from '../../order/notifications/emailTemplates';
import type { OrderEmailContent } from '../../order/notifications/emailTemplates';
import { legalTakedownTextsFor } from './translations';

type EmailShop = Pick<Shop, 'name' | 'menuLanguages'>;

/** 'YYYY-MM-DD' (a Berlin calendar date) as a readable date; formatted in UTC so the calendar day never shifts. */
function formatDate(t: { intlLocale: string }, ymd: string): string {
  return new Intl.DateTimeFormat(t.intlLocale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${ymd}T00:00:00Z`));
}

/** "A new version needs your acceptance by <deadline>": the first run that sees the version. */
export function buildLegalAppearedEmail(input: { shop: EmailShop; document: LegalTakedownDocument; deadline: string; url: string }): OrderEmailContent {
  const t = legalTakedownTextsFor(menuLanguagesOf(input.shop)[0]);
  const doc = t.documentNames[input.document];
  return render(t.appeared.subject(input.shop.name, doc), [
    { type: 'p', text: t.appeared.body(doc, formatDate(t, input.deadline)) },
    { type: 'p', text: `${t.openLegalPage}: ${input.url}` },
  ]);
}

/** The 14-day and 3-day warnings. */
export function buildLegalReminderEmail(input: { shop: EmailShop; document: LegalTakedownDocument; deadline: string; days: 14 | 3; url: string }): OrderEmailContent {
  const t = legalTakedownTextsFor(menuLanguagesOf(input.shop)[0]);
  const doc = t.documentNames[input.document];
  return render(t.reminder.subject(input.shop.name, doc, input.days), [
    { type: 'p', text: t.reminder.body(doc, formatDate(t, input.deadline), input.days) },
    { type: 'p', text: `${t.openLegalPage}: ${input.url}` },
  ]);
}

/** Sent where the takedown happens; names every document that was overdue and the day the shop went offline. */
export function buildLegalTakedownEmail(input: { shop: EmailShop; documents: LegalTakedownDocument[]; date: string; url: string }): OrderEmailContent {
  const t = legalTakedownTextsFor(menuLanguagesOf(input.shop)[0]);
  const names = input.documents.map((d) => t.documentNames[d]).join(t.joiner);
  return render(t.takedown.subject(input.shop.name), [
    { type: 'p', text: t.takedown.body(names, formatDate(t, input.date)) },
    { type: 'p', text: `${t.openLegalPage}: ${input.url}` },
  ]);
}
