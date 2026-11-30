import { getPlatformTerms } from '../../../infrastructure/cosmos/system/CosmosPlatformTermsRepository';
import { ApplicationResult } from '../../_shared/types';
import { PlatformTermsDocumentDto } from '../dtos';
import { PlatformTermsVersion } from '../../../domain/legal/platformTerms';
import {
  platformTermsVersionLabel,
  resolvePlatformOperatorLabels,
  toPlatformTermsVersionDto,
} from '../toPlatformTermsAdminDto';
import { logServiceFailure } from '../../_shared/logServiceFailure';

/** Anonymous. No version = the current one, or null when nothing has been published yet (still a 200). */
export async function executeGetPlatformTermsDocument(input: {
  version?: string | null;
}): Promise<ApplicationResult<PlatformTermsDocumentDto>> {
  try {
    const terms = await getPlatformTerms();
    const toDto = async (v: PlatformTermsVersion) => {
      const labels = await resolvePlatformOperatorLabels([v.publishedBy]);
      return toPlatformTermsVersionDto(v, platformTermsVersionLabel(terms.history, v.version), labels.get(v.publishedBy)!);
    };
    if (!input.version) {
      return { ok: true, data: terms.current ? await toDto(terms.current) : null };
    }
    const found = terms.history.find((v) => v.version === input.version);
    if (!found) return { ok: false, code: 'NOT_FOUND', error: 'Unknown platform terms version' };
    return { ok: true, data: await toDto(found) };
  } catch (error: any) {
    logServiceFailure('getPlatformTermsDocument', error);
    return { ok: false, code: 'INTERNAL_ERROR', error: 'Failed to load platform terms' };
  }
}
