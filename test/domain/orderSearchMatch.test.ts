import { describe, expect, it } from 'vitest';
import { matchesOrderSearch } from '../../src/domain/order/orderSearchMatch';

const c = { orderRef: 'ABC-123', customerName: 'Maria Schmidt', customerPhone: '+49 170 1234567' };

describe('matchesOrderSearch', () => {
  it.each(['abc123', 'ABC-123', '#ABC123', ' abc-123 '])('finds the order number via %s', (q) => {
    expect(matchesOrderSearch(c, q)).toBe(true);
  });

  it('requires the order number to match exactly, not as a substring', () => {
    expect(matchesOrderSearch(c, 'ABC-12')).toBe(false);
    expect(matchesOrderSearch(c, 'BC-12')).toBe(false);
  });

  it('matches the name as a case-insensitive substring', () => {
    expect(matchesOrderSearch(c, 'SCHMI')).toBe(true);
    expect(matchesOrderSearch(c, 'maria s')).toBe(true);
    expect(matchesOrderSearch(c, 'Müller')).toBe(false);
  });

  it('matches the phone on digits only', () => {
    expect(matchesOrderSearch(c, '170-123')).toBe(true);
    expect(matchesOrderSearch(c, '(0170) 1234')).toBe(false); // leading 0 is not in the stored digits
    expect(matchesOrderSearch(c, '4917012')).toBe(true);
  });

  it('needs at least 3 digits to try the phone', () => {
    const p = { orderRef: 'ZZZ-999', customerName: 'Anna', customerPhone: '0171 5551234' };
    expect(matchesOrderSearch(p, '71')).toBe(false);
    expect(matchesOrderSearch(p, '1 7')).toBe(false);
    expect(matchesOrderSearch(p, '715')).toBe(true);
  });

  it('never considers fields other than the three candidates (e.g. a table label)', () => {
    const withExtras = { ...c, table: { label: 'Terrace 12' }, customerEmail: 'zed@example.com' };
    expect(matchesOrderSearch(withExtras, 'Terrace')).toBe(false);
    expect(matchesOrderSearch(withExtras, 'zed@example')).toBe(false);
  });

  it('does not match a query with no letters or digits against an empty ref', () => {
    expect(matchesOrderSearch({ orderRef: '', customerName: '', customerPhone: '' }, '---')).toBe(false);
  });
});
