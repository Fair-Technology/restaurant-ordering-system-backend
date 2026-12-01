import type { LegalTakedownTexts } from './types';

export const en: LegalTakedownTexts = {
  intlLocale: 'en-GB',
  documentNames: {
    dpa: 'data processing agreement (DPA)',
    privacy_notice: 'privacy notice',
    platform_terms: 'platform terms and conditions',
  },
  appeared: {
    subject: (shopName, document) => `${shopName}: please accept the new ${document}`,
    body: (document, deadline) =>
      `A new version of the ${document} needs your acceptance. Please accept it by ${deadline}. If it is not accepted by then, your restaurant is switched offline until you do.`,
  },
  reminder: {
    subject: (shopName, document, days) => `${shopName}: ${days} days left to accept the ${document}`,
    body: (document, deadline, days) =>
      `The ${document} still needs your acceptance. ${days} days are left: if it is not accepted by ${deadline}, your restaurant is switched offline until you do.`,
  },
  takedown: {
    subject: (shopName) => `${shopName} has been taken offline: legal documents overdue`,
    body: (documents, date) =>
      `Your restaurant was switched offline on ${date} because these documents were not accepted in time: ${documents}. Orders already accepted continue as normal; orders still waiting were declined. Accept the overdue documents, then switch your restaurant back on.`,
  },
  joiner: ' and ',
  openLegalPage: 'Open the Legal page',
};
