import { ImpressumFields } from '../impressum';
import { PlatformLegalIdentity } from '../PlatformLegalIdentity';

/**
 * Every piece of wording in the restaurant-facing privacy notice, for one language.
 * `translations/index.ts` indexes one of these per `MenuLanguage` (aliased here as
 * `LegalLanguage`), so a language missing a member does not compile. Control flow (section
 * order, the sub-processors list, the optional restaurant addition) stays in `privacyNotice.ts`;
 * only the words live here.
 */
export interface PrivacyNoticeTexts {
  controllerHeading: string;
  controllerParagraphs(i: ImpressumFields, address: string): string[];
  dataHeading: string;
  dataParagraphs: string[];
  processorHeading: string;
  processorParagraphs(identity: PlatformLegalIdentity): string[];
  subProcessorsHeading: string;
  paymentHeading: string;
  paymentParagraphs(stripePrivacyUrl: string): string[];
  storageHeading: string;
  storageParagraphs: string[];
  retentionHeading: string;
  retentionParagraphs: string[];
  rightsHeading: string;
  rightsParagraphs: string[];
  additionHeading(legalName: string): string;
}
