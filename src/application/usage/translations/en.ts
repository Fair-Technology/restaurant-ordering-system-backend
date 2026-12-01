import type { OrderLimitTexts } from './types';

export const en: OrderLimitTexts = {
  stoppedSubject: (shopName) => `${shopName}: order limit reached – online ordering paused`,
  percentSubject: (shopName, level) => `${shopName}: ${level}% of your monthly order limit used`,
  stoppedSecond:
    'Your shop takes no more online orders until the end of the month. An upgrade lets you trade again immediately.',
  limitSecond: (limit) => `At ${limit} orders your shop pauses until the end of the month. An upgrade takes effect immediately.`,
  acceptedCount: (count, limit) => `${count} of ${limit} orders accepted this month.`,
  changePlan: 'Change plan',
};
