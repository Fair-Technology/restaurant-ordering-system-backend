import { describe, expect, it } from 'vitest';
import { validateRequestedAddress } from '../../../src/domain/shop/addressReadiness';

const au = { street: '1 George St', city: 'Sydney', state: 'NSW', postcode: '2000', country: 'AU' };
const de = { street: 'Hauptstr. 1', city: 'München', state: 'BY', postcode: '80331', country: 'DE' };

describe('validateRequestedAddress', () => {
  it('accepts a complete address and trims it', () => {
    const r = validateRequestedAddress({ ...de, street: '  Hauptstr. 1 ' }, 'DE', 'DE');
    expect(r).toEqual({ value: de });
  });

  it('accepts a country with no states without state', () => {
    const { state: _s, ...noState } = de;
    const r = validateRequestedAddress({ ...noState, country: 'GB' }, 'GB', 'GB');
    expect(r).toEqual({ value: { ...noState, country: 'GB' } });
  });

  it('rejects non-objects', () => {
    expect(validateRequestedAddress(null, 'DE', 'DE')).toMatchObject({ errorCode: 'INVALID_ADDRESS' });
    expect(validateRequestedAddress('x', 'DE', 'DE')).toMatchObject({ errorCode: 'INVALID_ADDRESS' });
  });

  it.each(['street', 'city', 'postcode'])('rejects missing %s', (field) => {
    const r = validateRequestedAddress({ ...de, [field]: '  ' }, 'DE', 'DE');
    expect(r).toMatchObject({ field });
  });

  it('requires state where the country has one', () => {
    expect(validateRequestedAddress({ ...de, state: '' }, 'DE', 'DE')).toMatchObject({ field: 'state' });
  });

  it('rejects an unknown state', () => {
    expect(validateRequestedAddress({ ...de, state: 'Atlantis' }, 'DE', 'DE')).toMatchObject({ field: 'state' });
  });

  it('refuses a country change', () => {
    const r = validateRequestedAddress({ ...au, country: 'NZ' }, 'AU', 'AU');
    expect(r).toMatchObject({ errorCode: 'SHOP_ADDRESS_COUNTRY_LOCKED', field: 'country' });
  });

  it('compares country case-insensitively', () => {
    expect('value' in validateRequestedAddress({ ...de, country: 'de' }, 'DE', ' DE ')).toBe(true);
  });

  it('rejects a field over 200 characters and accepts exactly 200', () => {
    expect(validateRequestedAddress({ ...de, street: 'a'.repeat(201) }, 'DE', 'DE')).toMatchObject({ field: 'street' });
    expect('value' in validateRequestedAddress({ ...de, street: 'a'.repeat(200) }, 'DE', 'DE')).toBe(true);
  });
});
