import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeAcceptPrivacyNotice } from '../../../application/legal/acceptPrivacyNotice/executeAcceptPrivacyNotice';
import { AcceptPrivacyNoticeBody } from '../../../application/legal/dtos';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('acceptPrivacyNotice', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/privacy-notice-acceptance',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const body = (await request.json()) as Partial<AcceptPrivacyNoticeBody> | null;
      const result = await executeAcceptPrivacyNotice({ shopId: request.params.shopId, version: String(body?.version ?? '') }, request);
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('acceptPrivacyNotice', error);
    }
  },
});
