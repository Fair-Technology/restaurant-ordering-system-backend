import { describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ timers: {} as Record<string, any> }));
vi.mock('@azure/functions', () => ({ app: { timer: (name: string, o: any) => { m.timers[name] = o; } } }));
vi.mock('../../src/application/legal/legalTakedown/executeLegalTakedown', () => ({
  executeLegalTakedown: vi.fn(async () => ({ shopsTakenOffline: 0, ordersDeclined: 0, emailsSent: 0, failures: 0 })),
}));

describe('legalTakedown timer', () => {
  it('runs the takedown daily at 03:00 UTC with the real clock', async () => {
    await import('../../src/functions/legal/legalTakedownTimer/index');
    const { executeLegalTakedown } = await import('../../src/application/legal/legalTakedown/executeLegalTakedown');
    expect(m.timers.legalTakedown.schedule).toBe('0 0 3 * * *');
    await m.timers.legalTakedown.handler();
    expect(executeLegalTakedown).toHaveBeenCalledWith({ now: expect.any(Date) });
  });
});
