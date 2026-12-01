import { menuLanguagesOf } from '../../../domain/menu/menuLanguage';
import type { Shop } from '../../../domain/shop/Shop';
import { render } from '../../order/notifications/emailTemplates';
import type { OrderEmailContent } from '../../order/notifications/emailTemplates';
import { paymentGraceTextsFor } from './translations';

/** The warning sent while a payment is failing; n is which of the three this is. */
export function buildPaymentGraceEmail(input: {
  shop: Pick<Shop, 'name' | 'menuLanguages' | 'timezone'>;
  n: 1 | 2 | 3;
  graceEndsAt: string;
  defaultPlanName: string;
  defaultOrderLimit: number | null; // null = unlimited
  url: string;
}): OrderEmailContent {
  const { shop, n, graceEndsAt, defaultPlanName, defaultOrderLimit, url } = input;
  const t = paymentGraceTextsFor(menuLanguagesOf(shop)[0]);
  const date = new Intl.DateTimeFormat(t.intlLocale, { dateStyle: 'medium', timeZone: shop.timezone }).format(
    new Date(graceEndsAt),
  );
  const lastReminder = n === 3 ? t.lastReminderPrefix : '';
  const limit = defaultOrderLimit === null ? '' : t.limitSuffix(defaultOrderLimit);
  const subject = t.subject(lastReminder, shop.name, date);
  return render(subject, [
    { type: 'p', text: t.body(date, defaultPlanName, limit) },
    { type: 'p', text: `${t.updatePayment}: ${url}` },
  ]);
}
