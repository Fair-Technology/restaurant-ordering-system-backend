import type { OrderLimitTexts } from './types';

export const de: OrderLimitTexts = {
  stoppedSubject: (shopName) => `${shopName}: Bestelllimit erreicht – Online-Bestellungen pausiert`,
  percentSubject: (shopName, level) => `${shopName}: ${level} % Ihres monatlichen Bestelllimits erreicht`,
  stoppedSecond:
    'Ihr Shop nimmt bis zum Monatsende keine Online-Bestellungen mehr an. Mit einem Upgrade geht es sofort weiter.',
  limitSecond: (limit) => `Bei ${limit} Bestellungen pausiert Ihr Shop bis zum Monatsende. Ein Upgrade gilt sofort.`,
  acceptedCount: (count, limit) => `Diesen Monat wurden ${count} von ${limit} Bestellungen angenommen.`,
  changePlan: 'Tarif ändern',
};
