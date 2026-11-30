import { DEFAULT_PLATFORM_TERMS, PlatformTerms } from '../../../domain/legal/platformTerms';
import { systemConfigContainer } from '../cosmosClient';

const PLATFORM_TERMS_ID = 'platform_terms';

export async function getPlatformTerms(): Promise<PlatformTerms> {
  try {
    const { resource } = await systemConfigContainer
      .item(PLATFORM_TERMS_ID, PLATFORM_TERMS_ID)
      .read<PlatformTerms>();
    return resource ?? structuredClone(DEFAULT_PLATFORM_TERMS);
  } catch (error: any) {
    if (error.code === 404) return structuredClone(DEFAULT_PLATFORM_TERMS);
    throw error;
  }
}

export async function savePlatformTerms(doc: PlatformTerms): Promise<PlatformTerms> {
  await systemConfigContainer.items.upsert<PlatformTerms>(doc);
  return doc;
}
