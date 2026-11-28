import { CoverLibraryImage } from '../../../domain/images/coverImageLibrary';
import { systemConfigContainer } from '../cosmosClient';

const LIBRARY_DOC_ID = 'cover_image_library';

interface CoverImageLibraryDoc {
  id: 'cover_image_library';
  images: CoverLibraryImage[];
  defaultImageId?: string | null;
  updatedAt: string;
}

async function getCoverImageLibraryDoc(): Promise<{ images: CoverLibraryImage[]; defaultImageId: string | null }> {
  try {
    const { resource } = await systemConfigContainer
      .item(LIBRARY_DOC_ID, LIBRARY_DOC_ID)
      .read<CoverImageLibraryDoc>();
    return { images: resource?.images ?? [], defaultImageId: resource?.defaultImageId ?? null };
  } catch (error: any) {
    if (error.code === 404) return { images: [], defaultImageId: null };
    throw error;
  }
}

async function upsertDoc(images: CoverLibraryImage[], defaultImageId: string | null): Promise<void> {
  await systemConfigContainer.items.upsert<CoverImageLibraryDoc>({
    id: LIBRARY_DOC_ID,
    images,
    defaultImageId,
    updatedAt: new Date().toISOString(),
  });
}

export async function getCoverImageLibrary(): Promise<CoverLibraryImage[]> {
  return (await getCoverImageLibraryDoc()).images;
}

/** The library ordered for display (ascending `order`); shared by the platform and shop lists. */
export async function getSortedCoverImageLibrary(): Promise<CoverLibraryImage[]> {
  const images = await getCoverImageLibrary();
  return [...images].sort((a, b) => a.order - b.order);
}

export async function getCoverImageLibraryDefaultId(): Promise<string | null> {
  return (await getCoverImageLibraryDoc()).defaultImageId;
}

/** The platform default entry; null when none is set or the id no longer exists (dangling = no default). */
export async function getDefaultCoverLibraryImage(): Promise<CoverLibraryImage | null> {
  const { images, defaultImageId } = await getCoverImageLibraryDoc();
  if (!defaultImageId) return null;
  return images.find((i) => i.id === defaultImageId) ?? null;
}

/** Preserves the current default id. */
export async function saveCoverImageLibrary(images: CoverLibraryImage[]): Promise<void> {
  const { defaultImageId } = await getCoverImageLibraryDoc();
  await upsertDoc(images, defaultImageId);
}

export async function saveCoverImageLibraryDefaultId(defaultImageId: string | null): Promise<void> {
  const { images } = await getCoverImageLibraryDoc();
  await upsertDoc(images, defaultImageId);
}
