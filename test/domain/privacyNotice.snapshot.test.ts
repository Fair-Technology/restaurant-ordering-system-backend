import { describe, expect, it } from 'vitest';
import { buildPrivacyNotice } from '../../src/domain/legal/privacyNotice';
import { COMPLETE_GMBH, COMPLETE_IDENTITY } from '../fixtures/legal';

// Full-output baseline for the privacy notice, so moving the wording into translation files
// is provably byte-for-byte identical. Never update this snapshot to make a refactor pass.
describe('buildPrivacyNotice full-output snapshot', () => {
  const base = { impressum: COMPLETE_GMBH, identity: COMPLETE_IDENTITY };

  it('de, no addition', () => {
    expect(buildPrivacyNotice({ ...base, lang: 'de', privacyAddition: null })).toMatchSnapshot();
  });
  it('en, no addition', () => {
    expect(buildPrivacyNotice({ ...base, lang: 'en', privacyAddition: null })).toMatchSnapshot();
  });
  it('de, with addition', () => {
    expect(buildPrivacyNotice({ ...base, lang: 'de', privacyAddition: 'Eins\n\nZwei' })).toMatchSnapshot();
  });
  it('en, with addition', () => {
    expect(buildPrivacyNotice({ ...base, lang: 'en', privacyAddition: 'Eins\n\nZwei' })).toMatchSnapshot();
  });
});
