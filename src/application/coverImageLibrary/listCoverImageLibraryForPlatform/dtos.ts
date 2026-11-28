import { CoverLibraryImage } from '../../../domain/images/coverImageLibrary';

export interface ListCoverImageLibraryResultDto {
  images: CoverLibraryImage[];
  defaultImageId: string | null;
}
