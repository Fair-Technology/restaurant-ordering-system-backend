import { describe, it, expect, vi } from 'vitest';

vi.mock('../../../src/infrastructure/cosmos/user/CosmosUserRepository', () => ({ findUserById: vi.fn() }));

import { buildOrderLimitEmail } from '../../../src/application/usage/orderLimitWarnings';

// Literal wording as it was before the translation-file migration (git show HEAD~:...orderLimitWarnings.ts).
const url = 'https://admin.example/shops/s1/subscription';
const build = (menuLanguages: any, level: 80 | 100) =>
  buildOrderLimitEmail({ shop: { name: 'Ma Pasta', menuLanguages }, level, count: 24, limit: 30, subscriptionUrl: url });

describe('order-limit email wording is unchanged', () => {
  it('German, percentage level', () => {
    const m = build(['de'], 80);
    expect(m.subject).toBe('Ma Pasta: 80 % Ihres monatlichen Bestelllimits erreicht');
    expect(m.text).toContain('Diesen Monat wurden 24 von 30 Bestellungen angenommen.');
    expect(m.text).toContain('Bei 30 Bestellungen pausiert Ihr Shop bis zum Monatsende. Ein Upgrade gilt sofort.');
    expect(m.text).toContain(`Tarif ändern: ${url}`);
  });
  it('German, stopped', () => {
    const m = build(['de'], 100);
    expect(m.subject).toBe('Ma Pasta: Bestelllimit erreicht – Online-Bestellungen pausiert');
    expect(m.text).toContain('Ihr Shop nimmt bis zum Monatsende keine Online-Bestellungen mehr an. Mit einem Upgrade geht es sofort weiter.');
  });
  it('English, percentage level', () => {
    const m = build(['en'], 80);
    expect(m.subject).toBe('Ma Pasta: 80% of your monthly order limit used');
    expect(m.text).toContain('24 of 30 orders accepted this month.');
    expect(m.text).toContain('At 30 orders your shop pauses until the end of the month. An upgrade takes effect immediately.');
    expect(m.text).toContain(`Change plan: ${url}`);
  });
  it('English, stopped', () => {
    const m = build(['en'], 100);
    expect(m.subject).toBe('Ma Pasta: order limit reached – online ordering paused');
    expect(m.text).toContain('Your shop takes no more online orders until the end of the month. An upgrade lets you trade again immediately.');
  });
  it.each([[undefined], [[]], [['xx']]])('falls back to English for %j', (langs) => {
    expect(build(langs, 80).subject).toBe('Ma Pasta: 80% of your monthly order limit used');
    expect(build(langs, 100).subject).toBe('Ma Pasta: order limit reached – online ordering paused');
  });
});
