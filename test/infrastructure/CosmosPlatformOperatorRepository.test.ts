import { describe, it, expect, vi, beforeEach } from 'vitest';

const h = vi.hoisted(() => ({ upsert: vi.fn(), read: vi.fn(), item: vi.fn() }));
vi.mock('../../src/infrastructure/cosmos/cosmosClient', () => ({
  systemConfigContainer: {
    items: { upsert: h.upsert },
    item: (id: string, pk: string) => { h.item(id, pk); return { read: h.read }; },
  },
}));

import {
  platformOperatorDocId,
  upsertPlatformOperator,
  findPlatformOperatorById,
} from '../../src/infrastructure/cosmos/platformOperator/CosmosPlatformOperatorRepository';

beforeEach(() => vi.resetAllMocks());

describe('CosmosPlatformOperatorRepository', () => {
  it('derives the doc id', () => {
    expect(platformOperatorDocId('abc')).toBe('platform_operator_abc');
  });

  it('upserts a record keyed by the operator id', async () => {
    await upsertPlatformOperator('abc', 'Ada', 'a@x.com');
    expect(h.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'platform_operator_abc', operatorId: 'abc', name: 'Ada', email: 'a@x.com' }),
    );
  });

  it('reads by id as partition key and returns the record', async () => {
    h.read.mockResolvedValue({ resource: { id: 'platform_operator_abc', operatorId: 'abc', name: 'Ada' } });
    expect((await findPlatformOperatorById('abc'))?.name).toBe('Ada');
    expect(h.item).toHaveBeenCalledWith('platform_operator_abc', 'platform_operator_abc');
  });

  it('returns null on 404 and rethrows other errors', async () => {
    h.read.mockRejectedValueOnce({ code: 404 });
    expect(await findPlatformOperatorById('abc')).toBeNull();
    h.read.mockRejectedValueOnce({ code: 500 });
    await expect(findPlatformOperatorById('abc')).rejects.toEqual({ code: 500 });
  });
});
