import { HttpRequest } from '@azure/functions';
import {
  getCoverImageLibrary,
  getCoverImageLibraryDefaultId,
  saveCoverImageLibraryDefaultId,
} from '../../../infrastructure/cosmos/system/CosmosCoverImageLibraryRepository';
import { verifySuperAdminToken } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { logAudit } from '../../_shared/auditHelpers';
import { ApplicationResult } from '../../_shared/types';
import { logServiceFailure } from '../../_shared/logServiceFailure';
import { SetDefaultCoverLibraryImageRequestDto, SetDefaultCoverLibraryImageResultDto } from './dtos';

export async function executeSetDefaultCoverLibraryImage(
  request: SetDefaultCoverLibraryImageRequestDto,
  httpRequest: HttpRequest,
): Promise<ApplicationResult<SetDefaultCoverLibraryImageResultDto>> {
  if (!request.imageId || typeof request.imageId !== 'string' || request.imageId.trim() === '') {
    return { ok: false, code: 'INVALID_INPUT', error: 'imageId is required and must be a non-empty string' };
  }

  try {
    const adminId = await verifySuperAdminToken(httpRequest);
    if (!adminId) return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };

    const imageId = request.imageId.trim();
    const images = await getCoverImageLibrary();
    const entry = images.find((i) => i.id === imageId);
    if (!entry) return { ok: false, code: 'NOT_FOUND', error: 'Library cover image not found' };

    const oldDefaultId = await getCoverImageLibraryDefaultId();
    if (oldDefaultId !== imageId) {
      await saveCoverImageLibraryDefaultId(imageId);
      await logAudit({
        shopId: 'platform',
        actorType: 'superadmin',
        actorId: adminId,
        action: 'platform.cover_image.set_default',
        entityType: 'coverImageLibrary',
        entityId: imageId,
        entityName: entry.name,
        changes: [{ field: 'defaultImageId', from: oldDefaultId, to: imageId }],
      });
    }

    return { ok: true, data: { defaultImageId: imageId } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('setDefaultCoverLibraryImage', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to set default cover library image' };
  }
}
