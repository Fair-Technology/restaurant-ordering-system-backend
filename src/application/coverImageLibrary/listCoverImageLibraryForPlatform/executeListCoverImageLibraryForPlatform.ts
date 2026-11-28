import { HttpRequest } from '@azure/functions';
import { getSortedCoverImageLibrary, getCoverImageLibraryDefaultId } from '../../../infrastructure/cosmos/system/CosmosCoverImageLibraryRepository';
import { requirePlatform } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { ApplicationResult } from '../../_shared/types';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { ListCoverImageLibraryResultDto } from './dtos';

async function fetchLibrary() {
  const [images, defaultImageId] = await Promise.all([getSortedCoverImageLibrary(), getCoverImageLibraryDefaultId()]);
  return { images, defaultImageId };
}

export async function executeListCoverImageLibraryForPlatform(
  httpRequest: HttpRequest,
): Promise<ApplicationResult<ListCoverImageLibraryResultDto>> {
  try {
    const adminId = await requirePlatform(httpRequest, 'read');
    if (!adminId) return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };

    return { ok: true, data: await fetchLibrary() };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('listCoverImageLibraryForPlatform', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to list cover image library' };
  }
}
