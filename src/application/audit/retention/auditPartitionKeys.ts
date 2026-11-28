import { findAllShopsIncludingDeleted } from '../../../infrastructure/cosmos/shop/CosmosShopRepository';

/** Every audit partition: each shop (deleted ones can still hold old rows) plus the platform partition. */
export async function allAuditPartitionKeys(): Promise<string[]> {
  const shops = await findAllShopsIncludingDeleted();
  return [...new Set([...shops.map((s) => s.id), 'platform'])];
}
