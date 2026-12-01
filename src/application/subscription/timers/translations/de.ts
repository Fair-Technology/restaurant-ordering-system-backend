import type { PaymentGraceTexts } from './types';

export const de: PaymentGraceTexts = {
  intlLocale: 'de-DE',
  lastReminderPrefix: 'Letzte Erinnerung: ',
  limitSuffix: (limit) => ` (${limit} Bestellungen pro Monat)`,
  subject: (lastReminder, shopName, date) => `${lastReminder}${shopName}: Zahlung fehlgeschlagen – bitte bis ${date} aktualisieren`,
  body: (date, defaultPlanName, limit) =>
    `Die letzte Zahlung für Ihren Tarif ist fehlgeschlagen. Wenn bis ${date} nicht gezahlt wird, wechselt Ihr Shop auf ${defaultPlanName}${limit}. Es wird nichts gelöscht; nach der Zahlung ist alles sofort wieder da.`,
  updatePayment: 'Zahlung aktualisieren',
};
