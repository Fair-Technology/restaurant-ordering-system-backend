import { HttpRequest } from '@azure/functions';
import { getSystemConfig } from '../../../infrastructure/cosmos/system/CosmosSystemConfigRepository';
import { ApplicationResult } from '../../_shared/types';
import { GetPlatformSupportEmailResultDto } from './dtos';
import { getUserIdFromAuth } from '../../../infrastructure/auth/authHelpers';
import { logServiceFailure } from '../../_shared/logServiceFailure';

/** Open to any signed-in user (owner or staff); storefront guests hold no token, so they are excluded. */
export async function executeGetPlatformSupportEmail(
  httpRequest: HttpRequest,
): Promise<ApplicationResult<GetPlatformSupportEmailResultDto>> {
  try {
    await getUserIdFromAuth(httpRequest);

    const config = await getSystemConfig();
    return { ok: true, data: { supportEmail: config.supportEmail } };
  } catch (error: any) {
    if (error.message === 'Authentication required') {
      return { ok: false, code: 'FORBIDDEN', error: 'Authentication required' };
    }
    logServiceFailure('getPlatformSupportEmail', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to get support email' };
  }
}
