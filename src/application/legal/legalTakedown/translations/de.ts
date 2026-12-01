import type { LegalTakedownTexts } from './types';

export const de: LegalTakedownTexts = {
  intlLocale: 'de-DE',
  documentNames: {
    dpa: 'Auftragsverarbeitungsvertrag (AVV)',
    privacy_notice: 'Datenschutzerklärung',
    platform_terms: 'Plattform-Nutzungsbedingungen',
  },
  appeared: {
    subject: (shopName, document) => `${shopName}: bitte neue Fassung akzeptieren – ${document}`,
    body: (document, deadline) =>
      `Für den ${document} liegt eine neue Fassung vor, die Ihre Zustimmung braucht. Bitte akzeptieren Sie sie bis zum ${deadline}. Geschieht das nicht, wird Ihr Restaurant offline geschaltet, bis Sie zustimmen.`,
  },
  reminder: {
    subject: (shopName, document, days) => `${shopName}: noch ${days} Tage zum Akzeptieren – ${document}`,
    body: (document, deadline, days) =>
      `Der ${document} braucht noch Ihre Zustimmung. Es bleiben ${days} Tage: Wird er nicht bis zum ${deadline} akzeptiert, wird Ihr Restaurant offline geschaltet, bis Sie zustimmen.`,
  },
  takedown: {
    subject: (shopName) => `${shopName} wurde offline geschaltet: rechtliche Dokumente überfällig`,
    body: (documents, date) =>
      `Ihr Restaurant wurde am ${date} offline geschaltet, weil diese Dokumente nicht rechtzeitig akzeptiert wurden: ${documents}. Bereits angenommene Bestellungen laufen normal weiter; noch wartende Bestellungen wurden abgelehnt. Akzeptieren Sie die überfälligen Dokumente und schalten Sie Ihr Restaurant anschließend wieder ein.`,
  },
  joiner: ' und ',
  openLegalPage: 'Rechtliche Seite öffnen',
};
