import { DEFAULT_PLATFORM_TERMS, PlatformTerms, PlatformTermsVersion } from '../../src/domain/legal/platformTerms';
import { ImpressumFields } from '../../src/domain/legal/impressum';
import { InvoiceLegalExtras, ShopLegal } from '../../src/domain/legal/legalTexts';
import { CURRENT_DPA } from '../../src/domain/legal/platformDocuments';
import { PRIVACY_TEMPLATE_VERSION } from '../../src/domain/legal/privacyNotice';
import { DEFAULT_PLATFORM_LEGAL_IDENTITY, PlatformLegalIdentity } from '../../src/domain/legal/PlatformLegalIdentity';

export const COMPLETE_GMBH: ImpressumFields = {
  legalName: 'Ma Pasta GmbH',
  legalForm: 'gmbh',
  representatives: 'Giulia Rossi',
  street: 'Gartenstraße 31',
  postcode: '60596',
  city: 'Frankfurt am Main',
  country: 'Deutschland',
  phone: '069 1234567',
  email: 'info@mapasta.example',
  registerCourt: 'Amtsgericht Frankfurt am Main',
  registerNumber: 'HRB 123456',
  vatId: 'DE123456789',
  supervisoryAuthority: '',
};

export const TERMS_TEXT = 'T'.repeat(60);
export const WITHDRAWAL_TEXT = 'W'.repeat(60);

export const COMPLETE_LEGAL: ShopLegal = {
  impressum: { ...COMPLETE_GMBH, updatedAt: '2026-10-01T00:00:00Z', updatedBy: 'u1' },
  terms: { text: TERMS_TEXT, revision: 1, updatedAt: '2026-10-01T00:00:00Z', updatedBy: 'u1' },
  withdrawal: { text: WITHDRAWAL_TEXT, revision: 1, updatedAt: '2026-10-01T00:00:00Z', updatedBy: 'u1' },
  privacyAddition: null,
  revisions: [],
};

export const COMPLETE_INVOICE_EXTRAS: InvoiceLegalExtras = {
  managingDirector: 'Giulia Rossi',
  court: 'Amtsgericht Frankfurt am Main',
  registerNumber: 'HRB 123456',
  iban: 'DE89370400440532013000',
  bic: 'COBADEFFXXX',
};

export const ACCEPTED_DPA = {
  version: CURRENT_DPA.version,
  acceptedAt: '2026-10-01T00:00:00Z',
  acceptedByUserId: 'u1',
  shopNameAtAcceptance: 'Pizzeria',
};

export const ACCEPTED_PRIVACY = {
  version: PRIVACY_TEMPLATE_VERSION,
  acceptedAt: '2026-10-01T00:00:00Z',
  acceptedByUserId: 'u1',
  shopNameAtAcceptance: 'Pizzeria',
};

export const COMPLETE_IDENTITY: PlatformLegalIdentity = {
  ...DEFAULT_PLATFORM_LEGAL_IDENTITY,
  operator: {
    legalName: 'Fair Technology Pty Ltd',
    address: '1 Example St, Sydney NSW 2000, Australia',
    email: 'legal@fair.example',
  },
};

export const PUBLISHED_VERSION: PlatformTermsVersion = {
  version: 'terms-v1',
  text: { de: 'D'.repeat(60), en: '' },
  publishedAt: '2026-11-01T00:00:00Z',
  publishedBy: 'admin-1',
};

/** A platform_terms document with one published version. */
export const PUBLISHED_TERMS: PlatformTerms = {
  ...DEFAULT_PLATFORM_TERMS,
  current: PUBLISHED_VERSION,
  history: [PUBLISHED_VERSION],
};

export const ACCEPTED_TERMS = {
  version: PUBLISHED_VERSION.version,
  acceptedAt: '2026-11-02T00:00:00Z',
  acceptedByUserId: 'u1',
  shopNameAtAcceptance: 'Pizzeria',
};
