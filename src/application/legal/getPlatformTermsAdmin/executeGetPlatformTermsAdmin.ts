import { HttpRequest } from '@azure/functions';
import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { verifySuperAdminToken } from '../../../infrastructure/auth/superAdminAuthHelpers';
import { ApplicationResult } from '../../_shared/types';
import { PlatformTermsAdminDto } from '../dtos';
import { toPlatformTermsAdminDto } from '../toPlatformTermsAdminDto';
import { logServiceFailure } from '../../_shared/logServiceFailure';

export async function executeGetPlatformTermsAdmin(
  httpRequest: HttpRequest,
): Promise<ApplicationResult<PlatformTermsAdminDto>> {
  try {
    const adminId = await verifySuperAdminToken(httpRequest);
    if (!adminId) {
      return { ok: false, code: 'FORBIDDEN', error: 'Superadmin access required' };
    }
    return { ok: true, data: await toPlatformTermsAdminDto(await getPlatformTerms()) };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('getPlatformTermsAdmin', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to load platform terms' };
  }
}
