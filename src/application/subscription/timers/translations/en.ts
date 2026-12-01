import type { PaymentGraceTexts } from './types';

export const en: PaymentGraceTexts = {
  intlLocale: 'en-GB',
  lastReminderPrefix: 'Final reminder: ',
  limitSuffix: (limit) => ` (${limit} orders a month)`,
  subject: (lastReminder, shopName, date) => `${lastReminder}${shopName}: Payment failed – please update by ${date}`,
  body: (date, defaultPlanName, limit) =>
    `Your last plan payment failed. If it is not paid by ${date}, your shop moves to ${defaultPlanName}${limit}. Nothing is deleted; everything comes back the moment you pay.`,
  updatePayment: 'Update payment',
};
