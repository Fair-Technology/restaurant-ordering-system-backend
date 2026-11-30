/** The only order fields a "search all orders" query is ever matched against. */
export interface OrderSearchCandidate {
  orderRef: string;
  customerName: string;
  customerPhone: string;
}

const MIN_PHONE_DIGITS = 3;

const normaliseRef = (s: string) => s.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
const digitsOnly = (s: string) => s.replace(/[^0-9]/g, '');

/**
 * True when the query matches the order number (exact, ignoring dashes/hashes/case),
 * the customer name (case-insensitive substring) or the customer phone (digits-only
 * substring, only when the query holds at least 3 digits). Table labels, email and
 * dish names are deliberately not candidate fields.
 */
export function matchesOrderSearch(candidate: OrderSearchCandidate, rawQuery: string): boolean {
  const q = rawQuery.trim();
  if (q === '') return false;

  const refQuery = normaliseRef(q);
  if (refQuery !== '' && normaliseRef(candidate.orderRef ?? '') === refQuery) return true;

  if ((candidate.customerName ?? '').toLowerCase().includes(q.toLowerCase())) return true;

  const phoneQuery = digitsOnly(q);
  if (phoneQuery.length >= MIN_PHONE_DIGITS && digitsOnly(candidate.customerPhone ?? '').includes(phoneQuery)) return true;

  return false;
}
