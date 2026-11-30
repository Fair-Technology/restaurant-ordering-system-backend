import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { ApplicationResult } from '../../_shared/types';
import { PlatformTermsDocumentDto } from '../dtos';
import { toPlatformTermsVersionDto } from '../toPlatformTermsAdminDto';
import { logServiceFailure } from '../../_shared/logServiceFailure';

/** Anonymous. No version = the current one, or null when nothing has been published yet (still a 200). */
export async function executeGetPlatformTermsDocument(input: {
  version?: string | null;
}): Promise<ApplicationResult<PlatformTermsDocumentDto>> {
  try {
    const terms = await getPlatformTerms();
    if (!input.version) {
      return { ok: true, data: terms.current ? toPlatformTermsVersionDto(terms.current) : null };
    }
    const found = terms.history.find((v) => v.version === input.version);
    if (!found) return { ok: false, code: 'NOT_FOUND', error: 'Unknown platform terms version' };
    return { ok: true, data: toPlatformTermsVersionDto(found) };
  } catch (error: any) {
    logServiceFailure('getPlatformTermsDocument', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to load platform terms' };
  }
}
