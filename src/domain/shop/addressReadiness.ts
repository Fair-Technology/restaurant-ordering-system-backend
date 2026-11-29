import type { Shop } from './Shop';
import { countryRequiresState, isKnownState } from '../reference/subdivisions';

/**
 * Whether a shop's address is complete enough to go live (SPECS §16). Shared by the
 * go-live checklist and the go-live gate so they cannot drift. `state` is only
 * required where the country's address has one.
 */
export function isShopAddressComplete(
  address: Shop['address'] | undefined | null,
  countryCode: string | undefined | null,
): boolean {
  const addr = address ?? {};
  const base =
    !!addr.street?.trim() &&
    !!addr.city?.trim() &&
    !!addr.postcode?.trim() &&
    !!addr.country?.trim();
  if (!base) return false;
  return countryRequiresState(countryCode) ? !!addr.state?.trim() : true;
}

/** The go-live checklist description for this country's address rule. */
export function shopAddressRequirement(countryCode: string | undefined | null): string {
  return countryRequiresState(countryCode)
    ? 'Full address is filled in (street, city, state, postcode, country)'
    : 'Full address is filled in (street, city, postcode, country)';
}

/** True when any of street/city/state/postcode/country differs (trimmed) between two addresses. */
export function addressFieldsChanged(
  a: Shop['address'] | undefined | null,
  b: Shop['address'] | undefined | null,
): boolean {
  const norm = (v: string | undefined) => (v ?? '').trim();
  const keys: Array<keyof NonNullable<Shop['address']>> = ['street', 'city', 'state', 'postcode', 'country'];
  return keys.some((k) => norm(a?.[k]) !== norm(b?.[k]));
}

/** Free-text cap for each requested address field. */
export const ADDRESS_FIELD_MAX_CHARS = 200;

export type RequestedAddress = {
  street: string;
  city: string;
  state?: string;
  postcode: string;
  country: string;
};

export type RequestedAddressError = { error: string; errorCode: string; field?: string };

/**
 * Validates the full replacement address in an address-change request. Same completeness
 * rule as {@link isShopAddressComplete}; the country must equal the shop's current one
 * (it fixes currency, tax and the Stripe Connect account, so it never changes).
 */
export function validateRequestedAddress(
  input: unknown,
  countryCode: string,
  currentCountry: string | undefined,
): { value: RequestedAddress } | RequestedAddressError {
  const bad = (field: string, error: string, errorCode = 'INVALID_ADDRESS'): RequestedAddressError => ({
    error,
    errorCode,
    field,
  });
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { error: 'address must be an object', errorCode: 'INVALID_ADDRESS' };
  }
  const raw = input as Record<string, unknown>;
  const clean: Record<string, string> = {};
  for (const key of ['street', 'city', 'state', 'postcode', 'country']) {
    const v = raw[key];
    if (v !== undefined && v !== null && typeof v !== 'string') return bad(key, `${key} must be a string`);
    clean[key] = typeof v === 'string' ? v.trim() : '';
    if (clean[key].length > ADDRESS_FIELD_MAX_CHARS) {
      return bad(key, `${key} must be at most ${ADDRESS_FIELD_MAX_CHARS} characters`);
    }
  }
  // Same "what counts as present" rule as isShopAddressComplete.
  const stateNeeded = countryRequiresState(countryCode);
  const candidate = { ...clean, state: clean.state || undefined };
  if (!isShopAddressComplete(candidate, countryCode)) {
    for (const key of ['street', 'city', 'postcode', 'country']) {
      if (!clean[key]) return bad(key, `${key} is required`);
    }
    if (stateNeeded) return bad('state', 'state is required for this country');
  }
  if (stateNeeded && !isKnownState(clean.state, countryCode)) {
    return bad('state', `state must be one of ${countryCode}'s known states/regions`);
  }
  if (clean.country.toLowerCase() !== (currentCountry ?? '').trim().toLowerCase()) {
    return bad(
      'country',
      'country cannot be changed; it was fixed when the shop registered (currency, tax and the Stripe account depend on it)',
      'SHOP_ADDRESS_COUNTRY_LOCKED',
    );
  }
  const value: RequestedAddress = {
    street: clean.street,
    city: clean.city,
    postcode: clean.postcode,
    country: clean.country,
  };
  if (clean.state) value.state = clean.state;
  return { value };
}
