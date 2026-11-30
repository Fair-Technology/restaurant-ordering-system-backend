import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeAcceptPlatformTerms } from '../../../application/legal/acceptPlatformTerms/executeAcceptPlatformTerms';
import { AcceptPlatformTermsBody } from '../../../application/legal/dtos';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('acceptPlatformTerms', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/platform-terms-acceptance',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const body = (await request.json()) as Partial<AcceptPlatformTermsBody> | null;
      const result = await executeAcceptPlatformTerms(
        { shopId: request.params.shopId, version: String(body?.version ?? '') },
        request,
      );
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('acceptPlatformTerms', error);
    }
  },
});
