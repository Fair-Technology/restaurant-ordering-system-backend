import { PlatformOperatorRecord } from '../../../domain/platformOperator/PlatformOperator';
import { systemConfigContainer } from '../cosmosClient';

export function platformOperatorDocId(operatorId: string): string {
  return `platform_operator_${operatorId}`;
}

export async function upsertPlatformOperator(
  operatorId: string,
  name: string,
  email?: string,
): Promise<void> {
  const record: PlatformOperatorRecord = {
    id: platformOperatorDocId(operatorId),
    operatorId,
    name,
    ...(email ? { email } : {}),
    updatedAt: new Date().toISOString(),
  };
  await systemConfigContainer.items.upsert(record);
}

export async function findPlatformOperatorById(
  operatorId: string,
): Promise<PlatformOperatorRecord | null> {
  const id = platformOperatorDocId(operatorId);
  try {
    const { resource } = await systemConfigContainer.item(id, id).read<PlatformOperatorRecord>();
    return resource ?? null;
  } catch (error: any) {
    if (error.code === 404) return null;
    throw error;
  }
}
