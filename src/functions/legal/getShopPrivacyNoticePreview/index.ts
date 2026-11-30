import { app, HttpRequest, HttpResponseInit } from '@azure/functions';
import { executeGetShopPrivacyNoticePreview } from '../../../application/legal/getShopPrivacyNoticePreview/executeGetShopPrivacyNoticePreview';
import { mapResultToHttp } from '../../_shared/mapResultToHttp';
import { internalServerError } from '../../_shared/internalServerError';

app.http('getShopPrivacyNoticePreview', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'shops/{shopId}/legal/privacy-notice-preview',
  handler: async (request: HttpRequest): Promise<HttpResponseInit> => {
    try {
      const result = await executeGetShopPrivacyNoticePreview({ shopId: request.params.shopId }, request);
      return mapResultToHttp(result);
    } catch (error) {
      return internalServerError('getShopPrivacyNoticePreview', error);
    }
  },
});
