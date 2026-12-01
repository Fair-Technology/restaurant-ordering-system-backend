import { ImpressumFields, LegalLanguage } from './impressum';
import { PlatformLegalIdentity } from './PlatformLegalIdentity';
import { LegalSection, STRIPE_PRIVACY_URL, SUB_PROCESSORS } from './platformDocuments';
import { PRIVACY_NOTICE_TOKENS } from './translations';

export const PRIVACY_TEMPLATE_VERSION = '2026-11-30';
export const PRIVACY_NOTICE_CHANGED_ERROR =
  'The privacy notice wording has changed — reload and agree to the current version';
export const PRIVACY_IS_DRAFT = false; // set false 2026-11-30 (Manish, ahead of formal lawyer sign-off — see docs/legal/README.md)

export interface PrivacyNotice {
  templateVersion: string;
  isDraft: boolean;
  sections: LegalSection[];
}

/** Wording drafted by Claude, published 2026-11-30 by Manish (`PRIVACY_IS_DRAFT = false`); lawyer confirmation is still pending separately. */
export function buildPrivacyNotice(input: {
  lang: LegalLanguage;
  impressum: ImpressumFields;
  identity: PlatformLegalIdentity;
  privacyAddition: string | null;
}): PrivacyNotice {
  const { lang, impressum: i, identity, privacyAddition } = input;
  const t = PRIVACY_NOTICE_TOKENS[lang];
  const address = `${i.street}, ${i.postcode} ${i.city}, ${i.country}`;

  const sections: LegalSection[] = [
    { heading: t.controllerHeading, paragraphs: t.controllerParagraphs(i, address) },
    { heading: t.dataHeading, paragraphs: t.dataParagraphs },
    { heading: t.processorHeading, paragraphs: t.processorParagraphs(identity) },
    {
      heading: t.subProcessorsHeading,
      paragraphs: SUB_PROCESSORS.map((s) => `${s.name} — ${s.purpose[lang]} (${s.location[lang]})`),
    },
    { heading: t.paymentHeading, paragraphs: t.paymentParagraphs(STRIPE_PRIVACY_URL[lang]) },
    { heading: t.storageHeading, paragraphs: t.storageParagraphs },
    { heading: t.retentionHeading, paragraphs: t.retentionParagraphs },
    { heading: t.rightsHeading, paragraphs: t.rightsParagraphs },
  ];

  const addition = privacyAddition?.trim() ?? '';
  if (addition !== '') {
    sections.push({ heading: t.additionHeading(i.legalName), paragraphs: addition.split(/\n\s*\n/) });
  }

  return { templateVersion: PRIVACY_TEMPLATE_VERSION, isDraft: PRIVACY_IS_DRAFT, sections };
}
